export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'
export type AlertRiskLevel = 'moderate' | 'elevated' | 'high' | 'critical'
export type RiskBands = 'default' | 'alert'

export interface RiskMeta { label: string; color: string; glyph: string }

/** Score bands: 0-39 Low, 40-59 Medium, 60-79 High, 80-100 Critical. */
export function riskLevel(score: number): RiskLevel {
  if (score >= 80) return 'critical'
  if (score >= 60) return 'high'
  if (score >= 40) return 'medium'
  return 'low'
}

export const RISK_META: Record<RiskLevel, RiskMeta> = {
  low: { label: 'Low', color: '#64C9DE', glyph: '●' },
  medium: { label: 'Medium', color: '#D9AA56', glyph: '▲' },
  high: { label: 'High', color: '#F1A052', glyph: '◆' },
  critical: { label: 'Critical', color: '#E85D68', glyph: '⬢' },
}

/** Alert-queue bands: below 60 Moderate, 60-69 Elevated, 70-84 High, 85-100 Critical. */
export function alertRiskLevel(score: number): AlertRiskLevel {
  if (score >= 85) return 'critical'
  if (score >= 70) return 'high'
  if (score >= 60) return 'elevated'
  return 'moderate'
}

export const ALERT_RISK_META: Record<AlertRiskLevel, RiskMeta> = {
  moderate: { ...RISK_META.medium },
  elevated: { label: 'Elevated', color: '#E3B866', glyph: '▲' },
  high: { ...RISK_META.high },
  critical: { ...RISK_META.critical },
}
