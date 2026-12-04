// src/services/contractPartWizardService.ts
// Ny del och Dela upp i delar (Avtalskarta 2, etapp 3b). Skriver det
// gränssnittet redan visat som konsekvens (planPartChange): delen, delens
// § 4-rad med andel, nya andelar på övriga delars rader, enheterna i delen och,
// när premien ändras, ett nytt steg i premietrappan från nästa period via
// Korrigera pris (bara admin, räknar om utkasten). Inga befintliga datum ändras.

import { supabase } from '../lib/supabase'
import type { ContractPart, PricingModel } from '../types/contractParts'
import type { PartChangePlan } from '../utils/contractPartPremium'
import { ContractPartsService } from './contractPartsService'
import { ContractScopeService } from './contractScopeService'
import { ContractIndexService } from './contractIndexService'
import { ContractDraftSync } from './contractDraftSync'

/** Platshållare i planen för § 4-raden som skapas vid sparandet */
export const NEW_PART_ROW = 'ny-del-rad'
/** Platshållare i planen för del 1 vid uppdelning */
export const SPLIT_PART_ID = 'del-1'

export interface CarrierRow {
  id: string
  service_id: string | null
  service_code: string | null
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
  contractCustomerId: string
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

async function setShare(itemId: string, share: number): Promise<void> {
  const { error } = await supabase.from('case_billing_items').update({ premium_share: share } as never).eq('id', itemId)
  if (error) throw new Error(`Kunde inte spara andelen av premien: ${error.message}`)
}

export class ContractPartWizardService {
  /** Dela upp i delar: del 1 av befintlig premie, beloppet ändras inte. Utkasten får delens radtext. */
  static async split(input: SplitInput): Promise<ContractPart> {
    const part = await this.createSplitPart(input)
    await ContractDraftSync.syncContractDrafts(input.contractId, { reason: 'Avtalet delat i delar', ensureIndex: false, syncAddonCounts: false })
    return part
  }

  private static async createSplitPart(input: SplitInput): Promise<ContractPart> {
    const part = await ContractPartsService.create({
      contract_id: input.contractId,
      name: input.name.trim() || 'Del 1',
      position: '1',
      pricing_model: 'fixed',
      unit_price: Math.round(input.premium),
      carrier_item_id: input.carrierItemId,
      sort_order: 0,
    })
    await ContractPartsService.assignSites(part.id, input.siteIds)
    await ContractScopeService.logEvent(input.contractId, {
      event_type: 'other',
      title: 'Avtalet delat i delar',
      detail: `${part.name} bär dagens premie ${Math.round(input.premium).toLocaleString('sv-SE')} kr per år`,
      metadata: { source: 'avtalskarta2', part_id: part.id },
    })
    return part
  }

  /**
   * Ny del. Ordningen gör att ett avbrott lämnar så lite som möjligt halvgjort:
   * delar och rader först, premiesteget sist (det räknar om utkasten).
   */
  static async createPart(input: NewPartInput, existingParts: ContractPart[]): Promise<ContractPart> {
    const { plan } = input
    if (plan.delta !== 0 && !input.effectiveFrom) throw new Error('Nästa period saknas, premien kan inte ändras')
    if (plan.overAllocated) throw new Error('Delarna blir dyrare än premien. Kontrollera priserna.')
    if (plan.delta !== 0) {
      const actor = await ContractIndexService.currentActor()
      if (!actor?.isAdmin) throw new Error('Premien ändras. Bara admin kan ändra premien.')
    }

    if (input.splitFirst) {
      const keep = input.splitFirst.siteIds.filter((id) => !input.siteIds.includes(id))
      await this.createSplitPart({ ...input.splitFirst, siteIds: keep, contractId: input.contractId, carrierItemId: input.carrier.id })
    }

    const sortOrder = existingParts.reduce((m, p) => Math.max(m, p.sort_order ?? 0), 0) + 1
    let part = await ContractPartsService.create({
      contract_id: input.contractId,
      name: input.part.name.trim(),
      position: input.part.position?.trim() || null,
      pricing_model: input.part.pricing_model,
      unit_price: input.part.pricing_model === 'none' ? null : input.part.unit_price,
      visit_frequency: input.part.visit_frequency,
      visits_per_year: input.part.visits_per_year,
      sort_order: sortOrder,
    })
    const label = part.position ? `Pos. ${part.position} ${part.name}` : part.name

    // Delens § 4-rad: samma tjänst som avtalets bärande rad, aldrig belopp
    if (plan.shares.has(NEW_PART_ROW)) {
      if (!input.carrier.service_id) throw new Error('Avtalets bärande § 4-rad saknar tjänst')
      const rowId = await ContractScopeService.addContentServiceRow(input.contractId, input.contractCustomerId, {
        serviceId: input.carrier.service_id,
        serviceCode: input.carrier.service_code,
        serviceName: label,
        unitPrice: 0,
        billingModel: 'premium',
      })
      await setShare(rowId, plan.shares.get(NEW_PART_ROW) ?? 0)
      part = await ContractPartsService.update(part.id, { carrier_item_id: rowId })
    }

    for (const c of plan.changedShares) {
      if (c.id === NEW_PART_ROW) continue
      await setShare(c.id, c.to)
    }

    await ContractPartsService.assignSites(part.id, input.siteIds)

    await ContractScopeService.logEvent(input.contractId, {
      event_type: 'other',
      title: `Ny del ${label}`,
      detail:
        plan.delta !== 0
          ? `Premien ${Math.round(plan.premiumBefore).toLocaleString('sv-SE')} → ${Math.round(plan.premiumAfter).toLocaleString('sv-SE')} kr per år från ${input.effectiveFrom}`
          : 'Premien ändras inte',
      metadata: { source: 'avtalskarta2', part_id: part.id, units: input.siteIds.length },
    })

    if (plan.delta !== 0 && input.effectiveFrom) {
      await ContractIndexService.correctPrice({
        contractId: input.contractId,
        annualValue: plan.premiumAfter,
        effectiveFrom: input.effectiveFrom,
        note: `Ny del ${label}`,
      })
    } else {
      await ContractDraftSync.syncContractDrafts(input.contractId, { reason: 'Ny avtalsdel', ensureIndex: false, syncAddonCounts: false })
    }
    return part
  }
}
