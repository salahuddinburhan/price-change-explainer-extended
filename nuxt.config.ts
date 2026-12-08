// Nuxt 4 configuration. Every private setting lives under runtimeConfig (server only) and is
// overridden at run time by NUXT_* environment variables (see .env.example and server/utils/config.ts).
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  modules: ['@nuxt/ui', 'nuxt-auth-utils', 'nuxt-security', '@nuxt/eslint'],
  css: ['~/assets/css/main.css'],
  ssr: true,

  runtimeConfig: {
    // AI (server only)
    llmApiKey: '',
    llmModel: 'gpt-6-luna',
    llmBaseUrl: '',
    llmProvider: 'openai',
    llmTimeoutMs: 25000,
    llmRetries: 2,
    llmPriceInUsd: '0.10',
    llmPriceOutUsd: '0.50',
    aiDailyCostCapMyr: '20',
    aiUserHourlyLimit: 10,
    // data
    dbPath: '',
    exportDir: '',
    companyDir: '',
    sapExportDir: '',
    appDataDir: '',
    // workflow / security
    largeChangePct: 30,
    apiRateLimitPerMin: 600,
    loginRateLimitPer15min: 20,
    demoMode: false,
    logLevel: 'info',
    // first administrator (placeholders only)
    adminEmail: '',
    adminName: '',
    adminPassword: '',
    // nuxt-auth-utils sealed cookie (secret = NUXT_APP_SECRET)
    session: {
      name: 'pce-session',
      maxAge: 60 * 60 * 8,
      cookie: { sameSite: 'lax', httpOnly: true, secure: false },
    },
    public: {},
  },

  nitro: {
    serverAssets: [
      { baseName: 'prompts', dir: './prompts' },
      { baseName: 'migrations', dir: './db/migrations' },
      { baseName: 'data', dir: './data' },
    ],
    externals: { external: ['better-sqlite3'] },
  },

  security: {
    headers: {
      contentSecurityPolicy: {
        'default-src': ["'self'"],
        'script-src': ["'self'", "'strict-dynamic'", "'nonce-{{nonce}}'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'frame-ancestors': ["'none'"],
        'form-action': ["'self'"],
        'base-uri': ["'none'"],
        'object-src': ["'none'"],
        'upgrade-insecure-requests': false,
      },
      xContentTypeOptions: 'nosniff',
      xFrameOptions: 'DENY',
      referrerPolicy: 'no-referrer',
      crossOriginEmbedderPolicy: false,
      strictTransportSecurity: false, // set by the HTTPS reverse proxy (docs/runbook.md)
    },
    // the API limit is enforced in server/middleware/02.ratelimit.ts (configurable at run time)
    rateLimiter: false,
    requestSizeLimiter: { maxRequestSizeInBytes: 64 * 1024, maxUploadFileRequestInBytes: 64 * 1024, throwError: true },
    xssValidator: false, // output is encoded by Vue; input is validated with zod
    corsHandler: false,
    hidePoweredBy: true,
  },

  fonts: { providers: { google: false, googleicons: false, bunny: false, fontshare: false, fontsource: false } },
  icon: { serverBundle: 'local', clientBundle: { scan: true } },
  colorMode: { preference: 'light' },

  typescript: { strict: true },
  eslint: { config: { stylistic: false } },
})
