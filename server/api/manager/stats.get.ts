import { decisionTimes } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['item_manager'])
  return decisionTimes(await useDb())
})
