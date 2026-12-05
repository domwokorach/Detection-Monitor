import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, Alert, Rule, Transaction } from '@/types'
import { ago, alertAt, bandCounts, clock, countBy, customerScores, dailyWindow, dayKey, lastDays, mean, meanBy, pctChange, shortId, sum, watchlistCountries } from './dashboard'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 13, 12, 0, 0)) })
afterEach(() => vi.useRealTimers())

describe('dashboard helpers', () => {
  it('builds local day keys', () => { expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05') })
  it('lists the last n days, optionally offset', () => {
    expect(lastDays(3)).toEqual(['2026-11-11', '2026-11-12', '2026-11-13'])
    expect(lastDays(2, 3)).toEqual(['2026-11-09', '2026-11-10'])
  })
  const items = [{ at: new Date(2026, 10, 13, 9).toISOString(), v: 4 }, { at: new Date(2026, 10, 13, 10).toISOString(), v: 6 }, { at: new Date(2026, 10, 12).toISOString(), v: 2 }, { at: new Date(2026, 9, 1).toISOString(), v: 99 }]
  const keys = ['2026-11-12', '2026-11-13']
  it('counts and weights per day, ignoring days outside the window', () => {
    expect(countBy(items, keys, i => i.at)).toEqual([1, 2])
    expect(countBy(items, keys, i => i.at, i => i.v)).toEqual([2, 10])
  })
  it('averages per day with null for empty days', () => {
    expect(meanBy(items, ['2026-11-11', ...keys], i => i.at, i => i.v)).toEqual([null, 2, 5])
  })
  it('sum, mean and percentage change', () => {
    expect(sum([1, 2, 3])).toBe(6); expect(mean([2, 4])).toBe(3); expect(mean([])).toBe(0)
    expect(pctChange(15, 10)).toBe(50); expect(pctChange(5, 0)).toBeNull()
  })
  it('shortens ids and formats a clock', () => {
    expect(shortId('aaaa-bbbb-cccc-dd12e')).toBe('ALT-DD12E')
    expect(shortId('abcdef-12345', 'TX')).toBe('TX-12345')
    expect(clock(new Date(2026, 10, 13, 9, 5, 7).toISOString())).toBe('09:05:07')
  })
  it.each([[10, 'Just now'], [120, '2m ago'], [2 * 3600, '2h ago'], [3 * 86400, '3d ago']])('ago(%ds)', (s, out) => { expect(ago(new Date(Date.now() - s * 1000).toISOString())).toBe(out) })
  it('clamps future timestamps to "Just now"', () => { expect(ago(new Date(Date.now() + 60_000).toISOString())).toBe('Just now') })
  it('counts scores per band in a fixed order', () => {
    const s = bandCounts([10, 45, 65, 90, 95])
    expect(s.map(x => [x.key, x.value])).toEqual([['critical', 2], ['high', 1], ['medium', 1], ['low', 1]])
  })
  it('scores customers by their highest transaction, defaulting to 0', () => {
    const accounts = [{ id: 'a' }, { id: 'b' }] as Account[]
    const txs = [{ account_id: 'a', risk_score: 30 }, { account_id: 'a', risk_score: 70 }] as Transaction[]
    expect(customerScores(accounts, txs)).toEqual([70, 0])
  })
  it('collects countries only from enabled watchlist rules', () => {
    const rules = [
      { kind: 'COUNTRY_WATCHLIST', enabled: true, config: { countries: ['ZZ', 'XX'] } },
      { kind: 'COUNTRY_WATCHLIST', enabled: false, config: { countries: ['YY'] } },
      { kind: 'COUNTRY_WATCHLIST', enabled: true, config: {} },
      { kind: 'VELOCITY', enabled: true, config: { countries: ['QQ'] } },
    ] as unknown as Rule[]
    expect([...watchlistCountries(rules)].sort()).toEqual(['XX', 'ZZ'])
  })
  it('windows daily rows by date key', () => {
    const daily = [{ date: '2026-11-13T00:00:00', transactions: 3, flagged: 1 }]
    expect(dailyWindow(daily, ['2026-11-12', '2026-11-13'])).toEqual([undefined, daily[0]])
    expect(alertAt({ created_at: 'x' } as Alert)).toBe('x')
  })
})
