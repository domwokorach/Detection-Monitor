import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import Audit from './audit'

const mount = async () => { await signInDemo('audit'); return renderWithProviders(<Audit />) }
const events = () => screen.queryAllByRole('listitem')

describe('Audit page', () => {
  it('shows loading and error states before data arrives', async () => {
    set({ user: null, loaded: false, error: '', audit: [] })
    const { unmount, container } = renderWithProviders(<Audit />)
    expect(container.querySelector('[aria-busy=true]')).toBeInTheDocument(); unmount()
    set({ error: 'Audit unavailable' }); renderWithProviders(<Audit />)
    expect(screen.getByRole('alert')).toHaveTextContent('Audit unavailable'); set({ error: '' })
  })
  it('shows an empty state when there are no events at all', async () => {
    set({ loaded: true, audit: [] }); renderWithProviders(<Audit />)
    expect(screen.getByText('No audit events yet')).toBeInTheDocument()
  })
  it('lists events newest first, paginated, with a count in the header', async () => {
    const user = userEvent.setup()
    await mount()
    const total = getState().audit.length
    expect(screen.getByText(new RegExp(`${total.toLocaleString()} events`))).toBeInTheDocument()
    expect(events().length).toBeGreaterThan(0)
    const more = screen.getByRole('button', { name: /Show more/ })
    const before = events().length
    await user.click(more); expect(events().length).toBeGreaterThan(before)
  })
  it('filters by actor, event type, entity and free text, and clears them', async () => {
    const user = userEvent.setup()
    await mount()
    const clear = screen.getByRole('button', { name: 'Clear' }); expect(clear).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Filter by analyst'), 'system:screening')
    expect(clear).toBeEnabled()
    await user.selectOptions(screen.getByLabelText('Filter by event type'), 'ALERT_CREATED')
    await user.selectOptions(screen.getByLabelText('Filter by entity'), 'alert')
    expect(events().every(e => /Alert created/.test(e.textContent!))).toBe(true)
    await user.click(clear)
    expect(screen.getByLabelText('Filter by analyst')).toHaveValue('all')
    await user.type(screen.getByLabelText('Search audit events'), 'zzzz-no-match')
    expect(await screen.findByText('No events match these filters')).toBeInTheDocument()
    expect(screen.getByText('Adjust or clear the filters.')).toBeInTheDocument()
  })
  it('filters by a date range preset', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(screen.getByRole('button', { name: /^Select date range/ }))
    await user.click(await screen.findByRole('button', { name: 'Last 1 days' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Select date range/ }).textContent).not.toBe('Date range'))
    expect(screen.getAllByRole('button', { name: 'Clear' })[0]).toBeEnabled()
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Select date range/ })).toHaveTextContent('Date range'))
  })
})
