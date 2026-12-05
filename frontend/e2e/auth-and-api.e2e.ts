import { expect, test, type Page } from '@playwright/test'

const user = { id: 'u1', email: 'analyst@example.test', display_name: 'Casey Analyst', role: 'analyst' }
const overview = { transactions: 3, screened: 3, flagged: 1, open_alerts: 1, high_priority: 1, pending_jobs: 0, alert_rate: 33.3 }
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** Deterministic stand-in for the FastAPI backend: nothing here depends on a running service. */
async function stubApi(page: Page, opts: { loginStatus?: number; overviewStatus?: number } = {}) {
  await page.route('**/api/auth/login', route => route.fulfill(opts.loginStatus && opts.loginStatus !== 200 ? json({ detail: 'Incorrect email or password' }, opts.loginStatus) : json({ access_token: 'test-token', token_type: 'bearer', user })))
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 204 }))
  await page.route('**/api/overview', route => route.fulfill(opts.overviewStatus ? json({ detail: 'Backend unavailable' }, opts.overviewStatus) : json(overview)))
  await page.route('**/api/analytics/daily*', route => route.fulfill(json([])))
  for (const path of ['alerts', 'transactions', 'rules', 'rules/stats', 'accounts', 'audit', 'merchants']) await page.route(new RegExp(`/api/${path.replace('/', '\\/')}(\\?.*)?$`), route => route.fulfill(json([])))
}

test.describe('live mode against a stubbed API', () => {
  test('signs in with valid credentials and sends the bearer token afterwards', async ({ page }) => {
    await stubApi(page)
    let auth: string | undefined
    page.on('request', r => { if (r.url().endsWith('/api/overview')) auth = r.headers()['authorization'] })
    await page.goto('/')
    await page.getByLabel('Email').fill(user.email)
    await page.getByLabel('Password').fill('correct horse battery')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Operational Overview' })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Demo data' })).toHaveCount(0)
    expect(auth).toBe('Bearer test-token')
  })

  test('shows an accessible error for wrong credentials and stays on the sign-in page', async ({ page }) => {
    await stubApi(page, { loginStatus: 401 })
    await page.goto('/')
    await page.getByLabel('Password').fill('wrong')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText('Incorrect email or password')).toBeVisible()
    await expect(page.getByLabel('Password')).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('suggests demo mode when the backend is unreachable', async ({ page }) => {
    await page.route('**/api/auth/login', route => route.abort())
    await page.goto('/')
    await page.getByLabel('Password').fill('x')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText(/Cannot reach the API/)).toBeVisible()
    await expect(page.getByText(/backend looks offline/)).toBeVisible()
  })

  test('signs out and revokes the session', async ({ page }) => {
    await stubApi(page)
    let loggedOut = false
    await page.route('**/api/auth/logout', route => { loggedOut = true; return route.fulfill({ status: 204 }) })
    await page.goto('/')
    await page.getByLabel('Password').fill('x')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Operational Overview' })).toBeVisible()
    await page.getByRole('button', { name: /Account menu for/ }).click()
    await page.getByRole('menuitem', { name: 'Sign Out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(loggedOut).toBe(true)
  })

  test('returns to sign-in with a notice when the session has expired', async ({ page }) => {
    await stubApi(page)
    await page.goto('/')
    await page.getByLabel('Password').fill('x')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Operational Overview' })).toBeVisible()
    await page.route('**/api/overview', route => route.fulfill(json({ detail: 'Token expired' }, 401)))
    await page.getByRole('button', { name: 'Notifications' }).click() // any interaction; the poll runs on its own timer
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 20_000 })
  })

  test('reports a backend failure on first load', async ({ page }) => {
    await stubApi(page, { overviewStatus: 503 })
    await page.goto('/')
    await page.getByLabel('Password').fill('x')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Backend unavailable' })).toBeVisible()
  })
})
