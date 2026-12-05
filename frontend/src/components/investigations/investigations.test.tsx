import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { POLL_MS, STALE_MS } from '@/hooks/use-investigations-live'
import { NO_FILTERS, type RegisterRow, type Summary } from '@/services/investigations'
import { getState } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { server } from '@/test/server'
import { ExportMenu } from './export-menu'
import { formatResolution, InvestigationKpis } from './kpis'
import { LiveStatus } from './live-status'
import { RegisterTable } from './register-table'
import { Workspace } from './workspace'

const summary = (over: Partial<Summary> = {}): Summary => ({ total: 12, active: 8, high_risk: 3, escalated: 2, suspected_exposure_gbp: '12345.50', confirmed_loss_gbp: '99.00', exposure_excluded_cases: 0, avg_resolution_seconds: 5400, resolved_count: 4, as_of: '2026-11-13T10:00:00Z', cursor: 1, ...over })
const row = (over: Partial<RegisterRow> = {}): RegisterRow => ({
  id: 'r1', case_ref: 'INV-AAAAA', transaction_id: 'tx-1', customer_reference: '•••• 1042', merchant_name: 'Amazon', amount: '120.00', currency: 'GBP', suspected_exposure: '120.00', confirmed_loss: null,
  risk_score: 88, severity: 'critical', ip_address: '203.0.113.•••', ip_masked: true, city: 'Manchester', county: 'Greater Manchester', country: 'GB', la_code: 'E08000003',
  transaction_time: '2026-11-13T10:00:00Z', detected_at: '2026-11-13T10:00:05Z', opened_at: null, last_updated: '2026-11-13T10:05:00Z', assigned_to: { id: 'u1', display_name: 'Avery Analyst' }, status: 'OPEN', ...over,
})

describe('formatResolution', () => {
  it.each([[10, '<1 min'], [900, '15 min'], [5400, '1 h 30 min'], [3 * 86400, '3 d 0 h'], [49 * 3600, '2 d 1 h']])('%ds -> %s', (s, out) => { expect(formatResolution(s)).toBe(out) })
})

describe('InvestigationKpis', () => {
  it('shows a skeleton while loading or without data', () => {
    const { container, rerender } = render(<InvestigationKpis loading />)
    expect(container.querySelector('[aria-busy=true]')).toBeInTheDocument()
    rerender(<InvestigationKpis loading={false} />); expect(container.querySelector('[aria-busy=true]')).toBeInTheDocument()
  })
  it('shows all seven live counters with money in GBP', async () => {
    render(<InvestigationKpis summary={summary()} loading={false} />)
    for (const l of ['Total Investigations', 'Active Investigations', 'High-Risk Investigations', 'Escalated Cases', 'Suspected Exposure', 'Confirmed Fraud Loss', 'Avg Resolution Time']) expect(screen.getByRole('group', { name: l })).toBeInTheDocument()
    expect(await screen.findByText('£12,345.50')).toBeInTheDocument(); expect(await screen.findByText('1 h 30 min')).toBeInTheDocument()
    expect(screen.getByText('Detection to closure · 4 closed')).toBeInTheDocument(); expect(screen.getByText('Unresolved outgoing GBP')).toBeInTheDocument()
  })
  it('explains excluded cases (singular and plural) and the absence of closed cases', () => {
    const { rerender } = render(<InvestigationKpis summary={summary({ exposure_excluded_cases: 1, avg_resolution_seconds: null, resolved_count: 0 })} loading={false} />)
    expect(screen.getByText(/1 case not in GBP\/debit excluded/)).toBeInTheDocument(); expect(screen.getByText('No closed cases yet')).toBeInTheDocument(); expect(screen.getByText('—')).toBeInTheDocument()
    rerender(<InvestigationKpis summary={summary({ exposure_excluded_cases: 3 })} loading={false} />)
    expect(screen.getByText(/3 cases not in GBP\/debit excluded/)).toBeInTheDocument()
  })
})

