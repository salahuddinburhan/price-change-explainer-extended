// Every /api route: who is signed in (the account is re-read from the database on each request, so a
// disabled account stops working at once) and whether their role may use the route (permissions.ts).
import { eq } from 'drizzle-orm'
import { users } from '../db/schema'
import { useDb } from '../utils/db'
import { routeVerdict } from '../utils/permissions'
import type { SessionUser } from '../utils/http'

const PASSWORD_CHANGE_ALLOWED = ['/api/auth/me', '/api/auth/password', '/api/auth/logout', '/api/_auth/session']

export default defineEventHandler(async (event) => {
  if (!event.path.startsWith('/api/')) return
  const path = event.path.split('?')[0]!.replace(/\/+$/, '') || '/'
  if (path === '/api/health') return // public, no session (and no cookie)

  const session = await getUserSession(event)
  const sid = (session.user as { id?: number } | undefined)?.id
  let user: SessionUser | undefined
  if (sid) {
    const db = await useDb()
    const u = db.select().from(users).where(eq(users.id, sid)).get()
    if (u && u.status === 'active') user = { id: u.id, name: u.name, email: u.email, role: u.role, vendorId: u.vendorId, mustChangePassword: u.mustChangePassword }
    else await clearUserSession(event)
  }
  event.context.user = user
  const verdict = routeVerdict(event.method, path, user?.role ?? null)
  if (verdict === 401) throw createError({ statusCode: 401, statusMessage: 'Please sign in.' })
  if (verdict === 403) throw createError({ statusCode: 403, statusMessage: 'You do not have access to this page.' })
  if (verdict === 404) throw createError({ statusCode: 404, statusMessage: 'Not found.' })
  if (user?.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.includes(path))
    throw createError({ statusCode: 403, statusMessage: 'Please choose a new password first.', data: { mustChangePassword: true } })
})
