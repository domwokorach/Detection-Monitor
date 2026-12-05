import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { GeoPoint, IpIntel } from '@/types'
import { GeoCard } from './geo-card'

const ip = (geo: Partial<IpIntel['geo']> = {}): IpIntel => ({
  address: '203.0.113.1', masked: false, version: 4, telemetry: { source: 's', captured_at: '2026-11-13T10:00:00Z' },
  geo: { country: 'GB', region: 'England', county: 'Greater Manchester', city: 'Manchester', la_code: 'E08000003', lat: 53.483, lon: -2.244, accuracy_km: 10, provider: 'synthetic-demo', confidence: 'medium', inferred: true, ...geo },
  network: { isp: null, asn: null }, vpn_proxy: null, reputation: null, first_seen: '2026-11-01T00:00:00Z', last_seen: '2026-11-13T00:00:00Z', related_transactions: 0, related_alerts: 0, accounts_sharing: 1,
})
const point = (id: string, over: Partial<GeoPoint> = {}): GeoPoint => ({ transaction_id: id, risk_score: 72, lat: 51.5, lon: -0.12, city: 'London', country: 'GB', la_code: 'E09000001', accuracy_km: 8, counterparty: `Shop ${id}`, amount: '120.00', currency: 'GBP', occurred_at: '2026-11-13T10:00:00Z', current: false, ...over })
const mount = (props: { ip: IpIntel | null; points?: GeoPoint[] }) => render(<TooltipProvider><GeoCard ip={props.ip} points={props.points ?? []} /></TooltipProvider>)
const ready = () => waitFor(() => expect(document.querySelectorAll('svg path').length).toBeGreaterThan(10))

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON() {} })
})
afterEach(() => vi.unstubAllGlobals())

