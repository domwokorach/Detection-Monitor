import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { InvestigationDetail } from './index'

beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(toast, 'warning').mockReturnValue(1) })

const openAlertWith = async (pick: (a: ReturnType<typeof getState>['alerts'][number]) => boolean, email = 'admin@demo.local') => {
  await signInDemo('investigations', email)
  const alert = getState().alerts.find(pick)!
  renderWithProviders(<InvestigationDetail alertId={alert.id} />)
  await screen.findByRole('group', { name: 'Investigation actions' })
  return alert
}

describe('InvestigationDetail', () => {
  it('shows a loading skeleton, then the full workspace', async () => {
    await signInDemo('investigations')
    const alert = getState().alerts[0]
    renderWithProviders(<InvestigationDetail alertId={alert.id} />)
    expect(screen.getByLabelText('Loading investigation')).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Investigation actions' })).toBeInTheDocument()
    for (const name of ['IP Address Intelligence', 'Geographic Activity', 'Date & Time Intelligence', 'Address & Location Details', 'Risk Analysis', 'Investigation Timeline'])
      expect(screen.getByRole('region', { name })).toBeInTheDocument()
    expect(screen.getByText(/^INV-/)).toBeInTheDocument()
  })
  it('offers a retry when the investigation cannot be loaded', async () => {
    await signInDemo('investigations')
    renderWithProviders(<InvestigationDetail alertId="missing" />)
    expect(await screen.findByText('Alert not found')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry|try again/i })).toBeInTheDocument()
  })
  it('keeps the data on screen and shows an error when a background refresh fails', async () => {
    await openAlertWith(a => a.status !== 'CLOSED')
    vi.spyOn(api(), 'investigation').mockRejectedValue(new Error('refresh failed'))
    await userEvent.click(screen.getByRole('button', { name: /Mark evidence reviewed/ }))
    expect(await screen.findByText('refresh failed')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Investigation actions' })).toBeInTheDocument()
  })
  it('falls back to a generic message for a non-Error failure', async () => {
    await signInDemo('investigations')
    vi.spyOn(api(), 'investigation').mockRejectedValue('x')
    renderWithProviders(<InvestigationDetail alertId={getState().alerts[0].id} />)
    expect(await screen.findByText('Could not load investigation')).toBeInTheDocument()
  })

  describe('analyst actions', () => {
    it('assigns the case to the signed-in analyst', async () => {
      const alert = await openAlertWith(a => a.status === 'OPEN' && !a.assigned_to)
      await userEvent.click(screen.getByRole('button', { name: /Assign to me/ }))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Assigned to you'))
      await waitFor(() => expect(screen.getByText(/\(you\)/)).toBeInTheDocument())
      expect(screen.getByRole('button', { name: /Assign to me/ })).toBeDisabled()
      expect(getState().alerts.find(a => a.id === alert.id)?.assigned_to).toBe('u-admin')
    })
    it('records evidence review', async () => {
      await openAlertWith(a => a.status !== 'CLOSED')
      const reload = vi.spyOn(api(), 'investigation')
      await userEvent.click(screen.getByRole('button', { name: /Mark evidence reviewed/ }))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Evidence review recorded'))
      // Regression: a void-returning action must still reload the investigation so the timeline shows the new entry.
      await waitFor(() => expect(reload).toHaveBeenCalled())
      expect(await screen.findByText('Evidence reviewed')).toBeInTheDocument()
    })
    it('adds a note only once it is long enough', async () => {
      const user = userEvent.setup()
      await openAlertWith(a => a.status !== 'CLOSED')
      await user.click(screen.getByRole('button', { name: /Add note/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Add investigation note' })
      const save = within(dialog).getByRole('button', { name: 'Save note' })
      expect(save).toBeDisabled()
      await user.type(within(dialog).getByRole('textbox'), 'ab'); expect(save).toBeDisabled()
      await user.type(within(dialog).getByRole('textbox'), 'c checked statements'); expect(save).toBeEnabled()
      await user.click(save)
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Note added'))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(await screen.findByText('abc checked statements')).toBeInTheDocument()
    })
    it('cancels a dialog without changing anything', async () => {
      const user = userEvent.setup()
      await openAlertWith(a => a.status !== 'CLOSED')
      await user.click(screen.getByRole('button', { name: /Add note/ }))
      await user.click(await screen.findByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(toast.success).not.toHaveBeenCalled()
    })
    it('escalates after confirmation', async () => {
      const user = userEvent.setup()
      const alert = await openAlertWith(a => a.status === 'OPEN' || a.status === 'IN_REVIEW')
      await user.click(screen.getByRole('button', { name: /^Escalate/ }))
      await user.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Escalate' }))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Case escalated'))
      await waitFor(() => expect(getState().alerts.find(a => a.id === alert.id)?.status).toBe('ESCALATED'))
      await waitFor(() => expect(screen.getByRole('button', { name: /^Escalate/ })).toBeDisabled())
    })
    it('closes a case as suspicious with a validated confirmed loss, then locks it', async () => {
      const user = userEvent.setup()
      const alert = await openAlertWith(a => a.status !== 'CLOSED' && a.transaction.currency === 'GBP')
      await user.click(screen.getByRole('button', { name: /Close investigation/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Close investigation' })
      const close = within(dialog).getByRole('button', { name: 'Close investigation' })
      expect(close).toBeDisabled()
      await user.click(within(dialog).getByRole('radio', { name: 'Confirmed suspicious' }))
      const loss = within(dialog).getByLabelText(/Confirmed loss/)
      await user.type(within(dialog).getByLabelText(/Closing note/), 'Customer confirmed fraud')
      await user.type(loss, '99999999'); expect(loss).toHaveAttribute('aria-invalid', 'true'); expect(close).toBeDisabled()
      await user.clear(loss); await user.type(loss, '1.50'); expect(loss).toHaveAttribute('aria-invalid', 'false'); expect(close).toBeEnabled()
      await user.click(close)
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Investigation closed'))
      await waitFor(() => expect(getState().alerts.find(a => a.id === alert.id)?.status).toBe('CLOSED'))
      expect(await screen.findByText('This case is closed and immutable.', {}, { timeout: 4000 }).catch(() => null)).toBeNull()
      await waitFor(() => expect(screen.getByRole('button', { name: /Add note/ })).toBeDisabled())
    })
    it('closes as a false positive without asking for a loss', async () => {
      const user = userEvent.setup()
      await openAlertWith(a => a.status !== 'CLOSED')
      await user.click(screen.getByRole('button', { name: /Close investigation/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Close investigation' })
      await user.click(within(dialog).getByRole('radio', { name: 'False positive' }))
      expect(within(dialog).queryByLabelText(/Confirmed loss/)).not.toBeInTheDocument()
      await user.type(within(dialog).getByLabelText(/Closing note/), 'Legitimate purchase')
      await user.click(within(dialog).getByRole('button', { name: 'Close investigation' }))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Investigation closed'))
    })
    it('reports a failed action and keeps the dialog open', async () => {
      const user = userEvent.setup()
      await openAlertWith(a => a.status !== 'CLOSED')
      vi.spyOn(api(), 'reviewAlert').mockRejectedValue(new Error('Server said no'))
      await user.click(screen.getByRole('button', { name: /Add note/ }))
      const dialog = await screen.findByRole('dialog')
      await user.type(within(dialog).getByRole('textbox'), 'a valid note')
      await user.click(within(dialog).getByRole('button', { name: 'Save note' }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Action failed', { description: 'Server said no' }))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
  })

  it('locks a case assigned to another analyst, with the reason on hover', async () => {
    await signInDemo('investigations', 'admin@demo.local')
    const target = getState().alerts.find(a => a.status === 'OPEN')!
    await act(async () => { await api().reviewAlert(target.id, { status: 'IN_REVIEW', assign_to_me: true }) })
    await signInDemo('investigations', 'analyst@demo.local')
    renderWithProviders(<InvestigationDetail alertId={target.id} />)
    await screen.findByRole('group', { name: 'Investigation actions' })
    expect(screen.getByRole('button', { name: /Add note/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Close investigation/ })).toBeDisabled()
    await userEvent.hover(screen.getByRole('button', { name: /Add note/ }).parentElement!)
    expect((await screen.findAllByText('Assigned to another analyst.'))[0]).toBeInTheDocument()
    expect(screen.getByText('Morgan Admin')).toBeInTheDocument()
  })
  it('shows read-only actions for a closed case', async () => {
    await signInDemo('investigations')
    const t = getState().alerts.find(a => a.status !== 'CLOSED')!
    await act(async () => { await api().reviewAlert(t.id, { status: 'CLOSED', disposition: 'FALSE_POSITIVE', note: 'closed for test purposes' }) })
    renderWithProviders(<InvestigationDetail alertId={t.id} />)
    await screen.findByRole('group', { name: 'Investigation actions' })
    for (const n of [/Assign to me/, /Add note/, /Mark evidence reviewed/, /^Escalate/, /Close investigation/]) expect(screen.getByRole('button', { name: n })).toBeDisabled()
    await userEvent.hover(screen.getByRole('button', { name: /Add note/ }).parentElement!)
    expect((await screen.findAllByText('This case is closed and immutable.'))[0]).toBeInTheDocument()
  })
})
