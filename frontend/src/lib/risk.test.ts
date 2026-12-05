import { describe, expect, it } from 'vitest'
import { alertRiskLevel, ALERT_RISK_META, riskLevel, RISK_META } from './risk'
import { normalizeName } from './merchant'

describe('risk bands', () => {
  it.each([[0, 'low'], [39, 'low'], [40, 'medium'], [59, 'medium'], [60, 'high'], [79, 'high'], [80, 'critical'], [100, 'critical']] as const)('riskLevel(%d)=%s', (s, l) => { expect(riskLevel(s)).toBe(l) })
  it.each([[0, 'moderate'], [59, 'moderate'], [60, 'elevated'], [69, 'elevated'], [70, 'high'], [84, 'high'], [85, 'critical']] as const)('alertRiskLevel(%d)=%s', (s, l) => { expect(alertRiskLevel(s)).toBe(l) })
  it('every band has a label and a non-colour glyph', () => {
    for (const m of [...Object.values(RISK_META), ...Object.values(ALERT_RISK_META)]) { expect(m.label).toBeTruthy(); expect(m.glyph).toBeTruthy() }
  })
})
describe('normalizeName', () => {
  it('is case and punctuation insensitive', () => { expect(normalizeName('  Café—Purchase!! ')).toBe('café purchase') })
})
