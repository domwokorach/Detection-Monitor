import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { server } from '@/test/server'
import { fetchWatchlistHits, validateHits, type WatchlistHits } from './watchlist'

const totals = { total: 3, high_risk: 1, sanctions: 1, pep: 1, other: 1, unreviewed: 2, escalated: 0 }
const bucket = { t: '2026-11-13T10:00:00Z', total: 1, high_risk: 0, sanctions: 1, pep: 0, other: 0 }
const ev = (id: string) => ({ id, transaction_id: 't', alert_id: null, alert_status: null, detected_at: '2026-11-13T10:00:00Z', category: 'PEP', risk_score: 70, high_risk: true, country: 'ZZ', counterparty: 'X', rule_codes: [] })
const valid = (): WatchlistHits => ({ range: '24h', generated_at: '2026-11-13T10:00:00Z', window_start: '', window_end: '', bucket_seconds: 3600, high_risk_threshold: 60, totals: { ...totals }, buckets: [{ ...bucket }], events: [ev('1'), ev('1'), ev('2')], version: '1' } as WatchlistHits)

describe('validateHits', () => {
  it('drops duplicate event ids and keeps the rest of the payload', () => {
    const out = validateHits(valid())
    expect(out.events.map(e => e.id)).toEqual(['1', '2'])
    expect(out.totals).toEqual(totals)
  })
  const mutate = (fn: (h: any) => void) => () => { const h = valid() as any; fn(h); return h }
  it.each([
    ['null payload', () => null],
    ['missing buckets', mutate(h => { h.buckets = undefined })],
    ['missing events', mutate(h => { h.events = 'x' })],
    ['missing totals', mutate(h => { h.totals = undefined })],
    ['negative total', mutate(h => { h.totals.total = -1 })],
    ['non-finite total', mutate(h => { h.totals.pep = Infinity })],
    ['string total', mutate(h => { h.totals.other = '1' })],
    ['bad generated_at', mutate(h => { h.generated_at = 'yesterday' })],
    ['bad bucket time', mutate(h => { h.buckets[0].t = 'nope' })],
    ['bad bucket count', mutate(h => { h.buckets[0].sanctions = -5 })],
  ])('rejects %s', (_, make) => { expect(() => validateHits(make() as WatchlistHits)).toThrow('unexpected response') })
})

describe('fetchWatchlistHits', () => {
  it('requests the chosen range and validates the response', async () => {
    let range = ''
    server.use(http.get('/api/watchlist/hits', ({ request }) => { range = new URL(request.url).searchParams.get('range')!; return HttpResponse.json(valid()) }))
    const out = await fetchWatchlistHits('7d')
    expect(range).toBe('7d'); expect(out.events).toHaveLength(2)
  })
  it('rejects a malformed server response', async () => {
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json({ nope: true })))
    await expect(fetchWatchlistHits('1h')).rejects.toThrow('unexpected response')
  })
})
