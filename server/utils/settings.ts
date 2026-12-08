// One settings loader for everyone: environment variables first (developers, Docker), then
// %APPDATA%\PriceChangeExplainerExt\settings.json (installed app). Same names as .env.example.
// Missing required settings stop the server at start-up with a plain message.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

export const APP_DIR_NAME = 'PriceChangeExplainerExt'

export interface Settings {
  appSecret: string, dbPath: string, exportDir: string, companyDir: string, sapExportDir: string, appDataDir: string
  llmApiKey: string, llmModel: string, llmBaseUrl: string, llmProvider: 'openai' | 'fake' | 'none'
  llmTimeoutMs: number, llmRetries: number, llmPriceInUsd: string, llmPriceOutUsd: string
  aiDailyCostCapMyr: string, aiUserHourlyLimit: number, largeChangePct: number
  apiRateLimitPerMin: number, loginRateLimitPer15min: number, cookieSecure: boolean, logLevel: string, demoMode: boolean
  adminEmail: string, adminName: string, adminPassword: string
}

export function defaultAppDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NUXT_APP_DATA_DIR) return env.NUXT_APP_DATA_DIR
  if (process.platform === 'win32' && env.APPDATA) return join(env.APPDATA, APP_DIR_NAME)
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), APP_DIR_NAME)
}

export function readSettingsFile(dir: string): Record<string, string> {
  const f = join(dir, 'settings.json')
  if (!existsSync(f)) return {}
  try {
    const j = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>
    return Object.fromEntries(Object.entries(j).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]))
  }
  catch { throw new Error(`settings file ${f} is not valid JSON`) }
}

export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const appDataDir = defaultAppDataDir(env)
  const file = readSettingsFile(appDataDir)
  const get = (name: string, def = ''): string => {
    const v = env[name] ?? file[name]
    return v === undefined || v === '' ? def : String(v).trim()
  }
  const num = (name: string, def: number) => {
    const n = Number(get(name, String(def)))
    return Number.isFinite(n) ? n : def
  }
  const path = (name: string, def = '') => {
    const v = get(name, def)
    return v && !isAbsolute(v) ? resolve(v) : v
  }
  const provider = get('NUXT_LLM_PROVIDER', 'openai')
  return {
    appSecret: get('NUXT_APP_SECRET'),
    dbPath: path('NUXT_DB_PATH', join(appDataDir, 'pce.sqlite')),
    exportDir: path('NUXT_EXPORT_DIR'),
    companyDir: path('NUXT_COMPANY_DIR'),
    sapExportDir: path('NUXT_SAP_EXPORT_DIR', join(appDataDir, 'export')),
    appDataDir,
    llmApiKey: get('NUXT_LLM_API_KEY'),
    llmModel: get('NUXT_LLM_MODEL', 'gpt-6-luna'),
    llmBaseUrl: get('NUXT_LLM_BASE_URL'),
    llmProvider: (['openai', 'fake', 'none'].includes(provider) ? provider : 'openai') as Settings['llmProvider'],
    llmTimeoutMs: num('NUXT_LLM_TIMEOUT_MS', 25000),
    llmRetries: num('NUXT_LLM_RETRIES', 2),
    llmPriceInUsd: get('NUXT_LLM_PRICE_IN_USD', '0.10'),
    llmPriceOutUsd: get('NUXT_LLM_PRICE_OUT_USD', '0.50'),
    aiDailyCostCapMyr: get('NUXT_AI_DAILY_COST_CAP_MYR', '20'),
    aiUserHourlyLimit: num('NUXT_AI_USER_HOURLY_LIMIT', 10),
    largeChangePct: num('NUXT_LARGE_CHANGE_PCT', 30),
    apiRateLimitPerMin: num('NUXT_API_RATE_LIMIT_PER_MIN', 600),
    loginRateLimitPer15min: num('NUXT_LOGIN_RATE_LIMIT_PER_15MIN', 20),
    cookieSecure: get('NUXT_SESSION_COOKIE_SECURE', get('NUXT_COOKIE_SECURE', 'false')) === 'true',
    logLevel: get('NUXT_LOG_LEVEL', 'info'),
    demoMode: get('NUXT_DEMO_MODE', 'false') === 'true',
    adminEmail: get('NUXT_ADMIN_EMAIL').toLowerCase(),
    adminName: get('NUXT_ADMIN_NAME', 'Administrator'),
    adminPassword: get('NUXT_ADMIN_PASSWORD'),
  }
}

/** Problems that stop the start-up (plain words, never the values). */
export function settingsProblems(s: Settings): string[] {
  const p: string[] = []
  if (s.appSecret.length < 32) p.push('NUXT_APP_SECRET (session secret) is missing or shorter than 32 characters')
  if (!s.dbPath) p.push('NUXT_DB_PATH is missing')
  if (!s.exportDir) p.push('NUXT_EXPORT_DIR (folder with the SAP export files) is missing')
  if (!s.companyDir) p.push('NUXT_COMPANY_DIR (folder with the company Excel files) is missing')
  if (s.llmProvider === 'openai' && !s.llmApiKey) p.push('NUXT_LLM_API_KEY is missing (set NUXT_LLM_PROVIDER=none to run without AI)')
  if (s.llmProvider === 'openai' && !['gpt-6-luna', 'gpt-5.6-luna'].includes(s.llmModel)) p.push(`NUXT_LLM_MODEL must be gpt-6-luna or gpt-5.6-luna`)
  if (s.adminPassword && s.adminPassword.length < 12) p.push('NUXT_ADMIN_PASSWORD must have at least 12 characters')
  return p
}

let cached: Settings | null = null
export function useSettings(): Settings {
  if (!cached) cached = loadSettings()
  return cached
}
export function resetSettingsCache() { cached = null }
