// Small helpers for routes: the signed-in user, the audit actor, error mapping and validation.
import type { H3Event } from 'h3'
import type { ZodType } from 'zod'
import type { Role } from '../../shared/utils/schemas'
import type { Actor } from './audit'
import { AppError } from './errors'

export interface SessionUser { id: number, name: string, email: string, role: Role, vendorId: string | null, mustChangePassword: boolean }

export function clientIp(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: process.env.NUXT_TRUST_PROXY === 'true' }) ?? 'unknown'
}

/** The user the auth middleware loaded from the database (fresh on every request). */
export function requireRole(event: H3Event, roles: Role[] | 'signed-in'): SessionUser {
  const u = event.context.user as SessionUser | undefined
  if (!u) throw createError({ statusCode: 401, statusMessage: 'Please sign in.' })
  if (roles !== 'signed-in' && !roles.includes(u.role)) throw createError({ statusCode: 403, statusMessage: 'You do not have access to this page.' })
  return u
}

export function actorOf(event: H3Event, u?: SessionUser): Actor {
  const user = u ?? (event.context.user as SessionUser | undefined)
  return { userId: user?.id ?? null, email: user?.email ?? null, requestId: event.context.requestId ?? null, ip: clientIp(event) }
}

/** Turn AppError / plain errors into h3 errors with plain-language messages. */
export function fail(e: unknown): never {
  if (e instanceof AppError) throw createError({ statusCode: e.statusCode, statusMessage: e.message, data: e.data })
  if ((e as { statusCode?: number }).statusCode) throw e
  const msg = (e as Error).message ?? ''
  if (msg.includes('UNIQUE constraint failed: submissions')) throw createError({ statusCode: 409, statusMessage: 'This submission already exists.' })
  throw e
}

export async function body<T>(event: H3Event, schema: ZodType<T>): Promise<T> {
  return readValidatedBody(event, (b) => {
    const r = schema.safeParse(b)
    if (!r.success) {
      const first = r.error.issues[0]
      throw createError({ statusCode: 400, statusMessage: first?.message ?? 'Please check the form.', data: { field: first?.path.join('.'), issues: r.error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) } })
    }
    return r.data
  })
}

export function query<T>(event: H3Event, schema: ZodType<T>): T {
  const r = schema.safeParse(getQuery(event))
  if (!r.success) throw createError({ statusCode: 400, statusMessage: r.error.issues[0]?.message ?? 'Bad request.' })
  return r.data
}

export const idParam = (event: H3Event): number => {
  const n = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(n) || n <= 0) throw createError({ statusCode: 400, statusMessage: 'Bad id.' })
  return n
}
