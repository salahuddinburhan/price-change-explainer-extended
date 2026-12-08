// First start: import the legacy files if nothing was imported yet, create the first administrator
// from the settings (if given), and - ONLY in demo/sample mode - the demo accounts.
import { eq, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { importRuns, users, vendors } from '../db/schema'
import { SYSTEM } from './audit'
import { createUser } from './accounts'
import { logger } from './logger'
import type { Settings } from './settings'
import { runImport } from '../jobs/import'

export const DEMO_PASSWORD = 'Demo-Password-2026' // stated in README; exists only in demo mode
export const DEMO_ACCOUNTS = [
  { email: 'dongguan@demo.test', name: 'Demo Supplier - Dongguan Hengtai', role: 'supplier' as const, vendorId: '100011' },
  { email: 'bintang@demo.test', name: 'Demo Supplier - Bintang Supplies', role: 'supplier' as const, vendorId: '100003' },
  { email: 'hamburg@demo.test', name: 'Demo Supplier - Hamburg Praezision', role: 'supplier' as const, vendorId: '100014' },
  { email: 'item.manager@demo.test', name: 'Demo Item Manager', role: 'item_manager' as const, vendorId: null },
  { email: 'procurement@demo.test', name: 'Demo Procurement', role: 'procurement' as const, vendorId: null },
  { email: 'admin@demo.test', name: 'Demo Administrator', role: 'admin' as const, vendorId: null },
]

export async function ensureImported(db: Db, s: Settings, aliasCsv: string) {
  const done = db.select({ n: sql<number>`count(*)` }).from(importRuns).where(eq(importRuns.status, 'ok')).get()!.n
  if (done) return
  const r = await runImport(db, { exportDir: s.exportDir, companyDir: s.companyDir, aliasCsv, actor: SYSTEM })
  logger.info({ status: r.status, counts: r.counts, flags: r.flags, error: r.error }, 'first import')
}

export async function ensureFirstAdmin(db: Db, s: Settings) {
  // demo accounts do not count: in sample mode the administrator chosen at setup is still created
  const demo = DEMO_ACCOUNTS.map(a => a.email)
  const admins = db.select({ email: users.email }).from(users).where(eq(users.role, 'admin')).all().filter(u => !demo.includes(u.email))
  if (admins.length) return
  if (s.adminEmail && s.adminPassword) {
    if (db.select().from(users).where(eq(users.email, s.adminEmail)).get()) return
    await createUser(db, SYSTEM, { email: s.adminEmail, name: s.adminName || 'Administrator', role: 'admin', password: s.adminPassword })
    logger.info('first administrator created (if NUXT_ADMIN_PASSWORD is in .env or settings.json, remove it now)')
  }
  else if (!s.demoMode) logger.warn('no administrator yet: set NUXT_ADMIN_EMAIL and NUXT_ADMIN_PASSWORD, or run `npm run create-admin`')
}

export async function ensureDemoAccounts(db: Db) {
  for (const a of DEMO_ACCOUNTS) {
    if (db.select().from(users).where(eq(users.email, a.email)).get()) continue
    if (a.vendorId && !db.select().from(vendors).where(eq(vendors.vendorId, a.vendorId)).get()) continue
    await createUser(db, SYSTEM, { ...a, password: DEMO_PASSWORD })
  }
  logger.warn('DEMO MODE: demo accounts exist with the published demo password. Never use demo mode in production.')
}
