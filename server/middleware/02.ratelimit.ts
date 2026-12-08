// API rate limit per IP (PR-11). Sign-in has its own, stricter limit in the login route.
import { hit } from '../utils/ratelimit'
import { useSettings } from '../utils/settings'
import { clientIp } from '../utils/http'

export default defineEventHandler((event) => {
  if (!event.path.startsWith('/api/') || event.path.startsWith('/api/health')) return
  const r = hit(`api:${clientIp(event)}`, useSettings().apiRateLimitPerMin, 60_000)
  if (!r.ok) {
    setResponseHeader(event, 'Retry-After', r.retryAfter)
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please wait a moment and try again.' })
  }
})
