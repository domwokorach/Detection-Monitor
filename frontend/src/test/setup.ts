import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import { logout } from '@/store/app'
import { server } from './server'

// The in-memory demo backend simulates 150-400 ms of latency per call.
configure({ asyncUtilTimeout: 4000 })

// jsdom lacks these browser APIs that Radix, Recharts, d3 and the sidebar rely on.
// observe() reports a fixed 600x400 box once, so size-dependent charts and maps render.
class ResizeObserverStub {
  constructor(private cb: ResizeObserverCallback) {}
  observe(target: Element) { queueMicrotask(() => this.cb([{ target, contentRect: { width: 600, height: 400, top: 0, left: 0, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} } } as ResizeObserverEntry], this as unknown as ResizeObserver)) }
  unobserve() {} disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
window.matchMedia = window.matchMedia || ((query: string) => ({
  matches: false, media: query, onchange: null, addListener() {}, removeListener() {},
  addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
}) as MediaQueryList)
window.scrollTo = (() => {}) as typeof window.scrollTo
Element.prototype.scrollIntoView = () => {}
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = () => {}

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
// logout() also stops the store's polling timer, so one test's session can never refresh another's state.
afterEach(() => { cleanup(); logout(); server.resetHandlers(); sessionStorage.clear(); localStorage.clear() })
afterAll(() => server.close())
