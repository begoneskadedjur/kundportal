// src/services/webLeadStatistikService.ts
// Fliken Förfrågningar i Försäljning och marknad (förut Statistik i Leads (Webb)): läser RPC:n web_inquiry_statistik (migrationen
// 20261007_web_inquiry_statistik.sql). All aggregering sker i databasen så att fliken skalar till
// tiotusentals förfrågningar; klienten får några hundra grupprader och slår bara ihop dem per
// visningsnamn (tjänst, källa, kanal). Kräver samma behörighet som att läsa web_inquiries.

import { supabase } from '../lib/supabase'

export type StatGran = 'dag' | 'vecka' | 'manad'

export type StatGrupp =
  | 'totalt'
  | 'tjanst'
  | 'kundgrupp'
  | 'kalla'
  | 'kanal'
  | 'kampanj'
  | 'sokord'
  | 'sida'
  | 'ort'
  | 'vecka'
  | 'heat'
  | 'matris'
  | 'tid_alla'
  | 'tid_kundgrupp'
  | 'tid_kanal'

/** Måtten som räknas för varje grupp. */
export interface StatMatt {
  n: number
  akuta: number
  kontaktade: number
  samma_dag: number
  bokade: number
  vunna: number
  forl_efter: number
  forl_utan: number
  pagaende: number
  /** Summan av värdet på vunna ärenden (exkl. moms), 0 när inget belopp finns. */
  varde: number
  med_varde: number
  /** Median i minuter från förfrågan till första kontakt (klocktid), null utan underlag. */
  svarstid_median: number | null
  /**
   * Offerter och avtal (RPC web_inquiry_dokumentstatistik, 3.138.0), 0 tills de hämtats.
   * 1 = avtal räknade på första året, h = hela avtalstiden. Exkl. moms.
   */
  dok_sig1: number
  dok_sigh: number
  dok_van1: number
  dok_vanh: number
  dok_forf1: number
  dok_forfh: number
  /**
   * Med samtycke till marknadsföring och varav från Google Ads (RPC fm_forfragningar_tillagg, sidan
   * Försäljning och marknad), 0 tills de hämtats.
   */
  samtycke: number
  google_ads: number
}

export interface StatRad extends StatMatt {
  g: StatGrupp
  k: string
  /** Hinkens första dag ÅÅÅÅ-MM-DD för tid_*-grupperna, annars null. */
  b: string | null
}

export interface WebLeadStatistik {
  fran: string
  till: string
  gran: StatGran
  skrap: number
  befintliga: number
  /** Arkiverade som kom in i perioden; räknas inte någonstans (saknas före migrationen 20261203). */
  arkiverade?: number
  /** Dubbletter i perioden, utan skräp och befintlig kund. */
  dubbletter?: number
  rader: StatRad[]
}

export const TOM_MATT: StatMatt = {
  n: 0,
  akuta: 0,
  kontaktade: 0,
  samma_dag: 0,
  bokade: 0,
  vunna: 0,
  forl_efter: 0,
  forl_utan: 0,
  pagaende: 0,
  varde: 0,
  med_varde: 0,
  svarstid_median: null,
  dok_sig1: 0,
  dok_sigh: 0,
  dok_van1: 0,
  dok_vanh: 0,
  dok_forf1: 0,
  dok_forfh: 0,
  samtycke: 0,
  google_ads: 0,
}

const TOM_DOK = { dok_sig1: 0, dok_sigh: 0, dok_van1: 0, dok_vanh: 0, dok_forf1: 0, dok_forfh: 0 }

// ---------- Offerter och avtal ----------

/** signerad = signed, active, ended; vantar = pending; forfallen = overdue, declined. */
export type DokGrupp = 'signerad' | 'vantar' | 'forfallen'
export type DokKategori = 'offert_engang' | 'offert_avtalskund' | 'avtal'

export interface DokumentTyp {
  kategori: DokKategori
  grupp: DokGrupp
  n: number
  /** Offertens värde, avtalets första år. Exkl. moms. */
  ar1: number
  /** Som ar1, men avtal över hela avtalstiden. */
  hela: number
}

/** Tabellens nya kolumner per grupp, samma nycklar (g, k) som web_inquiry_statistik. */
export interface DokumentRad {
  g: StatGrupp
  k: string
  sig1: number
  sigh: number
  van1: number
  vanh: number
  forf1: number
  forfh: number
}

