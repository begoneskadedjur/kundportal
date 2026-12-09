// src/services/avetableringService.ts
// Webbens väg till serverns uppsägning med avetablering (api/avetablering.ts).
// Logiken körs på servern med service role, så att uppsägningen når alla
// ärenden och scheman oavsett RLS. Se docs/avetablering/PLAN.md.

import { supabase } from '../lib/supabase'
import { apiFetch } from '../lib/api'
import { ContractIndexService } from './contractIndexService'
import type {
  ApplyResult,
  TerminationPlan,
  TerminationScope,
  UndoCheck,
  UndoResult,
  UndoTarget,
} from '../../api/_lib/avetablering'

export type { ApplyResult, TerminationPlan, TerminationScope, UndoCheck, UndoResult, UndoTarget }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await apiFetch('/api/avetablering', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(json.error || `Servern svarade ${res.status}`)
  return json
}

export class AvetableringService {
  /** Torrkörning: vad uppsägningen skulle göra. Skriver ingenting. */
  static async preview(scope: TerminationScope): Promise<TerminationPlan> {
    const { plan } = await call<{ plan: TerminationPlan }>({ action: 'preview', scope })
    return plan
  }

  /** Säg upp. Sista dagen räknas fram på servern och kan inte väljas fritt. */
  static async terminate(scope: TerminationScope, reason: string | null): Promise<ApplyResult> {
    return call<ApplyResult>({ action: 'terminate', scope, reason })
  }

  /** Ångra senaste uppsägningen. found=false: uppsagd före journalen, ångra den gamla vägen. */
  static async undo(target: UndoTarget): Promise<UndoResult> {
    return call<UndoResult>({ action: 'undo', undo: target })
  }

  /** Före ångra, skriver ingenting: avetableringar som redan påbörjats eller avslutats */
  static async undoCheck(target: UndoTarget): Promise<UndoCheck> {
    const { check } = await call<{ check: UndoCheck }>({ action: 'undoCheck', undo: target })
    return check
  }

  /**
   * Teknikerns upphämtning i ett avetableringsärende (RPC med spärrarna:
   * öppen avetablering, tekniker på ärendet, stationen ingår i ärendet).
   */
  static async setStationStatus(caseId: string, stationId: string, indoor: boolean, status: 'removed' | 'missing'): Promise<void> {
    const { error } = await supabase.rpc('decommission_set_station_status' as never, {
      p_case_id: caseId,
      p_station_id: stationId,
      p_indoor: indoor,
      p_status: status,
    } as never)
    if (error) throw new Error(error.message)
  }

  /**
   * Stationer på kunden som hämtats upp sedan kontrollen började, till
   * avetableringens rapporttext. Räknas i databasen eftersom panelen
   * monteras om efter varje upphämtning och tappar sin egen räkning.
   */
  static async countPickedUpSince(customerId: string, sinceIso: string): Promise<number> {
    const { count: ute } = await supabase
      .from('equipment_placements')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('status', 'removed')
      .gte('status_updated_at', sinceIso)
    const { data: plans } = await supabase.from('floor_plans').select('id').eq('customer_id', customerId)
    const planIds = (plans ?? []).map((p) => p.id)
    let inne = 0
    if (planIds.length > 0) {
      const { count } = await supabase
        .from('indoor_stations')
        .select('id', { count: 'exact', head: true })
        .in('floor_plan_id', planIds)
        .eq('status', 'removed')
        .gte('status_updated_at', sinceIso)
      inne = count ?? 0
    }
    return (ute ?? 0) + inne
  }
}

/**
 * Ångra uppsägning av en enhet: servern ur journalen, premiesteget backas här
 * (samma dag som uppsägningens steg, så steget skrivs över med premien före).
 * Returnerar found=false när enheten inte sades upp med journal.
 */
export async function angraUppsagdEnhet(contractId: string, siteCustomerId: string, unitName: string): Promise<{ found: boolean; premiumError: string | null }> {
  const res = await AvetableringService.undo({ contractId, siteCustomerId })
  if (!res.found) return { found: false, premiumError: null }
  const site = res.site
  if (site && site.premiumChangePerYear !== 0 && site.premiumBefore != null && site.premiumBefore > 0) {
    try {
      await ContractIndexService.correctPrice({
        contractId,
        annualValue: site.premiumBefore,
        effectiveFrom: site.effectiveFrom,
        note: `Uppsägning av ${unitName} ångrad`,
      })
    } catch (err) {
      return { found: true, premiumError: err instanceof Error ? err.message : 'okänt fel' }
    }
  }
  return { found: true, premiumError: null }
}

/** "2027-06-07 kl 09:00" ur en ISO-tid med offset, i svensk tid */
export function avetableringTid(iso: string): string {
  const d = new Date(iso)
  const dag = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  const tid = d.toLocaleTimeString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })
  return `${dag} kl ${tid}`
}
