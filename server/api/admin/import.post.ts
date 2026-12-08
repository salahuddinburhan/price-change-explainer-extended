import { runImport } from '../../jobs/import'
import { readAsset, useDb } from '../../utils/db'
import { actorOf, requireRole } from '../../utils/http'
import { useSettings } from '../../utils/settings'

let running = false
export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['admin'])
  if (running) throw createError({ statusCode: 409, statusMessage: 'An import is already running.' })
  running = true
  try {
    const s = useSettings()
    return await runImport(await useDb(), { exportDir: s.exportDir, companyDir: s.companyDir, aliasCsv: await readAsset('data', 'supplier_aliases.csv'), actor: actorOf(event, u) })
  }
  finally { running = false }
})
