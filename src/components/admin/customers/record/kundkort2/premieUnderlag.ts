// src/components/admin/customers/record/kundkort2/premieUnderlag.ts
// Underlaget för premiepåverkande ändringar av avtalsdelar (Avtalskarta 2):
// bärande raden, § 4-raderna med andel, premien i kraft från nästa period och
// delarna före ändringen. Används av Ny del, Dela upp i delar och
// Inställningar (delens pris, enhetens del) så att alla visar och sparar
// samma konsekvens via planPartChange och ContractPartWizardService.

import { useState } from 'react'
import toast from 'react-hot-toast'
import { contractEffectiveAnnualValue, contractDisplayName, type RecordPremiumEvent } from '../../../../../hooks/useCustomerRecord'
import { annualValueInForce } from '../../../../../shared/contractPlanner'
import { PremiumStepError, SPLIT_PART_ID, type CarrierRow } from '../../../../../services/contractPartWizardService'
import type { PartChangePlan, PlanPart, PlanPremiumRow } from '../../../../../utils/contractPartPremium'
import { isoDate, partLabel } from './agreement'
import type { TreeContract, TreeUnit } from './selection'
import type { ContractLine } from './useKundkortData'

export interface PremieUnderlag {
  carrier: ContractLine | null
  premiumRows: PlanPremiumRow[]
  /** Premien i kraft i dag */
  premiumToday: number
  /** Premien den dag ändringen gäller från */
  premiumBefore: number
  effectiveFrom: string | null
  /** Avtalet saknar delar */
  splitFirst: boolean
  /** Enheter med egen omfattningsrad som inte ligger på avrop */
  inspectionUnits: TreeUnit[]
  partsBefore: PlanPart[]
}

export function premieUnderlag(args: {
  tc: TreeContract
  lines: ContractLine[] | null
  premiumEvents: RecordPremiumEvent[]
  nextPeriodStart: string | null
  /** Namn på del 1 när avtalet delas upp */
  del1Namn?: string
}): PremieUnderlag {
  const { tc } = args
  const c = tc.contract
  const events = args.premiumEvents.filter((e) => e.contract_id === c.id)
  const carrier = args.lines?.find((l) => l.is_premium_carrier && l.item_type === 'service') ?? null
  const splitFirst = tc.parts.length === 0
  const premiumToday = contractEffectiveAnnualValue(c, events)
  const inspectionUnits = tc.units.filter((u) => u.contractSiteId && u.serviceMode !== 'on_demand')

  const premiumRows: PlanPremiumRow[] = (args.lines ?? [])
    .filter(
      (l) =>
        l.item_type === 'service' &&
        (l.billing_model ?? 'premium') === 'premium' &&
        !l.station_type_id &&
        !l.is_addon_station_line &&
        !l.is_addon_labour_line
    )
    .map((l) => ({
      id: l.id,
      name: (l.service_name ?? l.article_name ?? '').trim() || 'Rad',
      is_premium_carrier: l.is_premium_carrier,
      premium_share: l.premium_share == null ? null : Number(l.premium_share),
    }))

  const effectiveFrom = args.nextPeriodStart
  const premiumBefore = annualValueInForce(
    { annual_value: (c as { annual_value?: number | null }).annual_value ?? 0 },
    events.map((e) => ({ effective_from: e.effective_from, annual_value: e.annual_value, event_type: e.event_type })),
    effectiveFrom ?? isoDate(new Date().toISOString())
  )

  const del1 = args.del1Namn ?? contractDisplayName(c)
  const partsBefore: PlanPart[] = splitFirst
    ? carrier
      ? [{ id: SPLIT_PART_ID, label: del1 || 'Del 1', pricing_model: 'fixed', unit_price: premiumToday, carrier_item_id: carrier.id, units: inspectionUnits.length }]
      : []
    : tc.parts.map((tp) => ({
        id: tp.part.id,
        label: partLabel(tp.part),
        pricing_model: tp.part.pricing_model,
        unit_price: tp.part.unit_price,
        carrier_item_id: tp.part.carrier_item_id,
        units: tp.units.length,
      }))

  return { carrier, premiumRows, premiumToday, premiumBefore, effectiveFrom, splitFirst, inspectionUnits, partsBefore }
}

/** Hinder som gör att delar inte kan ändras alls. */
export function underlagHinder(u: Pick<PremieUnderlag, 'carrier'>, lines: ContractLine[] | null): string[] {
  const out: string[] = []
  if (!u.carrier) out.push('Avtalet saknar avtalstyp i § 4 (bärande raden). Sätt avtalstypen först under Inställningar, gruppen Avtalet.')
  if (lines == null) out.push('Avtalets rader hämtas.')
  return out
}

/** Hinder för att spara en viss plan. */
export function sparHinder(plan: PartChangePlan | null, isAdmin: boolean, effectiveFrom: string | null): string[] {
  const out: string[] = []
  if (plan && plan.delta !== 0) {
    if (!isAdmin) out.push('Premien ändras. Bara admin kan ändra premien.')
    if (!effectiveFrom) out.push('Nästa period är inte känd, premien kan inte ändras härifrån.')
  }
  if (plan?.overAllocated) out.push('Delarna blir dyrare än premien. Kontrollera priserna.')
  return out
}

export function carrierRow(l: ContractLine): CarrierRow {
  return { id: l.id, service_id: l.service_id, service_code: l.service_code }
}

/** Delarna efter att en enhet flyttats från en del till en annan (null = ingen del eller avrop). */
export function medFlytt(parts: PlanPart[], fran: string | null, till: string | null): PlanPart[] {
  return parts.map((p) => ({
    ...p,
    units: p.units - (p.id === fran ? 1 : 0) + (p.id === till ? 1 : 0),
  }))
}

/**
 * Sparande i två steg med Försök igen. fn skapar sitt requestId när den
 * anropas första gången och fångar det, så att Försök igen kör samma anrop:
 * databasdelen gör då ingenting och bara steg två (premien, utkasten) körs om.
 */
export function useDelSparande(onSaved: () => void) {
  const [busy, setBusy] = useState(false)
  const [stegTva, setStegTva] = useState<{ fel: string; igen: () => Promise<unknown>; ok: string } | null>(null)
  const kor = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      setStegTva(null)
      toast.success(ok)
      onSaved()
    } catch (err) {
      if (err instanceof PremiumStepError) {
        setStegTva({ fel: err.message, igen: fn, ok })
        toast.error(err.message)
      } else {
        toast.error(err instanceof Error ? err.message : 'Kunde inte spara')
      }
    } finally {
      setBusy(false)
    }
  }
  const forsokIgen = () => (stegTva ? kor(stegTva.igen, stegTva.ok) : Promise.resolve())
  const nollstall = () => setStegTva(null)
  return { busy, stegTva, kor, forsokIgen, nollstall }
}
