import { useId, type CSSProperties, type ReactNode } from 'react'
import { ALERT_RISK_META, RISK_META, alertRiskLevel, riskLevel, type RiskBands } from './risk'

export type ThemeMode = 'dark' | 'light'

export interface RiskBadgeProps {
  /** Risk score from 0 to 100. */
  score: number
  showScore?: boolean
  /** `default` uses the four risk bands; `alert` uses the alert-queue bands. */
  bands?: RiskBands
  className?: string
}

/** Severity badge. Colour is always paired with a text label and a glyph, so it never relies on colour alone. */
export function RiskBadge({ score, showScore = true, bands = 'default', className }: RiskBadgeProps) {
  const meta = bands === 'alert' ? ALERT_RISK_META[alertRiskLevel(score)] : RISK_META[riskLevel(score)]
  return (
    <span className={cx('dm-badge', className)} style={{ '--dm-tone': meta.color } as CSSProperties}>
      <span aria-hidden="true" className="dm-badge-glyph">{meta.glyph}</span>
      {meta.label}
      {showScore && <span className="dm-mono">{score}</span>}
    </span>
  )
}

export type StatusTone = 'info' | 'active' | 'danger' | 'neutral' | 'ok' | 'warn'

const STATUS_TONES: Record<string, StatusTone> = {
  OPEN: 'info', IN_REVIEW: 'active', ESCALATED: 'danger', CLOSED: 'neutral', SCREENED: 'ok', PENDING: 'warn', FAILED: 'danger',
}

export interface StatusBadgeProps {
  /** Status code such as `IN_REVIEW`. Unknown codes render with the neutral tone. */
  status: string
  /** Override the label. Defaults to the status in title case. */
  label?: string
  className?: string
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const tone = STATUS_TONES[status] ?? 'neutral'
  return <span className={cx('dm-badge', 'dm-status', `dm-status-${tone}`, className)}>{label ?? titleCase(status)}</span>
}

export interface KpiCardProps {
  label: string
  /** Pre-formatted value, for example `1,284` or `£4.2m`. */
  value: ReactNode
  /** Period-over-period change in percent. `null` shows that no baseline exists. */
  change?: number | null
  /** Set when a decrease is the good direction (for example false positives). */
  goodWhenDown?: boolean
  compareLabel?: string
  /** Optional trend values rendered as a sparkline. */
  spark?: number[]
  /** Makes the card an interactive control reachable by keyboard (Enter or Space). */
  onOpen?: () => void
  className?: string
}

export function KpiCard({ label, value, change = null, goodWhenDown = false, compareLabel = 'vs previous period', spark, onOpen, className }: KpiCardProps) {
  const good = change !== null && (change >= 0) !== goodWhenDown
  const interactive = typeof onOpen === 'function'
  const body = (
    <>
      <span className="dm-kpi-label">{label}</span>
      <span className="dm-kpi-row">
        <span className="dm-kpi-value">{value}</span>
        {spark && spark.length > 1 && <Sparkline values={spark} />}
      </span>
      <span className="dm-kpi-change">
        {change === null ? 'No prior-period baseline' : (
          <>
            <span className={good ? 'dm-good' : 'dm-bad'}>
              <span aria-hidden="true">{change >= 0 ? '▲' : '▼'}</span> {Math.abs(change).toFixed(1)}%
              <span className="dm-visually-hidden">{change >= 0 ? ' increase' : ' decrease'}, {good ? 'favourable' : 'unfavourable'}</span>
            </span>{' '}{compareLabel}
          </>
        )}
      </span>
    </>
  )
  return interactive
    ? <button type="button" className={cx('dm-card', 'dm-kpi', 'dm-interactive', className)} onClick={onOpen}>{body}</button>
    : <div className={cx('dm-card', 'dm-kpi', className)}>{body}</div>
}

function Sparkline({ values }: { values: number[] }) {
  const w = 80, h = 28, pad = 2
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1
  const points = values.map((v, i) => `${(pad + (i / (values.length - 1)) * (w - pad * 2)).toFixed(1)},${(h - pad - ((v - min) / span) * (h - pad * 2)).toFixed(1)}`).join(' ')
  return <svg className="dm-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true" focusable="false"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" /></svg>
}

export interface EmptyStateProps {
  title: string
  body?: string
  /** Decorative icon element. Hidden from assistive technology. */
  icon?: ReactNode
  /** Optional actions, for example a button. */
  children?: ReactNode
  className?: string
}

export function EmptyState({ title, body, icon, children, className }: EmptyStateProps) {
  return (
    <div className={cx('dm-empty', className)}>
      {icon && <span className="dm-empty-icon" aria-hidden="true">{icon}</span>}
      <h3 className="dm-empty-title">{title}</h3>
      {body && <p className="dm-empty-body">{body}</p>}
      {children}
    </div>
  )
}

export interface LoadingStateProps { label?: string; className?: string }

/** Spinner with a polite live-region label. The animation stops under prefers-reduced-motion. */
export function LoadingState({ label = 'Loading', className }: LoadingStateProps) {
  return (
    <div className={cx('dm-loading', className)} role="status" aria-live="polite">
      <span className="dm-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export interface ThemeToggleProps {
  mode: ThemeMode
  onModeChange: (mode: ThemeMode) => void
  className?: string
}

/** Controlled dark/light switch exposed as `role="switch"`. Checked means dark mode. Toggle with Space or Enter. */
export function ThemeToggle({ mode, onModeChange, className }: ThemeToggleProps) {
  const id = useId()
  const dark = mode === 'dark'
  return (
    <button id={id} type="button" role="switch" aria-checked={dark} aria-label="Dark mode" title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={cx('dm-switch', className)} onClick={() => onModeChange(dark ? 'light' : 'dark')}>
      <span className="dm-switch-thumb" aria-hidden="true">{dark ? '☾' : '☀'}</span>
    </button>
  )
}

function cx(...parts: Array<string | false | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

function titleCase(s: string): string {
  return s.toLowerCase().split(/[_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
}
