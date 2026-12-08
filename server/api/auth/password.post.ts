import { changePasswordSchema } from '../../../shared/utils/schemas'
import { changePassword } from '../../utils/accounts'
import { useDb } from '../../utils/db'
import { actorOf, body, fail, requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, 'signed-in')
  const b = await body(event, changePasswordSchema)
  try { await changePassword(await useDb(), actorOf(event, u), b.currentPassword, b.newPassword) }
  catch (e) { fail(e) }
  const session = await getUserSession(event)
  await replaceUserSession(event, { ...session, user: { ...(session.user as object), mustChangePassword: false } })
  return { ok: true }
})
