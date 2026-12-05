import { readFileSync } from 'node:fs'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/server'
import type { Account, Alert } from '@/types'

const topo = readFileSync('public/data/topo.json', 'utf8')
const serveTopo = () => server.use(http.get('/data/topo.json', () => new HttpResponse(topo, { headers: { 'Content-Type': 'application/json' } })))

// The module caches the parsed boundaries, so each test imports a fresh copy.
const fresh = async () => { vi.resetModules(); return import('./countyRisk') }
beforeEach(serveTopo)

const alert = (id: string, account: string, score: number, status: Alert['status'] = 'OPEN', updated = '2026-11-13T10:00:00Z') =>
  ({ id, transaction_id: `tx-${id}`, status, risk_score: score, updated_at: updated, transaction: { account_id: account } }) as unknown as Alert

describe('bandOf', () => {
  it.each([[59, null], [60, 'medium-high'], [69, 'medium-high'], [70, 'high'], [84, 'high'], [85, 'critical']] as const)('%d -> %s', async (score, band) => {
    const { bandOf } = await fresh()
    expect(bandOf(score)).toBe(band)
  })
})

describe('loadGeo', () => {
  it('parses the four nations and resolves local authorities to counties', async () => {
    const { loadGeo } = await fresh()
    const geo = await loadGeo()
    expect(geo.nations.features.length).toBe(4)
    expect(geo.counties.length).toBeGreaterThan(100)
    expect(new Set(geo.counties.map(c => c.nation))).toEqual(new Set(['England', 'Scotland', 'Wales', 'Northern Ireland']))
    // A county code resolves to itself; a district (Carlisle) resolves to a containing county; an unknown code to null.
    const county = geo.counties[0]
    expect(geo.resolve(county.code)).toBe(county.code)
    expect(geo.resolve('E07000028')).toMatch(/^E/)
    expect(geo.resolve('E07000028')).toBe(geo.resolve('E07000028'))
    expect(geo.resolve('X99999999')).toBeNull()
    expect(geo.areaAnchor('E07000028')?.name).toBe('Carlisle')
    expect(geo.areaAnchor(county.code)?.lonlat).toHaveLength(2)
    expect(geo.areaAnchor('nope')).toBeNull()
    expect(geo.localAuthorities.features.every(f => f.properties.end === undefined)).toBe(true)
  })
  it('loads once and reuses the result', async () => {
    const { loadGeo } = await fresh()
    expect(await loadGeo()).toBe(await loadGeo())
  })
  it('rejects on a failed download and allows a retry', async () => {
    const { loadGeo } = await fresh()
    server.use(http.get('/data/topo.json', () => new HttpResponse(null, { status: 503 })))
    await expect(loadGeo()).rejects.toThrow('Boundary file returned 503')
    serveTopo()
    await expect(loadGeo()).resolves.toBeTruthy()
  })
})

describe('aggregate', () => {
  const accounts = [
    { id: 'a1', la_code: 'E08000003' }, { id: 'a2', la_code: 'E07000028' }, { id: 'a3', la_code: null },
  ] as Account[]
  it('groups active high-risk alerts by county and counts the unlocated ones', async () => {
    const { loadGeo, aggregate } = await fresh()
    const geo = await loadGeo()
    const alerts = [
      alert('1', 'a1', 70), alert('2', 'a1', 90, 'ESCALATED', '2026-11-13T12:00:00Z'), alert('3', 'a1', 80, 'IN_REVIEW', '2026-11-13T08:00:00Z'),
      alert('4', 'a1', 95, 'CLOSED'), alert('5', 'a1', 59), alert('6', 'a3', 88), alert('7', 'a2', 61),
    ]
    const { counties, unlocated } = aggregate(geo, alerts, accounts)
    expect(unlocated).toBe(1)
    const manchester = counties.find(c => c.alerts === 3)!
    expect(manchester).toMatchObject({ suspicious: 3, riskScore: 80, maxScore: 90, lastUpdated: '2026-11-13T12:00:00Z' })
    expect(counties.reduce((n, c) => n + c.alerts, 0)).toBe(4)
  })
  it('returns nothing for no alerts', async () => {
    const { loadGeo, aggregate } = await fresh()
    expect(aggregate(await loadGeo(), [], accounts)).toEqual({ counties: [], unlocated: 0 })
  })
})
