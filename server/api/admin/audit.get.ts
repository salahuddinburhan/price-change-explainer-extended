// Read-only view of the audit log (no route can change it; the database refuses it too).
import { z } from 'zod'
import { and, desc, like, lt } from 'drizzle-orm'
import { auditLog } from '../../db/schema'
import { useDb } from '../../utils/db'
import { query, requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['admin'])
  const q = query(event, z.object({ action: z.string().max(40).optional(), before: z.coerce.number().int().positive().optional() }))
  const where = and(q.action ? like(auditLog.action, `${q.action}%`) : undefined, q.before ? lt(auditLog.id, q.before) : undefined)
  const rows = (await useDb()).select().from(auditLog).where(where).orderBy(desc(auditLog.id)).limit(100).all()
  return { rows, next: rows.length === 100 ? rows[rows.length - 1]!.id : null }
})
