import AxeBuilder from '@axe-core/playwright'
import { test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { enterDemo, goTo, PAGES } from './helpers'
test('probe', async ({ page }) => {
  test.setTimeout(240_000)
  const out: Record<string, Set<string>> = {}
  const add = (v: any, where: string) => { for (const n of v.nodes) { const k = `${v.impact} ${v.id} :: ${n.target.join(' ')} :: ${(n.failureSummary || '').split('\n').slice(1, 3).join(' | ').slice(0, 220)} [${where}]`; (out[`${v.impact} ${v.id}`] ??= new Set()).add(k) } }
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
  await page.goto('/'); add2(await new AxeBuilder({ page }).withTags(tags).analyze(), 'login')
  await enterDemo(page)
  for (const p of PAGES) { await goTo(page, p.hash, p.title); await page.waitForTimeout(1200); add2(await new AxeBuilder({ page }).withTags(tags).analyze(), p.hash) }
  function add2(r: any, where: string) { r.violations.forEach((v: any) => add(v, where)) }
  writeFileSync('/tmp/axe.txt', Object.entries(out).map(([k, v]) => `## ${k}\n${[...v].join('\n')}`).join('\n\n'))
})
