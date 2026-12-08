import { managerQueue } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'
import { useSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  requireRole(event, ['item_manager'])
  return { queue: managerQueue(await useDb()), largeChangePct: useSettings().largeChangePct }
})
