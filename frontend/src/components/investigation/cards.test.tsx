import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getState, set } from '@/store/app'
import type { AlertDetail, Investigation, IpIntel, TimelineItem } from '@/types'
import { AddressCard } from './address-card'
import { IpCard } from './ip-card'
import { RiskCard } from './risk-card'
import { Field, MaskedBadge, Provenance, Section } from './shared'
import { TimeCard } from './time-card'
import { TimelineCard } from './timeline-card'

const wrap = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>)

const ip = (over: Partial<IpIntel> = {}): IpIntel => ({
  address: '203.0.113.24', masked: false, version: 4, telemetry: { source: 'Captured with the transaction', captured_at: '2026-11-13T10:00:00Z' },
  geo: { country: 'GB', region: 'England', county: 'Greater Manchester', city: 'Manchester', la_code: 'E08000003', lat: 53.483, lon: -2.244, accuracy_km: 10, provider: 'synthetic-demo', confidence: 'medium', inferred: true },
  network: { isp: 'Example Broadband', asn: 'AS64496' }, vpn_proxy: false, reputation: 'clean',
  first_seen: '2026-11-01T10:00:00Z', last_seen: '2026-11-13T10:00:00Z', related_transactions: 3, related_alerts: 1, accounts_sharing: 2, ...over,
})

describe('shared primitives', () => {
  it('Section renders a labelled region with optional subtitle and aside', () => {
    render(<Section title="T" subtitle="S" aside={<b>aside</b>}>body</Section>)
    expect(screen.getByRole('region', { name: 'T' })).toHaveTextContent('body'); expect(screen.getByText('S')).toBeInTheDocument(); expect(screen.getByText('aside')).toBeInTheDocument()
    render(<Section title="Bare">x</Section>); expect(screen.getByRole('region', { name: 'Bare' })).toBeInTheDocument()
  })
  it.each([[null], [undefined], ['']])('Field never invents a missing value (%s)', v => {
    render(<dl><Field label="L" value={v} /></dl>); expect(screen.getByText('Not provided')).toBeInTheDocument()
  })
  it('Field shows a value with mono styling and a hint', () => {
    render(<dl><Field label="L" value="v" mono hint={<i>hint</i>} /></dl>)
    expect(screen.getByText('v')).toHaveClass('tech'); expect(screen.getByText('hint')).toBeInTheDocument()
  })
  it('Provenance distinguishes observed telemetry from estimates', () => {
    render(<><Provenance kind="observed" /><Provenance kind="estimated" /></>)
    expect(screen.getByText('Observed telemetry')).toBeInTheDocument(); expect(screen.getByText(/Estimated/)).toBeInTheDocument()
  })
  it('MaskedBadge explains why on hover', async () => {
    wrap(<MaskedBadge what="The source IP" />)
    await userEvent.hover(screen.getByText('Masked'))
    expect((await screen.findAllByText(/is personal data and is masked for your role/))[0]).toBeInTheDocument()
  })
})

