import { decisionSchema } from '../../../shared/utils/schemas'
import { decide } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { actorOf, body, fail, requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['item_manager'])
  const b = await body(event, decisionSchema)
  try { return decide(await useDb(), actorOf(event, u), b) }
  catch (e) { fail(e) }
})
