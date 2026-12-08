// Marks when the item manager first opened a submission (time per submission for the time-saved table).
import { markOpened } from '../../../../utils/workflow'
import { useDb } from '../../../../utils/db'
import { idParam, requireRole } from '../../../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['item_manager'])
  markOpened(await useDb(), idParam(event))
  return { ok: true }
})
