// Accounts (PR-6): argon2 hashes, min 12 characters, lock for 15 minutes after 5 failed logins,
// no default passwords (the admin creates accounts; a reset gives a one-time temporary password).
import { hash, verify } from '@node-rs/argon2'
import { randomBytes } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { users, vendors } from '../db/schema'
import type { Role } from '../../shared/utils/schemas'
import { writeAudit, type Actor } from './audit'
import { AppError } from './errors'

export const MAX_FAILED = 5
export const LOCK_MINUTES = 15
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } // OWASP argon2id baseline

export const argonHash = (p: string) => hash(p, ARGON)
export const argonVerify = (h: string, p: string) => verify(h, p).catch(() => false)

/** 16 characters from an unambiguous alphabet (~95 bits). */
export function temporaryPassword(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  return [...randomBytes(16)].map(b => abc[b % abc.length]).join('')
}

export type PublicUser = { id: number, email: string, name: string, role: Role, vendorId: string | null, vendorName: string | null, status: string, mustChangePassword: boolean, lockedUntil: string | null, lastLoginAt: string | null, createdAt: string }

export function listUsers(db: Db): PublicUser[] {
  return db.select({ u: users, vendorName: vendors.name }).from(users).leftJoin(vendors, eq(vendors.vendorId, users.vendorId)).orderBy(users.role, users.email).all()
    .map(({ u, vendorName }) => ({ id: u.id, email: u.email, name: u.name, role: u.role, vendorId: u.vendorId, vendorName, status: u.status, mustChangePassword: u.mustChangePassword, lockedUntil: u.lockedUntil, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt }))
}

export async function createUser(db: Db, actor: Actor, input: { email: string, name: string, role: Role, vendorId?: string | null, password?: string }) {
  if (db.select().from(users).where(eq(users.email, input.email)).get()) throw new AppError(409, 'An account with this email already exists.')
  if (input.role === 'supplier') {
    if (!input.vendorId || !db.select().from(vendors).where(eq(vendors.vendorId, input.vendorId)).get()) throw new AppError(400, 'Choose an SAP vendor for this supplier account (run the import first).')
  }
  const temp = input.password ? null : temporaryPassword()
  const pw = input.password ?? temp!
  if (pw.length < 12) throw new AppError(400, 'The password must have at least 12 characters.')
  const row = db.insert(users).values({ email: input.email, name: input.name, role: input.role, vendorId: input.role === 'supplier' ? input.vendorId! : null, status: 'active',
    passwordHash: await argonHash(pw), mustChangePassword: !!temp, failedLogins: 0, createdAt: new Date().toISOString() }).returning({ id: users.id }).get()
  writeAudit(db, actor, 'user.created', 'user', row.id, { new: { email: input.email, role: input.role, vendorId: input.vendorId ?? null } })
  return { id: row.id, temporaryPassword: temp }
}

export type LoginResult = { ok: true, user: typeof users.$inferSelect } | { ok: false, message: string, locked?: boolean }
const GENERIC = 'Email or password is not correct.'

