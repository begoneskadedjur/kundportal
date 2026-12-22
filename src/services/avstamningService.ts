// src/services/avstamningService.ts
// Sidan Avstämning. Själva räkningen görs i api/avtalsavstamning.ts eftersom
// Fortnox-spegeln bara läses på servern. "Klart" sparas som en händelse på avtalet
// (contract_events, metadata.avstamning_klar med avvikelsens nyckel).
import { supabase } from '../lib/supabase'
import { apiFetch } from '../lib/api'
import type { Avvikelse } from '../shared/avtalsavstamning'

export interface HanteradAvvikelse extends Avvikelse { av: string | null; nar: string; kommentar: string | null }
export interface AvstamningSvar {
  avvikelser: Avvikelse[]
  hanterade: HanteradAvvikelse[]
  avtal: number
  aldrePerioder: number
  fortnoxLast: string | null
}

export class AvstamningService {
  static async hamta(): Promise<AvstamningSvar> {
    const res = await apiFetch('/api/avtalsavstamning')
    const svar = await res.json().catch(() => null)
    if (!res.ok || !svar) throw new Error((svar as { error?: string } | null)?.error || 'Avstämningen kunde inte hämtas')
    return svar as AvstamningSvar
  }

  private static async handelse(a: Avvikelse, titel: string, detalj: string, metadata: Record<string, string>, av: string | null): Promise<void> {
    if (!a.avtalId) throw new Error('Avvikelsen hör inte till något avtal')
    const { data: auth } = await supabase.auth.getUser()
    const { error } = await supabase.from('contract_events').insert({
      contract_id: a.avtalId, event_type: 'billing', title: titel, detail: detalj, metadata, created_by: auth?.user?.id ?? null, created_by_name: av,
    })
    if (error) throw new Error(`Kunde inte spara: ${error.message}`)
  }

  static markeraKlar(a: Avvikelse, kommentar: string, av: string | null): Promise<void> {
    return this.handelse(a, 'Avvikelse i avstämningen utredd', `${a.text} Kommentar: ${kommentar}`, { avstamning_klar: a.nyckel, kommentar }, av)
  }

  static oppnaIgen(a: Avvikelse, av: string | null): Promise<void> {
    return this.handelse(a, 'Avvikelse i avstämningen öppnad igen', a.text, { avstamning_oppen: a.nyckel }, av)
  }
}