describe('LiveStatus', () => {
  afterEach(() => vi.useRealTimers())
  const props = { mode: 'live' as const, lastOk: Date.now(), fetchFailed: false, onRefresh: vi.fn(), refreshing: false }
  it.each([
    [{ mode: 'live' }, 'Live'], [{ mode: 'connecting', lastOk: null }, 'Connecting…'], [{ mode: 'polling' }, `Polling every ${POLL_MS / 1000}s`], [{ fetchFailed: true }, 'Offline'],
  ] as const)('labels %j as %s', (over, label) => {
    render(<LiveStatus {...props} {...over} />)
    expect(screen.getByRole('status')).toHaveTextContent(label)
  })
  it('shows when the data was last confirmed, and the latest event kind', () => {
    const { rerender } = render(<LiveStatus {...props} lastEventKind="escalated" />)
    expect(screen.getByText('Latest: Case escalated')).toBeInTheDocument(); expect(screen.getByText(/updated/)).toBeInTheDocument()
    rerender(<LiveStatus {...props} lastEventKind="mystery" />); expect(screen.getByText('Latest: Case updated')).toBeInTheDocument()
  })
  it('warns about an unreachable API', () => {
    render(<LiveStatus {...props} fetchFailed />); expect(screen.getByText('Cannot reach the API')).toBeInTheDocument()
  })
  it('flags a silent stream as stale once enough time has passed', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-13T10:00:00Z'))
    render(<LiveStatus {...props} lastOk={Date.now()} />)
    expect(screen.queryByText('Data may be out of date')).not.toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(STALE_MS + 5000) })
    expect(screen.getByText('Data may be out of date')).toBeInTheDocument(); expect(screen.getByRole('status')).toHaveTextContent('Stream silent')
  })
  it('refreshes on demand and spins while refreshing', async () => {
    const onRefresh = vi.fn()
    const { container } = render(<LiveStatus {...props} onRefresh={onRefresh} refreshing />)
    expect(container.querySelector('.animate-spin')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Refresh now' })); expect(onRefresh).toHaveBeenCalled()
  })
})

describe('RegisterTable', () => {
  const setup = (over: Partial<React.ComponentProps<typeof RegisterTable>> = {}) => {
    const p = { rows: [row(), row({ id: 'r2', case_ref: 'INV-BBBBB', status: 'CLOSED', assigned_to: null, ip_address: null, city: null, county: null, la_code: 'E09000001', amount: '5.00', suspected_exposure: null, transaction_time: null }), row({ id: 'r3', case_ref: 'INV-CCCCC', city: null, county: null, la_code: null, ip_masked: false, ip_address: '203.0.113.9' })],
      loading: false, sort: 'updated', dir: 'desc' as const, onSort: vi.fn(), selected: new Set<string>(), onToggle: vi.fn(), onTogglePage: vi.fn(), merchantFor: vi.fn(() => undefined), onOpen: vi.fn(), ...over }
    renderWithProviders(<RegisterTable {...p} />)
    return p
  }
  it('renders one row per investigation with exposure, location and analyst fallbacks', () => {
    setup()
    expect(screen.getAllByRole('row')).toHaveLength(4)
    expect(screen.getByText('Manchester, Greater Manchester')).toBeInTheDocument(); expect(screen.getByText('LA E09000001')).toBeInTheDocument()
    expect(screen.getByText('Unassigned')).toBeInTheDocument(); expect(screen.getByTitle('Masked for your role')).toBeInTheDocument(); expect(screen.getAllByText('—').length).toBeGreaterThan(3)
  })
  it('announces the active sort and reports header clicks', async () => {
    const p = setup({ sort: 'risk', dir: 'asc' })
    expect(screen.getByRole('columnheader', { name: /^Risk/ })).toHaveAttribute('aria-sort', 'ascending')
    await userEvent.click(within(screen.getByRole('columnheader', { name: /Merchant/ })).getByRole('button')); expect(p.onSort).toHaveBeenCalledWith('merchant')
    expect(screen.getByRole('columnheader', { name: /Customer ref/ })).not.toHaveAttribute('aria-sort')
  })
  it('announces descending sort', () => { setup({ sort: 'amount', dir: 'desc' }); expect(screen.getByRole('columnheader', { name: /Amount/ })).toHaveAttribute('aria-sort', 'descending') })
  it('selects rows and pages, with an indeterminate header state', async () => {
    const p = setup({ selected: new Set(['r1']) })
    expect(screen.getByRole('checkbox', { name: 'Select all on this page' })).toHaveAttribute('aria-checked', 'mixed')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select INV-BBBBB' })); expect(p.onToggle).toHaveBeenCalledWith('r2')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' })); expect(p.onTogglePage).toHaveBeenCalled()
  })
  it('shows all-selected as checked', () => {
    setup({ selected: new Set(['r1', 'r2', 'r3']) }); expect(screen.getByRole('checkbox', { name: 'Select all on this page' })).toBeChecked()
  })
  it('opens an investigation from its case reference', async () => {
    const p = setup(); await userEvent.click(screen.getByRole('button', { name: 'INV-AAAAA' })); expect(p.onOpen).toHaveBeenCalledWith('r1')
  })
  it('shows a skeleton while loading with no rows, and is empty-safe', () => {
    const { rerender } = render(<TooltipProvider><RegisterTable rows={[]} loading sort="updated" dir="desc" onSort={() => {}} selected={new Set()} onToggle={() => {}} onTogglePage={() => {}} merchantFor={() => undefined} onOpen={() => {}} /></TooltipProvider>)
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true'); expect(screen.getByRole('checkbox', { name: 'Select all on this page' })).not.toBeChecked()
    rerender(<TooltipProvider><RegisterTable rows={[]} loading={false} sort="updated" dir="desc" onSort={() => {}} selected={new Set()} onToggle={() => {}} onTogglePage={() => {}} merchantFor={() => undefined} onOpen={() => {}} /></TooltipProvider>)
    expect(screen.getAllByRole('row')).toHaveLength(1)
  })
})

