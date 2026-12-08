// The main journey (fake AI, demo accounts, sample data):
// supplier submits a price with a reason -> item manager approves -> procurement sees the re-costed product and the reason quoted.
import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const PASSWORD = 'Demo-Password-2026' // demo mode only (README "Demo accounts")
const REASON = `Stainless steel coil up 12% at our mill (e2e ${Date.now()})`
const inDays = (n: number) => new Date(Date.now() + 8 * 3600e3 + n * 86400e3).toISOString().slice(0, 10)

async function go(page: Page, url: string) {
  await page.goto(url)
  await page.locator('html[data-ready="true"]').waitFor()
}
async function signIn(page: Page, email: string) {
  await go(page, '/login')
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}
async function signOut(page: Page) {
  await page.context().clearCookies()
}
async function pick(page: Page, label: string, option: RegExp) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option }).click()
}
async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(r.violations.map(v => `${v.id}: ${v.nodes.map(n => `${n.target.join(" ")} ${n.failureSummary?.split("\n").pop()}`).join(" | ")}`)).toEqual([])
}

test('supplier -> item manager -> procurement', async ({ page }) => {
  // 1. Supplier (Dongguan, vendor 100011) submits a new price for 100018.
  await signIn(page, 'dongguan@demo.test')
  await go(page, '/supplier/submit')
  await expect(page.getByRole('heading', { name: 'Submit a new price' })).toBeVisible()
  await axe(page)
  await pick(page, 'Item', /^100018 /)
  await page.getByLabel('New price').fill('2.95')
  await page.getByLabel('Effective date').fill(inDays(10))
  await page.getByLabel('Reason for the change').fill(REASON)
  await page.getByRole('button', { name: 'Submit price' }).click()
  await expect(page.getByText(/submitted|sent to the item manager/i).first()).toBeVisible()
  await go(page, '/supplier/history')
  await expect(page.getByRole('row').filter({ hasText: '100018' }).first()).toContainText(/pending/i)
  await signOut(page)

  // 2. Item manager approves it.
  await signIn(page, 'item.manager@demo.test')
  await go(page, '/manager/queue')
  await expect(page.getByRole('heading', { name: 'Approval queue' })).toBeVisible()
  await axe(page)
  const card = page.locator('article').filter({ hasText: REASON }).last()
  await expect(card).toContainText('19.92')
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText(REASON)).toHaveCount(0)
  await signOut(page)

  // 3. Procurement re-costs product 200012 after the effective date and asks for the explanation.
  await signIn(page, 'procurement@demo.test')
  await go(page, '/procurement')
  await pick(page, 'Product', /^200012 /)
  await page.getByLabel('Re-cost on (Malaysia time)').fill(inDays(11))
  await page.getByRole('button', { name: 'Show' }).click()
  await expect(page.getByRole('heading', { name: /Items: what changed/ })).toBeVisible()
  await axe(page)
  await page.getByRole('button', { name: 'Explain with AI' }).click()
  const explanation = page.locator('section[aria-labelledby="ai"]')
  await expect(explanation).toContainText(REASON, { timeout: 30_000 })
  await expect(page.locator('section[aria-labelledby="sources"]')).toContainText(REASON)
})

test('roles are enforced on the API, not just hidden in the menu', async ({ page, request }) => {
  expect((await request.get('/api/admin/users')).status()).toBe(401)
  expect((await request.get('/api/health')).status()).toBe(200)
  await signIn(page, 'dongguan@demo.test')
  for (const url of ['/api/admin/users', '/api/manager/queue', '/api/procurement/products']) {
    expect((await page.request.get(url)).status(), url).toBe(403)
  }
  expect((await page.request.get('/api/supplier/items')).status()).toBe(200)
})

test('the sign-in page is accessible and shows a plain error', async ({ page }) => {
  await go(page, '/login')
  await axe(page)
  await page.getByLabel('Work email').fill('nobody@demo.test')
  await page.getByLabel('Password').fill('wrong password here')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert').first()).toBeVisible()
})
