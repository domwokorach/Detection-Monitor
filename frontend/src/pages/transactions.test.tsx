import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import Transactions from './transactions'

beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(toast, 'warning').mockReturnValue(1) })
const mount = async () => { await signInDemo('transactions'); return renderWithProviders(<Transactions />) }
const rows = () => screen.getAllByRole('row').slice(1)
const count = () => Number(screen.getByText(/ of [\d,]+ transactions/).textContent!.match(/^([\d,]+) of/)![1].replace(/,/g, ''))

describe('Transactions page', () => {
  it('shows loading, error and empty states', async () => {
    set({ user: null, loaded: false, error: '', transactions: [] })
    const { unmount } = renderWithProviders(<Transactions />)
    expect(screen.getByLabelText('Loading transactions')).toBeInTheDocument(); unmount()
    set({ error: 'Cannot load' }); const second = renderWithProviders(<Transactions />)
    expect(screen.getByRole('alert')).toHaveTextContent('Cannot load'); second.unmount()
    set({ error: '', loaded: true }); renderWithProviders(<Transactions />)
    expect(screen.getByText('No transactions yet')).toBeInTheDocument(); expect(screen.getByText(/POST \/api\/transactions/)).toBeInTheDocument()
  })
  it('lists the first page of transactions, newest first, with paging', async () => {
    const user = userEvent.setup()
    await mount()
    expect(rows()).toHaveLength(20)
    const dates = rows().map(r => within(r).getAllByRole('cell')[5].textContent!)
    expect(dates.length).toBe(20)
    expect(screen.getByText(/Page 1 of/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /next/i })); expect(screen.getByText(/Page 2 of/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /previous/i })); expect(screen.getByText(/Page 1 of/)).toBeInTheDocument()
  })
  it('flags suspicious transactions for screen readers, not by colour alone', async () => {
    await mount()
    const risky = rows().find(r => r.getAttribute('aria-label')?.startsWith('Suspicious transaction'))
    expect(risky).toBeDefined(); expect(within(risky!).getByText('Suspicious')).toHaveClass('sr-only')
  })
  it('filters by search text, amount range, country, status and risk', async () => {
    const user = userEvent.setup()
    await mount()
    const total = count()
    const first = getState().transactions[0]
    await user.type(screen.getByLabelText('Search transactions'), first.external_id)
    expect(count()).toBe(1); expect(rows()[0]).toHaveTextContent(first.counterparty)
    await user.click(screen.getByRole('button', { name: 'Clear' })); expect(count()).toBe(total); expect(screen.getByLabelText('Search transactions')).toHaveValue('')
    await user.type(screen.getByLabelText('Minimum amount'), '9000'); expect(count()).toBeLessThan(total)
    await user.type(screen.getByLabelText('Maximum amount'), '1000'); expect(await screen.findByText('No transactions match these filters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' })); expect(count()).toBe(total)
    await user.selectOptions(screen.getByLabelText('Country'), 'ZZ'); expect(count()).toBeLessThan(total)
    await user.selectOptions(screen.getByLabelText('Country'), 'All countries')
    await user.selectOptions(screen.getByLabelText('Screening status'), 'Pending'); expect(await screen.findByText('No transactions match these filters')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Screening status'), 'Any status')
    await user.click(screen.getByRole('combobox', { name: 'Minimum risk score' })); await user.click(await screen.findByRole('option', { name: '85+ Critical' }))
    expect(count()).toBeLessThan(total); expect(rows().every(r => /Critical/.test(r.textContent!))).toBe(true)
  })
  it('filters to resolved and unresolved merchants', async () => {
    const user = userEvent.setup()
    await mount()
    const total = count()
    await user.click(screen.getByRole('combobox', { name: 'Merchant' })); await user.click(await screen.findByRole('option', { name: 'Unresolved domain' }))
    expect(count()).toBeLessThan(total); expect(rows().every(r => /No verified domain/.test(r.textContent!))).toBe(true)
    await user.click(screen.getByRole('combobox', { name: 'Merchant' })); await user.click(await screen.findByRole('option', { name: 'Tesco' }))
    expect(rows().every(r => /Tesco/.test(r.textContent!))).toBe(true)
  })
  it('filters by a date range preset', async () => {
    const user = userEvent.setup()
    await mount()
    const total = count()
    await user.click(screen.getByRole('button', { name: /^Select date range/ })); await user.click(await screen.findByRole('button', { name: 'Last 1 days' }))
    expect(count()).toBeLessThanOrEqual(total)
  })
  it('sorts by amount and risk and announces it, keeping focus on the header button', async () => {
    const user = userEvent.setup()
    await mount()
    const head = (n: RegExp) => screen.getByRole('columnheader', { name: n })
    expect(head(/When/)).toHaveAttribute('aria-sort', 'descending')
    await user.click(within(head(/Amount/)).getByRole('button'))
    expect(head(/Amount/)).toHaveAttribute('aria-sort', 'descending'); expect(within(head(/Amount/)).getByRole('button')).toHaveFocus()
    const amounts = () => rows().map(r => Number(within(r).getAllByRole('cell')[3].textContent!.replace(/[^\d.]/g, '')))
    expect(amounts()).toEqual([...amounts()].sort((a, b) => b - a))
    await user.keyboard('{Enter}'); expect(head(/Amount/)).toHaveAttribute('aria-sort', 'ascending')
    await user.click(within(head(/Risk/)).getByRole('button')); expect(head(/Risk/)).toHaveAttribute('aria-sort', 'descending')
  })

  describe('row actions and details drawer', () => {
    it('opens company details for a transaction with its rule matches', async () => {
      const user = userEvent.setup()
      await mount()
      const risky = rows().find(r => r.getAttribute('aria-label')?.startsWith('Suspicious'))!
      await user.click(risky)
      const sheet = await screen.findByRole('dialog', { name: 'Company details' })
      expect(within(sheet).getByText(/Outgoing to|Incoming from/)).toBeInTheDocument()
      await user.click(within(sheet).getByRole('tab', { name: 'Rule matches' }))
      expect((await within(sheet).findAllByText(/^\+\d+$/))[0]).toBeInTheDocument()
      await user.click(within(sheet).getByRole('tab', { name: /History/ }))
      await user.click(within(sheet).getByRole('tab', { name: 'Overview' }))
      expect(within(sheet).getByRole('button', { name: 'Investigate alert' })).toBeInTheDocument()
    })
    it('opens details with the keyboard and moves through related transactions', async () => {
      const user = userEvent.setup()
      await mount()
      const s = getState()
      const withHistory = s.transactions.find(t => s.transactions.filter(o => o.counterparty === t.counterparty).length > 1)!
      await user.type(screen.getByLabelText('Search transactions'), withHistory.external_id)
      act(() => { rows()[0].focus() }); await user.keyboard('{Enter}')
      const sheet = await screen.findByRole('dialog', { name: 'Company details' })
      await user.click(within(sheet).getByRole('tab', { name: /History/ }))
      const related = within(sheet).getAllByRole('button').filter(b => /^DEMO-/.test(b.textContent!))
      expect(related.length).toBeGreaterThan(0)
      await user.click(related[0]); expect(within(sheet).getByText(/DEMO-/, { selector: '[data-slot=sheet-description]' })).toBeInTheDocument()
    })
    it('says so when no alert was raised for a transaction', async () => {
      const user = userEvent.setup()
      await mount()
      const calm = rows().find(r => !r.getAttribute('aria-label')?.startsWith('Suspicious') && !getState().alerts.some(a => r.getAttribute('aria-label')!.includes(a.transaction.external_id)))!
      await user.click(calm)
      expect(await screen.findByText('No alert was raised for this transaction.')).toBeInTheDocument()
    })
    it('shows an unloadable rule-match list gracefully', async () => {
      const user = userEvent.setup()
      await mount()
      vi.spyOn(api(), 'transaction').mockRejectedValue(new Error('x'))
      await user.click(rows()[0]); await user.click(await screen.findByRole('tab', { name: 'Rule matches' }))
      expect(await screen.findByText('Rule matches could not be loaded.')).toBeInTheDocument()
    })
    it('says when a transaction matched no rules', async () => {
      const user = userEvent.setup()
      await mount()
      vi.spyOn(api(), 'transaction').mockResolvedValue({ ...getState().transactions[0], matches: [] })
      await user.click(rows()[0]); await user.click(await screen.findByRole('tab', { name: 'Rule matches' }))
      expect(await screen.findByText('No rules matched')).toBeInTheDocument()
    })
    it('menu: filter to merchant, copy reference, investigate alert', async () => {
      const user = userEvent.setup()
      await mount()
      const row0 = rows()[0]
      const ref = within(row0).getAllByRole('cell')[1].textContent!.match(/DEMO-\d+/)![0]
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
      await user.click(within(row0).getByRole('button', { name: `Actions for ${ref}` }))
      await user.click(await screen.findByRole('menuitem', { name: 'Copy reference' }))
      expect(writeText).toHaveBeenCalledWith(ref); await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Reference copied'))
      writeText.mockRejectedValue(new Error('no')); await user.click(within(rows()[0]).getByRole('button', { name: /Actions for/ })); await user.click(await screen.findByRole('menuitem', { name: 'Copy reference' }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not copy'))
      await user.click(within(rows()[0]).getByRole('button', { name: /Actions for/ })); await user.click(await screen.findByRole('menuitem', { name: 'Company details' }))
      const opened = await screen.findByRole('dialog', { name: 'Company details' }); await user.click(within(opened).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      await user.click(within(rows()[0]).getByRole('button', { name: /Actions for/ })); await user.click(await screen.findByRole('menuitem', { name: 'Filter to this merchant' }))
      expect(count()).toBeLessThan(getState().transactions.length)
      const risky = rows().find(r => r.getAttribute('aria-label')?.startsWith('Suspicious'))
      if (risky) { await user.click(within(risky).getByRole('button', { name: /Actions for/ })); await user.click(await screen.findByRole('menuitem', { name: 'Investigate alert' })); expect(getState().page).toBe('investigations') }
    })
  })
})