export interface DokumentAnsvarig {
  underlag: 'webb' | 'alla'
  /** Personalens namn, null = Övriga (utan ansvarig eller sammansatt namn). */
  person: string | null
  skickade: number
  signerade: number
  vantar: number
  forfallna: number
  sig_ar1: number
  sig_hela: number
  forf_ar1: number
  forf_hela: number
}

export interface DokumentStatistik {
  dokument: DokumentTyp[]
  /** Förfrågningar med minst ett dokument. */
  med_dokument: number
  /** Förfrågningar med minst ett signerat dokument. */
  med_signerat: number
  /** Vunna förfrågningar med avtalsfaktura eller faktura efter signerad offert. */
  vunna_via_dokument: number
  /** Värde vunna uppdelat, summan är Värde vunna. */
  fakturerat: { avtal: number; efter_offert: number; avtalskund: number; direkt: number }
  rader: DokumentRad[]
  ansvariga: DokumentAnsvarig[]
}

export const SUMMERBARA: Exclude<keyof StatMatt, 'svarstid_median'>[] = [
  'n',
  'akuta',
  'kontaktade',
  'samma_dag',
  'bokade',
  'vunna',
  'forl_efter',
  'forl_utan',
  'pagaende',
  'varde',
  'med_varde',
  'dok_sig1',
  'dok_sigh',
  'dok_van1',
  'dok_vanh',
  'dok_forf1',
  'dok_forfh',
  'samtycke',
  'google_ads',
]

export const webLeadStatistikService = {
  async hamta(fran: string, till: string, gran: StatGran): Promise<WebLeadStatistik> {
    // RPC:n finns inte i de genererade databastyperna
    const rpc = supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
    const { data, error } = await rpc.call(supabase, 'web_inquiry_statistik', { p_fran: fran, p_till: till, p_gran: gran })
    if (error) {
      if (error.code === '42501') throw new Error('Du saknar behörighet till webbförfrågningarna.')
      throw new Error(error.message)
    }
    const d = data as WebLeadStatistik
    // numeric kommer som tal från jsonb, men säkra upp mot strängar
    d.rader = (d.rader ?? []).map((r) => ({ ...r, ...TOM_DOK, samtycke: 0, google_ads: 0, varde: Number(r.varde) || 0 }))
    return d
  },

  /** Offerter och avtal för perioden (RPC web_inquiry_dokumentstatistik, migrationen 20261202_web_inquiry_dokumentstatistik.sql). */
  async hamtaDokument(fran: string, till: string): Promise<DokumentStatistik> {
    const rpc = supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
    const { data, error } = await rpc.call(supabase, 'web_inquiry_dokumentstatistik', { p_fran: fran, p_till: till })
    if (error) {
      if (error.code === '42501') throw new Error('Du saknar behörighet till webbförfrågningarna.')
      if (error.code === 'PGRST202' || error.code === '42883') throw new Error('Offerter och avtal kan inte visas än: databasfunktionen saknas.')
      throw new Error(error.message)
    }
    const d = (data ?? {}) as Partial<DokumentStatistik>
    const n = (v: unknown) => Number(v) || 0
    return {
      dokument: (d.dokument ?? []).map((r) => ({ ...r, n: n(r.n), ar1: n(r.ar1), hela: n(r.hela) })),
      med_dokument: n(d.med_dokument),
      med_signerat: n(d.med_signerat),
      vunna_via_dokument: n(d.vunna_via_dokument),
      fakturerat: {
        avtal: n(d.fakturerat?.avtal),
        efter_offert: n(d.fakturerat?.efter_offert),
        avtalskund: n(d.fakturerat?.avtalskund),
        direkt: n(d.fakturerat?.direkt),
      },
      rader: (d.rader ?? []).map((r) => ({
        g: r.g,
        k: r.k,
        sig1: n(r.sig1),
        sigh: n(r.sigh),
        van1: n(r.van1),
        vanh: n(r.vanh),
        forf1: n(r.forf1),
        forfh: n(r.forfh),
      })),
      ansvariga: (d.ansvariga ?? []).map((a) => ({
        underlag: a.underlag,
        person: a.person ?? null,
        skickade: n(a.skickade),
        signerade: n(a.signerade),
        vantar: n(a.vantar),
        forfallna: n(a.forfallna),
        sig_ar1: n(a.sig_ar1),
        sig_hela: n(a.sig_hela),
        forf_ar1: n(a.forf_ar1),
        forf_hela: n(a.forf_hela),
      })),
    }
  },
}
