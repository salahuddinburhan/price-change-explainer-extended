import { z } from 'zod'
import { linkVendor } from '../../../../utils/accounts'
import { useDb } from '../../../../utils/db'
import { actorOf, body, fail, idParam, requireRole } from '../../../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['admin'])
  const b = await body(event, z.object({ vendorId: z.string().regex(/^\d{1,10}$/) }))
  try { linkVendor(await useDb(), actorOf(event, u), idParam(event), b.vendorId) }
  catch (e) { fail(e) }
  return { ok: true }
})