describe('IpCard', () => {
  beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1) })
  it('says plainly when there is no IP telemetry and estimates nothing', () => {
    wrap(<IpCard ip={null} />)
    expect(screen.getByRole('status')).toHaveTextContent('No IP telemetry for this transaction')
  })
  it('shows observed telemetry separately from provider estimates', () => {
    wrap(<IpCard ip={ip()} />)
    expect(screen.getByLabelText('Source IP address 203.0.113.24')).toBeInTheDocument()
    expect(screen.getByText(/Source: synthetic-demo · Medium confidence · ±10 km/)).toBeInTheDocument()
    expect(screen.getByText('Manchester, Greater Manchester, England')).toBeInTheDocument()
    expect(screen.getByText('Not detected')).toBeInTheDocument(); expect(screen.getByText('clean')).toHaveClass('text-ok')
    expect(screen.queryByText('Masked')).not.toBeInTheDocument()
  })
  it('flags VPN use and a malicious reputation, and tolerates unknown fields', () => {
    wrap(<IpCard ip={ip({ vpn_proxy: true, reputation: 'malicious', geo: { ...ip().geo, provider: null, confidence: null, accuracy_km: null, city: null, county: null, region: null, country: null }, network: { isp: null, asn: null } })} />)
    expect(screen.getByText('Detected')).toBeInTheDocument(); expect(screen.getByText('malicious')).toHaveClass('text-sev-crit')
    expect(screen.getByText('No provider recorded')).toBeInTheDocument(); expect(screen.getAllByText('Not provided').length).toBeGreaterThanOrEqual(4)
  })
  it('shows unknown VPN status as not provided', () => {
    wrap(<IpCard ip={ip({ vpn_proxy: null, reputation: null })} />)
    expect(screen.getAllByText('Not provided').length).toBe(2)
  })
  it('disables copying for a masked IP and says who may copy', async () => {
    wrap(<IpCard ip={ip({ masked: true, address: '203.0.113.•••' })} />)
    expect(screen.getByRole('button', { name: /Copy IP address/ })).toBeDisabled(); expect(screen.getByText('Masked')).toBeInTheDocument()
  })
  it('copies an unmasked IP to the clipboard and confirms', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    wrap(<IpCard ip={ip()} />)
    await user.click(screen.getByRole('button', { name: /Copy IP address/ }))
    expect(writeText).toHaveBeenCalledWith('203.0.113.24'); expect(toast.success).toHaveBeenCalledWith('IP address copied')
  })
  it('reports a clipboard failure', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    wrap(<IpCard ip={ip()} />)
    await user.click(screen.getByRole('button', { name: /Copy IP address/ }))
    expect(toast.error).toHaveBeenCalledWith('Could not copy')
  })
})

describe('AddressCard', () => {
  const addr = { line1: '14 Example Street', line2: null, city: 'Manchester', county: 'Greater Manchester', postcode: 'M1 1AA', country: 'gb', source: 'synthetic-demo' }
  it('keeps address types separate and never invents missing ones', () => {
    wrap(<AddressCard data={{ masked: false, customer: addr, merchant: null }} ip={ip()} />)
    expect(screen.getByText('14 Example Street')).toBeInTheDocument(); expect(screen.getAllByText('United Kingdom').length).toBeGreaterThan(0)
    expect(screen.getByText('Source: synthetic-demo')).toBeInTheDocument()
    expect(screen.getByText(/No verified business address held/)).toBeInTheDocument()
    expect(screen.getByText('53.48')).toBeInTheDocument(); expect(screen.getByText('-2.24')).toBeInTheDocument()
    expect(screen.queryByText('Masked')).not.toBeInTheDocument()
  })
  it('marks masked addresses and handles absent geolocation, unknown countries and no source', () => {
    wrap(<AddressCard data={{ masked: true, customer: { ...addr, country: 'ZZZ', source: null }, merchant: { ...addr, country: null } }} ip={ip({ geo: { ...ip().geo, lat: null, lon: null } })} />)
    expect(screen.getAllByText('Masked')).toHaveLength(2); expect(screen.getByText('ZZZ')).toBeInTheDocument()
    expect(screen.queryByText(/^Source:/)).toBeInTheDocument()
  })
  it('reports unavailable IP geolocation', () => {
    wrap(<AddressCard data={{ masked: false, customer: null, merchant: null }} ip={null} />)
    expect(screen.getByText('No IP geolocation is available.')).toBeInTheDocument(); expect(screen.getByText(/No registered address held/)).toBeInTheDocument()
  })
})

describe('TimeCard', () => {
  const t = { transaction: '2026-01-15T12:00:00Z', received: '2026-01-15T12:00:01Z', detected: '2026-07-15T12:00:02Z', opened: '2026-01-15T12:05:00Z', last_activity: '2026-01-15T12:06:00Z', reviewed: null, processing_seconds: 2.5 }
  it('shows UK local time with the zone and the UTC original, and says when nothing was reviewed', () => {
    render(<TimeCard t={t} />)
    expect(screen.getByText('BST')).toBeInTheDocument()
    expect(screen.getByText('15 Jan 2026, 12:00:00 GMT')).toBeInTheDocument(); expect(screen.getByText('2026-01-15 12:00:00 UTC')).toBeInTheDocument()
    expect(screen.getByText('Not yet reviewed')).toBeInTheDocument(); expect(screen.getByText('2.5 s')).toBeInTheDocument()
  })
  it('shows a review time when present', () => {
    render(<TimeCard t={{ ...t, reviewed: '2026-01-15T13:00:00Z', processing_seconds: null }} />)
    expect(screen.queryByText('Not yet reviewed')).not.toBeInTheDocument(); expect(screen.getByText('—')).toBeInTheDocument()
  })
})