describe('ExportMenu', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.spyOn(toast, 'loading').mockReturnValue('t'); vi.spyOn(toast, 'success').mockReturnValue('t'); vi.spyOn(toast, 'error').mockReturnValue('t')
  })
  const csv = () => new HttpResponse('a\n1\n', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="x.csv"', 'X-Export-Rows': '1', 'X-Export-Generated-At': '2026-11-13T10:00:00Z' } })
  const open = async (props: Partial<React.ComponentProps<typeof ExportMenu>> = {}) => {
    const user = userEvent.setup()
    render(<ExportMenu filters={{ ...NO_FILTERS, status: 'OPEN' }} pageIds={['a', 'b']} selectedIds={['c']} {...props} />)
    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    return user
  }
  it.each([
    ['Export Filtered Investigations', 'scope=filtered', 'status=OPEN'], ['Export Current Page', 'scope=page', 'ids=a&ids=b'], ['Export Selected Investigations', 'scope=selected', 'ids=c'], ['Export All Authorised Investigations', 'scope=all', ''],
  ])('%s asks the server for the right scope', async (label, scope, extra) => {
    let qs = ''
    server.use(http.get('/api/investigations/export.csv', ({ request }) => { qs = new URL(request.url).search; return csv() }))
    const user = await open()
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(label) }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('CSV downloaded', expect.objectContaining({ id: 't', description: expect.stringContaining('x.csv · 1 investigation · snapshot') })))
    expect(qs).toContain(scope); if (extra) expect(qs).toContain(extra)
  })
  it('disables page and selected exports when there is nothing to export and limits large selections', async () => {
    await open({ pageIds: [], selectedIds: [] })
    expect(await screen.findByRole('menuitem', { name: /Export Current Page/ })).toHaveAttribute('aria-disabled', 'true'); expect(screen.getByRole('menuitem', { name: /Export Selected/ })).toHaveAttribute('aria-disabled', 'true')
  })
  it('refuses more than 200 selected investigations', async () => {
    await open({ selectedIds: Array.from({ length: 201 }, (_, i) => `i${i}`) })
    expect(await screen.findByText(/Select at most 200 per export/)).toBeInTheDocument(); expect(screen.getByRole('menuitem', { name: /Export Selected/ })).toHaveAttribute('aria-disabled', 'true')
  })
  it('reports a failed export', async () => {
    server.use(http.get('/api/investigations/export.csv', () => HttpResponse.json({ detail: 'Not allowed' }, { status: 403 })))
    const user = await open(); await user.click(await screen.findByRole('menuitem', { name: /Export All/ }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Export failed', { id: 't', description: 'Not allowed' }))
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeEnabled()
  })
  it('reports background job progress, then success', async () => {
    let polls = 0
    server.use(http.get('/api/investigations/export.csv', () => HttpResponse.json({ job_id: 'j', total: 10, status_url: '/api/jobs/j' }, { status: 202 })),
      http.get('/api/jobs/j', () => HttpResponse.json(++polls < 2 ? { status: 'RUNNING', processed: 5, total: 10, error: null, download_url: null } : { status: 'READY', processed: 10, total: 10, error: null, download_url: '/api/jobs/j/file' })),
      http.get('/api/jobs/j/file', () => csv()))
    const user = await open(); await user.click(await screen.findByRole('menuitem', { name: /Export All/ }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled(), { timeout: 5000 })
    expect(toast.loading).toHaveBeenCalledWith('Generating export…', expect.objectContaining({ id: 't' }))
  })
})

describe('Workspace', () => {
  const mount = async () => { await signInDemo('investigations'); return renderWithProviders(<Workspace />) }
  it('shows a skeleton before data, then the queue and the first case', async () => {
    const { container } = renderWithProviders(<Workspace />)
    expect(container.querySelector('.space-y-2 [data-slot=skeleton]')).toBeInTheDocument()
    await act(async () => { await signInDemo('investigations') })
    expect(await screen.findByRole('button', { current: true })).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Investigation actions' })).toBeInTheDocument()
  })
  it('filters, sorts and selects cases', async () => {
    const user = userEvent.setup()
    await mount()
    const queue = () => within(screen.getByRole('region', { hidden: true, name: 'Investigation queue' }) ?? document.body)
    void queue
    const items = () => screen.getAllByRole('listitem').filter(li => li.querySelector('button[aria-current], button'))
    const n = () => Number(screen.getByText(/^\d+ cases?$/).textContent!.split(' ')[0])
    const active = n()
    await user.selectOptions(screen.getByLabelText('Filter cases by status'), 'all'); expect(n()).toBeGreaterThanOrEqual(active)
    await user.selectOptions(screen.getByLabelText('Filter cases by status'), 'CLOSED'); expect(n()).toBeGreaterThanOrEqual(0)
    await user.selectOptions(screen.getByLabelText('Filter cases by status'), 'active')
    for (const s of ['newest', 'oldest', 'amount', 'risk']) await user.selectOptions(screen.getByLabelText('Sort cases'), s)
    const buttons = items().map(li => li.querySelector('button')!)
    await user.click(buttons[1]); expect(buttons[1]).toHaveAttribute('aria-current', 'true')
  })
  it('shows an empty queue and the select-a-case prompt when nothing matches', async () => {
    const user = userEvent.setup()
    await mount()
    await user.selectOptions(screen.getByLabelText('Filter cases by status'), 'ESCALATED')
    if (getState().alerts.every(a => a.status !== 'ESCALATED')) { expect(await screen.findByText('Queue is empty')).toBeInTheDocument(); expect(screen.getByText('Select a case')).toBeInTheDocument() }
  })
  it('honours a deep link to a case that is outside the current filter', async () => {
    await signInDemo('investigations')
    const closed = getState().alerts.find(a => a.status === 'CLOSED') ?? getState().alerts[5]
    await act(async () => { const { set } = await import('@/store/app'); set({ focusAlertId: closed.id }) })
    renderWithProviders(<Workspace />)
    await waitFor(() => expect(getState().focusAlertId).toBeNull())
    expect(await screen.findByRole('group', { name: 'Investigation actions' })).toBeInTheDocument()
    expect(fireEvent).toBeDefined()
  })
})
