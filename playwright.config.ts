import { defineConfig, devices } from '@playwright/test'

const PORT = process.env.E2E_PORT || '3210'
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', locale: 'en-MY', timezoneId: 'Asia/Kuala_Lumpur' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: { command: 'node tests/e2e/server.mjs', url: `http://localhost:${PORT}/api/health`, reuseExistingServer: false, timeout: 60_000 },
})