export async function login(db: Db, actor: Omit<Actor, 'userId' | 'email'>, email: string, password: string): Promise<LoginResult> {
  const u = db.select().from(users).where(eq(users.email, email)).get()
  const now = Date.now()
  if (!u) {
    await argonHash(password) // same work as a real check (no user enumeration by timing)
    writeAudit(db, { ...actor, userId: null, email }, 'login.failed', 'user', null, { reason: 'unknown email' })
    return { ok: false, message: GENERIC }
  }
  const who = { ...actor, userId: u.id, email: u.email }
  if (u.lockedUntil && Date.parse(u.lockedUntil) > now) {
    writeAudit(db, who, 'login.failed', 'user', u.id, { reason: 'account locked' })
    return { ok: false, locked: true, message: `This account is locked after ${MAX_FAILED} failed sign-ins. Try again after ${new Date(u.lockedUntil).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })} (Malaysia time) or ask the administrator.` }
  }
  const ok = await argonVerify(u.passwordHash, password)
  if (!ok || u.status !== 'active') {
    const failed = (u.lockedUntil && Date.parse(u.lockedUntil) <= now ? 0 : u.failedLogins) + 1
    const lock = failed >= MAX_FAILED ? new Date(now + LOCK_MINUTES * 60_000).toISOString() : null
    db.update(users).set({ failedLogins: failed, lockedUntil: lock }).where(eq(users.id, u.id)).run()
    writeAudit(db, who, 'login.failed', 'user', u.id, { reason: u.status !== 'active' ? 'account disabled' : `wrong password (${failed})` })
    if (lock) writeAudit(db, who, 'login.locked', 'user', u.id, { new: { lockedUntil: lock }, reason: `${MAX_FAILED} failed sign-ins` })
    return { ok: false, message: u.status !== 'active' ? 'This account is disabled. Ask the administrator.' : GENERIC, locked: !!lock }
  }
  db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date().toISOString() }).where(eq(users.id, u.id)).run()
  writeAudit(db, who, 'login', 'user', u.id)
  return { ok: true, user: u }
}

export function setStatus(db: Db, actor: Actor, id: number, status: 'active' | 'disabled') {
  const u = db.select().from(users).where(eq(users.id, id)).get()
  if (!u) throw new AppError(404, 'Account not found.')
  if (u.id === actor.userId && status === 'disabled') throw new AppError(400, 'You cannot disable your own account.')
  if (status === 'disabled' && u.role === 'admin') {
    const admins = db.select({ n: sql<number>`count(*)` }).from(users).where(sql`role = 'admin' AND status = 'active'`).get()!.n
    if (admins <= 1) throw new AppError(400, 'At least one active administrator is needed.')
  }
  db.update(users).set({ status, disabledAt: status === 'disabled' ? new Date().toISOString() : null, failedLogins: 0, lockedUntil: null }).where(eq(users.id, id)).run()
  writeAudit(db, actor, status === 'disabled' ? 'user.disabled' : 'user.enabled', 'user', id, { old: { status: u.status }, new: { status } })
}

export async function resetPassword(db: Db, actor: Actor, id: number) {
  const u = db.select().from(users).where(eq(users.id, id)).get()
  if (!u) throw new AppError(404, 'Account not found.')
  const temp = temporaryPassword()
  db.update(users).set({ passwordHash: await argonHash(temp), mustChangePassword: true, failedLogins: 0, lockedUntil: null }).where(eq(users.id, id)).run()
  writeAudit(db, actor, 'password.reset', 'user', id, { reason: 'reset by administrator' })
  return temp
}

export async function changePassword(db: Db, actor: Actor, current: string, next: string) {
  const u = db.select().from(users).where(eq(users.id, actor.userId!)).get()
  if (!u || !(await argonVerify(u.passwordHash, current))) throw new AppError(400, 'Your current password is not correct.')
  if (current === next) throw new AppError(400, 'Choose a new password that is different from the current one.')
  db.update(users).set({ passwordHash: await argonHash(next), mustChangePassword: false }).where(eq(users.id, u.id)).run()
  writeAudit(db, actor, 'password.changed', 'user', u.id)
}

export function linkVendor(db: Db, actor: Actor, id: number, vendorId: string) {
  const u = db.select().from(users).where(eq(users.id, id)).get()
  if (!u || u.role !== 'supplier') throw new AppError(400, 'Only a supplier account can be linked to a vendor.')
  if (!db.select().from(vendors).where(eq(vendors.vendorId, vendorId)).get()) throw new AppError(400, 'Unknown SAP vendor.')
  db.update(users).set({ vendorId }).where(eq(users.id, id)).run()
  writeAudit(db, actor, 'user.vendor_linked', 'user', id, { old: { vendorId: u.vendorId }, new: { vendorId } })
}
