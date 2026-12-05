import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ArrowLeftRight } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Alert, Rule } from '@/types'
import { useCountUp, AnimatedValue } from './animated-value'
import { FraudHeatmap } from './fraud-heatmap'
import { KpiCard, type Kpi } from './kpi-card'
import { StatusChart } from './status-chart'
import { renderHook } from '@testing-library/react'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

const kpi = (over: Partial<Kpi> = {}): Kpi => ({ label: 'Total Alerts', value: 42, icon: ArrowLeftRight, color: '#65B9EE', change: 12.34, spark: [1, 3, 2, 5], onOpen: vi.fn(), ...over })

describe('KpiCard', () => {
  it('shows the value, the change against the previous period and is operable as a button', async () => {
    const k = kpi()
    render(<KpiCard kpi={k} compare="vs previous 7 days" index={0} />)
    const card = screen.getByRole('button', { name: /^Total Alerts/ })
    expect(await screen.findByText('42', { selector: '.tnum' })).toBeInTheDocument(); expect(screen.getByText('12.3%')).toHaveClass('text-ok'); expect(card).toHaveTextContent('vs previous 7 days')
    await userEvent.click(card); card.focus(); await userEvent.keyboard('{Enter}'); await userEvent.keyboard(' '); await userEvent.keyboard('a')
    expect(k.onOpen).toHaveBeenCalledTimes(3)
  })
  it('colours a decrease red, or green when a decrease is good', () => {
    const { rerender } = render(<KpiCard kpi={kpi({ change: -5 })} compare="c" index={1} />)
    expect(screen.getByText('5.0%')).toHaveClass('text-sev-crit')
    rerender(<KpiCard kpi={kpi({ change: -5, goodWhenDown: true })} compare="c" index={1} />); expect(screen.getByText('5.0%')).toHaveClass('text-ok')
    rerender(<KpiCard kpi={kpi({ change: 5, goodWhenDown: true })} compare="c" index={1} />); expect(screen.getByText('5.0%')).toHaveClass('text-sev-crit')
  })
  it('never invents a baseline', () => {
    render(<KpiCard kpi={kpi({ change: null, onOpen: undefined })} compare="c" index={0} />)
    expect(screen.getByText('No prior-period baseline')).toBeInTheDocument()
    fireEvent_key()
  })
})
function fireEvent_key() { /* Enter on a card without a handler must not throw */ screen.getByRole('button').focus(); return userEvent.keyboard('{Enter}') }

const alert = (id: string, status: Alert['status'], rule_codes: string[], daysAgo = 0): Alert => ({ id, status, rule_codes, created_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() } as Alert)

describe('FraudHeatmap', () => {
  it('says there is no data when no rules matched in the window', () => {
    render(<FraudHeatmap alerts={[alert('a', 'OPEN', ['X'], 30), alert('b', 'OPEN', [], 0), { ...alert('c', 'OPEN', [], 0), rule_codes: undefined } as Alert]} rules={[]} />)
    expect(screen.getByText('No rule matches in the last 7 days')).toBeInTheDocument()
  })
  it('plots matches by rule and day, using rule names where known and the code otherwise', () => {
    const rules = [{ code: 'LARGE_AMOUNT', name: 'Large outgoing amount' }] as Rule[]
    render(<FraudHeatmap alerts={[alert('1', 'OPEN', ['LARGE_AMOUNT', 'HIGH_VELOCITY']), alert('2', 'OPEN', ['LARGE_AMOUNT']), alert('3', 'OPEN', ['LARGE_AMOUNT'], 2)]} rules={rules} days={7} />)
    const table = screen.getByRole('table', { name: /Fraud pattern heatmap/ })
    expect(within(table).getByText('Large outgoing amount')).toBeInTheDocument(); expect(within(table).getByText('High velocity')).toBeInTheDocument()
    expect(within(table).getAllByRole('columnheader')).toHaveLength(8)
    expect(within(table).getByLabelText('2 alerts')).toBeInTheDocument(); expect(within(table).getAllByLabelText('1 alerts').length).toBeGreaterThan(0)
    expect(within(table).getAllByTitle(/Large outgoing amount · .*: 1 alert$/).length).toBeGreaterThan(0)
  })
})

describe('StatusChart', () => {
  it('renders every workflow stage', async () => {
    render(<StatusChart alerts={[alert('1', 'OPEN', []), alert('2', 'CLOSED', []), alert('3', 'CLOSED', [])]} />)
    expect(document.querySelector('[data-slot=chart]')).toBeInTheDocument()
  })
})

describe('AnimatedValue and useCountUp', () => {
  it('eases to the value, exposing the final formatted value to assistive tech', async () => {
    render(<AnimatedValue value={1200} format={n => `£${Math.round(n)}`} className="x" />)
    expect(screen.getByText('£1200', { selector: '.sr-only' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('£1200', { selector: '[aria-hidden=true]' })).toBeInTheDocument())
  })
  it('pulses "changed" when the value changes after the first render', async () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(({ v }) => useCountUp(v), { initialProps: { v: 5 } })
    expect(result.current.changed).toBe(false)
    rerender({ v: 9 }); expect(result.current.changed).toBe(true)
    act(() => { vi.advanceTimersByTime(1000) }); expect(result.current.changed).toBe(false)
  })
})
