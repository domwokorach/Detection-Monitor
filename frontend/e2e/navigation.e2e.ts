import { expect, test } from '@playwright/test'
import { enterDemo, goTo, PAGES } from './helpers'

test.describe('navigation', () => {
  test.beforeEach(async ({ page }) => { await enterDemo(page) })

  for (const p of PAGES) {
    test(`${p.hash} page renders its heading, title and a single main landmark`, async ({ page }) => {
      await goTo(page, p.hash, p.title)
      await expect(page).toHaveTitle(`${p.doc} · Detection Monitor`)
      await expect(page.getByRole('main')).toHaveCount(1)
    })
  }

  test('the UK risk map page loads its shell without map tiles', async ({ page }) => {
    await page.route(/openfreemap\.org/, route => route.abort())
    await goTo(page, 'map', 'UK Risk Map')
    await expect(page.getByRole('region', { name: 'UK fraud risk map' })).toBeVisible()
    await expect(page.getByText('Risk Threshold: 60+')).toBeVisible()
  })

  test('the footer links to every policy page', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Legal and support' })
    for (const [name, heading] of [['Terms & Conditions', 'Terms & Conditions'], ['Privacy Policy', 'Privacy Policy'], ['Risk & Security', 'Risk & Security'], ['Accessibility', 'Accessibility']]) {
      await nav.getByRole('link', { name }).click()
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    }
  })

  test('the skip link moves focus to the main content', async ({ page, browserName }) => {
    // Safari leaves links out of the Tab order by default; Option+Tab is its documented way to reach them.
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
  })
})
