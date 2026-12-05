// Prints the Vitest coverage totals as a Markdown table and fails when any metric is below the minimum.
// Vitest enforces the same thresholds itself (vite.config.ts); this keeps the numbers visible in CI summaries.
import { readFileSync, writeFileSync } from 'node:fs'

const MINIMUM = 90
const file = process.argv[2] ?? 'coverage/coverage-summary.json'
const { total } = JSON.parse(readFileSync(file, 'utf8'))
const metrics = ['statements', 'branches', 'functions', 'lines']

const rows = metrics.map(m => ({ m, pct: total[m].pct, covered: total[m].covered, count: total[m].total }))
const failed = rows.filter(r => r.pct < MINIMUM)
const md = [
  '### Frontend coverage (React, Vitest + V8)',
  '',
  '| Metric | Covered | Total | % | Minimum | Status |',
  '|---|---:|---:|---:|---:|:---|',
  ...rows.map(r => `| ${r.m} | ${r.covered} | ${r.count} | ${r.pct.toFixed(2)} | ${MINIMUM} | ${r.pct >= MINIMUM ? 'pass' : 'FAIL'} |`),
  '',
].join('\n')

console.log(md)
writeFileSync('coverage/coverage-summary.md', md)
if (failed.length) {
  console.error(`Coverage below ${MINIMUM}%: ${failed.map(r => `${r.m} ${r.pct.toFixed(2)}%`).join(', ')}`)
  process.exit(1)
}
