// Rendertest för PremieGrupp (kundkort 3, etapp 9): delningen av
// FaktureringGrupp tappar inte Korrigera pris, kontrollerat-markeringen,
// trappan eller prisjusteringen, och faktureringsreglerna stannar i
// FaktureringGrupp.

import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'

const roll = vi.hoisted(() => ({ isAdmin: true }))
vi.mock('../../../../../contexts/AuthContext', () => ({
  useAuth: () => ({ isAdmin: roll.isAdmin, isKoordinator: false, profile: null }),
}))
// Avtalsåret och samlingsfakturan läser databasen; här räcker att panelen finns
vi.mock('../ContractBillingModePanel', () => ({ default: () => <div>avtalsåret</div> }))

import { PremieGrupp, PrisjusteringGrupp } from './PremieGrupp'
import { FaktureringGrupp, type GruppData } from './AvtalsGrupper'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const kontrakt = {
  id: 'c1',
  customer_id: 'k1',
  contract_start_date: '2023-03-01',
  billing_frequency: 'quarterly',
  billing_anchor_month: 3,
  annual_value: 126247,
} as unknown as GruppData['contract']

function data(over: Partial<GruppData> = {}): GruppData {
  return {
    contract: kontrakt,
    premiumEvents: [
      { id: 's1', contract_id: 'c1', event_type: 'start', effective_from: '2023-03-01', annual_value: 119000 },
      { id: 's2', contract_id: 'c1', event_type: 'indexation', effective_from: '2026-03-01', annual_value: 126247 },
    ] as unknown as GruppData['premiumEvents'],
    annualInForce: 126247,
    invoiceMode: 'per_contract',
    planEntries: [],
    handEditedIds: new Set(),
    indexStatus: {
      contractId: 'c1',
      settings: { index_mode: null, index_series: null, index_floor_percent: null, index_cap_percent: null, index_notify: false, index_notified_for: null },
      modeLabel: 'Ej bestämt',
      series: 'aki_n',
      seriesLabel: 'AKI arbetare, näringsgren N',
      nextContractDay: null,
      calculationDay: null,
      comparison: null,
      nextText: null,
      next: null,
      current: null,
    } as unknown as GruppData['indexStatus'],
    review: null,
    focusAnchor: false,
    adhoc: null,
    canApprove: false,
    oneflowUrl: null,
    onLinkFortnox: () => undefined,
    onSavePremium: async () => undefined,
    onConfirmPremium: async () => undefined,
    onAddPremiumEvent: async () => undefined,
    onPriceCorrected: () => undefined,
    onMarkReviewed: async () => undefined,
    onOpenPlan: () => undefined,
    onBillingModeChanged: () => undefined,
    ...over,
  } as GruppData
}

const rendera = (n: ReactNode) => text(renderToStaticMarkup(<>{n}</>))

describe('PremieGrupp', () => {
  it('har Korrigera pris, kontrollerat och trappan när avtalet har en trappa', () => {
    roll.isAdmin = true
    const t = rendera(<PremieGrupp d={data()} />)
    expect(t).toContain('Korrigera pris')
    expect(t).toContain('Nytt pris (kr/år)')
    expect(t).toContain('Ej kontrollerat mot signerat avtal och Fortnox')
    expect(t).toContain('Markera som kontrollerat')
    expect(t).toContain('Premietrappa')
    expect(t).toContain('+ lägg till steg')
    // Faktureringsreglerna ligger inte här
    expect(t).not.toContain('Ankarmånad')
  })

  it('låter bara admin korrigera priset', () => {
    roll.isAdmin = false
    const t = rendera(<PremieGrupp d={data()} />)
    expect(t).not.toContain('Nytt pris (kr/år)')
    expect(t).toContain('Bara administratörer kan korrigera priset.')
    roll.isAdmin = true
  })

  it('visar i avsnittets läge Korrigera pris först när knappen valts och ritar inte trappan själv', () => {
    const stangd = rendera(<PremieGrupp d={data()} styrd={{ korrigera: false, steg: null }} />)
    expect(stangd).not.toContain('Nytt pris (kr/år)')
    expect(stangd).not.toContain('+ lägg till steg')
    expect(stangd).toContain('Markera som kontrollerat')
    const oppen = rendera(<PremieGrupp d={data()} styrd={{ korrigera: true, steg: null }} />)
    expect(oppen).toContain('Nytt pris (kr/år)')
  })

  it('visar fältet för första årspremien när trappan saknas', () => {
    const t = rendera(<PremieGrupp d={data({ premiumEvents: [], annualInForce: null })} />)
    expect(t).toContain('Årspremie (kr/år)')
    expect(t).not.toContain('Nytt pris (kr/år)')
    expect(t).not.toContain('Frekvens')
  })
})

describe('PrisjusteringGrupp', () => {
  it('visar lägena med förklaring och Ej bestämt', () => {
    const t = rendera(<PrisjusteringGrupp d={data()} kundkort knappar={<button type="button">Indexera alla kundens avtal</button>} />)
    expect(t).toContain('Justeras inte')
    expect(t).toContain('Fast pris under hela avtalet.')
    expect(t).toContain('Manuellt')
    expect(t).toContain('Ej bestämt för avtalet')
    expect(t).toContain('Indexera alla kundens avtal')
  })
})

describe('FaktureringGrupp efter delningen', () => {
  it('har frekvens och ankarmånad men inte premien', () => {
    const t = rendera(<FaktureringGrupp d={data()} />)
    expect(t).toContain('Frekvens')
    expect(t).toContain('Ankarmånad')
    expect(t).toContain('avtalsåret')
    expect(t).not.toContain('Korrigera pris')
    expect(t).not.toContain('Premietrappa')
    expect(t).not.toContain('Markera som kontrollerat')
    expect(t).not.toContain('Prisjustering')
  })
})
