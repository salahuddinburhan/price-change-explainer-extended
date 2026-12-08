import { useDb } from '../../utils/db'
import { actorOf, requireRole } from '../../utils/http'
import { writeAudit } from '../../utils/audit'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, 'signed-in')
  writeAudit(await useDb(), actorOf(event, u), 'logout', 'user', u.id)
  await clearUserSession(event)
  return { ok: true }
})
