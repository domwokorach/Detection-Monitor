import { ALERT_RISK_META, RISK_META, alertRiskLevel, riskLevel } from './risk'

describe('riskLevel', () => {
  it.each([[0, 'low'], [39, 'low'], [40, 'medium'], [59, 'medium'], [60, 'high'], [79, 'high'], [80, 'critical'], [100, 'critical']])('maps %i to %s', (score, level) => {
    expect(riskLevel(score)).toBe(level)
  })
})

describe('alertRiskLevel', () => {
  it.each([[59, 'moderate'], [60, 'elevated'], [69, 'elevated'], [70, 'high'], [84, 'high'], [85, 'critical']])('maps %i to %s', (score, level) => {
    expect(alertRiskLevel(score)).toBe(level)
  })
})

it('keeps shared colours aligned between band sets', () => {
  expect(ALERT_RISK_META.critical.color).toBe(RISK_META.critical.color)
  expect(ALERT_RISK_META.moderate.color).toBe(RISK_META.medium.color)
})
