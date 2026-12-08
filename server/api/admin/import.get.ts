// Import runs, the flags of the latest run, and the re-costing check (must reproduce SAP).
import { desc, eq } from 'drizzle-orm'
import { importFlags, importRuns } from '../../db/schema'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'
import { checkReproducesSap } from '../../utils/costing'
import { checkFolders } from '../../jobs/import'
import { useSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  requireRole(event, ['admin'])
  const db = await useDb()
  const runs = db.select().from(importRuns).orderBy(desc(importRuns.id)).limit(20).all()
  const latest = runs[0]
  const flags = latest ? db.select().from(importFlags).where(eq(importFlags.runId, latest.id)).all() : []
  let reproduction: ReturnType<typeof checkReproducesSap> = []
  try { reproduction = checkReproducesSap(db) }
  catch { /* nothing imported yet */ }
  const s = useSettings()
  return { runs: runs.map(r => ({ ...r, files: JSON.parse(r.files).length, counts: JSON.parse(r.counts) })), flags, reproduction, folderProblems: checkFolders(s.exportDir, s.companyDir) }
})
