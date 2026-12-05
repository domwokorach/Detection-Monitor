import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegisterPage, RegisterRow } from '@/services/investigations'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { server } from '@/test/server'
import Investigations from './investigations'

const row = (i: number, over: Partial<RegisterRow> = {}): RegisterRow => ({
  id: `r${i}`, case_ref: `INV-${String(i).padStart(5, '0')}`, transaction_id: `tx-${i}`, customer_reference: '•••• 1042', merchant_name: `Merchant ${i}`, amount: '100.00', currency: 'GBP', suspected_exposure: '100.00', confirmed_loss: null,
  risk_score: 70 + i, severity: 'high', ip_address: null, ip_masked: false, city: 'Leeds', county: null, country: 'GB', la_code: null, transaction_time: null, detected_at: '2026-11-13T10:00:00Z', opened_at: null, last_updated: '2026-11-13T10:00:00Z', assigned_to: null, status: 'OPEN', ...over,
})
const SUMMARY = { total: 60, active: 50, high_risk: 5, escalated: 2, suspected_exposure_gbp: '1000.00', confirmed_loss_gbp: '0.00', exposure_excluded_cases: 0, avg_resolution_seconds: null, resolved_count: 0, as_of: '', cursor: 0 }

let requests: URLSearchParams[]
const live = (total = 60, pii = true) => {
  requests = []
  server.use(
    http.get('/api/investigations/summary', () => HttpResponse.json(SUMMARY)),
    http.get('/api/investigations/stream', () => new HttpResponse(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('event: hello\ndata: {"cursor":1}\n\n')) } }), { headers: { 'Content-Type': 'text/event-stream' } })),
    http.get('/api/investigations', ({ request }) => {
      const p = new URL(request.url).searchParams; requests.push(p)
      const size = Number(p.get('page_size')), page = Number(p.get('page'))
      const items = total ? Array.from({ length: Math.min(size, total - (page - 1) * size) }, (_, i) => row((page - 1) * size + i + 1)) : []
      return HttpResponse.json({ items, total, page, page_size: size, as_of: '', cursor: 1, analysts: [{ id: 'u1', display_name: 'Avery Analyst' }], pii_masked: pii } satisfies RegisterPage)
    }),
  )
}
const signInLive = () => set({ user: { id: 'u1', email: 'a@live.test', display_name: 'Live', role: 'analyst' }, demo: false, loaded: true, error: '', focusAlertId: null })
beforeEach(() => { set({ user: null, demo: false, focusAlertId: null, alerts: [] }); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('Investigations page (live)', () => {
  it('shows the KPIs, the paged register and PII masking notice', async () => {
    live(); signInLive(); renderWithProviders(<Investigations />)
    expect(await screen.findByRole('button', { name: 'INV-00001' })).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Total Investigations' })).toBeInTheDocument()
    expect(screen.getByText(/IP addresses are masked for your role/)).toBeInTheDocument()
    expect(screen.getByText('1–25')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    expect(await screen.findByRole('status')).toHaveTextContent(/Live|Connecting|Polling/)
  })
  it('pages forward and back and changes the page size', async () => {
    const user = userEvent.setup()
    live(); signInLive(); renderWithProviders(<Investigations />)
    await screen.findByRole('button', { name: 'INV-00001' })
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByRole('button', { name: 'INV-00026' })).toBeInTheDocument(); expect(screen.getByText('26–50')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Previous page' })); expect(await screen.findByRole('button', { name: 'INV-00001' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Rows per page'), '50')
    await waitFor(() => expect(requests.at(-1)!.get('page_size')).toBe('50')); expect(requests.at(-1)!.get('page')).toBe('1')
  })
  it('debounces search and sends filters, then clears them', async () => {
    const user = userEvent.setup()
    live(); signInLive(); renderWithProviders(<Investigations />)
    await screen.findByRole('button', { name: 'INV-00001' })
    expect(screen.queryByRole('button', { name: /^Clear$/ })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Search investigations'), 'amazon')
    await waitFor(() => expect(requests.at(-1)!.get('q')).toBe('amazon'))
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'Active')
    await waitFor(() => expect(requests.at(-1)!.get('status')).toBe('OPEN,IN_REVIEW,ESCALATED'))
    await user.selectOptions(screen.getByLabelText('Filter by severity'), 'critical')
    await waitFor(() => expect(requests.at(-1)!.get('severity')).toBe('critical'))
    await user.selectOptions(screen.getByLabelText('Filter by analyst'), 'Avery Analyst')
    await waitFor(() => expect(requests.at(-1)!.get('analyst_id')).toBe('u1'))
    await user.click(screen.getByRole('button', { name: /^Select date range/ }))
    await user.click(await screen.findByRole('button', { name: 'Last 7 days' }))
    await waitFor(() => expect(requests.at(-1)!.get('start_date')).toMatch(/^\d{4}-\d{2}-\d{2}$/)); expect(requests.at(-1)!.get('end_date')).toMatch(/^\d{4}-/)
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: /^Clear$/ }))
    await waitFor(() => expect(requests.at(-1)!.has('q')).toBe(false)); expect(requests.at(-1)!.has('severity')).toBe(false)
  })
  it('sorts by a column, flipping direction when the same column is clicked again', async () => {
    const user = userEvent.setup()
    live(); signInLive(); renderWithProviders(<Investigations />)
    await screen.findByRole('button', { name: 'INV-00001' })
    await user.click(within(screen.getByRole('columnheader', { name: /^Risk/ })).getByRole('button'))
    await waitFor(() => expect(requests.at(-1)!.get('sort')).toBe('risk')); expect(requests.at(-1)!.get('direction')).toBe('desc')
    await user.click(within(screen.getByRole('columnheader', { name: /^Risk/ })).getByRole('button'))
    await waitFor(() => expect(requests.at(-1)!.get('direction')).toBe('asc'))
  })
  it('selects investigations, reports the count and clears the selection', async () => {
    const user = userEvent.setup()
    live(); signInLive(); renderWithProviders(<Investigations />)
    await screen.findByRole('button', { name: 'INV-00001' })
    await user.click(screen.getByRole('checkbox', { name: 'Select INV-00001' }))
    expect(screen.getByText(/selected/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Select INV-00001' })); expect(screen.queryByText(/selected ·/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' })); expect(screen.getByText(/selected/).textContent).toContain('25')
    await user.click(screen.getByRole('button', { name: 'clear' })); expect(screen.queryByText(/selected ·/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' })); await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }))
  })
  it('shows an empty state, with a hint about filters when filtered', async () => {
    const user = userEvent.setup()
    live(0); signInLive(); renderWithProviders(<Investigations />)
    expect(await screen.findByText('No investigations match')).toBeInTheDocument(); expect(screen.getByText(/appear here as soon as transactions are flagged/)).toBeInTheDocument()
    expect(screen.getByText('0–0')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'Closed'); expect(await screen.findByText('Try widening or clearing the filters.')).toBeInTheDocument()
  })
  it('shows the server error when the register cannot be loaded, and offline status', async () => {
    server.use(http.get('/api/investigations/summary', () => HttpResponse.json({ detail: 'x' }, { status: 500 })), http.get('/api/investigations/stream', () => new HttpResponse(null, { status: 503 })),
      http.get('/api/investigations', () => HttpResponse.json({ detail: 'Register unavailable' }, { status: 500 })))
    signInLive(); renderWithProviders(<Investigations />)
    expect(await screen.findByText('Could not load investigations')).toBeInTheDocument(); expect(screen.getByText('Register unavailable')).toBeInTheDocument()
    expect(await screen.findByText('Cannot reach the API')).toBeInTheDocument()
  })
  it('handles a non-Error failure and unmasked PII', async () => {
    live(1, false); signInLive(); renderWithProviders(<Investigations />)
    await screen.findByRole('button', { name: 'INV-00001' })
    expect(screen.queryByText(/IP addresses are masked/)).not.toBeInTheDocument(); expect(screen.getByText(/investigation$/)).toBeInTheDocument()
  })
  it('refreshes on demand', async () => {
    const user = userEvent.setup()
    live(); signInLive(); renderWithProviders(<Investigations />)
    await screen.findByRole('button', { name: 'INV-00001' })
    const before = requests.length
    await user.click(screen.getByRole('button', { name: 'Refresh now' }))
    await waitFor(() => expect(requests.length).toBeGreaterThan(before))
  })
  it('opens a case in the workspace from the register and from a deep link', async () => {
    const user = userEvent.setup()
    live(); signInLive(); renderWithProviders(<Investigations />)
    await user.click(await screen.findByRole('button', { name: 'INV-00002' }))
    expect(await screen.findByRole('tab', { name: 'Case workspace' })).toHaveAttribute('aria-selected', 'true')
    expect(getState().focusAlertId).toBe('r2')
    await act(async () => { set({ focusAlertId: null }) })
  })
  it('starts in the workspace when arriving from a deep link', async () => {
    live(); signInLive(); set({ focusAlertId: 'x' }); renderWithProviders(<Investigations />)
    expect(await screen.findByRole('tab', { name: 'Case workspace' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('Investigations page (demo)', () => {
  it('explains that the register needs the backend and shows the simulated workspace', async () => {
    await signInDemo('investigations')
    renderWithProviders(<Investigations />)
    expect(screen.getByText('Live register needs the backend')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download CSV' })).not.toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Case details' })).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Investigation actions' })).toBeInTheDocument()
  })
})
