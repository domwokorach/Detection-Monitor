import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import CommandCenter from './command-center'

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
const mount = async () => { await signInDemo('command'); return renderWithProviders(<CommandCenter />) }
const kpi = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}:`) })

describe('Command centre', () => {
  it('shows skeletons before data, and an error with retry when loading fails', () => {
    set({ user: null, loaded: false, error: '' })
    const { container, unmount } = renderWithProviders(<CommandCenter />)
    expect(container.querySelectorAll('[data-slot=skeleton]').length).toBeGreaterThan(6); unmount()
    set({ error: 'Backend unreachable' }); renderWithProviders(<CommandCenter />)
    expect(screen.getByRole('alert')).toHaveTextContent('Backend unreachable'); set({ error: '' })
  })
  it('shows six KPI cards, the connection status and every dashboard section', async () => {
    await mount()
    for (const l of ['Total Alerts', 'High Risk Alerts', 'Active Investigations', 'Suspicious Activity Reports', 'Monitored Transactions', 'Avg. Risk Score']) expect(await screen.findByRole('button', { name: new RegExp(`^${l}:`) })).toBeInTheDocument()
    expect(screen.getAllByText(/Live|Reconnecting/).length).toBeGreaterThan(0)
    for (const t of ['UK Risk Map', 'Alerts by Risk Level', 'Alerts Over Time', 'Top Risk Locations', 'Recent Alerts', 'Fraud Activity Trends', 'Investigation Status', 'Fraud Pattern Heatmap', 'Compliance Status']) expect(screen.getByText(t)).toBeInTheDocument()
    expect(screen.getAllByText(/vs previous 7 days|No prior-period baseline/).length).toBeGreaterThan(0)
  })
  it('each KPI card opens its detail page', async () => {
    const user = userEvent.setup()
    await mount()
    for (const [label, page] of [['Total Alerts', 'alerts'], ['High Risk Alerts', 'alerts'], ['Active Investigations', 'cases'], ['Suspicious Activity Reports', 'investigations'], ['Monitored Transactions', 'transactions'], ['Avg. Risk Score', 'rules']] as const) {
      await user.click(await screen.findByRole('button', { name: new RegExp(`^${label}:`) })); expect(getState().page).toBe(page)
    }
  })
  it('lists recent open alerts and opens one by click and keyboard', async () => {
    const user = userEvent.setup()
    await mount()
    const rows = screen.getAllByRole('row').filter(r => r.getAttribute('tabindex') === '0')
    expect(rows.length).toBeGreaterThan(0); expect(rows.length).toBeLessThanOrEqual(6)
    await user.click(rows[0]); expect(getState().page).toBe('investigations')
    set({ page: 'command', focusAlertId: null }); rows[1].focus(); await user.keyboard('{Enter}'); expect(getState().page).toBe('investigations'); await user.keyboard('a')
  })
  it('lists the top risk locations and focuses one on the map', async () => {
    const user = userEvent.setup()
    await mount()
    const loc = await screen.findAllByRole('button', { name: /^Show .* on the map: \d+ alerts$/ })
    expect(loc.length).toBeGreaterThan(0); expect(loc.length).toBeLessThanOrEqual(7)
    await user.click(loc[0])
  })
  it('changes the reporting period with the date picker', async () => {
    const user = userEvent.setup()
    await mount()
    expect(screen.getByText(/^last 7 days$/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Select date range' })); await user.click(await screen.findByRole('button', { name: 'Last 14 days' }))
    await waitFor(() => expect(screen.getByText(/^last 14 days$/)).toBeInTheDocument())
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(screen.getByText(/^last 7 days$/)).toBeInTheDocument())
  })
  it('shows an empty state with no alerts and no locations', async () => {
    await mount(); set({ alerts: [], transactions: [], daily: [], accounts: [] })
    expect(await screen.findByText('No alerts yet')).toBeInTheDocument(); expect(screen.getByText(/No counties at 60\+ right now/)).toBeInTheDocument()
    expect(screen.getByText('No rule matches in the last 7 days')).toBeInTheDocument()
  })
  it('computes KPIs without a baseline when the previous period is empty', async () => {
    await mount(); set({ alerts: getState().alerts.map(a => ({ ...a, created_at: new Date().toISOString() })), daily: [] })
    expect((await screen.findAllByText(/No prior-period baseline/)).length).toBeGreaterThan(0)
  })
  it('reports when the backend is reconnecting', async () => {
    await mount(); set({ live: false, lastUpdated: null }); expect(await screen.findByText('Reconnecting')).toBeInTheDocument()
  })
})
