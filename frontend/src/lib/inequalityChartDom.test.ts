import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/server'
import { createInequalityChart, loadRows, NATION_COLOR, split, type Chart, type Row } from './inequalityChart'

const row = (city: string, nation: Row['nation'], year: number, ratio: number | null, population: number | null, status = 'ok', cv = 5): Row =>
  ({ city, nation, year, geography: `${city} UA`, population, p10: 9.5, p90: ratio == null ? null : 9.5 * ratio, ratio, cv_p10: cv, cv_p90: cv, status, note: '' })
const rows: Row[] = [
  ...[2002, 2015].flatMap((y, i) => [
    row('London', 'England', y, 4 + i, 8_000_000 + i * 900_000),
    row('Cardiff', 'Wales', y, 3 + i * 0.5, 330_000, 'ok', 25),
    row('Glasgow', 'Scotland', y, 3.4 - i * 0.4, 590_000),
  ]),
  row('Belfast', 'Northern Ireland', 2002, 3, 270_000), row('Belfast', 'Northern Ireland', 2015, null, null, 'suppressed'),
]

describe('loadRows', () => {
  it('parses numbers and treats blanks as null', async () => {
    server.use(http.get('/data/x.csv', () => new HttpResponse('city,nation,year,geography,population,p10,p90,ratio,cv_p10,cv_p90,status,note\nLeeds,England,2015,Leeds,,9.1,,,,,suppressed,n/a\n')))
    const [r] = await loadRows('/data/x.csv')
    expect(r).toMatchObject({ city: 'Leeds', year: 2015, population: null, p10: 9.1, ratio: null, status: 'suppressed' })
  })
  it('throws with the status when the file is missing', async () => {
    server.use(http.get('/data/missing.csv', () => new HttpResponse(null, { status: 404 })))
    await expect(loadRows('/data/missing.csv')).rejects.toThrow('Could not load /data/missing.csv (404)')
  })
})

describe('createInequalityChart', () => {
  let host: HTMLElement, chart: Chart
  const onSelect = vi.fn(), onYear = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }))
    host = document.createElement('div'); document.body.append(host)
    chart = createInequalityChart(host, rows, { onSelect, onYear })
  })
  afterEach(() => { chart.destroy(); host.remove(); vi.clearAllMocks() })

  const cities = () => [...host.querySelectorAll<SVGGElement>('g.city')]
  const opacity = (c: string) => cities().find(g => g.textContent === c)!.style.opacity

  it('plots only the cities valid in every year, coloured by nation', () => {
    expect(split(rows).plotted).toEqual(['London', 'Cardiff', 'Glasgow'])
    expect(cities().map(g => g.textContent)).toEqual(['London', 'Cardiff', 'Glasgow'])
    expect(host.querySelector('svg')).toHaveAttribute('aria-label', expect.stringContaining('population'))
    expect(host.querySelector('g.city circle')).toHaveAttribute('fill', NATION_COLOR.England)
    expect(host.textContent).toContain('2002')
  })
  it('moves to another year and ignores unknown years', () => {
    chart.update(2015)
    expect(onYear).toHaveBeenCalledWith(2015)
    expect(host.textContent).toContain('2015')
    chart.update(1999)
    expect(onYear).toHaveBeenCalledTimes(1)
  })
  it('dims cities hidden by the nation filter or the search query', () => {
    chart.setNations(new Set(['England']))
    expect(opacity('London')).toBe('1'); expect(opacity('Cardiff')).toBe('0.12')
    chart.setNations(new Set(['England', 'Wales', 'Scotland']))
    chart.setQuery('  glas ')
    expect(opacity('Glasgow')).toBe('1'); expect(opacity('London')).toBe('0.12')
    expect(cities().find(g => g.textContent === 'London')!.style.pointerEvents).toBe('none')
  })
  it('selects a city by click and keyboard, and toggles it off', () => {
    const london = cities().find(g => g.textContent === 'London')!
    london.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onSelect).toHaveBeenLastCalledWith('London')
    london.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onSelect).toHaveBeenLastCalledWith(null)
    london.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onSelect).toHaveBeenLastCalledWith('London')
    london.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    expect(onSelect).toHaveBeenLastCalledWith(null)
    london.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(onSelect).toHaveBeenCalledTimes(4)
    chart.select('Glasgow'); chart.resetZoom()
  })
  it('shows a tooltip with the source and a precision warning on hover and focus', () => {
    const cardiff = cities().find(g => g.textContent === 'Cardiff')!
    cardiff.getBoundingClientRect = () => ({ left: 10, top: 20, width: 16, height: 16, right: 26, bottom: 36, x: 10, y: 20, toJSON() {} })
    cardiff.dispatchEvent(new Event('pointerenter'))
    const tip = host.querySelector('[role=tooltip]')!
    expect(tip.textContent).toContain('Cardiff')
    expect(tip.textContent).toContain('Lower precision')
    expect(tip.textContent).toContain('ONS ASHE')
    cardiff.dispatchEvent(new Event('pointerleave'))
    host.querySelectorAll<SVGGElement>('g.city')[0].dispatchEvent(new Event('focus'))
    expect(tip.textContent).toContain('London')
    expect(tip.textContent).not.toContain('Lower precision')
  })
  it('clears the host on destroy', () => { chart.destroy(); expect(host.childElementCount).toBe(0) })
})
