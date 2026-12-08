// Download one SAP_PRICE_UPDATE file again (stored in the database when it was made).
import { eq } from 'drizzle-orm'
import { sapExports } from '../../../db/schema'
import { useDb } from '../../../utils/db'
import { idParam, requireRole } from '../../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['item_manager'])
  const ex = (await useDb()).select().from(sapExports).where(eq(sapExports.id, idParam(event))).get()
  if (!ex) throw createError({ statusCode: 404, statusMessage: 'Export not found.' })
  setResponseHeaders(event, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${ex.fileName}"` })
  return ex.content
})
