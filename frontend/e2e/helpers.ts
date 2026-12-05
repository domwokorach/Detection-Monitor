import { expect, type Page } from '@playwright/test'

export const PAGES = [
  { hash: 'command', doc: 'Operational Overview', title: 'Operational Overview', nav: 'Overview' },
  { hash: 'alerts', doc: 'Suspicious Alerts', title: 'Suspicious Activity Review', nav: 'Alerts' },
  { hash: 'transactions', doc: 'Transaction Monitoring', title: 'Transaction Monitoring', nav: 'Transaction Monitoring' },
  { hash: 'investigations', doc: 'Investigations', title: 'Investigations', nav: 'Investigations' },
  { hash: 'cases', doc: 'Cases', title: 'Case Management', nav: 'Cases' },
  { hash: 'inequality', doc: 'UK City Inequality', title: 'Inequality in UK Cities', nav: 'City Inequality' },
  { hash: 'rules', doc: 'Risk Rules Engine', title: 'Risk Rules Engine', nav: 'Risk Rules' },
  { hash: 'watchlist', doc: 'Watchlist', title: 'Watchlist', nav: 'Watchlist' },
  { hash: 'audit', doc: 'Audit History', title: 'Audit History', nav: 'Audit History' },
  { hash: 'reports', doc: 'Reports', title: 'Reports', nav: 'Reports' },
  { hash: 'settings', doc: 'Settings', title: 'Settings', nav: 'Settings' },
  { hash: 'terms', doc: 'Terms & Conditions', title: 'Terms & Conditions', nav: '' },
  { hash: 'privacy', doc: 'Privacy Policy', title: 'Privacy Policy', nav: '' },
  { hash: 'security', doc: 'Risk & Security', title: 'Risk & Security', nav: '' },
  { hash: 'accessibility', doc: 'Accessibility', title: 'Accessibility', nav: '' },
] as const

/** Enters the in-browser demo (simulated data) and waits for the dashboard. */
export async function enterDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await expect(page.getByRole('heading', { name: 'Operational Overview' })).toBeVisible()
}

/** Routes by URL hash, which works the same on desktop and mobile (where the sidebar is an off-canvas sheet). */
export async function goTo(page: Page, hash: string, title: string) {
  await page.evaluate(h => { location.hash = `#/${h}` }, hash)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

/** True on viewports narrow enough that the sidebar collapses into a sheet. */
export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768

/** Waits for entrance animations to finish so colour contrast is measured on settled, fully opaque content. */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity))
  // JS-driven (non-WAAPI) tweens: wait until the main region and sign-in card are fully opaque.
  await page.waitForFunction(() => [...document.querySelectorAll('main, main > *, section')].every(e => Number(getComputedStyle(e).opacity) === 1))
}
