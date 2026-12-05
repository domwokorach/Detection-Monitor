import { expect, test } from '@playwright/test'

test.describe('demo mode', () => {
  test('sign-in page offers demo data without a backend', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Explore with demo data' })).toBeVisible()
  })

  test('entering demo shows the simulated-data banner and the dashboard', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore with demo data' }).click()

    await expect(page.getByRole('status').filter({ hasText: 'Demo data' })).toContainText('simulated, stored in memory only')
    await expect(page.getByRole('heading', { name: 'Operational Overview' })).toBeVisible()
    await expect(page.getByText('Simulated feed')).toBeVisible()
  })

  test('navigates to the alerts queue', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore with demo data' }).click()
    await page.getByRole('button', { name: 'Alerts', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Suspicious Activity Review' })).toBeVisible()
  })

  test('exit demo returns to sign-in', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore with demo data' }).click()
    await page.getByRole('button', { name: 'Exit demo' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })
})
