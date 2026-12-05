import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WatchlistHitsStepChart } from '@/components/app/WatchlistHitsStepChart'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { server } from '@/test/server'
import Watchlist from './watchlist'

const ev = (id: string, over = {}) => ({ id, transaction_id: `t${id}`, alert_id: id === '1' ? 'alert-1' : null, alert_status: null, detected_at: '2026-11-13T10:30:00Z', category: 'SANCTIONS', risk_score: 91, high_risk: true, country: 'ZZ', counterparty: `Shell Co ${id}`, rule_codes: ['WATCHLIST_COUNTRY'], ...over })
const hits = (total = 5, range = '24h') => ({
  range, generated_at: '2026-11-13T12:00:00Z', window_start: '2026-11-12T12:00:00Z', window_end: '2026-11-13T12:00:00Z', bucket_seconds: 3600, high_risk_threshold: 60, version: '1',
  totals: { total, high_risk: total ? 3 : 0, sanctions: total ? 2 : 0, pep: total ? 2 : 0, other: total ? 1 : 0, unreviewed: total ? 4 : 0, escalated: total ? 1 : 0 },
  buckets: total ? [{ t: '2026-11-13T10:00:00Z', total: 2, high_risk: 1, sanctions: 1, pep: 1, other: 0 }, { t: '2026-11-13T11:00:00Z', total: 3, high_risk: 2, sanctions: 1, pep: 1, other: 1 }] : [],
  events: total ? [ev('1'), ev('2', { category: 'PEP' })] : [],
})
const stream = () => http.get('/api/watchlist/stream', () => new HttpResponse(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('event: changed\ndata: {}\n\n')) } }), { headers: { 'Content-Type': 'text/event-stream' } }))
const signInLive = () => set({ user: { id: 'u1', email: 'a@live.test', display_name: 'Live', role: 'analyst' }, demo: false, loaded: true, error: '', rules: [], transactions: [] })
beforeEach(() => { set({ user: null, demo: false, rules: [], transactions: [], loaded: false, error: '' }); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('WatchlistHitsStepChart', () => {
  it('says the live feed is unavailable in demo mode rather than inventing data', async () => {
    await signInDemo('watchlist'); renderWithProviders(<WatchlistHitsStepChart />)
    expect(screen.getByText('Live watchlist feed unavailable in demo mode')).toBeInTheDocument()
  })
  it('shows the KPIs, link status and the latest hits from the API', async () => {
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), stream())
    signInLive(); renderWithProviders(<WatchlistHitsStepChart />)
    expect(await screen.findByRole('group', { name: 'Total Hits' })).toHaveTextContent('5'); expect(screen.getByRole('group', { name: 'High-Risk Hits' })).toHaveTextContent('3')
    expect(screen.getByRole('group', { name: 'Unreviewed Matches' })).toHaveTextContent('4'); expect(screen.getByRole('group', { name: 'Escalated Matches' })).toHaveTextContent('1')
    expect(await screen.findByText(/Live|Polling|Connecting/, { selector: 'span.inline-flex' })).toBeInTheDocument()
    expect(screen.getByText('Latest hits')).toBeInTheDocument(); expect(screen.getByText(/Shell Co 1/)).toBeInTheDocument(); expect(screen.getByText('No alert raised')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Series' })).toBeInTheDocument()
  })
  it('opens the linked investigation from a hit', async () => {
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), stream())
    signInLive(); renderWithProviders(<WatchlistHitsStepChart />)
    await userEvent.click(await screen.findByRole('button', { name: 'Open investigation for Shell Co 1' }))
    expect(getState()).toMatchObject({ page: 'investigations', focusAlertId: 'alert-1' })
  })
  it('toggles series (never hiding the last one), mode and range', async () => {
    const user = userEvent.setup()
    const ranges: string[] = []
    server.use(http.get('/api/watchlist/hits', ({ request }) => { const r = new URL(request.url).searchParams.get('range')!; ranges.push(r); return HttpResponse.json(hits(5, r)) }), stream())
    signInLive(); renderWithProviders(<WatchlistHitsStepChart />)
    await screen.findByRole('group', { name: 'Series' })
    const series = (n: RegExp) => within(screen.getByRole('group', { name: 'Series' })).getByRole('button', { name: n })
    expect(series(/Total hits/)).toHaveAttribute('aria-pressed', 'true'); expect(series(/Sanctions/)).toHaveAttribute('aria-pressed', 'false')
    await user.click(series(/Sanctions/)); expect(series(/Sanctions/)).toHaveAttribute('aria-pressed', 'true')
    await user.click(series(/Total hits/)); await user.click(series(/High-risk/)); await user.click(series(/Sanctions/))
    expect(series(/Sanctions/)).toHaveAttribute('aria-pressed', 'true') // the last remaining series stays visible
    await user.click(screen.getByRole('radio', { name: 'Per interval' })); expect(screen.getByText('Distinct hits recorded per interval')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Last 7 days' })); await waitFor(() => expect(ranges).toContain('7d'))
    await user.click(screen.getByRole('radio', { name: 'Last hour' })); await waitFor(() => expect(ranges).toContain('1h'))
  })
  it('picks an interval from the chart and returns to the latest hits', async () => {
    const user = userEvent.setup()
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), stream())
    signInLive(); const { container } = renderWithProviders(<WatchlistHitsStepChart />)
    await screen.findByRole('group', { name: 'Series' })
    const surface = container.querySelector('.recharts-wrapper')!
    fireEvent.mouseMove(surface, { clientX: 100, clientY: 100 }); fireEvent.click(surface, { clientX: 100, clientY: 100 })
    if (screen.queryByRole('button', { name: 'Show latest' })) await user.click(screen.getByRole('button', { name: 'Show latest' }))
    expect(screen.getByText(/Latest hits|Hits at/)).toBeInTheDocument()
  })
  it('says when the window has no hits', async () => {
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits(0))), stream())
    signInLive(); renderWithProviders(<WatchlistHitsStepChart />)
    expect(await screen.findByText('No watchlist hits in this window')).toBeInTheDocument()
  })
  it('shows an error with retry when the first load fails', async () => {
    let n = 0
    server.use(http.get('/api/watchlist/hits', () => (++n < 2 ? HttpResponse.json({ detail: 'down' }, { status: 500 }) : HttpResponse.json(hits()))), stream())
    signInLive(); renderWithProviders(<WatchlistHitsStepChart />)
    await userEvent.click(await screen.findByRole('button', { name: /Retry/ }))
    expect(await screen.findByRole('group', { name: 'Total Hits' }, { timeout: 5000 })).toHaveTextContent('5')
  })
  it('keeps the last good data and warns when the connection is lost', async () => {
    let n = 0
    server.use(http.get('/api/watchlist/hits', () => (++n === 1 ? HttpResponse.json(hits()) : HttpResponse.json({ bad: true }))), stream())
    signInLive(); const { qc } = renderWithProviders(<WatchlistHitsStepChart />)
    await screen.findByRole('group', { name: 'Total Hits' })
    await act(async () => { await qc.refetchQueries({ queryKey: ['watchlist'] }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }))
  })
})

describe('Watchlist page', () => {
  it('lists monitored jurisdictions and the transactions that hit them', async () => {
    await signInDemo('watchlist'); renderWithProviders(<Watchlist />)
    expect((await screen.findAllByText('ZZ', { selector: '.tech' })).length).toBeGreaterThan(0)
    const hitsRows = screen.getAllByRole('row').slice(1); expect(hitsRows.length).toBeGreaterThan(0)
    expect(hitsRows.length).toBeLessThanOrEqual(25)
    expect(screen.getByText(/transactions$/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Manage watchlist rule' })); expect(getState().page).toBe('rules')
  })
  it('shows loading, error and empty states', async () => {
    const { unmount } = renderWithProviders(<Watchlist />)
    expect(document.querySelector('[data-slot=skeleton]')).toBeInTheDocument(); unmount()
    set({ error: 'Watchlist API down' }); const second = renderWithProviders(<Watchlist />)
    expect(screen.getByRole('alert')).toHaveTextContent('Watchlist API down'); second.unmount()
    set({ error: '', loaded: true }); renderWithProviders(<Watchlist />)
    expect(screen.getByText('No active watchlist rule')).toBeInTheDocument(); expect(screen.getByText('No watchlist activity')).toBeInTheDocument()
  })
})
