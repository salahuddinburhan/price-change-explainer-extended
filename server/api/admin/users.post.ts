// Create an account. The person gets a one-time temporary password (shown once to the admin,
// never stored in plain text or logged) and must choose their own at first sign-in.
import { createUserSchema } from '../../../shared/utils/schemas'
import { createUser } from '../../utils/accounts'
import { useDb } from '../../utils/db'
import { actorOf, body, fail, requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['admin'])
  const b = await body(event, createUserSchema)
  try {
    const r = await createUser(await useDb(), actorOf(event, u), b)
    setResponseStatus(event, 201)
    return r
  }
  catch (e) { fail(e) }
})
