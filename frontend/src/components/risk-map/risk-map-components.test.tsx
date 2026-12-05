import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { loadGeo, type GeoIndex } from '@/lib/countyRisk'
import { api, getState } from '@/store/app'
import { mapControl, mapGLModule } from '@/test/mockMapGL'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import type { RiskEvent, RiskMapData } from '@/types'
import { CountyDetailsPanel } from './CountyDetailsPanel'
import { CountyRiskLayer } from './CountyRiskLayer'
import { LiveMapStatus } from './LiveMapStatus'
import { MapFilterToolbar } from './MapFilterToolbar'
import { MapZoomControls } from './MapZoomControls'
import { RiskMarkerLayer } from './RiskMarkerLayer'
import { RiskTooltip } from './RiskTooltip'
import { UKRiskMap, type UKRiskMapHandle } from './UKRiskMap'
import { aggregate, areaCollection, countyCollection, DEFAULT_FILTERS, EMPTY_AGG, exposureLabel, featureBounds, ukMask, type Aggregate } from './model'
import { useRiskMapData, type Feed } from './use-risk-map-data'

vi.mock('react-map-gl/maplibre', async () => (await import('@/test/mockMapGL')).mapGLModule)
void mapGLModule

let geo: GeoIndex
const ev = (code: string, score: number, over: Partial<RiskEvent> = {}): RiskEvent => ({
  alert_id: `a-${code}-${score}`, transaction_id: `t-${code}-${score}`, la_code: code, risk_score: score, status: 'OPEN', amount: '1000.00', currency: 'GBP', direction: 'DEBIT', counterparty: 'Meridian Goods',
  occurred_at: '2026-11-13T10:00:00Z', updated_at: '2026-11-13T10:30:00Z', location_basis: 'account_local_authority', ...over,
})
const feed = (over: Partial<Feed> = {}): Feed => ({ data: { threshold: 60, generated_at: '', version: '1', unlocated: 0, events: [] } as RiskMapData, status: 'live', error: '', lastSync: new Date('2026-11-13T10:00:00Z'), reload: vi.fn(), ...over })

beforeEach(async () => { geo = await loadGeo(); mapControl.reset() })
afterEach(() => vi.unstubAllGlobals())

describe('model helpers', () => {
  it('builds the map layers from the aggregate', () => {
    const [a, b] = geo.counties
    const agg = aggregate(geo, [ev(a.code, 90), ev(a.code, 65), ev(b.code, 72, { currency: 'USD' })], DEFAULT_FILTERS)
    const cc = countyCollection(geo, agg)
    expect(cc.features).toHaveLength(geo.counties.length)
    expect(cc.features.find(f => f.properties.code === a.code)!.properties).toMatchObject({ alerts: 2, maxScore: 90, band: 'critical' })
    expect(cc.features.find(f => f.properties.code === 'nope')).toBeUndefined(); expect(cc.features.filter(f => f.properties.band === 'none').length).toBe(geo.counties.length - 2)
    const areas = areaCollection(agg); expect(areas.features).toHaveLength(2); expect(areas.features[0].geometry.type).toBe('Point')
    expect(featureBounds(a.feature)[0]).toHaveLength(2)
    expect(ukMask(geo).geometry.type).toBe('Polygon'); expect((ukMask(geo).geometry as GeoJSON.Polygon).coordinates.length).toBeGreaterThan(5)
  })
  it('filters by nation and band, and sorts counties by severity', () => {
    const england = geo.counties.find(c => c.nation === 'England')!, scotland = geo.counties.find(c => c.nation === 'Scotland')!
    const events = [ev(england.code, 62), ev(scotland.code, 90), ev(scotland.code, 75, { updated_at: '2026-11-13T11:00:00Z' }), ev(scotland.code, 75, { updated_at: '2026-11-13T09:00:00Z', alert_id: 'older' })]
    const scot = aggregate(geo, events, { nation: 'Scotland', bands: ['medium-high', 'high', 'critical'] })
    expect(scot.counties.map(c => c.code)).toEqual([scotland.code]); expect(scot.counties[0].events[0].risk_score).toBe(90)
    expect(scot.counties[0].events.filter(e => e.risk_score === 75)[0].updated_at).toBe('2026-11-13T11:00:00Z')
    const all = aggregate(geo, events, DEFAULT_FILTERS); expect(all.counties[0].code).toBe(scotland.code)
    const tie = aggregate(geo, [ev(england.code, 90), ev(scotland.code, 90), ev(scotland.code, 88)], DEFAULT_FILTERS); expect(tie.counties[0].code).toBe(scotland.code)
  })
  it('formats exposure including other currencies', () => {
    expect(exposureLabel({ GBP: 1234.4 })).toBe('£1,234'); expect(exposureLabel({ USD: 5, EUR: 2 })).toBe('£0 + USD, EUR'); expect(exposureLabel({})).toBe('£0')
  })
})

