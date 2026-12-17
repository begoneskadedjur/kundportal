import { describe, expect, it } from 'vitest'
import {
  addonDraftEntriesToApply,
  contractHasPremium,
  defaultAddonDecisionMode,
  describeAutoDecision,
  effectiveAddonDecisionMode,
  explicitAddonDecisionMode,
  parseAutoDecisionResult,
} from './addonAutoDecision'

describe('förvalet för Tilläggsstationer beslutas', () => {
  it('avtal utan premie (avropsavtal) beslutas direkt', () => {
    expect(defaultAddonDecisionMode({ annual_value: null })).toBe('direct')
    expect(defaultAddonDecisionMode({ annual_value: 0 })).toBe('direct')
    expect(defaultAddonDecisionMode({ annual_value: '0.00' })).toBe('direct')
    expect(effectiveAddonDecisionMode({ annual_value: null, addon_decision_mode: null })).toBe('direct')
  })

  it('avtal med premie beslutas av kontoret', () => {
    expect(contractHasPremium({ annual_value: 12000 })).toBe(true)
    expect(contractHasPremium({ annual_value: '4500.00' })).toBe(true)
    expect(defaultAddonDecisionMode({ annual_value: 12000 })).toBe('office')
    expect(effectiveAddonDecisionMode({ annual_value: 12000 })).toBe('office')
  })

  it('ett uttryckligt val gäller alltid, även på avtal med premie', () => {
    expect(effectiveAddonDecisionMode({ annual_value: 12000, addon_decision_mode: 'direct' })).toBe('direct')
    expect(effectiveAddonDecisionMode({ annual_value: 0, addon_decision_mode: 'office' })).toBe('office')
  })

  it('okänt värde räknas som inget val', () => {
    expect(explicitAddonDecisionMode({ addon_decision_mode: 'kanske' })).toBeNull()
    expect(effectiveAddonDecisionMode({ annual_value: 12000, addon_decision_mode: 'kanske' })).toBe('office')
  })
})

describe('resultatet från addon_auto_decide_case', () => {
  it('tolkar beslutade och överhoppade enheter', () => {
    const r = parseAutoDecisionResult({
      ok: true,
      case_number: 'BE-0010161',
      groups: [
        { unit_id: 'a', unit_name: 'Sporthallen', contract_id: 'c', stations: 7, status: 'decided', annual_kr: 16012 },
        { unit_id: 'b', unit_name: 'Huvudkontoret', contract_id: 'd', stations: 2, status: 'skipped', reason: 'office' },
        { unit_id: 'e', unit_name: 'Förrådet', contract_id: 'c', stations: 1, status: 'skipped', reason: 'price_missing' },
        { unit_id: 'f', unit_name: 'Garaget', stations: 1, status: 'skipped', reason: 'contract_unclear' },
      ],
      decided_contract_ids: ['c'],
    })
    expect(r.decided_contract_ids).toEqual(['c'])
    const text = describeAutoDecision(r)
    expect(text).toContain('Sporthallen: 7 st beslutade automatiskt')
    expect(text).toContain('Huvudkontoret: 2 st kvar för kontoret (avtalet beslutas av kontoret)')
    expect(text).toContain('Förrådet: 1 st kvar för kontoret (pris saknas i prislistan)')
    expect(text).toContain('Garaget: 1 st kvar för kontoret (enheten ligger i flera avtal')
  })

  it('öppet ärende beslutar ingenting', () => {
    const r = parseAutoDecisionResult({ ok: true, reason: 'case_open', groups: [], decided_contract_ids: [] })
    expect(describeAutoDecision(r)).toBe('Ärendet är inte stängt, inget beslutat')
  })

  it('okänt svar ger tomt resultat utan avtal att fakturera', () => {
    const r = parseAutoDecisionResult(null)
    expect(r.ok).toBe(false)
    expect(r.decided_contract_ids).toEqual([])
    expect(r.groups).toEqual([])
  })

  it('fel i en enhet syns med meddelandet', () => {
    const r = parseAutoDecisionResult({
      ok: true,
      groups: [{ unit_id: 'a', unit_name: 'Sporthallen', stations: 7, status: 'skipped', reason: 'error', message: 'Synken av § 6-raden gick inte' }],
      decided_contract_ids: [],
    })
    expect(describeAutoDecision(r)).toBe('Sporthallen: 7 st kvar för kontoret (beslutet kunde inte sparas: Synken av § 6-raden gick inte)')
  })
})

describe('kommande tilläggsutkast efter beslutet', () => {
  it('tar bara tilläggsfakturor som ska skapas eller räknas om', () => {
    const entries = [
      { id: 1, kind: 'premium', action: 'create' },
      { id: 2, kind: 'equipment', action: 'keep' },
      // Sporthallens årsutkast med egen referenskod (LUCLA26), INV-202611-0145 fallet
      { id: 3, kind: 'equipment', action: 'create' },
      { id: 4, kind: 'equipment', action: 'update' },
      { id: 5, kind: 'equipment_monthly', action: 'create' },
      { id: 6, kind: 'equipment', action: 'delete' },
      { id: 7, kind: 'equipment_gap', action: 'create' },
      { id: 8, kind: 'equipment', action: 'uncovered' },
      { id: 9, kind: 'equipment', action: 'later' },
      { id: 10, kind: null, action: 'update' },
    ]
    expect(addonDraftEntriesToApply(entries).map((e) => e.id)).toEqual([3, 4, 5])
  })
})
