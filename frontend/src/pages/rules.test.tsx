import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import Rules from './rules'

beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(console, 'error').mockImplementation(() => {}) })
const mount = async (email = 'admin@demo.local') => { await signInDemo('rules', email); return renderWithProviders(<Rules />) }
const card = (name: string) => screen.getByRole('heading', { name }).closest('[data-slot=card]') as HTMLElement

describe('Rules page', () => {
  it('shows skeletons while loading, a retryable error and an empty state', () => {
    set({ user: null, loaded: false, error: '', rules: [] })
    const a = renderWithProviders(<Rules />); expect(a.container.querySelectorAll('[data-slot=skeleton]')).toHaveLength(4); a.unmount()
    set({ error: 'Rules unavailable' }); const b = renderWithProviders(<Rules />); expect(screen.getByRole('alert')).toHaveTextContent('Rules unavailable'); b.unmount()
    set({ error: '', loaded: true }); renderWithProviders(<Rules />); expect(screen.getByText('No rules configured')).toBeInTheDocument()
  })
  it('lists every rule with weight, match statistics and the count of active rules', async () => {
    await mount()
    expect(screen.getByText(/4 of 4 rules active/)).toBeInTheDocument()
    for (const r of getState().rules) { const c = within(card(r.name)); expect(c.getByText(`+${r.weight}`)).toBeInTheDocument(); expect(c.getByText(`${r.code} · v${r.version}`)).toBeInTheDocument() }
    expect(screen.getAllByText('Last matched').length).toBe(4)
  })
  it('lets an admin disable and re-enable a rule', async () => {
    const user = userEvent.setup(); await mount()
    const rule = getState().rules[0]
    const sw = screen.getByRole('switch', { name: `${rule.name} enabled` }); expect(sw).toBeChecked()
    await user.click(sw); await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`${rule.name} disabled`)); await waitFor(() => expect(getState().rules[0].enabled).toBe(false))
    expect(screen.getByText(/3 of 4 rules active/)).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: `${rule.name} enabled` })); await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`${rule.name} enabled`))
  })
  it('is read-only for analysts', async () => {
    await mount('analyst@demo.local')
    expect(screen.getByText(/Read-only/)).toBeInTheDocument(); expect(screen.queryByRole('button', { name: /New rule/ })).not.toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    for (const s of screen.getAllByRole('switch')) expect(s).toBeDisabled()
  })
  it('expands configuration and version history', async () => {
    const user = userEvent.setup(); await mount()
    const rule = getState().rules.find(r => r.code === 'WATCHLIST_COUNTRY')!
    const c = within(card(rule.name))
    await user.click(c.getByRole('button', { name: /Configuration & history/ }))
    expect(await c.findByText('Countries')).toBeInTheDocument(); expect(c.getByText('ZZ')).toBeInTheDocument(); expect(c.getByText('No recorded changes.')).toBeInTheDocument()
  })
  it('creates a rule from the New rule dialog, then shows it with its history after an edit', async () => {
    const user = userEvent.setup(); await mount()
    await user.click(screen.getByRole('button', { name: /New rule/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Create risk rule' })
    await user.type(within(dialog).getByLabelText('Rule code'), 'PAGE_RULE'); await user.type(within(dialog).getByLabelText('Name'), 'Page rule')
    await user.click(within(dialog).getByRole('button', { name: 'Create rule' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Page rule' })).toBeInTheDocument())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const c = within(card('Page rule'))
    await user.click(c.getByRole('button', { name: 'Edit' })); const edit = await screen.findByRole('dialog', { name: 'Edit PAGE_RULE' })
    await user.type(within(edit).getByLabelText('Name'), ' v2'); await user.click(within(edit).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Page rule v2' })).toBeInTheDocument())
    await userEvent.click(within(card('Page rule v2')).getByRole('button', { name: /Configuration & history \(\d+\)/ }))
  })
  it('reports a failed toggle', async () => {
    const user = userEvent.setup(); await mount()
    vi.spyOn(api(), 'updateRule').mockRejectedValue(new Error('Rule version changed; reload and retry'))
    await user.click(screen.getAllByRole('switch')[0]); await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Action failed', { description: 'Rule version changed; reload and retry' }))
  })
  it('shows the kind as a fallback description and "Never" for unmatched rules', async () => {
    await mount(); set({ rules: [{ ...getState().rules[0], description: '' }], ruleStats: [] })
    await waitFor(() => { expect(screen.getByText('Amount threshold')).toBeInTheDocument(); expect(screen.getByText('Never')).toBeInTheDocument() })
  })
})
