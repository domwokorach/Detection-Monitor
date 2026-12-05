import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { enterDemo, goTo, PAGES, settle } from './helpers'

// Automated checks cover a subset of WCAG 2.2 AA. They do not replace manual keyboard and screen-reader testing
// (see docs/accessibility.md), so a pass here is evidence, not a conformance claim.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Fails on critical/serious violations. Moderate and minor findings are attached to the report so they stay visible. */
async function audit(page: Page, testInfo: TestInfo, label: string, scope?: string) {
  let builder = new AxeBuilder({ page }).withTags(TAGS)
  if (scope) builder = builder.include(scope)
  const { violations } = await builder.analyze()
  const describe = (v: (typeof violations)[number]) => `${v.impact} ${v.id}: ${v.help}\n${v.nodes.slice(0, 4).map(n => `    ${n.target.join(' ')}\n      ${n.failureSummary?.split('\n').slice(1).join(' ')}`).join('\n')}`
  const blocking = violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
  const advisory = violations.filter(v => !blocking.includes(v))
  if (advisory.length) await testInfo.attach(`${label}-advisory-axe`, { body: advisory.map(describe).join('\n\n'), contentType: 'text/plain' })
  expect(blocking.map(describe), `${label}: critical/serious accessibility violations`).toEqual([])
}

test.describe('@a11y automated accessibility (axe-core, WCAG 2.2 AA tags)', () => {
  test('sign-in page', async ({ page }, info) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await settle(page)
    await audit(page, info, 'login')
  })

  for (const p of PAGES) {
    test(`${p.hash} page (dark theme)`, async ({ page }, info) => {
      await enterDemo(page)
      await goTo(page, p.hash, p.title)
      await settle(page)
      await audit(page, info, `${p.hash}-dark`)
    })
  }

  for (const p of PAGES.filter(p => ['command', 'alerts', 'transactions', 'settings', 'privacy'].includes(p.hash))) {
    test(`${p.hash} page (light theme)`, async ({ page }, info) => {
      await page.addInitScript(() => localStorage.setItem('detection-monitor.theme', 'light'))
      await enterDemo(page)
      await goTo(page, p.hash, p.title)
      await expect(page.locator('html')).not.toHaveClass(/dark/)
      await settle(page)
      await audit(page, info, `${p.hash}-light`)
    })
  }

  test('alert review sheet (modal dialog)', async ({ page }, info) => {
    await enterDemo(page)
    await goTo(page, 'alerts', 'Suspicious Activity Review')
    await page.getByRole('button', { name: /^Investigate alert/ }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Alert investigation' })
    await expect(dialog.getByRole('form', { name: 'Review decision' })).toBeVisible()
    await settle(page)
    await audit(page, info, 'alert-sheet')
  })

  test('rule dialog and its form labels', async ({ page }, info) => {
    await enterDemo(page)
    await goTo(page, 'rules', 'Risk Rules Engine')
    await page.getByRole('button', { name: 'New rule' }).click()
    await expect(page.getByRole('dialog', { name: 'Create risk rule' })).toBeVisible()
    await settle(page)
    await audit(page, info, 'rule-dialog')
  })

  test('dialogs trap focus and return it to the trigger on close', async ({ page }) => {
    await enterDemo(page)
    await goTo(page, 'rules', 'Risk Rules Engine')
    const trigger = page.getByRole('button', { name: 'New rule' })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Create risk rule' })
    await expect(dialog).toBeVisible()
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate(d => d.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('every interactive control has an accessible name and a visible focus indicator', async ({ page }) => {
    await enterDemo(page)
    await goTo(page, 'alerts', 'Suspicious Activity Review')
    const unnamed = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio]')]
      .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('[aria-hidden=true]') })
      .filter(e => !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.textContent?.trim() || (e as HTMLInputElement).labels?.length || e.getAttribute('title')))
      .map(e => e.outerHTML.slice(0, 120)))
    expect(unnamed).toEqual([])
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
    const outline = await page.evaluate(() => { const e = document.activeElement as HTMLElement; const cs = getComputedStyle(e); return { ring: cs.boxShadow !== 'none' || cs.outlineStyle !== 'none', tag: e.tagName } })
    expect(outline.ring, `focused <${outline.tag}> has no visible focus indicator`).toBe(true)
  })

  test('respects prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await enterDemo(page)
    const animated = await page.evaluate(() => document.getAnimations().filter(a => a instanceof CSSAnimation && (a.effect?.getTiming().iterations === Infinity)).map(a => (a as CSSAnimation).animationName))
    expect(animated).toEqual([])
  })

  test('zoom to 200% keeps content reachable without horizontal scroll (reflow)', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 800 }) // 1280px at 200% zoom
    await enterDemo(page)
    for (const [hash, title] of [['command', 'Operational Overview'], ['transactions', 'Transaction Monitoring']] as const) {
      await goTo(page, hash, title)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    }
  })
})
