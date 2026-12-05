import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState, refresh, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { shortId } from '@/lib/dashboard'
import Alerts from './alerts'

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
const mount = async (email = 'admin@demo.local') => { await signInDemo('alerts', email); return renderWithProviders(<Alerts />) }
const rows = () => screen.getAllByRole('row').slice(1)

describe('Alerts page', () => {
  it('shows a loading skeleton, then the active queue ordered by score', async () => {
    set({ user: null, loaded: false, error: '' })
    const { container } = renderWithProviders(<Alerts />)
    expect(container.querySelector('[aria-busy=true]')).toBeInTheDocument()
    await signInDemo('alerts')
    await screen.findAllByRole('row')
    const scores = rows().map(r => Number(within(r).getAllByRole('cell')[4].textContent))
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(rows().every(r => !within(r).queryByText('Closed'))).toBe(true)
  })
  it('shows the load error with a retry and nothing else when the API is down', async () => {
    set({ error: 'API down', loaded: false, user: null })
    renderWithProviders(<Alerts />)
    expect(screen.getByRole('alert')).toHaveTextContent('API down')
    const spy = vi.spyOn(api(), 'overview')
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))
    expect(spy).not.toHaveBeenCalled() // refresh() is a no-op without a signed-in user
    set({ error: '' })
  })
  it('filters by tab with live counts', async () => {
    const user = userEvent.setup()
    await mount()
    const n = () => screen.queryAllByRole('row').slice(1).length
    const label = (t: string) => Number(screen.getByRole('tab', { name: new RegExp(`^${t}`) }).textContent!.match(/\d+$/)![0])
    expect(n()).toBe(label('Active'))
    await user.click(screen.getByRole('tab', { name: /^Closed/ })); expect(n()).toBe(label('Closed'))
    await user.click(screen.getByRole('tab', { name: /^Escalated/ })); expect(n()).toBe(label('Escalated'))
    await user.click(screen.getByRole('tab', { name: /^High priority/ })); expect(n()).toBe(label('High priority'))
  })
  it('empty state for a view with nothing in it', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(screen.getByRole('tab', { name: /^Assigned to me/ }))
    expect(await screen.findByText('No alerts here')).toBeInTheDocument()
  })
  it('searches by merchant and by alert id, and filters by severity', async () => {
    const user = userEvent.setup()
    await mount()
    const first = getState().alerts.filter(a => a.status !== 'CLOSED')[0]
    await user.type(screen.getByLabelText('Search alerts'), first.transaction.counterparty)
    expect(rows().every(r => r.textContent!.includes(first.transaction.counterparty))).toBe(true)
    await user.clear(screen.getByLabelText('Search alerts')); await user.type(screen.getByLabelText('Search alerts'), shortId(first.id))
    expect(rows().length).toBeGreaterThanOrEqual(1)
    await user.clear(screen.getByLabelText('Search alerts')); await user.type(screen.getByLabelText('Search alerts'), 'zzz-nothing')
    expect(await screen.findByText('No alerts here')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search alerts'))
    await user.selectOptions(screen.getByLabelText('Filter by severity'), 'critical')
    expect(rows().every(r => /Critical/.test(r.textContent!))).toBe(true)
  })
  it('sorts by amount and detection time, toggling direction, and keeps keyboard focus on the sort button', async () => {
    const user = userEvent.setup()
    await mount()
    const head = (n: RegExp) => screen.getByRole('columnheader', { name: n })
    const amounts = () => rows().map(r => Number(within(r).getAllByRole('cell')[3].textContent!.replace(/[^\d.]/g, '')))
    expect(head(/Score/)).toHaveAttribute('aria-sort', 'descending'); expect(head(/Amount/)).toHaveAttribute('aria-sort', 'none')
    await user.click(within(head(/Amount/)).getByRole('button'))
    expect(head(/Amount/)).toHaveAttribute('aria-sort', 'descending'); expect(head(/Score/)).toHaveAttribute('aria-sort', 'none')
    expect(amounts()).toEqual([...amounts()].sort((a, b) => b - a))
    // Regression: the header must not remount, or keyboard users lose their place.
    expect(within(head(/Amount/)).getByRole('button')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(head(/Amount/)).toHaveAttribute('aria-sort', 'ascending'); expect(amounts()).toEqual([...amounts()].sort((a, b) => a - b))
    await user.click(within(head(/Detected/)).getByRole('button')); expect(head(/Detected/)).toHaveAttribute('aria-sort', 'descending')
  })
  it('opens the review sheet from a click, the Investigate button and the keyboard', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(rows()[0]); expect(await screen.findByRole('dialog', { name: 'Alert investigation' })).toBeInTheDocument()
    await user.keyboard('{Escape}'); await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(within(rows()[1]).getByRole('button', { name: /Investigate alert/ })); expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}'); await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.keyDown(rows()[2], { key: 'a' }); expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.keyDown(rows()[2], { key: 'Enter' }); expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
  it('highlights newly arrived alerts', async () => {
    await mount()
    const existing = getState().alerts
    const extra = { ...existing.find(a => a.status !== 'CLOSED')!, id: 'brand-new-alert-id-12345', risk_score: 99 }
    await act(async () => { set({ alerts: [extra, ...existing] }) })
    expect(await screen.findByText('NEW')).toBeInTheDocument()
    expect(refresh).toBeDefined()
  })
  it('labels analysts: you, unassigned, other', async () => {
    await mount()
    const a = getState().alerts.filter(x => x.status !== 'CLOSED')
    await act(async () => { set({ alerts: [{ ...a[0], assigned_to: 'u-admin' }, { ...a[1], assigned_to: 'u-someone-else' }, ...a.slice(2)] }) })
    const text = document.body.textContent!
    expect(text).toContain('You'); expect(text).toContain('Analyst LSE'.slice(0, 0) + 'Analyst ' + 'u-someone-else'.slice(-4).toUpperCase()); expect(text).toContain('Unassigned')
  })
})