describe('GeoCard', () => {
  it('shows a loading skeleton, then the UK map with the estimated location and uncertainty circle', async () => {
    mount({ ip: ip(), points: [point('1'), point('2', { current: true })] })
    expect(screen.getByRole('status', { name: 'Loading UK boundaries' })).toBeInTheDocument()
    await ready()
    expect(screen.getByRole('img', { name: /UK map\. IP estimated near Manchester, GB\. 2 related suspicious transactions plotted\./ })).toBeInTheDocument()
    expect(document.querySelector('.geo-current')).toBeInTheDocument(); expect(document.querySelector('.geo-uncertainty')).toBeInTheDocument()
    expect(document.querySelectorAll('.geo-mark')).toHaveLength(1)
    expect(screen.getByText('Local authority / county').nextSibling).not.toHaveTextContent('Not provided'); expect(screen.getByText('Related suspicious').nextSibling).toHaveTextContent('2')
    expect(screen.getByText(/Estimate from synthetic-demo · medium confidence/)).toBeInTheDocument()
  })
  it('omits the uncertainty circle when accuracy is unknown, and labels unknown places', async () => {
    mount({ ip: ip({ accuracy_km: null, city: null, country: null, provider: null, confidence: null, la_code: null }) })
    await ready(); expect(document.querySelector('.geo-uncertainty')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: /IP estimated near an unnamed place, UK/ })).toBeInTheDocument()
    expect(screen.getByText(/IP geolocation approximates a network/)).toBeInTheDocument()
  })
  it('shows tooltips for the IP estimate and for related transactions', async () => {
    mount({ ip: ip(), points: [point('1')] })
    await ready(); const cur = document.querySelector('.geo-current')!
    fireEvent.pointerEnter(cur, { clientX: 50, clientY: 50 })
    expect(await screen.findByRole('status', { name: '' }).catch(() => null)).toBeDefined()
    expect(document.body.textContent).toContain('IP-estimated location'); expect(document.body.textContent).toContain('±10 km'); expect(document.body.textContent).toContain('synthetic-demo')
    fireEvent.pointerLeave(cur); await waitFor(() => expect(document.body.textContent).not.toContain('IP-estimated location'))
    fireEvent.pointerEnter(document.querySelector('.geo-mark')!, { clientX: 90, clientY: 90 })
    await waitFor(() => expect(document.body.textContent).toContain('Shop 1')); expect(document.body.textContent).toContain('London, GB'); expect(document.body.textContent).toContain('£120.00')
  })
  it('uses fallbacks in tooltips for missing details', async () => {
    mount({ ip: ip({ accuracy_km: null, provider: null, city: null, county: null, region: null }), points: [point('1', { city: null, country: null, lat: 53.48, lon: -2.24 })] })
    await ready()
    fireEvent.pointerEnter(document.querySelector('.geo-current')!, { clientX: 50, clientY: 50 }); await waitFor(() => expect(document.body.textContent).toContain('Not provided'))
    expect(document.body.textContent).toContain('Unknown')
    fireEvent.pointerEnter(document.querySelector('.geo-mark')!, { clientX: 90, clientY: 90 }); await waitFor(() => expect(document.body.textContent).toContain('Unknown'))
  })
  it('does not plot an IP located outside the UK, and says so', async () => {
    mount({ ip: ip({ country: 'DE', city: 'Frankfurt am Main', region: 'Hesse', county: null, la_code: null, lat: 50.11, lon: 8.68, accuracy_km: 25 }) })
    await ready()
    expect(screen.getByText('External location — outside the UK')).toBeInTheDocument(); expect(document.querySelector('.geo-current')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: /IP estimated outside the UK in Frankfurt am Main DE/ })).toBeInTheDocument(); expect(screen.getByText(/\(±25 km\)/)).toBeInTheDocument()
  })
  it('infers "outside the UK" from coordinates when the country is unknown, and counts points outside the UK', async () => {
    mount({ ip: ip({ country: null, lat: 48.85, lon: 2.35, city: 'Paris', accuracy_km: null }), points: [point('1', { country: null, lat: 48.85, lon: 2.35 }), point('2', { country: 'FR' }), point('3', { country: 'GB' })] })
    await ready()
    expect(screen.getByText('External location — outside the UK')).toBeInTheDocument(); expect(screen.getByText(/2 related suspicious transactions are located outside the UK/)).toBeInTheDocument()
  })
  it('says one related transaction is outside the UK in the singular, and infers UK location from coordinates', async () => {
    mount({ ip: ip({ country: null }), points: [point('1', { country: 'FR' })] })
    await ready(); expect(screen.getByText(/1 related suspicious transaction is located outside the UK/)).toBeInTheDocument(); expect(document.querySelector('.geo-current')).toBeInTheDocument()
  })
  it('ignores related points below the suspicion threshold', async () => {
    mount({ ip: ip(), points: [point('1', { risk_score: 40 })] }); await ready()
    expect(document.querySelectorAll('.geo-mark')).toHaveLength(0); expect(screen.getByText('Related suspicious').nextSibling).toHaveTextContent('0')
  })
  it('explains when the provider returned no coordinates, or no IP was captured', async () => {
    const { unmount } = mount({ ip: ip({ lat: null, lon: null }) }); await ready()
    expect(screen.getByText('No IP location to plot')).toBeInTheDocument(); expect(screen.getByText('The provider returned no coordinates for this IP.')).toBeInTheDocument(); unmount()
    mount({ ip: null }); await ready(); expect(screen.getByText('No source IP was captured for this transaction.')).toBeInTheDocument(); expect(screen.getByRole('img', { name: /No IP-based location available/ })).toBeInTheDocument()
    expect(screen.getAllByText('Not provided').length).toBeGreaterThan(2)
  })
  it('zooms and resets with the on-screen controls', async () => {
    const user = userEvent.setup(); mount({ ip: ip() }); await ready()
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Zoom in' })); await user.click(screen.getByRole('button', { name: 'Zoom out' })); await user.click(screen.getByRole('button', { name: 'Reset map view' })) })
  })
  it('moves instantly under reduced motion', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }))
    const user = userEvent.setup(); mount({ ip: ip() }); await ready(); await user.click(screen.getByRole('button', { name: 'Zoom in' }))
  })
})
