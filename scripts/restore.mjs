// npm run restore -- <backup file> [--yes]
// 1. checks the backup (integrity_check), 2. refuses while the app is running (writes must be
// stopped: stop the app first), 3. keeps the current file as *.before-restore-<time>, 4. swaps the
// backup in and records the restore in the audit log. Start the app again afterwards.
import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { appRunning, audit, dbPath, loadBetterSqlite } from './dbtool.mjs'

const Database = loadBetterSqlite()
const args = process.argv.slice(2)
const src = args.find(a => !a.startsWith('--'))
if (!src || !existsSync(src)) { console.error('usage: npm run restore -- <backup file> [--yes]'); process.exit(2) }
const target = dbPath()

const check = new Database(src, { readonly: true, fileMustExist: true })
const ok = check.pragma('integrity_check', { simple: true })
const hasData = check.prepare("SELECT count(*) n FROM sqlite_master WHERE name = 'submissions'").get().n === 1
check.close()
if (ok !== 'ok' || !hasData) { console.error(`This is not a usable backup (${ok !== 'ok' ? ok : 'no submissions table'}).`); process.exit(1) }

const running = appRunning(target)
if (running && !(running.includes('may be') && args.includes('--yes'))) {
  console.error(`Stop the app first: ${running}. (Docker: docker compose stop app; if it is already stopped, add --yes.)`)
  process.exit(1)
}
if (existsSync(target)) {
  const live = new Database(target, { timeout: 2000 })
  live.pragma('wal_checkpoint(TRUNCATE)')
  live.close()
  const keep = `${target}.before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`
  renameSync(target, keep)
  console.log(`Current database kept as ${keep}`)
}
for (const ext of ['-wal', '-shm', '.pid']) rmSync(target + ext, { force: true })
copyFileSync(resolve(src), target)
const db = new Database(target)
audit(db, 'restore.done', { from: resolve(src) })
db.close()
console.log(`Restored ${src} -> ${target}. Start the app again.`)
