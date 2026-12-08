import { z } from 'zod'
import { setStatus } from '../../../../utils/accounts'
import { useDb } from '../../../../utils/db'
import { actorOf, body, fail, idParam, requireRole } from '../../../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['admin'])
  const b = await body(event, z.object({ status: z.enum(['active', 'disabled']) }))
  try { setStatus(await useDb(), actorOf(event, u), idParam(event), b.status) }
  catch (e) { fail(e) }
  return { ok: true }
})
