// Request ID + one structured log line per request (method, path without query, status, ms).
import { randomUUID } from 'node:crypto'
import { logger } from '../utils/logger'

export default defineEventHandler((event) => {
  const incoming = getHeader(event, 'x-request-id')
  const id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID()
  event.context.requestId = id
  setResponseHeader(event, 'X-Request-Id', id)
  const t0 = performance.now()
  const path = event.path.split('?')[0]
  event.node.res.once('finish', () => {
    if (path === '/api/health' && event.node.res.statusCode === 200) return
    if (path?.startsWith('/_nuxt/') || path?.startsWith('/_fonts/')) return
    logger.info({ reqId: id, method: event.method, path, status: event.node.res.statusCode, ms: Math.round(performance.now() - t0), user: (event.context.user as { id?: number } | undefined)?.id }, 'request')
  })
})
