// npm run import - runs the legacy import job (same code as the admin button).
import { runImport } from '../server/jobs/import'
import { aliasCsv, openDb } from './_cli'

const { s, sqlite, db } = openDb()
const r = await runImport(db, { exportDir: s.exportDir, companyDir: s.companyDir, aliasCsv: aliasCsv(), actor: { userId: null, email: 'cli:npm run import' } })
console.log(JSON.stringify(r, null, 2))
sqlite.close()
process.exit(r.status === 'ok' ? 0 : 1)
