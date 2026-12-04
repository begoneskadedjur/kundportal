// src/services/contractPartWizardService.ts
// Ny del, Dela upp i delar och premiepåverkande ändringar i Inställningar
// (delens pris, enhetens del). Avtalskarta 2, etapp 3b och 3c.
//
// Steg ett: allt som planPartChange visat som konsekvens skrivs i databasen i
// EN transaktion via RPC contract_part_apply_change (del 1, ny del, delens
// § 4-rad med andel, nya andelar, ändrat pris, flytt av enheter, händelser).
// Funktionen kontrollerar rollen (admin eller koordinator, bara admin när
// premien ändras) och att premiens förändring stämmer med planen.
//
// Steg två: när premien ändras ett nytt steg i premietrappan från nästa period
// via Korrigera pris, annars bara omräkning av utkasten. Det görs här eftersom
// planeraren är TypeScript. RPC:n är idempotent per requestId, så misslyckas
// steg två kan samma anrop göras om: steg ett gör då ingenting och steg två
// körs igen (Korrigera pris skriver över steget samma dag).

import { supabase } from '../lib/supabase'
import type { PricingModel } from '../types/contractParts'
import type { PartChangePlan } from '../utils/contractPartPremium'
import { ContractIndexService } from './contractIndexService'
import { ContractDraftSync } from './contractDraftSync'

/** Platshållare i planen för § 4-raden som skapas vid sparandet */
export const NEW_PART_ROW = 'ny-del-rad'
/** Platshållare i planen för del 1 vid uppdelning */
export const SPLIT_PART_ID = 'del-1'
/** Platshållare i planen för den nya delen */
export const NEW_PART_ID = 'ny-del'

export interface CarrierRow {
  id: string
  service_id: string | null
  service_code: string | null
}

/** Steg två misslyckades: ändringen är sparad men premien eller utkasten är inte omräknade. */
export class PremiumStepError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PremiumStepError'
  }
}

export interface SplitInput {
  contractId: string
  name: string
  /** Premien i kraft i dag, blir del 1:s fasta pris */
  premium: number
  carrierItemId: string
  /** contract_sites-rader som läggs i del 1 */
  siteIds: string[]
}

export interface NewPartInput {
  contractId: string
  carrier: CarrierRow
  /** Avtalet saknar delar: del 1 skapas först av befintlig premie */
  splitFirst: Omit<SplitInput, 'contractId' | 'carrierItemId'> | null
  part: {
    name: string
    position: string | null
    pricing_model: PricingModel
    unit_price: number | null
    visit_frequency: string | null
    visits_per_year: number | null
  }
  /** contract_sites-rader som läggs i den nya delen (flyttas från annan del eller avrop) */
  siteIds: string[]
  plan: PartChangePlan
  /** Nästa periods start, krävs när premien ändras */
  effectiveFrom: string | null
}

export interface PartPriceInput {
  contractId: string
  carrier: CarrierRow
  partId: string
  label: string
  /** Delen saknar egen § 4-rad och får en (egen premie) */
  createRow: boolean
  pricing_model: PricingModel
  unit_price: number | null
  plan: PartChangePlan
  effectiveFrom: string | null
}

export interface MoveUnitInput {
  contractId: string
  contractSiteId: string
  /** null = avrop */
  toPartId: string | null
  unitName: string
  toLabel: string
  plan: PartChangePlan
  effectiveFrom: string | null
}

interface ApplyPayload {
  split?: { name: string; premium: number; carrier_item_id: string } | null
  row?: { service_id: string; service_code: string | null; service_name: string } | null
  new_part?: {
    name: string
    position: string | null
    pricing_model: PricingModel
    unit_price: number | null
    visit_frequency: string | null
    visits_per_year: number | null
    sort_order: number
    create_row: boolean
  } | null
  part_updates?: Array<{ id: string; pricing_model: PricingModel; unit_price: number | null; create_row: boolean }>
  shares?: Array<{ item_id: string; share: number }>
  moves?: Array<{ part_id: string | null; site_ids: string[] }>
  expected_delta: number
  event?: { title: string; detail: string | null; metadata?: Record<string, unknown> } | null
}

