// src/components/admin/customers/record/workItemActions.ts
// Åtgärderna för arbetslistans uppgifter (contract_work_items): efterskänk
// och fakturera igen efter en makulerad faktura, markera dubbel täckning som
// hanterad och välj ärende för en station utan ärende. Utbrutna ur gamla
// avtalskartans arbetslista (ContractWorkList) så att nya kundkortets
// uppgiftsruta (kundkort2/UppgiftModal) gör exakt samma skrivningar.
// Rutorna (anteckning, välj ärende) ligger i WorkItemActionModals.tsx.

import { supabase } from '../../../../lib/supabase'
import { AddonCoverageService } from '../../../../services/addonCoverageService'
import type { ContractWorkItem } from '../../../../shared/contractWorkItems'

/** Efterskänk: stationerna får ingen ny faktura för perioden */
export async function waiveCoverage(it: ContractWorkItem, note: string): Promise<string> {
  if (!it.station_ids?.length || !it.station_kind || !it.period_from || !it.period_to) throw new Error('Uppgiften saknar stationer eller period')
  await AddonCoverageService.waive({
    stationIds: it.station_ids,
    kind: it.station_kind,
    from: it.period_from,
    to: it.period_to,
    note: `${note} (faktura ${it.invoice_number ?? it.case_number ?? 'utan nummer'} makulerad)`,
  })
  return 'Debiteringen är efterskänkt.'
}

/** Fakturera igen: dagarna blir obetalda och kommer med på nästa faktura */
export async function rebillCoverage(it: ContractWorkItem, note: string): Promise<string> {
  if (!it.coverage_ids?.length) throw new Error('Uppgiften saknar täckning att släppa')
  const nr = it.invoice_number ?? it.case_number ?? 'utan nummer'
  await AddonCoverageService.release(it.coverage_ids, `Faktura ${nr} makulerad, faktureras igen${note ? `: ${note}` : ''}`)
  return 'Stationerna faktureras igen vid nästa planering.'
}

/** Dubbel täckning: markera konflikten som hanterad */
export async function resolveCoverageConflict(it: ContractWorkItem): Promise<string> {
  if (!it.conflict_ids?.length) throw new Error('Uppgiften saknar konflikter')
  await AddonCoverageService.resolveConflicts(it.conflict_ids)
  return 'Konflikten är markerad som hanterad.'
}

/** Station utan ärende: koppla stationerna till ärendet där de sattes ut */
export async function chooseStationCase(it: ContractWorkItem, caseId: string): Promise<string> {
  if (!it.station_ids?.length || !it.station_kind || !it.unit_id) throw new Error('Uppgiften saknar stationer eller enhet')
  await AddonCoverageService.setStationCase(it.station_ids, it.station_kind, caseId)
  // Nya tilläggsregler: pro rata på ärendet direkt (stängt ärende ger ingen rad)
  if (it.v2) {
    const { error } = await supabase.rpc('sync_addon_prorata_line', {
      p_customer_id: it.unit_id,
      p_annual_price: null,
      p_technician_id: null,
      p_technician_name: null,
      p_case_id: caseId,
    })
    if (error) throw new Error(`Ärendet är valt men pro rata kunde inte skapas: ${error.message}`)
  }
  return 'Stationen hör nu till ärendet.'
}
