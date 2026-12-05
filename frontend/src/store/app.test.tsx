import { act, renderHook } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/server'
import { ApiError } from '@/services/http'
import { api, enterDemo, getState, guarded, isAdmin, login, logout, navigate, openAlert, openSettings, refresh, restoreSession, set, signOut, useApp, useMerchantLookup } from './app'

const SESSION_KEY = 'detection-monitor.session'
const user = { id: 'u1', email: 'a@live.test', display_name: 'Live', role: 'analyst' as const }
const emptyApi = () => [
  http.get('/api/overview', () => HttpResponse.json({ transactions: 0, screened: 0, flagged: 0, open_alerts: 0, high_priority: 0, pending_jobs: 0, alert_rate: 0 })),
  http.get('/api/analytics/daily', () => HttpResponse.json([])),
  ...['alerts', 'transactions', 'rules', 'rules/stats', 'accounts', 'audit', 'merchants'].map(p => http.get(`/api/${p}`, () => HttpResponse.json([]))),
]

beforeEach(() => { vi.spyOn(toast, 'warning').mockReturnValue(1); vi.spyOn(toast, 'info').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(toast, 'success').mockReturnValue(1) })
afterEach(() => { logout(); history.replaceState(null, '', '/'); vi.useRealTimers() })

describe('navigation', () => {
  it('updates the page and the URL hash', () => {
    navigate('alerts'); expect(getState().page).toBe('alerts'); expect(location.hash).toBe('#/alerts')
    navigate('alerts'); expect(location.hash).toBe('#/alerts')
  })
  it('follows hash changes, mapping the legacy "dashboard" hash and unknown pages to the command centre', () => {
    for (const [hash, page] of [['#/rules', 'rules'], ['#/dashboard', 'command'], ['#/nonsense', 'command']] as const) {
      location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); expect(getState().page).toBe(page)
    }
  })
  it('opens an alert in investigations and settings on a tab', () => {
    openAlert('a1'); expect(getState()).toMatchObject({ focusAlertId: 'a1', page: 'investigations' })
    openSettings('security'); expect(getState()).toMatchObject({ settingsTab: 'security', page: 'settings' })
  })
})