describe('MapFilterToolbar', () => {
  it('switches nation and toggles bands but never filters everything out', async () => {
    const onChange = vi.fn(); const user = userEvent.setup()
    const { rerender } = render(<MapFilterToolbar filters={DEFAULT_FILTERS} onChange={onChange} />)
    expect(screen.getByRole('radio', { name: 'All UK' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('radio', { name: 'Wales' })); expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, nation: 'Wales' })
    await user.click(screen.getByRole('button', { name: /^High/ })); expect(onChange).toHaveBeenLastCalledWith({ nation: 'All', bands: ['medium-high', 'critical'] })
    rerender(<MapFilterToolbar filters={{ nation: 'All', bands: ['critical'] }} onChange={onChange} />)
    onChange.mockClear(); await user.click(screen.getByRole('button', { name: /Critical/ })); expect(onChange).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Elevated/ })); expect(onChange).toHaveBeenLastCalledWith({ nation: 'All', bands: ['medium-high', 'critical'] })
    expect(screen.getByRole('button', { name: /Elevated/ })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('MapZoomControls', () => {
  it('fires each action and disables zoom at the limits', async () => {
    const h = { onZoomIn: vi.fn(), onZoomOut: vi.fn(), onReset: vi.fn() }; const user = userEvent.setup()
    const { rerender } = render(<MapZoomControls {...h} canZoomIn canZoomOut />)
    await user.click(screen.getByRole('button', { name: 'Zoom in' })); await user.click(screen.getByRole('button', { name: 'Zoom out' })); await user.click(screen.getByRole('button', { name: 'Reset map view' }))
    expect(h.onZoomIn).toHaveBeenCalled(); expect(h.onZoomOut).toHaveBeenCalled(); expect(h.onReset).toHaveBeenCalled()
    rerender(<MapZoomControls {...h} canZoomIn={false} canZoomOut={false} />)
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  })
})

describe('RiskTooltip', () => {
  it('renders nothing without a hover', () => { const { container } = render(<RiskTooltip hover={null} width={800} height={500} />); expect(container).toBeEmptyDOMElement() })
  it('describes a risky area with its band, and an area without alerts', () => {
    const { rerender } = render(<RiskTooltip hover={{ x: 100, y: 300, title: 'Leeds', subtitle: 'Local authority', alerts: 1, maxScore: 90, note: 'Area-level' }} width={800} height={500} />)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Leeds'); expect(screen.getByRole('tooltip')).toHaveTextContent('1 alert · Critical · max 90'); expect(screen.getByText('Area-level')).toBeInTheDocument()
    rerender(<RiskTooltip hover={{ x: 100, y: 300, title: 'Leeds', alerts: 3, maxScore: 65 }} width={800} height={500} />); expect(screen.getByRole('tooltip')).toHaveTextContent('3 alerts · Elevated')
    rerender(<RiskTooltip hover={{ x: 100, y: 300, title: 'Quiet', subtitle: 'No alerts at 60+', alerts: 0 }} width={800} height={500} />); expect(screen.getByRole('tooltip')).not.toHaveTextContent('max')
  })
  it('flips to stay inside the map near its edges', () => {
    const { rerender } = render(<RiskTooltip hover={{ x: 700, y: 20, title: 'Edge' }} width={800} height={500} />)
    const near = screen.getByRole('tooltip'); expect(near.style.left).toBe('482px'); expect(near.style.transform).toBe('')
    rerender(<RiskTooltip hover={{ x: 20, y: 450, title: 'Edge' }} width={800} height={500} />); expect(screen.getByRole('tooltip').style.top).toBe('400px')
  })
})

describe('LiveMapStatus', () => {
  const totals = { alerts: 4, exposure: { GBP: 2500.4, USD: 10 }, maxScore: 91, lastUpdated: '2026-11-13T10:00:00Z' }
  it('reports live totals, other currencies and unlocated alerts', async () => {
    renderWithProviders(<LiveMapStatus feed={feed()} totals={totals} unlocated={2} threshold={60} />)
    expect(screen.getByText('Live')).toBeInTheDocument(); expect(screen.getByText(/Synced/)).toBeInTheDocument(); expect(screen.getByText('Alerts 60+')).toBeInTheDocument()
    expect(await screen.findByText('£2,500')).toBeInTheDocument(); expect(screen.getByText(/\+other/)).toBeInTheDocument(); expect(screen.getByText(/2 alerts not plotted/)).toBeInTheDocument()
  })
  it('handles an empty feed, connection loss and a single unlocated alert', () => {
    const empty = { alerts: 0, exposure: {}, maxScore: 0, lastUpdated: null }
    const { rerender } = renderWithProviders(<LiveMapStatus feed={feed({ status: 'loading', lastSync: null })} totals={empty} unlocated={1} threshold={60} />)
    expect(screen.getByText('Connecting')).toBeInTheDocument(); expect(screen.getByText('Not yet synced')).toBeInTheDocument(); expect(screen.getAllByText('—')).toHaveLength(2); expect(screen.getByText(/1 alert not plotted/)).toBeInTheDocument()
    rerender(<LiveMapStatus feed={feed({ status: 'error' })} totals={empty} unlocated={0} threshold={60} />); expect(screen.getByText('Connection lost')).toBeInTheDocument(); expect(screen.queryByText(/not plotted/)).not.toBeInTheDocument()
  })
})

describe('CountyDetailsPanel', () => {
  const county = () => geo.counties.find(c => c.nation === 'England')!
  it('says so when the county has no alerts under the current filters, and closes', async () => {
    const onClose = vi.fn()
    render(<CountyDetailsPanel county={county()} agg={undefined} onClose={onClose} onArea={vi.fn()} />)
    expect(screen.getByText(/No active alerts scoring 60 or above/)).toBeInTheDocument(); await userEvent.click(screen.getByRole('button', { name: 'Close details' })); expect(onClose).toHaveBeenCalled()
  })
  it('shows the county summary, band split, local authorities and linked alerts', async () => {
    const c = county(); const events = Array.from({ length: 10 }, (_, i) => ev(c.code, 60 + i * 4, { alert_id: `a${i}`, counterparty: `Shop ${i}` }))
    const agg = aggregate(geo, events, DEFAULT_FILTERS).byCounty.get(c.code)!
    const onArea = vi.fn(); renderWithProviders(<CountyDetailsPanel county={c} agg={agg} onClose={vi.fn()} onArea={onArea} />)
    expect(screen.getByRole('complementary', { name: `${c.name} risk details` })).toBeInTheDocument()
    expect(await screen.findByText('£10,000')).toBeInTheDocument(); expect(screen.getByText(/Showing the 8 highest of 10/)).toBeInTheDocument()
    expect(screen.getByLabelText('Alerts by risk band')).toBeInTheDocument(); expect(screen.getByText(/Elevated \d/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: new RegExp(agg.areas[0].name) })); expect(onArea).toHaveBeenCalledWith(agg.areas[0].code)
    await userEvent.click(screen.getAllByRole('button', { name: /Shop/ })[0]); expect(getState().page).toBe('investigations')
  })
  it('omits the local-authority section and the truncation note when there is nothing to show', () => {
    const c = county(); const agg = { ...aggregate(geo, [ev(c.code, 70)], DEFAULT_FILTERS).byCounty.get(c.code)!, areas: [] }
    renderWithProviders(<CountyDetailsPanel county={c} agg={agg} onClose={vi.fn()} onArea={vi.fn()} />)
    expect(screen.queryByText('Local authorities')).not.toBeInTheDocument(); expect(screen.queryByText(/Showing the 8/)).not.toBeInTheDocument()
  })
})

describe('layers', () => {
  it('draw the boundary layers beneath the labels and highlight the selected and hovered county', () => {
    const agg = aggregate(geo, [ev(geo.counties[0].code, 70)], DEFAULT_FILTERS)
    const { container } = render(<CountyRiskLayer counties={countyCollection(geo, agg)} localAuthorities={geo.localAuthorities} nations={geo.nations} mask={ukMask(geo)} selected="E1" hover="E2" />)
    for (const id of ['county-fill', 'county-hover', 'county-line', 'county-selected-fill', 'county-selected-line', 'ltla-line', 'nation-line']) expect(container.querySelector(`[data-layer="${id}"]`)).toBeInTheDocument()
    expect(container.querySelector('[data-layer=county-selected-fill]')!.getAttribute('data-filter')).toContain('E1'); expect(container.querySelector('[data-layer=county-hover]')!.getAttribute('data-filter')).toContain('E2')
    expect(container.querySelector('[data-layer=county-fill]')).toHaveAttribute('data-before', 'road-label')
  })
  it('tolerates no selection or hover', () => {
    const { container } = render(<CountyRiskLayer counties={countyCollection(geo, EMPTY_AGG)} localAuthorities={geo.localAuthorities} nations={geo.nations} mask={ukMask(geo)} selected={null} hover={null} />)
    expect(container.querySelector('[data-layer=county-hover]')!.getAttribute('data-filter')).toContain('""')
  })
  it('draws clustered markers with a counter and highlights the selected area', () => {
    const agg = aggregate(geo, [ev(geo.counties[0].code, 70)], DEFAULT_FILTERS)
    const { container, rerender } = render(<RiskMarkerLayer areas={areaCollection(agg)} selectedArea="X1" />)
    for (const id of ['risk-clusters', 'risk-cluster-count', 'risk-points', 'risk-point-count']) expect(container.querySelector(`[data-layer="${id}"]`)).toBeInTheDocument()
    expect(container.querySelector('[data-source=risk-areas]')).toHaveAttribute('data-features', '1')
    rerender(<RiskMarkerLayer areas={areaCollection(EMPTY_AGG)} selectedArea={null} />); expect(container.querySelector('[data-source=risk-areas]')).toHaveAttribute('data-features', '0')
  })
})

describe('useRiskMapData', () => {
  const data = (version: string): RiskMapData => ({ threshold: 60, generated_at: '', version, unlocated: 0, events: [] })
  it('loads the feed, and only replaces data (and refreshes the store) when the version changes', async () => {
    await signInDemo('map')
    const spy = vi.spyOn(api(), 'riskMap').mockResolvedValueOnce(data('1')).mockResolvedValueOnce(data('1')).mockResolvedValue(data('2'))
    const { result, unmount } = renderHook(() => useRiskMapData())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('live')); const first = result.current.data
    act(() => result.current.reload()); await waitFor(() => expect(spy).toHaveBeenCalledTimes(2)); expect(result.current.data).toBe(first)
    act(() => result.current.reload()); await waitFor(() => expect(result.current.data?.version).toBe('2')); expect(result.current.lastSync).toBeInstanceOf(Date)
    unmount()
  })
  it('reports a failure, keeps any previous data and recovers on reload', async () => {
    await signInDemo('map')
    const spy = vi.spyOn(api(), 'riskMap').mockRejectedValueOnce(new Error('feed down')).mockRejectedValueOnce('x').mockResolvedValue(data('1'))
    const { result, unmount } = renderHook(() => useRiskMapData())
    await waitFor(() => expect(result.current.status).toBe('error')); expect(result.current.error).toBe('feed down')
    act(() => result.current.reload()); await waitFor(() => expect(result.current.error).toBe('Risk map feed failed'))
    act(() => result.current.reload()); await waitFor(() => expect(result.current.status).toBe('live')); expect(result.current.error).toBe(''); expect(spy).toHaveBeenCalledTimes(3)
    unmount()
  })
  it('polls while the tab is visible and stops after unmount', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await signInDemo('map')
    const spy = vi.spyOn(api(), 'riskMap').mockResolvedValue(data('1'))
    const { unmount } = renderHook(() => useRiskMapData())
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) }); expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true); const n = spy.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) }); expect(spy).toHaveBeenCalledTimes(n); hidden.mockReturnValue(false)
    unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(10000) }); expect(spy).toHaveBeenCalledTimes(n)
    vi.useRealTimers()
  })
})

