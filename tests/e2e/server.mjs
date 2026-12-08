// Starts the built app for the e2e tests: fresh database, sample data, demo accounts, stand-in AI (no network, no key).
import { mkdirSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'

const root = new URL('../..', import.meta.url).pathname
const dir = join(tmpdir(), 'pce-e2e')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const env = {
  ...process.env,
  PORT: process.env.E2E_PORT || '3210',
  NUXT_APP_SECRET: randomBytes(32).toString('hex'),
  NUXT_DB_PATH: join(dir, 'pce.sqlite'),
  NUXT_APP_DATA_DIR: join(dir, 'appdata'),
  NUXT_SAP_EXPORT_DIR: join(dir, 'export'),
  NUXT_EXPORT_DIR: join(root, 'sample_data/exports'),
  NUXT_COMPANY_DIR: join(root, 'sample_data/company_files'),
  NUXT_LLM_PROVIDER: 'fake',
  NUXT_DEMO_MODE: 'true',
  NUXT_LOG_LEVEL: 'warn',
}
const child = spawn(process.execPath, [join(root, '.output/server/index.mjs')], { env, stdio: 'inherit' })
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
child.on('exit', code => process.exit(code ?? 0))
