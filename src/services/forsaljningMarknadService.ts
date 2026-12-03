// src/services/forsaljningMarknadService.ts
// Försäljning och marknad (/admin/forsaljning-marknad): läsfunktionerna fm_* i migrationen
// 20261203_fm_forsaljning_marknad.sql, plus förfrågningarna från befintliga avtalskunder i en period.
// Övriga tal kommer från webLeadStatistikService (förfrågningar) och marknadService (Google Ads).

import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { toLocalISOStringWithOffset } from '../utils/dateHelpers'
import type { StatGran, StatGrupp } from './webLeadStatistikService'
import { SaknarBehorighetError } from './marknadService'
import type { WebInquiry } from '../types/webInquiry'

const db = supabase as unknown as SupabaseClient

async function anropa<T>(namn: string, params: Record<string, unknown>): Promise<T> {
  // fm_-funktionerna finns inte i de genererade databastyperna
  const rpc = supabase.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
  const { data, error } = await rpc.call(supabase, namn, params)
  if (error) {
    if (error.code === '42501') throw new SaknarBehorighetError(error.message)
    if (error.code === 'PGRST202' || error.code === '42883') throw new Error(`Databasfunktionen ${namn} saknas.`)
    throw new Error(error.message)
  }
  return data as T
}

const n = (v: unknown) => Number(v) || 0

// ---------- Förfrågningar ----------

/** Samtycke och Google Ads per grupp, med samma nycklar (g, k) som web_inquiry_statistik. */
export interface TillaggRad {
  g: StatGrupp
  k: string
  n: number
  samtycke: number
  google_ads: number
}

export interface ForfragningarTillagg {
  /** Skräp under perioden (räknas inte i nyförsäljningen). */
  skrap: number
  /** Med samtycke till marknadsföring av alla utom skräp (befintliga kunder räknas med). */
  samtycke: number
  samtycke_underlag: number
  rader: TillaggRad[]
  /** Per tidshink: skräp och samtycke. */
  tid: Array<{ b: string; skrap: number; underlag: number; samtycke: number }>
}

// ---------- Formulären på begone.se (fm_formular_matning) ----------

/** Antalen för en sida och en enhet ('mobil', 'dator' eller '' när enheten saknas) i perioden. */
export interface FormularSidrad {
  sida: string
  enhet: string
  visningar: number
  starter: number
  steg_1b: number
  steg_2: number
  steg_3: number
  /** Tryck på Skicka med godkända fält (form_submit). */
  skickade: number
  /** Förfrågan sparad (form_submit_ok). */
  sparade: number
  misslyckade: number
  avbrott: number
  felmeddelanden: number
  telefonklick: number
}

/** form_error per fält, form_submit_fail per feltyp, tel_click per plats, form_abandon per steg, form_start per formulärets plats. */
export interface FormularDetaljrad {
  sida: string
  enhet: string
  handelse: 'form_error' | 'form_submit_fail' | 'tel_click' | 'form_abandon' | 'form_start'
  nyckel: string
  antal: number
}

export interface FormularMatning {
  /** Första och senaste dag med något räknat i hela tabellen, null när inget räknats. */
  forsta_dag: string | null
  sista_dag: string | null
  sidor: FormularSidrad[]
  detalj: FormularDetaljrad[]
}

// ---------- Annonser ----------

export interface AnnonsKampanjUtfall {
  /** Null = förfrågningar från Google Ads utan känd kampanj. */
  campaign_id: string | null
  namn: string | null
  status: string | null
  tjanst: string
  kostnad: number
  forfragningar: number
  skrap: number
  bokade: number
  vunna: number
  /** Spårat fakturerat (web_inquiry_fakturor), exkl. moms. */
  fakturerat: number
}

export interface AnnonsTjanst {
  tjanst: string
  kostnad: number
  forfragningar: number
  skrap: number
  bokade: number
  vunna: number
  fakturerat: number
  kampanjer: number
}

export interface Datakallor {
  google_ads: { senaste_hamtning: string | null; sista_dag: string | null }
  uppladdning: { senaste: string | null; uppladdade: number; ej_uppladdade: number }
  fortnox: { senaste_fakturadatum: string | null; senaste_korning: string | null; senaste_fel: string | null }
}

