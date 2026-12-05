import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inbox } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CountUp, EmptyState, ErrorState, Mono, PageHeader, RiskBadge, StatusBadge } from './common'

afterEach(() => vi.unstubAllGlobals())

describe('CountUp', () => {
  it('jumps straight to the value when reduced motion is requested', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
    render(<CountUp value={42} />)
    expect(screen.getByText('42')).toBeInTheDocument()
  })
  it('eases up to the value and formats it', async () => {
    render(<CountUp value={1234.5} decimals={1} suffix="%" />)
    expect(await screen.findByText('1,234.5%')).toBeInTheDocument()
  })
})

describe('RiskBadge', () => {
  it('pairs colour with a text label, glyph and score', () => {
    render(<RiskBadge score={92} />)
    expect(screen.getByText('Critical')).toBeInTheDocument(); expect(screen.getByText('92')).toBeInTheDocument()
  })
  it('can hide the score and use the alert-queue bands', () => {
    render(<RiskBadge score={65} showScore={false} bands="alert" />)
    expect(screen.getByText('Elevated')).toBeInTheDocument(); expect(screen.queryByText('65')).not.toBeInTheDocument()
  })
})
describe('StatusBadge', () => {
  it('title-cases a known status and falls back to the neutral tone for unknown ones', () => {
    render(<><StatusBadge status="IN_REVIEW" /><StatusBadge status="WHATEVER" /></>)
    expect(screen.getByText('In review')).toHaveClass('text-primary'); expect(screen.getByText('Whatever')).toHaveClass('text-muted-foreground')
  })
})
describe('PageHeader', () => {
  it('renders the heading, description and actions', () => {
    render(<PageHeader title="Alerts" description="Queue" actions={<button>Go</button>} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Alerts' })).toBeInTheDocument(); expect(screen.getByText('Queue')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument()
  })
  it('omits the optional parts', () => {
    render(<PageHeader title="Only" />); expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
describe('EmptyState', () => {
  it('shows title, body and children', () => {
    render(<EmptyState icon={Inbox} title="Nothing" body="Come back later"><button>Act</button></EmptyState>)
    expect(screen.getByRole('heading', { name: 'Nothing' })).toBeInTheDocument(); expect(screen.getByText('Come back later')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument()
  })
  it('works with just a title', () => { render(<EmptyState icon={Inbox} title="Bare" />); expect(screen.getByText('Bare')).toBeInTheDocument() })
})
describe('ErrorState', () => {
  it('announces the error and retries on request', async () => {
    const retry = vi.fn()
    render(<ErrorState message="Boom" onRetry={retry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Boom')
    await userEvent.click(screen.getByRole('button', { name: /Retry/ })); expect(retry).toHaveBeenCalled()
  })
  it('has no retry button without a handler', () => { render(<ErrorState message="x" />); expect(screen.queryByRole('button')).not.toBeInTheDocument() })
})
describe('Mono', () => { it('uses the technical font', () => { render(<Mono className="x">abc</Mono>); expect(screen.getByText('abc')).toHaveClass('tech', 'x') }) })

