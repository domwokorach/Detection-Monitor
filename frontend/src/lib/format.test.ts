import { afterEach, describe, expect, it, vi } from 'vitest'
import { compact, dateTime, money, relative, titleCase } from './format'
import { duration, londonShort, londonTime, londonZone, utcTime } from './time'

describe('format', () => {
  it('formats currency in en-GB and falls back for an invalid currency code', () => {
    expect(money('1234.5')).toBe('£1,234.50')
    expect(money(10, 'EUR')).toBe('€10.00')
    expect(money(10, 'NOT_A_CODE')).toBe('10.00 NOT_A_CODE')
  })
  it('compacts large numbers', () => { expect(compact(1500)).toMatch(/^1\.5k$/i); expect(compact(2_500_000)).toMatch(/^2\.5m$/i) })
  it('formats a date-time', () => { expect(dateTime('2026-11-13T14:02:00Z')).toMatch(/13 Nov 2026/) })
  it('title-cases enum values', () => { expect(titleCase('IN_REVIEW')).toBe('In review') })

  describe('relative', () => {
    afterEach(() => vi.useRealTimers())
    it.each([
      [-30_000, /seconds? ago/], [-5 * 60_000, /5 minutes ago/], [-3 * 3_600_000, /3 hours ago/], [-2 * 86_400_000, /2 days ago/], [2 * 3_600_000, /in 2 hours/],
    ])('offset %d ms', (ms, expected) => {
      vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-13T12:00:00Z'))
      expect(relative(new Date(Date.now() + ms).toISOString())).toMatch(expected)
    })
  })
})

describe('time', () => {
  it('renders UK local time with GMT in winter and BST in summer', () => {
    expect(londonTime('2026-01-15T12:34:56Z')).toBe('15 Jan 2026, 12:34:56')
    expect(londonZone('2026-01-15T12:00:00Z')).toBe('GMT')
    expect(londonZone('2026-07-15T12:00:00Z')).toBe('BST')
    expect(londonShort('2026-07-15T12:00:00Z')).toBe('15 Jul 2026, 13:00 BST')
  })
  it('renders UTC', () => { expect(utcTime('2026-11-13T14:02:03.456Z')).toBe('2026-11-13 14:02:03 UTC') })
  it.each([[null, '—'], [0.4, '<1 s'], [12.34, '12.3 s'], [125, '2 min 5 s'], [3700, '1 h 1 min']])('duration(%s)', (s, out) => { expect(duration(s)).toBe(out) })
})
