import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/server'
import { getState, set } from '@/store/app'
import { captureBankCallback, finishBankImport } from './bank'

const KEY = 'detection-monitor.truelayer'
const at = (path: string) => history.replaceState(null, '', path)
beforeEach(() => { vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(toast, 'success').mockReturnValue(1) })
afterEach(() => { at('/'); set({ demo: false, page: 'command' }) })

describe('captureBankCallback', () => {
  it('ignores any other path', () => {
    at('/?code=a&state=b'); captureBankCallback()
    expect(sessionStorage.getItem(KEY)).toBeNull(); expect(location.search).toBe('?code=a&state=b')
  })
  it('stores the code, scrubs it from the URL and opens settings', () => {
    at('/truelayer/callback?code=abc&state=xyz'); captureBankCallback()
    expect(JSON.parse(sessionStorage.getItem(KEY)!)).toEqual({ code: 'abc', state: 'xyz' })
    expect(location.pathname + location.hash).toBe('/#/settings'); expect(location.search).toBe('')
    expect(getState().page).toBe('settings')
  })
  it('tells the user when the bank connection was cancelled', () => {
    at('/truelayer/callback?error=access_denied&error_description=User%20said%20no'); captureBankCallback()
    expect(toast.error).toHaveBeenCalledWith('Bank connection cancelled', { description: 'User said no' })
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })
  it('falls back to the error code when there is no description', () => {
    at('/truelayer/callback?error=access_denied'); captureBankCallback()
    expect(toast.error).toHaveBeenCalledWith('Bank connection cancelled', { description: 'access_denied' })
  })
  it('does nothing visible for a callback with neither code nor error', () => {
    at('/truelayer/callback'); captureBankCallback()
    expect(toast.error).not.toHaveBeenCalled()
  })
  it('survives unavailable session storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    at('/truelayer/callback?code=a&state=b')
    expect(() => captureBankCallback()).not.toThrow()
  })
})

describe('finishBankImport', () => {
  it('does nothing without a pending callback', async () => {
    await finishBankImport(); expect(toast.success).not.toHaveBeenCalled()
  })
  it('skips (and clears) a pending import in demo mode', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ code: 'c', state: 's' })); set({ demo: true })
    await finishBankImport()
    expect(sessionStorage.getItem(KEY)).toBeNull(); expect(toast.success).not.toHaveBeenCalled()
  })
  it('ignores corrupt pending data', async () => {
    sessionStorage.setItem(KEY, '{not json'); await expect(finishBankImport()).resolves.toBeUndefined()
  })
  it('completes the import once and reports the counts', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ code: 'c', state: 's' })); set({ user: { id: '1', email: 'a', display_name: 'A', role: 'admin' } })
    let body: unknown
    server.use(
      http.post('/api/truelayer/import', async ({ request }) => { body = await request.json(); return HttpResponse.json({ accounts: 2, imported: 5, skipped: 1 }) }),
      http.get('/api/*', () => HttpResponse.json([])),
    )
    await finishBankImport()
    expect(body).toEqual({ code: 'c', state: 's' })
    expect(toast.success).toHaveBeenCalledWith('Bank connected (sandbox)', { description: '5 imported, 1 skipped across 2 account(s).' })
    expect(sessionStorage.getItem(KEY)).toBeNull()
    set({ user: null })
  })
})
