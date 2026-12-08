// Public health check: app status, database check and migration (schema) version. No data.
import { dbStatus, useDb } from '../utils/db'

export default defineEventHandler(async (event) => {
  let db = dbStatus()
  if (!db.ok) {
    try { await useDb(); db = dbStatus() }
    catch { /* reported below */ }
  }
  const ok = db.ok
  setResponseStatus(event, ok ? 200 : 503)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { status: ok ? 'ok' : 'error', database: db.ok ? 'ok' : 'unavailable', schema: db.schema, uptimeSeconds: Math.round(process.uptime()), time: new Date().toISOString() }
})
