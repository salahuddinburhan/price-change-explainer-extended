// Simulated email: everything the system "sent".
import { desc } from 'drizzle-orm'
import { outbox } from '../../db/schema'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['admin'])
  return (await useDb()).select().from(outbox).orderBy(desc(outbox.id)).limit(200).all()
})
