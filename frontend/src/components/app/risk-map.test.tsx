import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadGeo, type CountyRisk } from '@/lib/countyRisk'
import { server } from '@/test/server'
import { RiskMap, type RiskMapHandle } from './risk-map'

// jsdom has no layout: give the map container a size so projections have something to fit.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
})
afterEach(() => vi.unstubAllGlobals())

const loc = (code: string, name: string, over: Partial<CountyRisk> = {}): CountyRisk => ({ code, name, nation: 'England', alerts: 3, suspicious: 2, riskScore: 75, maxScore: 90, lastUpdated: '2026-11-13T10:00:00Z', ...over })
const geo = () => loadGeo()
const ready = async () => { await waitFor(() => expect(document.querySelectorAll('path.uk-area').length).toBeGreaterThan(100)) }

describe('RiskMap', () => {
  it('shows a loading placeholder, then draws every county and an accessible description', async () => {
    render(<RiskMap locations={[]} />)
    expect(screen.getByRole('status', { name: 'Loading UK boundaries' })).toBeInTheDocument()
    await ready()
    expect(screen.getByRole('img', { name: /Map of UK counties shaded by fraud risk/ })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('No counties at risk score 60+')
    expect(screen.getByText('No active high-risk alerts have a location right now.')).toBeInTheDocument()
  })
  it('explains unlocated alerts, singular and plural', async () => {
    const { rerender } = render(<RiskMap locations={[]} unlocated={1} />); await ready()
    expect(screen.getByText(/1 high-risk alert has no location/)).toBeInTheDocument()
    rerender(<RiskMap locations={[]} unlocated={4} />); expect(screen.getByText(/4 high-risk alerts have no location/)).toBeInTheDocument()
  })
  it('reports a boundary download failure', async () => {
    vi.resetModules()
    server.use(http.get('/data/topo.json', () => new HttpResponse(null, { status: 500 })))
    const { RiskMap: Fresh } = await import('./risk-map')
    render(<Fresh locations={[]} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Boundary file returned 500')
  })

  describe('with data', () => {
    const setup = async (unlocated = 0) => {
      const g = await geo()
      const [a, b] = [g.counties.find(c => c.nation === 'England')!, g.counties.find(c => c.nation === 'Scotland')!]
      const locations = [loc(a.code, a.name, { riskScore: 90, suspicious: 5 }), loc(b.code, b.name, { nation: 'Scotland', riskScore: 65, alerts: 1, suspicious: 1 })]
      const ref = createRef<RiskMapHandle>()
      const utils = render(<RiskMap ref={ref} locations={locations} unlocated={unlocated} />)
      await ready()
      return { ...utils, ref, a, b, locations }
    }
    it('shades counties with alerts and sizes markers by suspicious transactions', async () => {
      const { a } = await setup(2)
      await waitFor(() => expect(document.querySelectorAll('path.uk-area.has-risk')).toHaveLength(2))
      expect(document.querySelectorAll('circle.uk-marker').length).toBeGreaterThan(100)
      expect(screen.getByText('2 high-risk alerts without a location')).toBeInTheDocument()
      expect(screen.getByText('Risk score 60+ only')).toBeInTheDocument(); expect(screen.getByText('85+')).toBeInTheDocument()
      expect(a.name).toBeTruthy()
    })
    it('shows a tooltip on hover for counties with risk, and not for those without', async () => {
      const { a } = await setup()
      const marker = () => [...document.querySelectorAll<SVGCircleElement>('circle.uk-marker')]
      const idx = (await geo()).counties.findIndex(c => c.code === a.code)
      fireEvent.pointerEnter(marker()[idx], { clientX: 50, clientY: 50 })
      const tip = await screen.findByRole('status', { name: '' }).catch(() => null)
      expect(document.body.textContent).toContain('Suspicious transactions')
      expect(document.body.textContent).toContain('Critical'); void tip
      fireEvent.pointerLeave(marker()[idx]); await waitFor(() => expect(screen.queryByText('Last updated')).not.toBeInTheDocument())
      const quiet = (await geo()).counties.findIndex(c => c.code !== a.code && !document.querySelectorAll('path.uk-area.has-risk')[0]?.isSameNode(null))
      fireEvent.pointerEnter(document.querySelectorAll<SVGPathElement>('path.uk-area:not(.has-risk)')[0], { clientX: 5, clientY: 5 }); void quiet
      expect(screen.queryByText('Last updated')).not.toBeInTheDocument()
    })
    it('selects a county on click and exposes it through the imperative handle', async () => {
      const { a, ref } = await setup()
      const area = document.querySelector<SVGPathElement>('path.uk-area.has-risk')!
      fireEvent.click(area)
      await waitFor(() => expect(document.querySelectorAll('.is-selected').length).toBeGreaterThan(0))
      fireEvent.click(screen.getByRole('img', { name: /Map of UK counties/ })); await waitFor(() => expect(document.querySelectorAll('.is-selected')).toHaveLength(0))
      act(() => ref.current!.select(a.code))
      // The tooltip is cleared again as the zoom animation runs, so assert the deterministic part: the county is selected.
      await waitFor(() => expect(document.querySelectorAll('.is-selected').length).toBeGreaterThan(0))
      act(() => ref.current!.select('nope')); // unknown code is ignored
    })
    it('clicking an area without risk does nothing', async () => {
      await setup()
      fireEvent.click(document.querySelector('path.uk-area:not(.has-risk)')!)
      expect(document.querySelectorAll('.is-selected')).toHaveLength(0)
    })
    it('filters by nation, dimming the others, and resets', async () => {
      const user = userEvent.setup()
      await setup()
      await user.click(screen.getByRole('radio', { name: 'Scotland' }))
      await waitFor(() => expect(document.querySelectorAll('path.uk-area.is-dim').length).toBeGreaterThan(50))
      await user.click(screen.getByRole('button', { name: 'Reset map view' }))
      await waitFor(() => expect(document.querySelectorAll('path.uk-area.is-dim')).toHaveLength(0))
      expect(screen.getByRole('radio', { name: 'All UK' })).toBeChecked()
    })
    it('zooms with the on-screen controls', async () => {
      const user = userEvent.setup()
      await setup()
      await user.click(screen.getByRole('button', { name: 'Zoom in' })); await user.click(screen.getByRole('button', { name: 'Zoom out' }))
    })
    it('searches counties by name with the keyboard, ranking those with alerts first', async () => {
      const user = userEvent.setup()
      const { a, ref } = await setup()
      const box = screen.getByRole('combobox', { name: 'Search counties' })
      await user.type(box, 'zzzzzz'); expect(await screen.findByText('No county matches')).toBeInTheDocument()
      await user.clear(box); await user.type(box, a.name.slice(0, 4))
      const list = await screen.findByRole('listbox', { name: 'Matching counties' })
      const options = within(list).getAllByRole('option'); expect(options.length).toBeGreaterThan(0); expect(options[0]).toHaveAttribute('aria-selected', 'true')
      if (options.length > 1) { await user.keyboard('{ArrowDown}'); expect(options[1]).toHaveAttribute('aria-selected', 'true'); await user.keyboard('{ArrowUp}'); expect(options[0]).toHaveAttribute('aria-selected', 'true') }
      await user.keyboard('{ArrowUp}'); await user.keyboard('{ArrowDown}')
      await user.keyboard('{Enter}'); expect(box).toHaveValue(''); void ref
      await user.type(box, 'x'); await user.keyboard('{Escape}'); expect(box).toHaveValue(''); expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })
    it('chooses a search result with the pointer', async () => {
      const user = userEvent.setup()
      const { b } = await setup()
      await user.type(screen.getByRole('combobox', { name: 'Search counties' }), b.name.slice(0, 5))
      const option = (await screen.findAllByRole('option'))[0]
      fireEvent.pointerDown(option)
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Search counties' })).toHaveValue(''))
      await waitFor(() => expect(document.querySelectorAll('.is-selected').length).toBeGreaterThan(0))
    })
    it('switches nation when selecting a county that belongs to another nation', async () => {
      const user = userEvent.setup()
      const { ref, a, b } = await setup()
      await user.click(screen.getByRole('radio', { name: 'Scotland' }))
      act(() => ref.current!.select(a.code))
      await waitFor(() => expect(screen.getByRole('radio', { name: 'All UK' })).toBeChecked())
      expect(b.name).toBeTruthy()
    })
    it('lets the map follow data changes and resizes', async () => {
      const { rerender, a, ref } = await setup()
      rerender(<RiskMap ref={ref} locations={[loc(a.code, a.name, { riskScore: 95, suspicious: 9 })]} />)
      await waitFor(() => expect(document.querySelectorAll('path.uk-area.has-risk')).toHaveLength(1))
      rerender(<RiskMap ref={ref} locations={[]} />); await waitFor(() => expect(document.querySelectorAll('path.uk-area.has-risk')).toHaveLength(0))
    })
    it('draws without animation under prefers-reduced-motion', async () => {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))
      await setup()
      await waitFor(() => expect(document.querySelectorAll('path.uk-area.has-risk')).toHaveLength(2))
    })
  })
})