export interface ApplyResult {
  part_id: string | null
  split_part_id: string | null
  row_id: string | null
  delta: number
  replayed: boolean
}

const krText = (n: number) => Math.round(n).toLocaleString('sv-SE')

/** Andelar att skriva: de som ändras, och alltid den nya radens. */
function sharesFor(plan: PartChangePlan): ApplyPayload['shares'] {
  const out = plan.changedShares.map((c) => ({ item_id: c.id, share: c.to }))
  if (plan.shares.has(NEW_PART_ROW) && !out.some((s) => s.item_id === NEW_PART_ROW)) {
    out.push({ item_id: NEW_PART_ROW, share: plan.shares.get(NEW_PART_ROW) ?? 0 })
  }
  return out
}

function premiumDetail(plan: PartChangePlan, effectiveFrom: string | null): string {
  return plan.delta !== 0
    ? `Premien ${krText(plan.premiumBefore)} → ${krText(plan.premiumAfter)} kr per år från ${effectiveFrom}`
    : 'Premien ändras inte'
}

/** Samma kontroller som RPC:n gör, för ett tydligt fel innan något skickas. */
async function assertPlan(plan: PartChangePlan, effectiveFrom: string | null): Promise<void> {
  if (plan.delta !== 0 && !effectiveFrom) throw new Error('Nästa period saknas, premien kan inte ändras')
  if (plan.overAllocated) throw new Error('Delarna blir dyrare än premien. Kontrollera priserna.')
  if (plan.delta !== 0) {
    const actor = await ContractIndexService.currentActor()
    if (!actor?.isAdmin) throw new Error('Premien ändras. Bara admin kan ändra premien.')
  }
}

export class ContractPartWizardService {
  /** Nytt id per sparande. Behåll det vid Försök igen så att steg ett inte görs två gånger. */
  static newRequestId(): string {
    return crypto.randomUUID()
  }

  /** Dela upp i delar: del 1 av befintlig premie, beloppet ändras inte. */
  static async split(requestId: string, input: SplitInput): Promise<ApplyResult> {
    return this.apply(
      requestId,
      input.contractId,
      {
        split: { name: input.name, premium: input.premium, carrier_item_id: input.carrierItemId },
        moves: [{ part_id: SPLIT_PART_ID, site_ids: input.siteIds }],
        expected_delta: 0,
      },
      { delta: 0, premiumAfter: 0, effectiveFrom: null, note: 'Avtalet delat i delar' }
    )
  }

  /** Ny del, med uppdelning först när avtalet saknar delar. */
  static async createPart(requestId: string, input: NewPartInput, existingSortOrder: number): Promise<ApplyResult> {
    const { plan } = input
    await assertPlan(plan, input.effectiveFrom)
    const label = input.part.position?.trim() ? `Pos. ${input.part.position.trim()} ${input.part.name.trim()}` : input.part.name.trim()
    const createRow = plan.shares.has(NEW_PART_ROW)
    if (createRow && !input.carrier.service_id) throw new Error('Avtalets bärande § 4-rad saknar tjänst')
    const moves: NonNullable<ApplyPayload['moves']> = []
    if (input.splitFirst) {
      moves.push({ part_id: SPLIT_PART_ID, site_ids: input.splitFirst.siteIds.filter((id) => !input.siteIds.includes(id)) })
    }
    moves.push({ part_id: NEW_PART_ID, site_ids: input.siteIds })
    return this.apply(
      requestId,
      input.contractId,
      {
        split: input.splitFirst ? { name: input.splitFirst.name, premium: input.splitFirst.premium, carrier_item_id: input.carrier.id } : null,
        row: createRow ? { service_id: input.carrier.service_id as string, service_code: input.carrier.service_code, service_name: label } : null,
        new_part: {
          name: input.part.name.trim(),
          position: input.part.position?.trim() || null,
          pricing_model: input.part.pricing_model,
          unit_price: input.part.pricing_model === 'none' ? null : input.part.unit_price,
          visit_frequency: input.part.visit_frequency,
          visits_per_year: input.part.visits_per_year,
          sort_order: existingSortOrder + 1,
          create_row: createRow,
        },
        shares: sharesFor(plan),
        moves,
        expected_delta: plan.delta,
        event: {
          title: `Ny del ${label}`,
          detail: premiumDetail(plan, input.effectiveFrom),
          metadata: { units: input.siteIds.length },
        },
      },
      { delta: plan.delta, premiumAfter: plan.premiumAfter, effectiveFrom: input.effectiveFrom, note: `Ny del ${label}` }
    )
  }

