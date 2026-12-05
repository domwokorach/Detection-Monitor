import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/test/server'
import { setAccessToken } from './http'
import { downloadExport, fetchRegister, fetchSummary, filterParams, NO_FILTERS, readEventStream, readSse } from './investigations'

describe('filterParams', () => {
  it('omits empty filters', () => { expect(filterParams(NO_FILTERS).toString()).toBe('') })
  it('expands "active" into the open statuses and trims the query', () => {
    expect(filterParams({ ...NO_FILTERS, q: '  acme ', status: 'active' }).toString()).toBe('q=acme&status=OPEN%2CIN_REVIEW%2CESCALATED')
  })
  it('passes a single status, severity, analyst and dates through', () => {
    const p = filterParams({ q: '', status: 'CLOSED', severity: 'high', analyst_id: 'u1', start_date: '2026-01-01', end_date: '2026-02-01' })
    expect(Object.fromEntries(p)).toEqual({ status: 'CLOSED', severity: 'high', analyst_id: 'u1', start_date: '2026-01-01', end_date: '2026-02-01' })
  })
})

describe('register and summary', () => {
  it('sends filters with sort and paging', async () => {
    let qs = ''
    server.use(http.get('/api/investigations', ({ request }) => { qs = new URL(request.url).search; return HttpResponse.json({ items: [], total: 0 }) }))
    await fetchRegister({ filters: { ...NO_FILTERS, status: 'OPEN' }, sort: 'risk_score', dir: 'desc', page: 2, pageSize: 25 })
    expect(Object.fromEntries(new URLSearchParams(qs))).toEqual({ status: 'OPEN', sort: 'risk_score', direction: 'desc', page: '2', page_size: '25' })
  })
  it('fetches the summary', async () => {
    server.use(http.get('/api/investigations/summary', () => HttpResponse.json({ total: 4 })))
    await expect(fetchSummary()).resolves.toMatchObject({ total: 4 })
  })
})

const sse = (text: string) => new HttpResponse(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close() } }), { headers: { 'Content-Type': 'text/event-stream' } })

describe('readSse', () => {
  afterEach(() => setAccessToken(null))
  it('emits open, then parsed frames, defaulting the event name and skipping malformed data', async () => {
    let auth: string | null = null
    server.use(http.get('/api/stream', ({ request }) => { auth = request.headers.get('authorization'); return sse('event: alert\ndata: {"id":1}\n\ndata: {"id":2}\n\nevent: x\ndata: {oops\n\n: comment\n\nevent: split\ndata: {"a":\ndata: 1}\n\n') }))
    setAccessToken('tok')
    const got: [string, unknown][] = []
    await readSse('/api/stream', new AbortController().signal, (e, d) => got.push([e, d]))
    expect(auth).toBe('Bearer tok')
    expect(got).toEqual([['open', null], ['alert', { id: 1 }], ['message', { id: 2 }]].concat([['split', { a: 1 }]] as never))
  })
  it('rejects when the stream is unavailable', async () => {
    server.use(http.get('/api/stream', () => new HttpResponse(null, { status: 401 })))
    await expect(readSse('/api/stream', new AbortController().signal, () => {})).rejects.toMatchObject({ status: 401, message: 'Stream unavailable (401)' })
  })
  it('reads the investigations stream, resuming after a sequence number', async () => {
    const urls: string[] = []
    server.use(http.get('/api/investigations/stream', ({ request }) => { urls.push(new URL(request.url).search); return sse('') }))
    await readEventStream(new AbortController().signal, null, () => {})
    await readEventStream(new AbortController().signal, 0, () => {})
    await readEventStream(new AbortController().signal, 42, () => {})
    expect(urls).toEqual(['', '?after=0', '?after=42'])
  })
})

