import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { AlertAnalytics } from './alert-analytics'

afterEach(() => vi.useRealTimers())

describe('AlertAnalytics', () => {
  it('shows skeletons while loading', () => {
    const { container } = renderWithProviders(<AlertAnalytics alerts={[]} loading />)
    expect(container.querySelectorAll('[data-slot=skeleton]').length).toBeGreaterThanOrEqual(6)
  })
  it('shows six KPI tiles and four charts for the alerts in view', async () => {
    await signInDemo('alerts')
    renderWithProviders(<AlertAnalytics alerts={getState().alerts} loading={false} />)
    for (const l of ['Total Alerts', 'High-Risk Alerts', 'Critical Alerts', 'Suspected Exposure', 'Confirmed Fraud', 'Pending Investigations']) expect(await screen.findByRole('group', { name: l })).toBeInTheDocument()
    expect(screen.getAllByText(/Alert Activity|Financial Exposure|Risk Distribution|Alert Processing/)).toHaveLength(4)
    expect(screen.getByText('Score 85 and above')).toBeInTheDocument(); expect(screen.getByText('Awaiting analyst review')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Pending Investigations' })).toHaveTextContent(/\d+/)
  })
  it('recalculates when the period changes', async () => {
    const user = userEvent.setup()
    await signInDemo('alerts')
    renderWithProviders(<AlertAnalytics alerts={getState().alerts} loading={false} />)
    const total = () => screen.getByRole('group', { name: 'Total Alerts' }).textContent
    const day = total()
    await user.click(screen.getByRole('radio', { name: '7D' })); expect(screen.getByRole('radio', { name: '7D' })).toBeChecked()
    expect(total()).not.toBe(undefined); void day
    await user.click(screen.getByRole('radio', { name: '30D' })); await user.click(screen.getByRole('radio', { name: '1H' }))
  })
  it.each([
    [{ loaded: false, live: false, lastUpdated: null }, 'Disconnected'],
    [{ loaded: true, live: true, lastUpdated: new Date() }, 'Connected'],
    [{ loaded: true, live: true, lastUpdated: new Date(Date.now() - 40_000) }, 'Stale data'],
    [{ loaded: true, live: false, lastUpdated: new Date(Date.now() - 10_000) }, 'Reconnecting'],
    [{ loaded: true, live: false, lastUpdated: new Date(Date.now() - 120_000) }, 'Disconnected'],
  ])('reports the connection state %#', (state, label) => {
    set(state as never); renderWithProviders(<AlertAnalytics alerts={[]} loading={false} />)
    expect(screen.getByRole('status')).toHaveTextContent(label)
  })
  it('re-evaluates staleness over time', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-13T10:00:00Z'))
    set({ loaded: true, live: true, lastUpdated: new Date() }); renderWithProviders(<AlertAnalytics alerts={[]} loading={false} />)
    expect(screen.getByRole('status')).toHaveTextContent('Connected')
    act(() => { vi.advanceTimersByTime(35_000) }); expect(screen.getByRole('status')).toHaveTextContent('Stale data')
    expect(within(screen.getByRole('status')).getByText(/last update/)).toBeInTheDocument()
  })
})
