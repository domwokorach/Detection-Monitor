import { readFileSync } from 'node:fs'
import path from 'node:path'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

const publicFile = (name: string) => readFileSync(path.resolve(process.cwd(), 'public', name), 'utf8')

/**
 * Shared MSW server. The static datasets the app fetches from /data are served from the real files in public/,
 * so tests exercise the genuine boundary and earnings data. Tests add API handlers with `server.use(...)`;
 * any other unhandled request fails the test.
 */
export const server = setupServer(
  http.get('/data/topo.json', () => new HttpResponse(publicFile('data/topo.json'), { headers: { 'Content-Type': 'application/json' } })),
  http.get('/data/uk-cities-inequality.csv', () => new HttpResponse(publicFile('data/uk-cities-inequality.csv'), { headers: { 'Content-Type': 'text/csv' } })),
)
