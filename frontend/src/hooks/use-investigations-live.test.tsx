import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newQueryClient } from '@/test/helpers'
import { server } from '@/test/server'
import { useInvestigationsLive } from './use-investigations-live'

const stream = (frames: string[], hold = false) => new HttpResponse(new ReadableStream({
  start(c) { frames.forEach(f => c.enqueue(new TextEncoder().encode(f))); if (!hold) c.close() },
}), { headers: { 'Content-Type': 'text/event-stream' } })

const setup = (enabled = true) => {
  const qc = newQueryClient(); const invalidate = vi.spyOn(qc, 'invalidateQueries')
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { invalidate, ...renderHook(() => useInvestigationsLive(enabled), { wrapper }) }
}
afterEach(() => vi.useRealTimers())

describe('useInvestigationsLive', () => {
  it('does nothing while disabled', () => {
    const { result } = setup(false)
    expect(result.current.mode).toBe('connecting')
  })
  it('goes live on open, tracks heartbeat cursors and refreshes when an investigation event arrives', async () => {
    const urls: string[] = []
    server.use(http.get('/api/investigations/stream', ({ request }) => {
      urls.push(new URL(request.url).search)
      return stream(['event: hello\ndata: {"cursor":5}\n\n', 'event: heartbeat\ndata: {}\n\n', 'event: investigation\ndata: {"seq":9,"alert_id":"a1","actor":"x","at":"t","kind":null}\n\n'], true)
    }))
    const { result, invalidate, unmount } = setup()
    await waitFor(() => expect(result.current.mode).toBe('live'))
    await waitFor(() => expect(result.current.lastEvent).toMatchObject({ seq: 9, alert_id: 'a1' }))
    expect(result.current.lastSignal).toBeTypeOf('number')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['investigations'] })
    await act(async () => { await result.current.refresh() })
    unmount()
  })
  it('falls back to polling and reconnects from the last cursor when the stream drops', async () => {
    const urls: string[] = []
    let n = 0
    server.use(http.get('/api/investigations/stream', ({ request }) => {
      urls.push(new URL(request.url).search)
      return ++n === 1 ? stream(['event: investigation\ndata: {"seq":3,"alert_id":"a","actor":"x","at":"t","kind":null}\n\n']) : stream([], true)
    }))
    const { result, unmount } = setup()
    await waitFor(() => expect(result.current.mode).toBe('polling'))
    await waitFor(() => expect(result.current.mode).toBe('live'), { timeout: 4000 })
    expect(urls).toEqual(['', '?after=3'])
    unmount()
  })
  it('retries after a server error with back-off', async () => {
    let n = 0
    server.use(http.get('/api/investigations/stream', () => (++n === 1 ? new HttpResponse(null, { status: 503 }) : stream([], true))))
    const { result, unmount } = setup()
    await waitFor(() => expect(result.current.mode).toBe('polling'))
    await waitFor(() => expect(result.current.mode).toBe('live'), { timeout: 4000 })
    unmount()
  })
  it('stops for good on 401', async () => {
    let n = 0
    server.use(http.get('/api/investigations/stream', () => { n++; return new HttpResponse(null, { status: 401 }) }))
    const { unmount } = setup()
    await waitFor(() => expect(n).toBe(1))
    await new Promise(r => setTimeout(r, 1500))
    expect(n).toBe(1)
    unmount()
  })
  it('aborts when the server reports the session as unauthorised', async () => {
    let n = 0
    server.use(http.get('/api/investigations/stream', () => { n++; return stream(['event: unauthorised\ndata: {}\n\n'], true) }))
    const { unmount } = setup()
    await waitFor(() => expect(n).toBe(1))
    unmount()
  })
})
