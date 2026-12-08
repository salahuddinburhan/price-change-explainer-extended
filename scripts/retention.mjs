// npm run retention            (lists what would be removed; changes nothing)
// npm run retention -- --yes   (removes it)
// Docker: docker compose exec app node scripts/retention.mjs [--yes]
//
// Retention rules (PR-17, README "Personal data (PDPA)"):
//  - an account disabled for more than 2 years loses its personal data: name and email are replaced,
//    the password hash is cleared. The row stays so submissions and decisions keep their history.
//  - simulated emails (outbox) older than 2 years are deleted.
//  - the audit log is kept for 7 years. The app cannot delete it (database trigger); rows older than
//    7 years are removed by the operator from an archived copy (docs/runbook.md, "Retention").
import { audit, dbPath, loadBetterSqlite } from './dbtool.mjs'

const Database = loadBetterSqlite()
const yes = process.argv.includes('--yes')
const cutoff = new Date()
cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 2)
const before = cutoff.toISOString()

const db = new Database(dbPath(), { fileMustExist: true, timeout: 5000 })
const accounts = db.prepare("SELECT id, role FROM users WHERE status = 'disabled' AND disabled_at IS NOT NULL AND disabled_at < ? AND email NOT LIKE 'removed-%@invalid'").all(before)
const mails = db.prepare('SELECT count(*) n FROM outbox WHERE at < ?').get(before).n

console.log(`Accounts disabled before ${before.slice(0, 10)} with personal data: ${accounts.length}`)
console.log(`Simulated emails older than that: ${mails}`)
if (!yes) {
  console.log('Nothing changed. Run again with --yes to remove them.')
  db.close()
  process.exit(0)
}

db.transaction(() => {
  const upd = db.prepare("UPDATE users SET name = 'Removed user', email = ?, password_hash = '!' WHERE id = ?")
  for (const a of accounts) upd.run(`removed-${a.id}@invalid`, a.id)
  db.prepare('DELETE FROM outbox WHERE at < ?').run(before)
  audit(db, 'retention.applied', { accountsRemoved: accounts.map(a => a.id), emailsDeleted: mails, before })
})()
db.close()
console.log(`Done: ${accounts.length} account(s) cleared, ${mails} email(s) deleted. Recorded in the audit log.`)
