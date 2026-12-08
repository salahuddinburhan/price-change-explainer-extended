// npm run backup  (Docker: docker compose exec app node scripts/backup.mjs)
// A consistent copy taken while the app runs (SQLite VACUUM INTO) -> backups/pce-<UTC timestamp>.sqlite
import { mkdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { audit, dbPath, loadBetterSqlite } from './dbtool.mjs'

const Database = loadBetterSqlite()
const src = dbPath()
const dir = resolve(process.env.PCE_BACKUP_DIR || 'backups')
mkdirSync(dir, { recursive: true })
const file = join(dir, `pce-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`)
const db = new Database(src, { fileMustExist: true, timeout: 5000 })
db.prepare('VACUUM INTO ?').run(file)
audit(db, 'backup.created', { file, bytes: statSync(file).size })
db.close()
console.log(`Backup written: ${file} (${statSync(file).size} bytes)`)
