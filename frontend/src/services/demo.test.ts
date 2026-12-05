import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoBackend as d } from './demo'
import { ApiError } from './http'

// The demo backend simulates network latency with timers; fake timers keep the suite fast.
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
async function call<T>(p: Promise<T>): Promise<T> { const [v] = await Promise.all([p, vi.advanceTimersByTimeAsync(1000)]); return v }
const reject = async (p: Promise<unknown>) => { const [r] = await Promise.all([p.then(() => null, e => e), vi.advanceTimersByTimeAsync(1000)]); return r as ApiError }

describe('demo backend', () => {
  it('signs in as a known user, or the admin for an unknown email', async () => {
    expect((await call(d.login('analyst@demo.local', ''))).user.role).toBe('analyst')
    expect((await call(d.login('who@x.y', ''))).user.role).toBe('admin')
    await d.logout()
  })
  it('summarises the seeded data consistently', async () => {
    const [o, txs, alerts, daily, accts] = await Promise.all([call(d.overview()), call(d.transactions()), call(d.alerts()), call(d.daily(14)), call(d.accounts())])
    expect(o.transactions).toBeGreaterThanOrEqual(160); expect(o.screened).toBeGreaterThan(0)
    expect(o.flagged).toBe(alerts.length); expect(o.alert_rate).toBeGreaterThan(0)
    expect(txs.length).toBeGreaterThanOrEqual(160); expect(daily).toHaveLength(14); expect(accts).toHaveLength(9)
    expect(alerts.every(a => a.risk_score >= 40)).toBe(true)
    expect(new Date(alerts[0].created_at) >= new Date(alerts.at(-1)!.created_at)).toBe(true)
  })
  it('returns transaction detail with rule matches, or 404', async () => {
    const [flagged] = (await call(d.alerts())).map(a => a.transaction_id)
    const tx = await call(d.transaction(flagged)); expect(tx.matches.length).toBeGreaterThan(0)
    expect(await reject(d.transaction('nope'))).toMatchObject({ status: 404 })
  })
  it('returns alert detail or 404', async () => {
    const [a] = await call(d.alerts())
    expect((await call(d.alert(a.id))).matches.length).toBeGreaterThan(0)
    expect(await reject(d.alert('nope'))).toMatchObject({ status: 404 })
  })
  it('builds a full investigation, revealing PII to admins and masking it for analysts', async () => {
    await call(d.login('admin@demo.local', ''))
    const alerts = await call(d.alerts())
    const admin = await Promise.all(alerts.slice(0, 40).map(a => call(d.investigation(a.id))))
    const withIp = admin.find(i => i.ip)!
    expect(withIp.can_view_pii).toBe(true); expect(withIp.ip!.masked).toBe(false); expect(withIp.ip!.address).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
    expect(withIp.factors.map(f => f.code)).toEqual(['IP_COUNTRY_MISMATCH', 'UNUSUAL_TIME', 'VELOCITY', 'SHARED_IP', 'HIGH_VALUE'])
    expect(withIp.timeline.map(t => t.kind)).toEqual(expect.arrayContaining(['received', 'rules', 'alert']))
    expect(withIp.case_ref).toMatch(/^INV-[0-9A-F]{5}$/)
    expect(admin.some(i => i.ip === null && i.factors.some(f => f.status === 'unavailable'))).toBe(true)
    expect(admin.some(i => i.related_points.length > 0)).toBe(true)
    expect(admin.some(i => i.linked.length > 0)).toBe(true)
    expect(admin.some(i => i.addresses.customer?.postcode?.includes(' ') && !i.addresses.masked)).toBe(true)

    await call(d.login('analyst@demo.local', ''))
    const analyst = await Promise.all(alerts.slice(0, 40).map(a => call(d.investigation(a.id))))
    expect(analyst.every(i => !i.can_view_pii)).toBe(true)
    expect(analyst.find(i => i.ip)!.ip!.address).toMatch(/•••$/)
    expect(analyst.find(i => i.addresses.customer)!.addresses.customer!.postcode).toContain('•••')
    await d.logout()
    expect(await reject(d.investigation('nope'))).toMatchObject({ status: 404 })
  })

  describe('review workflow', () => {
    it('requires a disposition and a note to close, and blocks edits to closed cases', async () => {
      const target = (await call(d.alerts())).find(a => a.status === 'OPEN')!
      expect(await reject(d.reviewAlert(target.id, { status: 'CLOSED' }))).toMatchObject({ status: 422 })
      expect(await reject(d.reviewAlert(target.id, { status: 'CLOSED', disposition: 'FALSE_POSITIVE', note: 'short' }))).toMatchObject({ status: 422 })
      expect(await reject(d.reviewAlert('nope', { status: 'IN_REVIEW' }))).toMatchObject({ status: 404 })

      const opened = await call(d.reviewAlert(target.id, { status: 'IN_REVIEW', assign_to_me: true, note: ' looking ' }))
      expect(opened).toMatchObject({ status: 'IN_REVIEW', assigned_to: 'u-admin', review_note: 'looking' })
      await call(d.evidenceReviewed(target.id, '  Checked statements  '))
      await call(d.evidenceReviewed(target.id))
      await call(d.reviewAlert(target.id, { status: 'ESCALATED' }))
      const closed = await call(d.reviewAlert(target.id, { status: 'CLOSED', disposition: 'SUSPICIOUS', note: 'Confirmed fraud ring' }))
      expect(closed).toMatchObject({ status: 'CLOSED', disposition: 'SUSPICIOUS' })

      expect(await reject(d.reviewAlert(target.id, { status: 'OPEN' }))).toMatchObject({ status: 409 })
      expect(await reject(d.evidenceReviewed(target.id))).toMatchObject({ status: 409 })
      expect(await reject(d.evidenceReviewed('nope'))).toMatchObject({ status: 404 })

      const inv = await call(d.investigation(target.id))
      expect(inv.timeline.map(t => t.kind)).toEqual(expect.arrayContaining(['assigned', 'opened', 'note', 'evidence', 'escalated', 'closed']))
      expect(inv.assignee).toMatchObject({ id: 'u-admin' }); expect(inv.timestamps.reviewed).not.toBeNull()
      const log = await call(d.audit())
      expect(log[0].seq).toBeGreaterThan(log.at(-1)!.seq)
      expect(log.some(e => e.action === 'ALERT_REVIEWED' && e.entity_id === target.id)).toBe(true)
    })
  })

  describe('rules', () => {
    it('lists rules and match statistics', async () => {
      expect((await call(d.rules())).map(r => r.code)).toContain('LARGE_AMOUNT')
      const stats = await call(d.ruleStats()); expect(stats.every(s => s.matches > 0)).toBe(true)
    })
    it('lets only admins create or change rules, and enforces unique codes and versions', async () => {
      const body = { code: 'NEW_RULE', name: 'N', description: 'd', kind: 'VELOCITY' as const, config: { window_minutes: 5, min_count: 2 }, weight: 10, enabled: true }
      await call(d.login('analyst@demo.local', ''))
      expect(await reject(d.createRule(body))).toMatchObject({ status: 403 })
      expect(await reject(d.updateRule('r-LARGE_AMOUNT', { expected_version: 1 }))).toMatchObject({ status: 403 })
      await call(d.login('admin@demo.local', ''))
      const created = await call(d.createRule(body)); expect(created).toMatchObject({ version: 1, id: 'r-NEW_RULE' })
      expect(await reject(d.createRule(body))).toMatchObject({ status: 409 })
      const updated = await call(d.updateRule(created.id, { expected_version: 1, weight: 20, enabled: false })); expect(updated).toMatchObject({ weight: 20, enabled: false, version: 2 })
      expect(await reject(d.updateRule(created.id, { expected_version: 1 }))).toMatchObject({ status: 409 })
      expect(await reject(d.updateRule('nope', { expected_version: 1 }))).toMatchObject({ status: 404 })
    })
  })

  describe('merchants', () => {
    it('verifies a new merchant once and validates input', async () => {
      const before = (await call(d.merchants())).length
      const m = await call(d.verifyMerchant('Brand New Shop', 'WWW.BrandNew.example.'))
      expect(m).toMatchObject({ domain: 'brandnew.example', normalized_name: 'brand new shop' })
      expect((await call(d.merchants())).length).toBe(before + 1)
      expect(await reject(d.verifyMerchant('brand new shop', 'x.example'))).toMatchObject({ status: 409 })
      expect(await reject(d.verifyMerchant('X', 'x.example'))).toMatchObject({ status: 422 })
      expect(await reject(d.verifyMerchant('Valid Name', 'not a domain'))).toMatchObject({ status: 422 })
      expect(await reject(d.verifyMerchant('Valid Name', 'https://evil.example/path'))).toMatchObject({ status: 422 })
    })
    it('suggests only known merchants for a search', async () => {
      expect((await call(d.brandSearch('amaz'))).candidates.map(c => c.domain)).toEqual(['amazon.co.uk'])
      expect((await call(d.brandSearch('a'))).candidates).toEqual([])
    })
  })

  it('serves the risk map for located, active, high-risk alerts', async () => {
    const map = await call(d.riskMap())
    expect(map.threshold).toBe(60); expect(map.events.every(e => e.risk_score >= 60 && e.location_basis === 'account_local_authority')).toBe(true)
    expect(map.version).toContain(`${map.events.length}:`)
  })
  it('does not offer bank connections', async () => {
    await expect(d.bankConnectUrl()).rejects.toMatchObject({ status: 400 })
    await expect(d.bankImport('c', 's')).rejects.toMatchObject({ status: 400 })
  })
})
