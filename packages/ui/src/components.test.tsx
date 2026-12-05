import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EmptyState, KpiCard, LoadingState, RiskBadge, StatusBadge, ThemeToggle, type ThemeMode } from './index'

describe('RiskBadge', () => {
  it('shows label and score, so severity is not colour-only', () => {
    render(<RiskBadge score={92} />)
    expect(screen.getByText('Critical')).toBeTruthy()
    expect(screen.getByText('92')).toBeTruthy()
  })
  it('hides the score on request and supports alert bands', () => {
    render(<RiskBadge score={65} bands="alert" showScore={false} />)
    expect(screen.getByText('Elevated')).toBeTruthy()
    expect(screen.queryByText('65')).toBeNull()
  })
})

describe('StatusBadge', () => {
  it('title-cases status codes and tolerates unknown ones', () => {
    render(<><StatusBadge status="IN_REVIEW" /><StatusBadge status="WEIRD" /></>)
    expect(screen.getByText('In Review')).toBeTruthy()
    expect(screen.getByText('Weird').className).toContain('dm-status-neutral')
  })
})

describe('KpiCard', () => {
  it('renders a static card without a button when not interactive', () => {
    render(<KpiCard label="Open alerts" value="128" change={4.25} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('4.3%')).toBeTruthy()
  })
  it('treats a decrease as favourable when goodWhenDown', () => {
    const { container } = render(<KpiCard label="False positives" value="9" change={-12} goodWhenDown />)
    expect(container.querySelector('.dm-good')).not.toBeNull()
    expect(container.querySelector('.dm-bad')).toBeNull()
  })
  it('states when there is no baseline', () => {
    render(<KpiCard label="Alerts" value="1" />)
    expect(screen.getByText('No prior-period baseline')).toBeTruthy()
  })
  it('opens from the keyboard', async () => {
    const onOpen = vi.fn()
    render(<KpiCard label="Alerts" value="1" onOpen={onOpen} />)
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button'))
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onOpen).toHaveBeenCalledTimes(2)
  })
  it('hides the sparkline from assistive technology', () => {
    const { container } = render(<KpiCard label="Alerts" value="1" spark={[1, 3, 2]} />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('EmptyState and LoadingState', () => {
  it('renders title, body and actions', () => {
    render(<EmptyState title="No alerts" body="Nothing to review." icon="!"><button>Reset</button></EmptyState>)
    expect(screen.getByRole('heading', { name: 'No alerts' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy()
  })
  it('announces loading politely', () => {
    render(<LoadingState label="Loading alerts" />)
    expect(screen.getByRole('status').textContent).toBe('Loading alerts')
  })
})

describe('ThemeToggle', () => {
  function Harness({ initial }: { initial: ThemeMode }) {
    const [mode, setMode] = useState<ThemeMode>(initial)
    return <ThemeToggle mode={mode} onModeChange={setMode} />
  }
  it('is a switch that reflects dark mode and toggles by keyboard', async () => {
    render(<Harness initial="dark" />)
    const sw = screen.getByRole('switch', { name: 'Dark mode' })
    expect(sw.getAttribute('aria-checked')).toBe('true')
    sw.focus()
    await userEvent.keyboard(' ')
    expect(sw.getAttribute('aria-checked')).toBe('false')
    await userEvent.keyboard('{Enter}')
    expect(sw.getAttribute('aria-checked')).toBe('true')
  })
})
