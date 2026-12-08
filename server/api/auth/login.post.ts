import { loginSchema } from '../../../shared/utils/schemas'
import { login } from '../../utils/accounts'
import { useDb } from '../../utils/db'
import { body, clientIp } from '../../utils/http'
import { hit } from '../../utils/ratelimit'
import { useSettings } from '../../utils/settings'
import { writeAudit } from '../../utils/audit'

export default defineEventHandler(async (event) => {
  const s = useSettings()
  const ip = clientIp(event)
  const db = await useDb()
  const limit = hit(`login:${ip}`, s.loginRateLimitPer15min, 15 * 60_000)
  if (!limit.ok) {
    writeAudit(db, { userId: null, email: null, requestId: event.context.requestId, ip }, 'login.failed', 'user', null, { reason: 'rate limited (too many sign-ins from this address)' })
    setResponseHeader(event, 'Retry-After', limit.retryAfter)
    throw createError({ statusCode: 429, statusMessage: 'Too many sign-in attempts from this network. Please wait 15 minutes.' })
  }
  const { email, password } = await body(event, loginSchema)
  const r = await login(db, { requestId: event.context.requestId, ip }, email, password)
  if (!r.ok) throw createError({ statusCode: r.locked ? 423 : 401, statusMessage: r.message })
  const u = r.user
  await replaceUserSession(event, { user: { id: u.id, name: u.name, role: u.role, vendorId: u.vendorId, mustChangePassword: u.mustChangePassword }, loggedInAt: Date.now() }, { cookie: { secure: s.cookieSecure, sameSite: 'lax', httpOnly: true } })
  return { user: { id: u.id, name: u.name, role: u.role, vendorId: u.vendorId, mustChangePassword: u.mustChangePassword } }
})
