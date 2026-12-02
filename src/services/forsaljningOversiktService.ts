// src/services/forsaljningOversiktService.ts
// Fliken Översikt i Försäljning och marknad: läser forsaljning_oversikt och forsaljning_manader
// (docs/forsaljning-marknad/datakontrakt.md), fm_offertintakter_aterkommande (migrationen
// 20261203_fm_offertintakter_aterkommande.sql), dokument_statistik och ads_atgarder
// (docs/forsaljning-marknad/datakontrakt-dokument-atgarder.md). Typerna tar bara med de fält fliken
// använder. Allt med kronor kräver behörigheten Marknadsansvarig (fel 42501 annars).

import { supabase } from '../lib/supabase'
import { SaknarBehorighetError } from './marknadService'

async function anropa<T>(namn: string, params: Record<string, unknown>): Promise<T> {
  // Funktionerna finns inte i de genererade databastyperna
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

// ---------- Intäktsgrupper ----------

export const GRUPP_IDN = [
  'engang_ny',
  'engang_aterkommande',
  'engang_ramkund',
  'merforsaljning',
  'avtal_nytt',
  'avtal_lopande',
  'ovrigt',
] as const

export type GruppId = (typeof GRUPP_IDN)[number]

export type GruppBelopp = Record<GruppId, number>

export interface BeloppAntal {
  belopp: number
  antal_fakturor: number
}

export interface GruppSumma {
  belopp: number
  antal_fakturor: number
  antal_krediter: number
  antal_kunder: number
  portal: BeloppAntal
  fortnox: BeloppAntal
  sparat_webb: { belopp: number; antal: number }
  sparat_google_ads: { belopp: number; antal: number }
  fran_offert: BeloppAntal
}

export interface KanalSumma {
  belopp: number
  antal_fakturor: number
  antal_kunder: number
  engang_belopp: number
}

/** Fälten som är gemensamma för perioden (forsaljning_oversikt) och en månad (forsaljning_manader). */
export interface ForsaljningSummor {
  fran: string
  till: string
  belopp: number
  antal_fakturor: number
  antal_krediter: number
  unika_kunder: number
  grupper: Record<GruppId, GruppSumma>
  kanal: { portal: KanalSumma; fortnox: KanalSumma }
  sparat: { webb: { belopp: number; antal: number }; google_ads: { belopp: number; antal: number } }
  offerter: { belopp: number; ny_kund: { belopp: number }; aterkommande: { belopp: number } }
  annonskostnad: number
}

export interface SerieVecka {
  vecka: string
  fran: string
  till: string
  hel_vecka: boolean
  belopp: number
  grupper: GruppBelopp
  kanal: { portal: number; fortnox: number }
  sparat_webb: number
  annonskostnad: number
}

export interface Datakallor {
  spegel: { senaste_korning: string | null; senaste_lage: string | null; senaste_fel: string | null; senaste_fakturadatum: string | null }
  google_ads: { senaste_hamtning: string | null; forsta_dag: string | null; sista_dag: string | null }
  fortnox_historik_fran: string
}

export interface ForsaljningOversikt extends ForsaljningSummor {
  serie_vecka: SerieVecka[]
  datakallor: Datakallor
}

export type ManadStatus = 'klar' | 'pagar' | 'kommande' | 'ingen_historik'

export interface ForsaljningManad extends ForsaljningSummor {
  manad: string
  status: ManadStatus
  dagar_med_data: number
  niva: 'A' | 'B' | 'C' | null
  niva_text: string | null
}

/** Offertintäkter från återkommande kunder per intäktsgrupp (bara grupper med belopp). */
export interface OffertAterkommande {
  perioden: Partial<GruppBelopp>
  manader: Array<{ manad: string; grupper: Partial<GruppBelopp> }>
  veckor: Array<{ vecka: string; grupper: Partial<GruppBelopp> }>
}

// ---------- Offerter och avtal, åtgärder ----------

export interface DokumentAntal {
  /** Skickade offerter och avtalsförslag i perioden. */
  offerter: number
  avtal: number
  /** Per månad (ÅÅÅÅ-MM), dokumenten räknas i den månad de skickades. */
  perManad: Array<{ manad: string; offerter: number; avtal: number }>
}

export interface AdsForslag {
  id: string
  nummer: number
  rubrik: string
  kampanj: string | null
}

export interface AdsUppfoljning {
  utlatande: string
  klar_dag?: string | null
}

export interface AdsAndring {
  id: string
  nummer: number
  datum: string
  beskrivning: string
  dag14: AdsUppfoljning | null
  dag28: AdsUppfoljning | null
  utfall: string | null
}

export interface AdsAtgarder {
  vantar: number
  vantande: AdsForslag[]
  genomforda: AdsAndring[]
}

// ---------- Tolkning ----------

function gruppBelopp(g: unknown): GruppBelopp {
  const o = (g ?? {}) as Record<string, unknown>
  return Object.fromEntries(GRUPP_IDN.map((id) => [id, n(o[id])])) as GruppBelopp
}

function delGrupp(g: unknown): Partial<GruppBelopp> {
  const o = (g ?? {}) as Record<string, unknown>
  const ut: Partial<GruppBelopp> = {}
  for (const id of GRUPP_IDN) if (o[id] != null) ut[id] = n(o[id])
  return ut
}

type Ra = Record<string, unknown>
const obj = (v: unknown): Ra => (v && typeof v === 'object' ? (v as Ra) : {})
const ba = (v: unknown): BeloppAntal => ({ belopp: n(obj(v).belopp), antal_fakturor: n(obj(v).antal_fakturor) })
const bn = (v: unknown) => ({ belopp: n(obj(v).belopp), antal: n(obj(v).antal) })
const kanal = (v: unknown): KanalSumma => ({
  belopp: n(obj(v).belopp),
  antal_fakturor: n(obj(v).antal_fakturor),
  antal_kunder: n(obj(v).antal_kunder),
  engang_belopp: n(obj(v).engang_belopp),
})

function summor(d: Ra): ForsaljningSummor {
  const g = obj(d.grupper)
  const grupper = Object.fromEntries(
    GRUPP_IDN.map((id) => {
      const x = obj(g[id])
      return [
        id,
        {
          belopp: n(x.belopp),
          antal_fakturor: n(x.antal_fakturor),
          antal_krediter: n(x.antal_krediter),
          antal_kunder: n(x.antal_kunder),
          portal: ba(x.portal),
          fortnox: ba(x.fortnox),
          sparat_webb: bn(x.sparat_webb),
          sparat_google_ads: bn(x.sparat_google_ads),
          fran_offert: ba(x.fran_offert),
        } satisfies GruppSumma,
      ]
    }),
  ) as Record<GruppId, GruppSumma>
  const off = obj(d.offerter)
  return {
    fran: String(d.fran ?? ''),
    till: String(d.till ?? ''),
    belopp: n(d.belopp),
    antal_fakturor: n(d.antal_fakturor),
    antal_krediter: n(d.antal_krediter),
    unika_kunder: n(d.unika_kunder),
    grupper,
    kanal: { portal: kanal(obj(d.kanal).portal), fortnox: kanal(obj(d.kanal).fortnox) },
    sparat: { webb: bn(obj(d.sparat).webb), google_ads: bn(obj(d.sparat).google_ads) },
    offerter: { belopp: n(off.belopp), ny_kund: { belopp: n(obj(off.ny_kund).belopp) }, aterkommande: { belopp: n(obj(off.aterkommande).belopp) } },
    annonskostnad: n(d.annonskostnad),
  }
}

export const forsaljningOversiktService = {
  async oversikt(fran: string, till: string): Promise<ForsaljningOversikt> {
    const d = obj(await anropa<unknown>('forsaljning_oversikt', { p_fran: fran, p_till: till }))
    const dk = obj(d.datakallor)
    const sp = obj(dk.spegel)
    const ga = obj(dk.google_ads)
    const s = (v: unknown) => (v == null ? null : String(v))
    return {
      ...summor(d),
      serie_vecka: ((d.serie_vecka as unknown[]) ?? []).map((v) => {
        const x = obj(v)
        return {
          vecka: String(x.vecka),
          fran: String(x.fran),
          till: String(x.till),
          hel_vecka: x.hel_vecka !== false,
          belopp: n(x.belopp),
          grupper: gruppBelopp(x.grupper),
          kanal: { portal: n(obj(x.kanal).portal), fortnox: n(obj(x.kanal).fortnox) },
          sparat_webb: n(x.sparat_webb),
          annonskostnad: n(x.annonskostnad),
        }
      }),
      datakallor: {
        spegel: { senaste_korning: s(sp.senaste_korning), senaste_lage: s(sp.senaste_lage), senaste_fel: s(sp.senaste_fel), senaste_fakturadatum: s(sp.senaste_fakturadatum) },
        google_ads: { senaste_hamtning: s(ga.senaste_hamtning), forsta_dag: s(ga.forsta_dag), sista_dag: s(ga.sista_dag) },
        fortnox_historik_fran: String(dk.fortnox_historik_fran ?? '2026-02-02'),
      },
    }
  },

  async manader(fran: string, till: string): Promise<ForsaljningManad[]> {
    const d = await anropa<unknown[] | null>('forsaljning_manader', { p_fran: fran, p_till: till })
    return (d ?? []).map((v) => {
      const x = obj(v)
      const niva = x.niva === 'A' || x.niva === 'B' || x.niva === 'C' ? x.niva : null
      return {
        ...summor(x),
        manad: String(x.manad),
        status: (x.status as ManadStatus) ?? 'klar',
        dagar_med_data: n(x.dagar_med_data),
        niva,
        niva_text: x.niva_text == null ? null : String(x.niva_text),
      }
    })
  },

  async offertAterkommande(fran: string, till: string): Promise<OffertAterkommande> {
    const d = obj(await anropa<unknown>('fm_offertintakter_aterkommande', { p_fran: fran, p_till: till }))
    return {
      perioden: delGrupp(d.perioden),
      manader: ((d.manader as unknown[]) ?? []).map((m) => ({ manad: String(obj(m).manad), grupper: delGrupp(obj(m).grupper) })),
      veckor: ((d.veckor as unknown[]) ?? []).map((m) => ({ vecka: String(obj(m).vecka), grupper: delGrupp(obj(m).grupper) })),
    }
  },

  /** Antal skickade offerter och avtalsförslag (dokument_statistik), i perioden och per månad. */
  async dokumentAntal(fran: string, till: string): Promise<DokumentAntal> {
    const d = obj(await anropa<unknown>('dokument_statistik', { p_fran: fran, p_till: till }))
    const sum = obj(d.summor)
    const skickade = (slag: unknown) => n(obj(obj(slag).skickade).antal)
    return {
      offerter: skickade(sum.offert),
      avtal: skickade(sum.avtal),
      perManad: ((d.serie_per_manad as unknown[]) ?? []).map((m) => {
        const x = obj(m)
        return { manad: String(x.manad), offerter: n(obj(x.offert).skickade), avtal: n(obj(x.avtal).skickade) }
      }),
    }
  },

  /** Förslag som väntar och genomförda ändringar i Google Ads (ads_atgarder). */
  async adsAtgarder(fran: string, till: string): Promise<AdsAtgarder> {
    const d = obj(await anropa<unknown>('ads_atgarder', { p_fran: fran, p_till: till }))
    const uppf = (v: unknown): AdsUppfoljning | null => {
      const x = obj(v)
      return x.utlatande ? { utlatande: String(x.utlatande), klar_dag: x.klar_dag == null ? null : String(x.klar_dag) } : null
    }
    return {
      vantar: n(obj(d.antal).vantar),
      vantande: ((d.vantande as unknown[]) ?? []).map((v) => {
        const x = obj(v)
        return { id: String(x.id), nummer: n(x.nummer), rubrik: String(x.rubrik ?? ''), kampanj: x.kampanj == null ? null : String(x.kampanj) }
      }),
      genomforda: ((d.genomforda as unknown[]) ?? []).map((v) => {
        const x = obj(v)
        return {
          id: String(x.id),
          nummer: n(x.nummer),
          datum: String(x.datum ?? ''),
          beskrivning: String(x.beskrivning ?? ''),
          dag14: uppf(x.dag14),
          dag28: uppf(x.dag28),
          utfall: x.utfall == null ? null : String(x.utfall),
        }
      }),
    }
  },
}