describe('demo session', () => {
  it('signs in, loads every collection and persists the session', async () => {
    await enterDemo()
    const s = getState()
    expect(s).toMatchObject({ demo: true, loaded: true, live: true, error: '' })
    expect(s.user?.role).toBe('admin'); expect(isAdmin(s)).toBe(true)
    expect(s.alerts.length).toBeGreaterThan(0); expect(s.transactions.length).toBeGreaterThan(0); expect(s.rules.length).toBe(4)
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)!)).toMatchObject({ demo: true })
  })
  it('an analyst is not an admin', async () => {
    await enterDemo('analyst@demo.local'); expect(isAdmin(getState())).toBe(false)
  })
  it('restores a stored demo session and ignores a corrupt one', async () => {
    await enterDemo(); const raw = sessionStorage.getItem(SESSION_KEY)!; logout()
    sessionStorage.setItem(SESSION_KEY, raw); await restoreSession(); expect(getState().user?.email).toBe('admin@demo.local')
    logout(); sessionStorage.setItem(SESSION_KEY, '{broken'); await restoreSession(); expect(getState().user).toBeNull()
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()
    await restoreSession(); expect(getState().user).toBeNull()
  })
  it('does not refresh without a user', async () => { await refresh(); expect(getState().loading).toBe(false) })
  it('warns once about new high-risk transactions that appear after the first load', async () => {
    await enterDemo()
    const known = getState().transactions
    const risky = { ...known[0], id: 'new-risky', risk_score: 90, counterparty: 'Fresh Ltd' }
    const spy = vi.spyOn(api(), 'transactions').mockResolvedValue([risky, { ...known[0], id: 'new-risky-2', risk_score: 95 }, ...known])
    await refresh({ silent: true })
    expect(toast.warning).toHaveBeenCalledWith('2 new high-risk transactions', { description: expect.stringContaining('Fresh Ltd') })
    spy.mockResolvedValue([{ ...known[0], id: 'low', risk_score: 5 }, ...known]); await refresh({ silent: true })
    expect(toast.warning).toHaveBeenCalledTimes(1)
    spy.mockResolvedValue([{ ...known[0], id: 'one-risky', risk_score: 99 }, ...known]); await refresh({ silent: true })
    expect(toast.warning).toHaveBeenLastCalledWith('1 new high-risk transaction', expect.anything())
  })
  it('keeps the dashboard up when only the merchant lookup fails', async () => {
    await enterDemo(); const before = getState().merchants
    vi.spyOn(api(), 'merchants').mockRejectedValue(new Error('down')); await refresh({ silent: true })
    expect(getState()).toMatchObject({ error: '', live: true }); expect(getState().merchants).toBe(before)
  })
  it('reports a failed refresh without logging out', async () => {
    await enterDemo()
    vi.spyOn(api(), 'overview').mockRejectedValue(new Error('boom')); await refresh()
    expect(getState()).toMatchObject({ error: 'boom', live: false, loading: false })
    vi.spyOn(api(), 'overview').mockRejectedValue('not an error'); await refresh()
    expect(getState().error).toBe('Failed to load data')
  })
  it('polls on an interval while the tab is visible and stops after logout', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await enterDemo()
    const spy = vi.spyOn(api(), 'overview')
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) }); expect(spy).toHaveBeenCalledTimes(1)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) }); expect(spy).toHaveBeenCalledTimes(1)
    logout(); vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(16000) }); expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('live session', () => {
  it('signs in with the API, sets the bearer token and clears everything on sign-out', async () => {
    let auth: string | null = null
    server.use(http.post('/api/auth/login', () => HttpResponse.json({ access_token: 'tok', token_type: 'bearer', user })),
      http.get('/api/overview', ({ request }) => { auth = request.headers.get('authorization'); return HttpResponse.json({}) }),
      ...emptyApi().slice(1))
    await login('a@live.test', 'pw')
    expect(getState()).toMatchObject({ demo: false, loaded: true }); expect(auth).toBe('Bearer tok')
    let logoutCalled = false
    server.use(http.post('/api/auth/logout', () => { logoutCalled = true; return new HttpResponse(null, { status: 204 }) }))
    await signOut()
    expect(logoutCalled).toBe(true); expect(getState().user).toBeNull(); expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()
  })
  it('signs out locally even when the API is unreachable', async () => {
    server.use(...emptyApi(), http.post('/api/auth/login', () => HttpResponse.json({ access_token: 't', token_type: 'bearer', user })), http.post('/api/auth/logout', () => HttpResponse.error()))
    await login('a', 'b'); await signOut(); expect(getState().user).toBeNull()
  })
  it('restores a stored live session', async () => {
    server.use(...emptyApi())
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ access_token: 't', token_type: 'bearer', user, demo: false }))
    await restoreSession(); expect(getState().user?.email).toBe('a@live.test'); expect(getState().demo).toBe(false)
  })
  it('signs the user out and says so when the API answers 401', async () => {
    server.use(...emptyApi(), http.post('/api/auth/login', () => HttpResponse.json({ access_token: 't', token_type: 'bearer', user })))
    await login('a', 'b')
    server.use(http.get('/api/overview', () => HttpResponse.json({ detail: 'expired' }, { status: 401 })))
    await refresh({ silent: true })
    expect(getState().user).toBeNull(); expect(toast.info).toHaveBeenCalledWith('Session expired', { description: 'Please sign in again.' })
  })
  it('rejects a failed sign-in so the form can show the error', async () => {
    server.use(http.post('/api/auth/login', () => HttpResponse.json({ detail: 'Invalid credentials' }, { status: 401 })))
    await expect(login('a', 'bad')).rejects.toBeInstanceOf(ApiError)
    expect(getState().user).toBeNull()
  })
})

describe('guarded', () => {
  it('runs the action, toasts success and refreshes', async () => {
    await enterDemo(); const spy = vi.spyOn(api(), 'alerts')
    expect(await guarded(async () => 42, 'Saved')).toBe(42)
    expect(toast.success).toHaveBeenCalledWith('Saved'); expect(spy).toHaveBeenCalled()
  })
  it('stays quiet without a success message', async () => {
    await enterDemo(); await guarded(async () => 1); expect(toast.success).not.toHaveBeenCalled()
  })
  it.each([[new Error('nope'), 'nope'], ['str', 'Unknown error']])('toasts a failure (%s) and resolves undefined', async (err, description) => {
    expect(await guarded(async () => { throw err })).toBeUndefined()
    expect(toast.error).toHaveBeenCalledWith('Action failed', { description })
  })
})

describe('hooks', () => {
  it('useApp re-renders on state changes', () => {
    const { result } = renderHook(() => useApp())
    act(() => set({ search: 'acme' })); expect(result.current.search).toBe('acme')
    act(() => set({ search: '' }))
  })
  it('useMerchantLookup matches verified merchants by normalised name only', async () => {
    await enterDemo()
    const { result } = renderHook(() => useMerchantLookup())
    expect(result.current('  AMAZON! ')?.domain).toBe('amazon.co.uk')
    expect(result.current('Amazon Marketplace')).toBeUndefined()
  })
})