function offsetFor(datum: string): string {
  return toLocalISOStringWithOffset(new Date(`${datum}T12:00:00`)).slice(-6)
}

export const forsaljningMarknadService = {
  async forfragningarTillagg(fran: string, till: string, gran: StatGran): Promise<ForfragningarTillagg> {
    const d = await anropa<Partial<ForfragningarTillagg>>('fm_forfragningar_tillagg', { p_fran: fran, p_till: till, p_gran: gran })
    return {
      skrap: n(d.skrap),
      samtycke: n(d.samtycke),
      samtycke_underlag: n(d.samtycke_underlag),
      rader: (d.rader ?? []).map((r) => ({ g: r.g, k: r.k, n: n(r.n), samtycke: n(r.samtycke), google_ads: n(r.google_ads) })),
      tid: (d.tid ?? []).map((t) => ({ b: t.b, skrap: n(t.skrap), underlag: n(t.underlag), samtycke: n(t.samtycke) })),
    }
  },

  async annonserPerKampanj(fran: string, till: string): Promise<AnnonsKampanjUtfall[]> {
    const d = await anropa<AnnonsKampanjUtfall[] | null>('fm_annonser_per_kampanj', { p_fran: fran, p_till: till })
    return (d ?? []).map((r) => ({
      ...r,
      kostnad: n(r.kostnad),
      forfragningar: n(r.forfragningar),
      skrap: n(r.skrap),
      bokade: n(r.bokade),
      vunna: n(r.vunna),
      fakturerat: n(r.fakturerat),
    }))
  },

  async annonserPerTjanst(fran: string, till: string): Promise<AnnonsTjanst[]> {
    const d = await anropa<AnnonsTjanst[] | null>('fm_annonser_per_tjanst', { p_fran: fran, p_till: till })
    return (d ?? []).map((r) => ({
      tjanst: r.tjanst,
      kostnad: n(r.kostnad),
      forfragningar: n(r.forfragningar),
      skrap: n(r.skrap),
      bokade: n(r.bokade),
      vunna: n(r.vunna),
      fakturerat: n(r.fakturerat),
      kampanjer: n(r.kampanjer),
    }))
  },

  datakallor: () => anropa<Datakallor>('fm_datakallor', {}),

  /** Räkningen av formulären på begone.se i perioden, summerad i databasen (admin och koordinator). */
  async formularMatning(fran: string, till: string): Promise<FormularMatning> {
    const d = await anropa<Partial<FormularMatning> | null>('fm_formular_matning', { p_fran: fran, p_till: till })
    return {
      forsta_dag: d?.forsta_dag ?? null,
      sista_dag: d?.sista_dag ?? null,
      sidor: (d?.sidor ?? []).map((r) => ({
        sida: r.sida,
        enhet: r.enhet ?? '',
        visningar: n(r.visningar),
        starter: n(r.starter),
        steg_1b: n(r.steg_1b),
        steg_2: n(r.steg_2),
        steg_3: n(r.steg_3),
        skickade: n(r.skickade),
        sparade: n(r.sparade),
        misslyckade: n(r.misslyckade),
        avbrott: n(r.avbrott),
        felmeddelanden: n(r.felmeddelanden),
        telefonklick: n(r.telefonklick),
      })),
      detalj: (d?.detalj ?? []).map((r) => ({ sida: r.sida, enhet: r.enhet ?? '', handelse: r.handelse, nyckel: r.nyckel ?? '', antal: n(r.antal) })),
    }
  },

  /** Förfrågningar från befintliga avtalskunder (status Befintlig kund) skapade under perioden. */
  async befintliga(fran: string, till: string): Promise<WebInquiry[]> {
    const { data, error } = await db
      .from('web_inquiries')
      .select('*')
      .eq('status', 'befintlig_kund')
      .gte('created_at', `${fran}T00:00:00${offsetFor(fran)}`)
      .lte('created_at', `${till}T23:59:59.999${offsetFor(till)}`)
      .order('created_at', { ascending: false })
      .limit(1000)
    if (error) throw new Error(error.message)
    return (data ?? []) as WebInquiry[]
  },
}