describe('UKRiskMap', () => {
  const setup = (over: { feed?: Feed; geoError?: string; withGeo?: boolean; agg?: Aggregate; filters?: typeof DEFAULT_FILTERS } = {}) => {
    const england = geo.counties.find(c => c.nation === 'England')!
    const agg = over.agg ?? aggregate(geo, [ev(england.code, 90), ev(england.code, 72)], DEFAULT_FILTERS)
    const ref = createRef<UKRiskMapHandle>(); const onFilters = vi.fn()
    const utils = renderWithProviders(<UKRiskMap ref={ref} geo={over.withGeo === false ? undefined : geo} geoError={over.geoError} feed={over.feed ?? feed()} agg={agg} filters={over.filters ?? DEFAULT_FILTERS} onFilters={onFilters} />)
    return { ...utils, ref, onFilters, agg, england }
  }
  const load = () => act(() => mapControl.props.onLoad())
  const click = (layer: string, props: Record<string, unknown> = {}, geometry: unknown = { type: 'Point', coordinates: [-1.5, 53.8] }) =>
    act(async () => { await mapControl.props.onClick({ features: [{ layer: { id: layer }, properties: props, geometry }] }) })
  const move = (layer: string | null, props: Record<string, unknown> = {}) => act(() => mapControl.props.onMouseMove({ point: { x: 120, y: 200 }, features: layer ? [{ layer: { id: layer }, properties: props }] : [] }))

  it('shows a loading overlay until the map has loaded, then enables interaction with the data layers', () => {
    setup()
    expect(screen.getByRole('status')).toHaveTextContent('Loading map…'); expect(screen.getByTestId('map')).not.toHaveAttribute('data-interactive')
    load()
    expect(screen.queryByText('Loading map…')).not.toBeInTheDocument(); expect(screen.getByTestId('map').getAttribute('data-interactive')).toContain('county-fill')
    expect(screen.getByRole('region', { name: 'UK fraud risk map' })).toBeInTheDocument(); expect(screen.getByTestId('attribution')).toHaveTextContent('Boundaries: ONS')
  })
  it('hides the data layers until the boundaries have loaded', () => {
    const { container } = setup({ withGeo: false }); expect(container.querySelector('[data-source=ons-counties]')).not.toBeInTheDocument(); expect(container.querySelector('[data-source=risk-areas]')).not.toBeInTheDocument()
  })
  it('focuses the highest-risk county once the first data arrives, but never after the analyst has moved the map', () => {
    setup(); load()
    expect(mapControl.map.fitBounds).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ maxZoom: 9 }))
    mapControl.reset(); setup({ feed: feed({ status: 'loading', data: null }) }); load(); expect(mapControl.map.fitBounds).not.toHaveBeenCalled()
    mapControl.reset(); setup(); act(() => mapControl.props.onMoveStart({ originalEvent: new Event('wheel') })); load(); expect(mapControl.map.fitBounds).not.toHaveBeenCalled()
    mapControl.reset(); setup(); act(() => mapControl.props.onMoveStart({})); load(); expect(mapControl.map.fitBounds).toHaveBeenCalled()
  })
  it('does not move the map when there is nothing to focus', () => {
    setup({ agg: EMPTY_AGG }); load(); expect(mapControl.map.fitBounds).not.toHaveBeenCalled()
    expect(screen.getByText(/No active alerts scoring 60\+ match the current filters/)).toBeInTheDocument()
  })
  it('zooms with the controls and disables them at the zoom limits', async () => {
    const user = userEvent.setup(); setup(); load()
    await user.click(screen.getByRole('button', { name: 'Zoom in' })); await user.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(mapControl.map.zoomIn).toHaveBeenCalled(); expect(mapControl.map.zoomOut).toHaveBeenCalled()
    act(() => mapControl.props.onMove({ viewState: { zoom: 17.5 } })); expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled()
    act(() => mapControl.props.onMove({ viewState: { zoom: 4.4 } })); expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
    mapControl.map.fitBounds.mockClear(); await user.click(screen.getByRole('button', { name: 'Reset map view' })); expect(mapControl.map.fitBounds).toHaveBeenCalled()
  })
  it('selecting a county opens its panel, which can be closed', async () => {
    const { england } = setup(); load()
    await click('county-fill', { code: england.code })
    expect(screen.getByRole('complementary', { name: `${england.name} risk details` })).toBeInTheDocument(); expect(mapControl.map.fitBounds).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ maxZoom: 11 }))
    await userEvent.click(screen.getByRole('button', { name: 'Close details' })); expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })
  it('expands a cluster to the zoom the source suggests', async () => {
    setup(); load(); await click('risk-clusters', { cluster_id: 7 }, { type: 'Point', coordinates: [-2, 54] })
    expect(mapControl.map.getSource).toHaveBeenCalledWith('risk-areas'); expect(mapControl.map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-2, 54], zoom: 8.3 }))
  })
  it('flies to a local authority marker and shows its county panel', async () => {
    const { agg, england } = setup(); load(); const area = agg.areas[0]
    await click('risk-points', { code: area.code }); expect(mapControl.map.flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: area.lonlat }))
    expect(screen.getByRole('complementary', { name: `${england.name} risk details` })).toBeInTheDocument()
    mapControl.map.flyTo.mockClear(); await click('risk-points', { code: 'unknown' }); expect(mapControl.map.flyTo).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('complementary')).getAllByRole('button').find(b => b.textContent!.includes(area.name))!)
  })
  it('flies to a clicked city or town label, and ignores clicks on nothing', async () => {
    setup(); load()
    await click('place-city', {}, { type: 'Point', coordinates: [1, 2] }); expect(mapControl.map.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [1, 2], zoom: 12.5 }))
    await click('place-town', {}, { type: 'Point', coordinates: [3, 4] }); expect(mapControl.map.flyTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [3, 4], zoom: 12 }))
    mapControl.map.flyTo.mockClear(); await act(async () => { await mapControl.props.onClick({ features: [] }) }); expect(mapControl.map.flyTo).not.toHaveBeenCalled()
  })
  it('describes what is under the pointer', async () => {
    setup(); load()
    await move('risk-clusters', { count: 5, point_count: 3, maxScore: 90 }); expect(screen.getByRole('tooltip')).toHaveTextContent('5 alerts'); expect(screen.getByRole('tooltip')).toHaveTextContent('3 local authorities'); expect(screen.getByRole('tooltip')).toHaveTextContent('Click to expand')
    expect(screen.getByTestId('map')).toHaveAttribute('data-cursor', 'pointer')
    await move('risk-points', { name: 'Leeds', alerts: 2, maxScore: 75 }); expect(screen.getByRole('tooltip')).toHaveTextContent('Leeds'); expect(screen.getByRole('tooltip')).toHaveTextContent('Area-level position')
    await move('county-fill', { name: 'Kent', alerts: 0, code: 'E1' }); expect(screen.getByRole('tooltip')).toHaveTextContent('No alerts at 60+')
    await move('county-fill', { name: 'Kent', alerts: 4, maxScore: 88, code: 'E1' }); expect(screen.getByRole('tooltip')).not.toHaveTextContent('No alerts')
    await move('place-city'); expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await move(null); expect(screen.getByTestId('map')).toHaveAttribute('data-cursor', '')
    await move('risk-points', { name: 'Leeds', alerts: 1, maxScore: 70 }); act(() => mapControl.props.onMouseLeave()); expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })
  it('exposes select() so the ranked list can focus a county', () => {
    const { ref, england } = setup(); load()
    act(() => ref.current!.select(england.code)); expect(screen.getByRole('complementary')).toBeInTheDocument()
    act(() => ref.current!.select('nope')); expect(mapControl.map.fitBounds).toHaveBeenCalled()
  })
  it('uses instant movement under reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))
    const { ref, england } = setup(); load(); act(() => ref.current!.select(england.code))
    expect(mapControl.map.fitBounds).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ duration: 0 }))
  })

  describe('banners', () => {
    it('reports a feed error with a retry, whether or not older data exists', async () => {
      const f = feed({ status: 'error', error: 'timeout' }); setup({ feed: f }); load()
      expect(screen.getByRole('alert')).toHaveTextContent('Live updates paused: timeout')
      await userEvent.click(screen.getByRole('button', { name: /Retry/ })); expect(f.reload).toHaveBeenCalled()
    })
    it('says risk data is unavailable when there was never any', () => {
      setup({ feed: feed({ status: 'error', error: 'down', data: null }) }); load(); expect(screen.getByRole('alert')).toHaveTextContent('Risk data unavailable: down')
    })
    it('explains missing boundary data and hides the empty-state banner', () => {
      setup({ geoError: 'Boundary file returned 500', agg: EMPTY_AGG }); load()
      expect(screen.getByRole('alert')).toHaveTextContent('Boundary data could not be loaded'); expect(screen.queryByText(/No active alerts scoring/)).not.toBeInTheDocument()
    })
    it('warns about failed basemap tiles and clears the warning when the map is idle again', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      setup(); load(); act(() => mapControl.props.onError({ error: new Error('tile 404') })); expect(screen.getByRole('alert')).toHaveTextContent('basemap tiles failed')
      act(() => mapControl.props.onIdle()); expect(screen.queryByText(/basemap tiles failed/)).not.toBeInTheDocument()
      act(() => mapControl.props.onError({})); expect(screen.getByText(/basemap tiles failed/)).toBeInTheDocument()
    })
    it('keeps showing the loading overlay while the first feed is loading', () => {
      setup({ feed: feed({ status: 'loading', data: null }) }); load(); expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Loading map…')
    })
  })
})
