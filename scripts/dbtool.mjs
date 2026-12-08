// Plain-JS helpers for backup / restore (no build step, no dev dependencies), so they run the same
// from source, in the Docker image (node scripts/backup.mjs) and next to the installed app.
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

export function loadBetterSqlite() {
  for (const base of [join(here, '..', 'node_modules'), join(here, '..', '.output', 'server', 'node_modules'), join(here, '..', 'server', 'node_modules')]) {
    const p = join(base, 'better-sqlite3')
    if (existsSync(p)) return require(p)
  }
  return require('better-sqlite3')
}

/** Same order as server/utils/settings.ts: environment, .env (developers), settings.json. */
export function dbPath() {
  const env = { ...process.env }
  try {
    for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*(#.*)?$/.exec(line)
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  catch { /* no .env */ }
  const appDir = env.NUXT_APP_DATA_DIR || (process.platform === 'win32' && env.APPDATA ? join(env.APPDATA, 'PriceChangeExplainerExt') : join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'PriceChangeExplainerExt'))
  let file = {}
  try { file = JSON.parse(readFileSync(join(appDir, 'settings.json'), 'utf8')) }
  catch { /* none */ }
  return resolve(env.NUXT_DB_PATH || file.NUXT_DB_PATH || join(appDir, 'pce.sqlite'))
}

export function audit(db, action, newValue) {
  db.prepare('INSERT INTO audit_log (at, user_id, user_email, action, entity, entity_id, old_value, new_value, reason, request_id, ip) VALUES (?, NULL, ?, ?, ?, NULL, NULL, ?, NULL, NULL, NULL)')
    .run(new Date().toISOString(), `cli:${action.split('.')[0]}`, action, 'database', JSON.stringify(newValue))
}

/** The server writes <db>.pid while it runs. Returns a message if the app looks alive. */
export function appRunning(path) {
  const f = `${path}.pid`
  if (!existsSync(f)) return null
  try {
    const { pid, host } = JSON.parse(readFileSync(f, 'utf8'))
    if (host !== hostname()) return `the app may be running on host ${host} (pid ${pid})`
    process.kill(pid, 0)
    return `the app is running (pid ${pid})`
  }
  catch (e) { return e.code === 'EPERM' ? 'the app is running' : null }
}
