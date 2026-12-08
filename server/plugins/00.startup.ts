// Start-up: check the settings (fail with a plain message), open the database and run migrations,
// create the first administrator if configured, demo accounts only in sample (demo) mode.
// Shutdown: Nitro stops accepting connections on SIGTERM/SIGINT, waits for open requests, then
// calls the 'close' hook, where the database is checkpointed and closed.
import { useSettings, settingsProblems } from '../utils/settings'
import { useDb, closeDb, readAsset } from '../utils/db'
import { logger } from '../utils/logger'
import { ensureFirstAdmin, ensureDemoAccounts, ensureImported } from '../utils/bootstrap'

export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) return
  const s = useSettings()
  const problems = settingsProblems(s)
  if (problems.length) {
    logger.fatal({ problems }, 'cannot start: settings are missing (see .env.example / docs/runbook.md)')
    process.exit(1)
  }
  // The session cookie is sealed with runtimeConfig.appSecret, which Nuxt reads from the environment
  // only (the Windows launcher passes it from settings.json). Stop here instead of failing at sign-in.
  if (!(useRuntimeConfig() as { appSecret?: string }).appSecret) {
    logger.fatal('cannot start: NUXT_APP_SECRET must be set in the environment (Docker: .env; Windows: started by the launcher)')
    process.exit(1)
  }
  useDb().then(async (db) => {
    await ensureImported(db, s, await readAsset('data', 'supplier_aliases.csv'))
    if (s.demoMode) await ensureDemoAccounts(db)
    await ensureFirstAdmin(db, s)
    logger.info({ llm: s.llmProvider, model: s.llmModel, cookieSecure: s.cookieSecure }, 'ready')
  }).catch((e) => {
    logger.fatal({ err: (e as Error).message }, 'cannot open the database')
    process.exit(1)
  })
  nitroApp.hooks.hook('close', () => {
    logger.info('shutting down')
    closeDb()
  })
})
