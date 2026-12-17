// src/services/addonAutoDecisionService.ts
// Alternativ B: "Tilläggsstationer beslutas" per avtal och anropet efter ett
// ärendeavslut. Reglerna: src/shared/addonAutoDecision.ts. Beslutet och
// fakturan görs på serversidan (api/addon-auto-decide.ts, service role),
// eftersom teknikern som stänger ärendet inte får skriva avtal och fakturor.

import { supabase } from '../lib/supabase'
import { apiFetch } from '../lib/api'
import type { AddonDecisionSetting } from '../shared/addonAutoDecision'

export class AddonAutoDecisionService {
  /**
   * Ändrar avtalets inställning (null = förvalet). Bara faktureringsansvariga
   * (can_approve_invoices), kontrolleras i databasen. Loggas i contract_events.
   */
  static async setMode(contractId: string, mode: AddonDecisionSetting | null): Promise<void> {
    const { error } = await supabase.rpc('contract_set_addon_decision_mode', { p_contract_id: contractId, p_mode: mode })
    if (error) throw new Error(error.message)
  }

  /**
   * Efter att ett avtalsärende stängts: servern beslutar ärendets
   * tilläggsstationer om avtalet säger direkt och skapar glappfakturan.
   * Kastar aldrig: misslyckas anropet tar cronen addon-auto-decide ärendet,
   * och står avtalet på kontoret ligger stationerna kvar för beslut som förut.
   */
  static async requestForCase(caseId: string): Promise<void> {
    try {
      const res = await apiFetch('/api/addon-auto-decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caseId }),
      })
      if (!res.ok) console.warn('[AddonAutoDecision] Svar', res.status, await res.text().catch(() => ''))
    } catch (err) {
      console.warn('[AddonAutoDecision] Anropet gick inte fram, cronen tar ärendet:', err)
    }
  }
}
