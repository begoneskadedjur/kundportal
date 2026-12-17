// src/components/admin/customers/record/addonDecisionActions.ts
// Det som händer när kontoret beslutar tilläggsstationer: ett anrop per
// bricka och per enhets arbetstid till ContractScopeService, utkastens
// omräkning samlad, och beskedet när allt är klart. Delas av gamla
// avtalskartans popover (AddonDropPrompt) och nya kundkortets modal
// (AddonDecisionModal) så att båda kör exakt samma kod.

import { ContractScopeService } from '../../../../services/contractScopeService'
import type { DraftSyncResult } from '../../../../services/contractDraftSync'
import { formatKr } from '../../../../shared/addonEconomics'
import { mergeDraftSyncs, toastWithDraftSync, type DraftSyncSummary } from './draftSyncFeedback'
import type { AddonConfirmBrick, AddonConfirmLabour, AddonDecisionSummary } from './AddonDecisionCore'

export interface AddonDecisionActions {
  confirmBrick: AddonConfirmBrick
  confirmLabour: AddonConfirmLabour
  /** Allt beslutat: toast med omräkningen, returnerar den samlade omräkningen */
  finish: (summary: AddonDecisionSummary) => DraftSyncSummary
}

/** Toastens text efter beslutet (samma som gamla avtalskartan alltid visat) */
export function addonDecisionMessage(summary: AddonDecisionSummary, contractName: string): string {
  if (summary.mode === 'included') {
    return `${summary.stations} st tilläggsstationer tillagda i ${contractName}: årspremien höjs med ${formatKr(summary.annualKr)} per år.`
  }
  const faktura = summary.gapInvoices
    ? ` Faktura ${summary.gapInvoices.invoiceNumbers.join(', ')} är skapad, ${formatKr(summary.gapInvoices.subtotal)} exkl. moms, och väntar på attest.`
    : summary.openCaseNumbers?.length
      ? ` Beloppet fram till avtalsåret läggs på ärende ${summary.openCaseNumbers.join(', ')}.`
      : summary.gapError
        ? ` Fakturan kunde inte skapas direkt (${summary.gapError}), nattens planering skapar den.`
        : ''
  return `${summary.stations} st tilläggsstationer ligger nu som tillägg utöver ${contractName}, ${formatKr(summary.annualKr)} per år.${faktura}`
}

/**
 * Besluten för ett avtal. onBrickDecided anropas efter varje sparad bricka
 * (gamla kartans klarrad räknar beslutade stationer och kronor).
 */
export function createAddonDecisionActions(
  contract: { id: string; name: string },
  opts: { onBrickDecided?: (count: number, annualKr: number) => void } = {}
): AddonDecisionActions {
  const syncs: Array<DraftSyncResult | null | undefined> = []
  return {
    confirmBrick: async (item, input) => {
      const b = item.brick
      if (input.mode === 'included') {
        const r = await ContractScopeService.addAddonStationsToPremium(contract.id, {
          unitId: b.unitId,
          unitName: item.unitName,
          stationTypeId: b.stationTypeId,
          stationTypeName: b.stationTypeName,
          model: b.model,
          count: b.count,
          outdoorIds: b.outdoorIds,
          indoorIds: b.indoorIds,
          unitPriceAnnual: input.unitPriceAnnual,
          effectiveFrom: input.effectiveFrom,
        })
        syncs.push(r.draftSync)
      } else {
        await ContractScopeService.addAddonStationsSeparate(contract.id, {
          unitId: b.unitId,
          unitName: item.unitName,
          stationTypeName: b.stationTypeName,
          model: b.model,
          count: b.count,
          outdoorIds: b.outdoorIds,
          indoorIds: b.indoorIds,
          unitPriceAnnual: input.unitPriceAnnual,
          // Faktureringsgrupp vald: stationerna till gruppen före § 6-synken och pro rata
          billingGroupId: input.billingGroupId,
        })
      }
      opts.onBrickDecided?.(b.count, input.unitPriceAnnual * b.count)
    },
    confirmLabour: async (unit, input) => {
      const r = await ContractScopeService.decideAddonLabour(contract.id, {
        unitId: unit.unitId,
        unitName: unit.unitName,
        hours: input.hours,
        mode: input.mode,
        effectiveFrom: input.effectiveFrom,
      })
      syncs.push(r.draftSync)
    },
    finish: (summary) => {
      // Omräkningarna från besluten i dialogen (tillägg i premien, arbetstid som ingår)
      const sync = mergeDraftSyncs(syncs)
      syncs.length = 0
      toastWithDraftSync(addonDecisionMessage(summary, contract.name), sync)
      return sync
    },
  }
}
