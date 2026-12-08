import { createSapExport } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { actorOf, fail, requireRole } from '../../utils/http'
import { useSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['item_manager'])
  try { return createSapExport(await useDb(), actorOf(event, u), useSettings().sapExportDir) }
  catch (e) { fail(e) }
})
