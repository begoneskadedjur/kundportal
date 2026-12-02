// src/services/adsAtgarderService.ts
// Fliken Åtgärder i Försäljning och marknad: förslagen mot Google Ads, svaren och uppföljningen av
// genomförda ändringar. RPC:erna ads_atgarder och ads_forslag_svara beskrivs i
// docs/forsaljning-marknad/datakontrakt-dokument-atgarder.md. Allt kräver behörigheten Marknadsansvarig.
// Ett svar ändrar ingenting i Google Ads: ett godkännande låser förslaget och ändringen görs sedan för
// hand av Ads-specialisten och registreras i ads_andringar.

import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { SaknarBehorighetError } from './marknadService'

export type ForslagStatus = 'vantar' | 'godkand' | 'avslagen' | 'vanta' | 'genomford'
export type Svar = 'godkand' | 'avslagen' | 'vanta'
export type Utlatande = 'För tidigt' | 'För lite data' | 'Ingen säker skillnad' | 'Bättre' | 'Sämre'

export interface AdsForslag {
  id: string
  nummer: number
  rubrik: string
  typ: string | null
  kampanj: string | null
  kampanj_id: string | null
  underlag: string | null
  fore: string | null
  efter: string | null
  forvantad_effekt: string | null
  risk: string | null
  kravs: string | null
  tal: Record<string, unknown> | null
  rekommendation: string | null
  status: ForslagStatus
  svar_av_namn: string | null
  svar_at: string | null
  motivering: string | null
  vanta_till: string | null
  vanta_villkor: string | null
  aterkom_at: string | null
  andring_id: string | null
  andring: { id: string; nummer: number; datum: string; utfall: string | null } | null
  skapad_av: 'manuell' | 'regel' | string
  regel: string | null
  skapad_at: string
  uppdaterad_at: string
}

export interface Matt {
  kostnad: number
  klick: number
  visningar: number
  cpc: number | null
  google_konv: number
  forfragningar: number
  bokade: number
  fakturerat: number
  kostnad_per_forfragan: number | null
  dagar_med_data: number
}

export interface Uppfoljning {
  utlatande: Utlatande
  z?: number | null
  klar_dag?: string | null
  fore_fran?: string
  fore_till?: string
  efter_fran?: string
  efter_till?: string
  fore?: Matt
  efter?: Matt
  samtidiga?: number[]
}

export interface AdsAndring {
  id: string
  nummer: number
  tid: string
  datum: string
  beskrivning: string
  godkand_av: string | null
  antal: number | null
  omfattning: 'kampanj' | 'konto' | string
  kampanj_ids: string[]
  kampanjnamn: string[]
  dag14: Uppfoljning | null
  dag28: Uppfoljning | null
  utfall: Utlatande | null
  uppfoljd_at: string | null
  forslag: Array<{ id: string; nummer: number; rubrik: string }>
}

export interface AdsAtgarder {
  fran: string
  till: string
  antal: { vantar: number; vanta: number; godkand: number; avslagen: number; genomford: number; andringar_i_perioden: number }
  vantande: AdsForslag[]
  vanta: AdsForslag[]
  besvarade: AdsForslag[]
  genomforda: AdsAndring[]
}

const rpc = supabase.rpc as unknown as (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>

function fel(error: { code?: string; message: string }): Error {
  if (error.code === '42501') return new SaknarBehorighetError('Åtgärder kräver behörigheten Marknadsansvarig.')
  if (error.code === 'PGRST202' || error.code === '42883') return new Error('Åtgärder kan inte visas än: databasfunktionen saknas.')
  return new Error(error.message)
}

export const adsAtgarderService = {
  async hamta(fran: string, till: string): Promise<AdsAtgarder> {
    const { data, error } = await rpc.call(supabase, 'ads_atgarder', { p_fran: fran, p_till: till })
    if (error) throw fel(error)
    const d = (data ?? {}) as Partial<AdsAtgarder>
    return {
      fran: d.fran ?? fran,
      till: d.till ?? till,
      antal: { vantar: 0, vanta: 0, godkand: 0, avslagen: 0, genomford: 0, andringar_i_perioden: 0, ...(d.antal ?? {}) },
      vantande: d.vantande ?? [],
      vanta: d.vanta ?? [],
      besvarade: d.besvarade ?? [],
      genomforda: (d.genomforda ?? []).map((g) => ({ ...g, kampanjnamn: g.kampanjnamn ?? [], kampanj_ids: g.kampanj_ids ?? [], forslag: g.forslag ?? [] })),
    }
  },

  /** Sparar svaret. Gör ingenting i Google Ads. Bara förslag som väntar (vantar eller vanta) kan besvaras. */
  async svara(id: string, svar: Svar, text?: string | null, vantaTill?: string | null): Promise<AdsForslag> {
    const { data, error } = await rpc.call(supabase, 'ads_forslag_svara', {
      p_id: id,
      p_svar: svar,
      p_text: text?.trim() ? text.trim() : null,
      p_vanta_till: vantaTill || null,
    })
    if (error) throw fel(error)
    return data as AdsForslag
  },

  /**
   * Föreslå en sökterm som uteslutande sökord (fliken Annonser). Skapar ett förslag med status vantar
   * i Åtgärder (fm_ads_forslag_fran_sokterm), med talen för perioden räknade i databasen. Gör ingenting
   * i Google Ads. Ger fel om det redan finns ett öppet förslag för söktermen.
   */
  async foreslaUteslutandeSokord(sokterm: string, fran: string, till: string): Promise<{ id: string; nummer: number }> {
    const { data, error } = await rpc.call(supabase, 'fm_ads_forslag_fran_sokterm', { p_sokterm: sokterm, p_fran: fran, p_till: till })
    if (error) throw fel(error)
    return data as { id: string; nummer: number }
  },

  /** Antalet förslag som väntar på svar (status vantar). Läser tabellen direkt, RLS kräver Marknadsansvarig. */
  async antalVantande(): Promise<number> {
    const db = supabase as unknown as SupabaseClient
    const { count, error } = await db.from('ads_forslag').select('id', { count: 'exact', head: true }).eq('status', 'vantar')
    if (error) throw fel(error)
    return count ?? 0
  },
}
