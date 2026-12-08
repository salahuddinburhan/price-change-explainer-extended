// The signed-in user's simulated emails (outbox), newest first.
import { desc, eq } from 'drizzle-orm'
import { outbox } from '../db/schema'
import { useDb } from '../utils/db'
import { requireRole } from '../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, 'signed-in')
  return (await useDb()).select({ id: outbox.id, at: outbox.at, subject: outbox.subject, body: outbox.body, submissionId: outbox.submissionId })
    .from(outbox).where(eq(outbox.toUserId, u.id)).orderBy(desc(outbox.id)).limit(50).all()
})
