import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { server } from '@/test/server'
import { ApiError, authHeaders, liveBackend, request, setAccessToken } from './http'

afterEach(() => setAccessToken(null))

describe('request', () => {
  it('returns parsed JSON and prefixes /api', async () => {
    server.use(http.get('/api/overview', () => HttpResponse.json({ transactions: 3 })))
    await expect(request('/overview')).resolves.toEqual({ transactions: 3 })
  })
  it('sends the bearer token and JSON content type only when applicable', async () => {
    let seen: Headers | undefined
    server.use(http.post('/api/x', ({ request: r }) => { seen = r.headers; return HttpResponse.json({}) }))
    setAccessToken('tok')
    await request('/x', { method: 'POST', body: '{}' })
    expect(seen?.get('authorization')).toBe('Bearer tok')
    expect(seen?.get('content-type')).toBe('application/json')
    expect(authHeaders()).toEqual({ Authorization: 'Bearer tok' })
    setAccessToken(null)
    expect(authHeaders()).toEqual({})
  })
  it('surfaces a string detail from the API as an ApiError', async () => {
    server.use(http.get('/api/x', () => HttpResponse.json({ detail: 'Nope' }, { status: 403 })))
    const err = await request('/x').catch(e => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 403, message: 'Nope' })
  })
  it('joins FastAPI validation messages', async () => {
    server.use(http.get('/api/x', () => HttpResponse.json({ detail: [{ msg: 'too short' }, { msg: 'bad email' }] }, { status: 422 })))
    await expect(request('/x')).rejects.toThrow('too short; bad email')
  })
  it('falls back to a generic message when there is no usable body', async () => {
    server.use(http.get('/api/x', () => new HttpResponse('<html>', { status: 502 })))
    await expect(request('/x')).rejects.toThrow('Request failed (502)')
    server.use(http.get('/api/y', () => HttpResponse.json({ detail: 42 }, { status: 400 })))
    await expect(request('/y')).rejects.toThrow('Request failed (400)')
  })
  it('reports an unreachable API with status 0', async () => {
    server.use(http.get('/api/x', () => HttpResponse.error()))
    await expect(request('/x')).rejects.toMatchObject({ status: 0, message: expect.stringContaining('Cannot reach the API') })
  })
  it('tolerates an empty success body', async () => {
    server.use(http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })))
    await expect(liveBackend.logout()).resolves.toBeUndefined()
  })
})

describe('liveBackend', () => {
  const calls: { method: string; url: string; body?: unknown }[] = []
  const record = async ({ request: r }: { request: Request }) => {
    const text = await r.text()
    calls.push({ method: r.method, url: new URL(r.url).pathname + new URL(r.url).search, body: text ? JSON.parse(text) : undefined })
    return HttpResponse.json({})
  }
  it('maps every method to the documented endpoint', async () => {
    calls.length = 0
    server.use(http.all('/api/*', record))
    const b = liveBackend
    await b.login('a@b.c', 'pw'); await b.riskMap(); await b.overview(); await b.daily(14); await b.accounts(); await b.transactions(); await b.transactions(5)
    await b.transaction('t/1'); await b.investigation('a 1'); await b.evidenceReviewed('a1', 'ok'); await b.evidenceReviewed('a1')
    await b.alerts(); await b.alert('a1'); await b.reviewAlert('a1', { status: 'CLOSED' }); await b.rules(); await b.ruleStats()
    await b.createRule({ code: 'C', name: 'n', description: 'd', kind: 'VELOCITY', config: {}, weight: 1, enabled: true })
    await b.updateRule('r1', { expected_version: 1, weight: 5 }); await b.audit(); await b.audit(3); await b.merchants()
    await b.verifyMerchant('Amazon', 'amazon.co.uk'); await b.brandSearch('a&b'); await b.bankConnectUrl(); await b.bankImport('c', 's')
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
      'POST /api/auth/login', 'GET /api/risk-map', 'GET /api/overview', 'GET /api/analytics/daily?days=14', 'GET /api/accounts', 'GET /api/transactions?limit=500', 'GET /api/transactions?limit=5',
      'GET /api/transactions/t%2F1', 'GET /api/alerts/a%201/investigation', 'POST /api/alerts/a1/evidence-reviewed', 'POST /api/alerts/a1/evidence-reviewed',
      'GET /api/alerts?limit=500', 'GET /api/alerts/a1', 'PATCH /api/alerts/a1', 'GET /api/rules', 'GET /api/rules/stats', 'POST /api/rules', 'PATCH /api/rules/r1',
      'GET /api/audit?limit=500', 'GET /api/audit?limit=3', 'GET /api/merchants', 'POST /api/merchants', 'GET /api/brands/search?q=a%26b', 'GET /api/truelayer/connect', 'POST /api/truelayer/import',
    ])
    expect(calls[0].body).toEqual({ email: 'a@b.c', password: 'pw' })
    expect(calls[9].body).toEqual({ note: 'ok' }); expect(calls[10].body).toEqual({ note: null })
  })
})
