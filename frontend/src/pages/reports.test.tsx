import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import Reports from './reports'

let blobs: Blob[] = [], downloads: string[] = []
beforeEach(() => {
  blobs = []; downloads = []
  URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:x' }); URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download) })
  vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'info').mockReturnValue(1)
})

describe('Reports page', () => {
  it('lists the three exports with record counts, disabled until data has loaded', async () => {
    set({ user: null, loaded: false, error: '', alerts: [], transactions: [], audit: [] })
    const { unmount } = renderWithProviders(<Reports />)
    expect(screen.getAllByRole('button', { name: /Export CSV/ })).toHaveLength(3); for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled(); unmount()
    await signInDemo('reports'); renderWithProviders(<Reports />)
    expect(screen.getByText(`${getState().alerts.length.toLocaleString()} records`)).toBeInTheDocument()
    for (const b of screen.getAllByRole('button')) expect(b).toBeEnabled()
  })
  it.each([['Suspicious Activity Review', 'alerts', 'alert_id,status,priority'], ['Monitored Transactions', 'transactions', 'id,counterparty,country'], ['Audit Trail', 'audit', 'seq,actor,action']])('exports %s as a dated CSV', async (title, name, header) => {
    await signInDemo('reports'); renderWithProviders(<Reports />)
    const card = screen.getByRole('heading', { name: title }).closest('[data-slot=card]') as HTMLElement
    await userEvent.click(card.querySelector('button')!)
    expect(downloads[0]).toMatch(new RegExp(`^detection-monitor-${name}-\\d{4}-\\d{2}-\\d{2}\\.csv$`)); expect(toast.success).toHaveBeenCalledWith(`${name} exported`)
    const text = await blobs[0].text(); expect(text.split('\n')[0].startsWith(header)).toBe(true); expect(text.split('\n').length).toBeGreaterThan(1)
  })
  it('neutralises spreadsheet formulas and escapes quotes', async () => {
    await signInDemo('reports')
    const a = { ...getState().alerts[0], transaction: { ...getState().alerts[0].transaction, counterparty: '=HYPERLINK("http://evil")' }, disposition: '+SUM(1)' as never }
    const b = { ...a, id: 'b', transaction: { ...a.transaction, counterparty: 'Says "hi"' }, disposition: null }
    set({ alerts: [a, b] }); renderWithProviders(<Reports />)
    await userEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[0])
    const csv = await blobs[0].text()
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`); expect(csv).toContain(`"'+SUM(1)"`); expect(csv).toContain('"Says ""hi"""')
  })
  it('tells the user when there is nothing to export', async () => {
    await signInDemo('reports'); set({ audit: [] }); renderWithProviders(<Reports />)
    await userEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[2]); expect(toast.info).toHaveBeenCalledWith('Nothing to export yet'); expect(downloads).toHaveLength(0)
  })
  it('shows a load error', () => {
    set({ user: null, loaded: false, error: 'No data' }); renderWithProviders(<Reports />); expect(screen.getByRole('alert')).toHaveTextContent('No data')
    void waitFor
  })
})
