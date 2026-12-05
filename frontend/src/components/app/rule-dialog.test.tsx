import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import type { Rule } from '@/types'
import { RuleDialog } from './rule-dialog'

beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(toast, 'warning').mockReturnValue(1) })
const show = (rule: Rule | null, onOpenChange = vi.fn()) => ({ onOpenChange, ...renderWithProviders(<RuleDialog rule={rule} open onOpenChange={onOpenChange} />) })

describe('RuleDialog (create)', () => {
  it('validates the code format and requires a name before enabling Create', async () => {
    const user = userEvent.setup()
    await signInDemo('rules')
    show(null)
    const create = screen.getByRole('button', { name: 'Create rule' })
    expect(create).toBeDisabled()
    await user.type(screen.getByLabelText('Rule code'), 'bad code!')
    expect(screen.getByLabelText('Rule code')).toHaveAttribute('aria-invalid', 'true'); expect(screen.getByText(/3–60 chars/)).toBeInTheDocument(); expect(create).toBeDisabled()
    await user.clear(screen.getByLabelText('Rule code')); await user.type(screen.getByLabelText('Rule code'), 'big_wire')
    expect(screen.getByLabelText('Rule code')).toHaveValue('BIG_WIRE'); expect(screen.getByText('e.g. HIGH_VALUE_WIRE')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), 'ab'); expect(create).toBeDisabled()
    await user.type(screen.getByLabelText('Name'), 'c'); expect(create).toBeEnabled()
  })
  it('creates an amount-threshold rule through the API', async () => {
    const user = userEvent.setup()
    await signInDemo('rules')
    const { onOpenChange } = show(null)
    const spy = vi.spyOn(api(), 'createRule')
    await user.type(screen.getByLabelText('Rule code'), 'WIRE_LIMIT'); await user.type(screen.getByLabelText('Name'), 'Wire limit')
    await user.type(screen.getByLabelText('Description'), 'Large wires')
    const min = screen.getByLabelText(/Minimum amount/); await user.clear(min); await user.type(min, '25000')
    await user.click(screen.getByRole('switch', { name: 'Enabled' }))
    await user.click(screen.getByRole('button', { name: 'Create rule' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Rule created'))
    expect(spy).toHaveBeenCalledWith({ code: 'WIRE_LIMIT', name: 'Wire limit', description: 'Large wires', kind: 'AMOUNT_THRESHOLD', config: { minimum: '25000' }, weight: 40, enabled: false })
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false)); expect(getState().rules.some(r => r.code === 'WIRE_LIMIT')).toBe(true)
  })
  it.each([
    ['Country watchlist', 'COUNTRY_WATCHLIST', { countries: ['XX', 'YY'] }, async (u: ReturnType<typeof userEvent.setup>) => { const c = screen.getByLabelText('Country codes'); await u.clear(c); await u.type(c, 'xx, yy') }],
    ['Velocity (payment count)', 'VELOCITY', { window_minutes: 10, min_count: 3 }, async () => {}],
    ['Cumulative outflow', 'CUMULATIVE_AMOUNT', { window_minutes: 10, minimum_total: '15000' }, async () => {}],
  ])('builds the right config for %s', async (label, kind, config, tweak) => {
    const user = userEvent.setup()
    await signInDemo('rules')
    show(null)
    const spy = vi.spyOn(api(), 'createRule')
    await user.selectOptions(screen.getByLabelText('Rule type'), label)
    await tweak(user)
    await user.type(screen.getByLabelText('Rule code'), `R_${kind}`); await user.type(screen.getByLabelText('Name'), 'Some rule')
    await user.click(screen.getByRole('button', { name: 'Create rule' }))
    await waitFor(() => expect(spy).toHaveBeenCalled())
    expect(spy.mock.calls[0][0]).toMatchObject({ kind, config })
  })
  it('clamps typed slider values to their range', async () => {
    const user = userEvent.setup()
    await signInDemo('rules')
    show(null)
    await user.selectOptions(screen.getByLabelText('Rule type'), 'Velocity (payment count)')
    const win = screen.getByLabelText('Window value'); fireEvent.change(win, { target: { value: '99999' } }); expect(win).toHaveValue(1440)
    const w = screen.getByLabelText('Risk weight (added to score) value'); fireEvent.change(w, { target: { value: '0' } }); expect(w).toHaveValue(1)
    fireEvent.change(w, { target: { value: 'abc' } }); expect(w).toHaveValue(1)
  })
  it('shows the server error inline and keeps the dialog open when creation fails', async () => {
    const user = userEvent.setup()
    await signInDemo('rules', 'analyst@demo.local')
    const { onOpenChange } = show(null)
    await user.type(screen.getByLabelText('Rule code'), 'NOT_ALLOWED'); await user.type(screen.getByLabelText('Name'), 'Nope')
    await user.click(screen.getByRole('button', { name: 'Create rule' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Admin access required')
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })
  it('uses a generic message when the failure is not an Error, and Cancel closes', async () => {
    const user = userEvent.setup()
    await signInDemo('rules')
    const { onOpenChange } = show(null)
    vi.spyOn(api(), 'createRule').mockRejectedValue('x')
    await user.type(screen.getByLabelText('Rule code'), 'ANY_RULE'); await user.type(screen.getByLabelText('Name'), 'Any rule')
    await user.click(screen.getByRole('button', { name: 'Create rule' }))
    expect(await screen.findByText('Save failed')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' })); expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('RuleDialog (edit)', () => {
  it('loads the existing rule, hides the code and type, and saves with the expected version', async () => {
    const user = userEvent.setup()
    await signInDemo('rules')
    const rule = getState().rules.find(r => r.kind === 'COUNTRY_WATCHLIST')!
    const { onOpenChange } = show(rule)
    const spy = vi.spyOn(api(), 'updateRule')
    expect(screen.getByRole('heading', { name: `Edit ${rule.code}` })).toBeInTheDocument()
    expect(screen.queryByLabelText('Rule code')).not.toBeInTheDocument(); expect(screen.getByLabelText('Name')).toHaveValue(rule.name)
    expect(screen.getByLabelText('Country codes')).toHaveValue('ZZ')
    await user.type(screen.getByLabelText('Name'), ' v2')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Rule updated'))
    expect(spy).toHaveBeenCalledWith(rule.id, expect.objectContaining({ expected_version: rule.version, name: `${rule.name} v2`, config: { countries: ['ZZ'] } }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })
  it('falls back to defaults for a rule with sparse config', async () => {
    await signInDemo('rules')
    const rule = { ...getState().rules[0], config: {} }
    show(rule)
    expect(screen.getByLabelText(/Minimum amount/)).toHaveValue(10000)
  })
  it('reports a version conflict from the server', async () => {
    const user = userEvent.setup()
    await signInDemo('rules')
    const stale = { ...getState().rules[0], version: 99 }
    show(stale)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Rule version changed; reload and retry')
  })
  it('shows the velocity sliders for a velocity rule', async () => {
    await signInDemo('rules')
    show(getState().rules.find(r => r.kind === 'VELOCITY')!)
    expect(within(screen.getByRole('dialog')).getByLabelText('Minimum payment count value')).toHaveValue(3)
  })
})
