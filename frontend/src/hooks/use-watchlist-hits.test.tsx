import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { newQueryClient } from '@/test/helpers'
import { server } from '@/test/server'
import { useWatchlistHits } from './use-watchlist-hits'

const hits = (generated_at = '2026-11-13T10:00:00Z') => ({
  range: '24h', generated_at, window_start: '', window_end: '', bucket_seconds: 3600, high_risk_threshold: 60, version: '1', events: [],
  totals: { total: 0, high_risk: 0, sanctions: 0, pep: 0, other: 0, unreviewed: 0, escalated: 0 }, buckets: [],
})
const stream = (frames: string[], hold = true) => new HttpResponse(new ReadableStream({ start(c) { frames.forEach(f => c.enqueue(new TextEncoder().encode(f))); if (!hold) c.close() } }), { headers: { 'Content-Type': 'text/event-stream' } })
const setup = (range: '24h' | '7d' = '24h', enabled = true) => {
  const qc = newQueryClient()
  return renderHook(({ r }) => useWatchlistHits(r, enabled), { initialProps: { r: range }, wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> })
}

describe('useWatchlistHits', () => {
  it('stays idle while disabled', () => {
    const { result } = setup('24h', false)
    expect(result.current.link).toBe('connecting'); expect(result.current.data).toBeUndefined(); expect(result.current.lastUpdated).toBeNull()
  })
  it('loads data and reports a live link once the stream opens', async () => {
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), http.get('/api/watchlist/stream', () => stream(['event: changed\ndata: {}\n\n'])))
    const { result, unmount } = setup()
    await waitFor(() => expect(result.current.link).toBe('live'))
    await waitFor(() => expect(result.current.data?.version).toBe('1'))
    expect(result.current.lastUpdated).toBeInstanceOf(Date)
    unmount()
  })
  it('reports polling when the stream is down but the API answers', async () => {
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), http.get('/api/watchlist/stream', () => new HttpResponse(null, { status: 500 })))
    const { result, unmount } = setup()
    await waitFor(() => expect(result.current.link).toBe('polling'))
    unmount()
  })
  it('keeps the last good data and reports disconnected when a refetch fails', async () => {
    let n = 0
    server.use(http.get('/api/watchlist/hits', () => (++n === 1 ? HttpResponse.json(hits()) : HttpResponse.json({ bad: true }))), http.get('/api/watchlist/stream', () => stream(['event: changed\ndata: {}\n\n'])))
    const { result, unmount } = setup()
    await waitFor(() => expect(result.current.data).toBeTruthy())
    await result.current.refetch()
    await waitFor(() => expect(result.current.link).toBe('disconnected'))
    expect(result.current.data?.version).toBe('1')
    unmount()
  })
  it('rejects a response that is much older than one already shown', async () => {
    let n = 0
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits(++n === 1 ? '2026-11-13T10:00:00Z' : '2026-11-13T08:00:00Z'))), http.get('/api/watchlist/stream', () => stream([])))
    const { result, unmount } = setup()
    await waitFor(() => expect(result.current.data).toBeTruthy())
    await result.current.refetch()
    await waitFor(() => expect(result.current.error?.message).toBe('Stale watchlist response ignored'))
    unmount()
  })
  it('stops reconnecting after the session is rejected', async () => {
    let streams = 0
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), http.get('/api/watchlist/stream', () => { streams++; return new HttpResponse(null, { status: 401 }) }))
    const { unmount } = setup()
    await waitFor(() => expect(streams).toBe(1))
    unmount()
  })
  it('aborts on an unauthorised frame', async () => {
    let streams = 0
    server.use(http.get('/api/watchlist/hits', () => HttpResponse.json(hits())), http.get('/api/watchlist/stream', () => { streams++; return stream(['event: unauthorised\ndata: {}\n\n']) }))
    const { unmount } = setup()
    await waitFor(() => expect(streams).toBe(1))
    unmount()
  })
})