  /** Delens prismodell eller pris ändras (Inställningar för delen). */
  static async changePartPrice(requestId: string, input: PartPriceInput): Promise<ApplyResult> {
    const { plan } = input
    await assertPlan(plan, input.effectiveFrom)
    if (input.createRow && !input.carrier.service_id) throw new Error('Avtalets bärande § 4-rad saknar tjänst')
    return this.apply(
      requestId,
      input.contractId,
      {
        row: input.createRow
          ? { service_id: input.carrier.service_id as string, service_code: input.carrier.service_code, service_name: input.label }
          : null,
        part_updates: [
          {
            id: input.partId,
            pricing_model: input.pricing_model,
            unit_price: input.pricing_model === 'none' ? null : input.unit_price,
            create_row: input.createRow,
          },
        ],
        shares: sharesFor(plan),
        expected_delta: plan.delta,
        event: { title: `Nytt pris för ${input.label}`, detail: premiumDetail(plan, input.effectiveFrom), metadata: { part_id: input.partId } },
      },
      { delta: plan.delta, premiumAfter: plan.premiumAfter, effectiveFrom: input.effectiveFrom, note: `Nytt pris för ${input.label}` }
    )
  }

  /** Enheten flyttas till en annan del eller till avrop (Inställningar för enheten). */
  static async moveUnit(requestId: string, input: MoveUnitInput): Promise<ApplyResult> {
    const { plan } = input
    await assertPlan(plan, input.effectiveFrom)
    return this.apply(
      requestId,
      input.contractId,
      {
        shares: sharesFor(plan),
        moves: [{ part_id: input.toPartId, site_ids: [input.contractSiteId] }],
        expected_delta: plan.delta,
        event: {
          title: `${input.unitName} flyttad till ${input.toLabel}`,
          detail: premiumDetail(plan, input.effectiveFrom),
          metadata: { contract_site_id: input.contractSiteId, part_id: input.toPartId },
        },
      },
      { delta: plan.delta, premiumAfter: plan.premiumAfter, effectiveFrom: input.effectiveFrom, note: `${input.unitName} flyttad till ${input.toLabel}` }
    )
  }

  private static async apply(
    requestId: string,
    contractId: string,
    payload: ApplyPayload,
    step: { delta: number; premiumAfter: number; effectiveFrom: string | null; note: string }
  ): Promise<ApplyResult> {
    // Steg ett: allt i databasen i en transaktion
    const { data, error } = await supabase.rpc('contract_part_apply_change' as never, {
      p_request_id: requestId,
      p_contract_id: contractId,
      p_payload: payload,
    } as never)
    if (error) throw new Error(error.message)
    const result = data as unknown as ApplyResult

    // Steg två: premietrappan eller utkasten
    try {
      if (step.delta !== 0 && step.effectiveFrom) {
        await ContractIndexService.correctPrice({
          contractId,
          annualValue: step.premiumAfter,
          effectiveFrom: step.effectiveFrom,
          note: step.note,
        })
      } else {
        await ContractDraftSync.syncContractDrafts(contractId, { reason: step.note, ensureIndex: false, syncAddonCounts: false })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new PremiumStepError(
        step.delta !== 0
          ? `Ändringen är sparad, men premiens nya steg och utkasten kunde inte räknas om (${msg}). Tryck Försök igen.`
          : `Ändringen är sparad, men utkasten kunde inte räknas om (${msg}). Tryck Försök igen.`
      )
    }
    return result
  }
}
