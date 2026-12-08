import { resetPassword } from '../../../../utils/accounts'
import { useDb } from '../../../../utils/db'
import { actorOf, fail, idParam, requireRole } from '../../../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['admin'])
  try { return { temporaryPassword: await resetPassword(await useDb(), actorOf(event, u), idParam(event)) } }
  catch (e) { fail(e) }
})