describe('downloadExport', () => {
  let clicked: HTMLAnchorElement[] = []
  beforeEach(() => {
    clicked = []
    URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this) })
  })
  const csv = (headers: Record<string, string> = {}) => new HttpResponse('a,b\n1,2\n', { headers: { 'Content-Type': 'text/csv', ...headers } })

  it('saves a direct CSV response using the server filename and row count', async () => {
    let qs = ''
    server.use(http.get('/api/investigations/export.csv', ({ request }) => { qs = new URL(request.url).search; return csv({ 'Content-Disposition': 'attachment; filename="cases.csv"', 'X-Export-Rows': '7', 'X-Export-Generated-At': '2026-11-13T10:00:00Z' }) }))
    const r = await downloadExport('page', new URLSearchParams('status=OPEN'), vi.fn())
    expect(qs).toBe('?status=OPEN&scope=page')
    expect(r).toEqual({ filename: 'cases.csv', rows: 7, generatedAt: '2026-11-13T10:00:00Z' })
    expect(clicked[0].download).toBe('cases.csv'); expect(clicked[0].href).toBe('blob:x')
  })
  it('falls back to a default filename and zero rows', async () => {
    server.use(http.get('/api/investigations/export.csv', () => csv()))
    expect(await downloadExport('all', new URLSearchParams(), vi.fn())).toEqual({ filename: 'detection-monitor-investigations.csv', rows: 0, generatedAt: null })
  })
  it('turns an API error into a readable message', async () => {
    server.use(http.get('/api/investigations/export.csv', () => HttpResponse.json({ detail: 'Not allowed' }, { status: 403 })))
    await expect(downloadExport('all', new URLSearchParams(), vi.fn())).rejects.toThrow('Not allowed')
    server.use(http.get('/api/investigations/export.csv', () => new HttpResponse('boom', { status: 500 })))
    await expect(downloadExport('all', new URLSearchParams(), vi.fn())).rejects.toThrow('Export failed (500)')
    server.use(http.get('/api/investigations/export.csv', () => HttpResponse.json({ detail: [1] }, { status: 400 })))
    await expect(downloadExport('all', new URLSearchParams(), vi.fn())).rejects.toThrow('Export failed (400)')
  })
  it('reports an unreachable API', async () => {
    server.use(http.get('/api/investigations/export.csv', () => HttpResponse.error()))
    await expect(downloadExport('all', new URLSearchParams(), vi.fn())).rejects.toThrow('Cannot reach the API')
  })

  describe('large exports run as a background job', () => {
    const accepted = () => http.get('/api/investigations/export.csv', () => HttpResponse.json({ job_id: 'j1', total: 100, status_url: '/api/jobs/j1' }, { status: 202 }))
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
    afterEach(() => vi.useRealTimers())
    const run = async (p: Promise<unknown>) => { const settled = p.then(v => v, e => e); await vi.advanceTimersByTimeAsync(5000); return settled }

    it('polls until ready, reports progress, then downloads', async () => {
      let polls = 0
      server.use(accepted(),
        http.get('/api/jobs/j1', () => HttpResponse.json(++polls < 2 ? { status: 'RUNNING', processed: 40, total: 100, error: null, download_url: null } : { status: 'READY', processed: 100, total: 100, error: null, download_url: '/api/jobs/j1/file' })),
        http.get('/api/jobs/j1/file', () => csv({ 'X-Export-Rows': '100' })))
      const progress = vi.fn()
      const r = await run(downloadExport('all', new URLSearchParams(), progress))
      expect(r).toMatchObject({ rows: 100 })
      expect(progress.mock.calls.map(c => c[0])).toEqual([{ processed: 0, total: 100 }, { processed: 40, total: 100 }, { processed: 100, total: 100 }])
    })
    it('fails when the job fails, with or without a server error', async () => {
      server.use(accepted(), http.get('/api/jobs/j1', () => HttpResponse.json({ status: 'FAILED', processed: 0, total: 100, error: 'disk full', download_url: null })))
      expect(await run(downloadExport('all', new URLSearchParams(), vi.fn()))).toHaveProperty('message', 'Export failed on the server (disk full)')
      server.use(http.get('/api/jobs/j1', () => HttpResponse.json({ status: 'FAILED', processed: 0, total: 100, error: null, download_url: null })))
      expect(await run(downloadExport('all', new URLSearchParams(), vi.fn()))).toHaveProperty('message', 'Export failed on the server')
    })
    it('fails when the job expired', async () => {
      server.use(accepted(), http.get('/api/jobs/j1', () => HttpResponse.json({ status: 'EXPIRED', processed: 0, total: 100, error: null, download_url: null })))
      expect(await run(downloadExport('all', new URLSearchParams(), vi.fn()))).toHaveProperty('message', 'Export expired before it could be downloaded')
    })
    it('fails when the finished file cannot be downloaded', async () => {
      server.use(accepted(), http.get('/api/jobs/j1', () => HttpResponse.json({ status: 'READY', processed: 100, total: 100, error: null, download_url: '/api/jobs/j1/file' })),
        http.get('/api/jobs/j1/file', () => HttpResponse.json({ detail: 'gone' }, { status: 410 })))
      expect(await run(downloadExport('all', new URLSearchParams(), vi.fn()))).toHaveProperty('message', 'gone')
    })
  })
})
