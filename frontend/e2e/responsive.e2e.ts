import { expect, test } from '@playwright/test'
import { enterDemo, goTo, isMobile } from './helpers'

test.describe('responsive behaviour', () => {
  test.beforeEach(async ({ page }) => { await enterDemo(page) })

  test('the page never scrolls horizontally', async ({ page }) => {
    for (const [hash, title] of [['command', 'Operational Overview'], ['alerts', 'Suspicious Activity Review'], ['settings', 'Settings']] as const) {
      await goTo(page, hash, title)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${hash} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(1)
    }
  })

  test('the sidebar collapses into an off-canvas sheet on small screens and opens from the toggle', async ({ page }) => {
    const nav = page.getByRole('button', { name: 'Alerts', exact: true })
    if (isMobile(page)) {
      await expect(nav).toBeHidden()
      await page.getByRole('button', { name: 'Toggle sidebar' }).click()
      await expect(nav).toBeVisible()
    } else {
      await expect(nav).toBeVisible()
    }
  })

  test('primary controls meet the 24px minimum target size (WCAG 2.2 SC 2.5.8)', async ({ page }) => {
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, [role=button], [role=tab], [role=switch]')]
      .filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('[aria-hidden=true]') && !e.classList.contains('sr-only') && (r.width < 24 || r.height < 24) })
      .map(e => `${e.tagName.toLowerCase()}[${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 30)}] ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`))
    // Documented SC 2.5.8 exceptions: inline links and the inline "Exit demo" button sit inside a sentence ("inline" exception),
    // and the sidebar rail is a redundant drag handle for the 32px "Toggle sidebar" button ("equivalent control" exception).
    const exempt = (s: string) => s.startsWith('a[') || s.startsWith('button[Exit demo]') || s.startsWith('button[Toggle Sidebar]')
    expect(small.filter(s => !exempt(s))).toEqual([])
  })
})