describe('TimelineCard', () => {
  const kinds: TimelineItem['kind'][] = ['received', 'rules', 'alert', 'assigned', 'opened', 'evidence', 'note', 'escalated', 'closed']
  it('shows an empty state with no history', () => {
    render(<TimelineCard items={[]} />); expect(screen.getByText('No history yet')).toBeInTheDocument()
  })
  it('lists every kind of event in order, with detail and a verifiable audit hash', async () => {
    const items = kinds.map((kind, i): TimelineItem => ({ kind, title: `Event ${kind}`, at: `2026-11-13T10:0${i}:00Z`, actor: 'analyst@demo.local', detail: i === 6 ? 'Called the bank' : null, entry_hash: i === 0 ? 'a'.repeat(64) : null, seq: i === 0 ? 7 : null }))
    wrap(<TimelineCard items={items} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(9)
    expect(screen.getByText('Called the bank')).toBeInTheDocument()
    await userEvent.hover(screen.getByText('audit #7 · aaaaaaaa'))
    expect((await screen.findAllByText('a'.repeat(64)))[0]).toBeInTheDocument()
  })
})

describe('RiskCard', () => {
  const inv = (over: Partial<Investigation> = {}) => ({
    factors: [
      { code: 'A', label: 'Country mismatch', status: 'flagged', explanation: 'IP in DE', evidence: 'Provider estimate' },
      { code: 'B', label: 'Time', status: 'clear', explanation: 'Daytime', evidence: null },
      { code: 'C', label: 'Shared IP', status: 'unavailable', explanation: 'No IP', evidence: null },
    ],
    linked: [{ alert_id: 'aaaa-bbbb-cccc-dd12e', risk_score: 88, status: 'OPEN', counterparty: 'Meridian Goods', reason: 'Same account', created_at: '2026-11-13T10:00:00Z' }], ...over,
  }) as Investigation
  const detail = (over: Partial<AlertDetail> = {}) => ({ risk_score: 72, matches: [{ id: 'm1', rule_code: 'LARGE_AMOUNT', rule_version: 3, rule_config_snapshot: { minimum: '10000' }, score: 50, reason: 'Amount meets threshold' }], ...over }) as AlertDetail
  it('explains the score from its rule matches and shows each context signal state', () => {
    wrap(<RiskCard inv={inv()} detail={detail()} />)
    expect(screen.getByLabelText('Fraud risk score 72 of 100, High')).toBeInTheDocument()
    expect(screen.getByText('High severity')).toBeInTheDocument(); expect(screen.getByText('+50')).toBeInTheDocument()
    expect(screen.getByText(/rule config at match time: {"minimum":"10000"}/)).toBeInTheDocument()
    expect(screen.getByText('Flagged')).toBeInTheDocument(); expect(screen.getByText('Clear')).toBeInTheDocument(); expect(screen.getByText('Data unavailable')).toBeInTheDocument()
    expect(screen.getByText('Provider estimate')).toBeInTheDocument()
  })
  it('opens a linked investigation when clicked', async () => {
    wrap(<RiskCard inv={inv()} detail={detail()} />)
    await userEvent.click(screen.getByRole('button', { name: /Meridian Goods/ }))
    expect(getState()).toMatchObject({ focusAlertId: 'aaaa-bbbb-cccc-dd12e', page: 'investigations' })
    set({ focusAlertId: null })
  })
  it('handles an alert with no matches and no linked cases', () => {
    wrap(<RiskCard inv={inv({ linked: [] })} detail={detail({ matches: [] })} />)
    expect(screen.getByText('No rule matches were recorded for this alert.')).toBeInTheDocument(); expect(screen.getByText(/No other suspicious investigations/)).toBeInTheDocument()
  })
  it('renders without alert detail', () => {
    wrap(<RiskCard inv={inv()} detail={null} />)
    expect(screen.queryByLabelText(/Fraud risk score/)).not.toBeInTheDocument(); expect(within(screen.getByRole('region')).getByText('No rule matches were recorded for this alert.')).toBeInTheDocument()
  })
})
