// src/services/dokumentStatistikService.ts
// Fliken Offerter och avtal i Försäljning och marknad: läser RPC:n dokument_statistik(p_fran, p_till),
// beskriven fält för fält i docs/forsaljning-marknad/datakontrakt-dokument-atgarder.md.
// Alla skickade offerter och avtalsförslag, inte bara de som hör till webbförfrågningar.
// Utan behörigheten Marknadsansvarig är varje fält med varde eller belopp i namnet null
// (kronor_synliga = false); antal, procent och dagar syns alltid.

import { supabase } from '../lib/supabase'
import { SaknarBehorighetError } from './marknadService'

/** Ett belopp som är null när kronorna är dolda. */
export type Kr = number | null

export interface AntalVarde {
  antal: number
  varde: Kr
}

export interface DokSumma {
  skickade: AntalVarde
  signerade: AntalVarde
  forfallna: AntalVarde
  avbojda: AntalVarde
  vantar: AntalVarde
  vinstandel_av_avgjorda_pct: number | null
  vinstandel_av_skickade_pct: number | null
  median_dagar_till_signering: number | null
  vantande_alder_dagar: { median: number; aldsta: number; over_7: number; over_14: number } | null
  utan_belopp: number
  /** Bara för avtal. */
  hela_avtalstiden: { skickat_varde: Kr; signerat_varde: Kr; forfallet_varde: Kr; vantande_varde: Kr } | null
}

export type SummaNyckel = 'offert' | 'offert_privat' | 'offert_foretag' | 'offert_okand' | 'offert_rot_rut' | 'avtal'

export interface ManadSlag {
  skickade: number
  skickat_varde: Kr
  signerade: number
  signerat_varde: Kr
  forfallna: number
  forfallet_varde: Kr
  avbojda: number
  vantar: number
  vinstandel_av_skickade_pct: number | null
  vinstandel_av_avgjorda_pct: number | null
  /** Bara för avtal. */
  signerat_hela_varde?: Kr
}

export interface ManadRad {
  /** ÅÅÅÅ-MM */
  manad: string
  offert: ManadSlag
  offert_privat: ManadSlag
  offert_foretag: ManadSlag
  avtal: ManadSlag
}

export interface AnsvarigDel {
  skickade: number
  signerade: number
  forfallna: number
  avbojda: number
  vantar: number
  vinstandel_av_avgjorda_pct: number | null
  vinstandel_av_skickade_pct: number | null
  signerat_varde: Kr
  forfallet_varde: Kr
  vantande_varde: Kr
  skapade_av_annan: number
  /** Bara för avtal. */
  signerat_hela_varde?: Kr
}

export interface AnsvarigStat {
  technician_id: string | null
  namn: string
  totalt: AnsvarigDel
  offerter: AnsvarigDel | null
  avtal: AnsvarigDel | null
}

export interface Skillnad {
  id: string
  typ: 'offert' | 'avtal'
  status: string
  skapad: string
  finns_i: 'statistiken' | 'vyn'
  skal: string
}

export interface StatusAntal {
  vantar: number
  forfallna: number
  avbojda: number
  signerade: number
}

export interface Avstamning {
  technician_id: string | null
  namn: string
  ser_alla_dokument: boolean
  antal_statistik: number
  antal_vyn: number
  status_statistik: StatusAntal
  status_vyn: StatusAntal
  skillnader: Skillnad[]
}

export type UrsprungNyckel = 'webbforfragan' | 'webbforfragan_via_arende' | 'b2b_lead' | 'arende' | 'manuell'

export interface Ursprung {
  antal: number
  offerter: number
  avtal: number
  signerade: number
  vinstandel_av_skickade_pct: number | null
  skickat_varde: Kr
  signerat_varde: Kr
}

export interface EfterSignering {
  offerter: {
    signerade: number
    signerat_varde: Kr
    bokade: number
    fakturerade: number
    fakturerat_belopp: Kr
    offertvarde_for_fakturerade: Kr
    fakturerat_mot_offert: { antal: number; offert_varde: Kr; fakturerat_belopp: Kr }
    fakturerat_pa_ursprungsarendet: { antal: number; belopp: Kr }
    signerat_ej_bokat: AntalVarde
    bokat_ej_fakturerat: AntalVarde
  }
  avtal: { signerade: number; forsta_aret_varde: Kr; med_kund_kopplad: number; fakturerade: number; fakturerat_belopp: Kr }
}

export type ListNyckel =
  | 'vantar_svar_over_7_dagar'
  | 'frist_inom_3_dagar'
  | 'forfallna_senaste_30_dagarna'
  | 'signerat_ej_bokat'
  | 'bokat_ej_fakturerat'
  | 'avtal_signerat_ej_fakturerat'
  | 'utkast_aldre_an_3_dagar'
  | 'aldrig_oppnad'

/** slag som i summor, utan offert och offert_rot_rut. */
export type DokSlag = 'avtal' | 'offert_privat' | 'offert_foretag' | 'offert_okand'

export interface ListDokument {
  id: string
  oneflow_contract_id: string | null
  slag: DokSlag
  status: string
  kund: string | null
  ansvarig: string
  technician_id: string | null
  varde: Kr
  skapad: string
  frist: string | null
  dagar: number
  bokat_arende_id: string | null
  fakturerat_varde: Kr
}

export interface Atgardslista {
  antal: number
  varde: Kr
  dokument: ListDokument[]
}

export interface Osakerheter {
  utan_belopp: number
  saknar_skapare: number
  okand_mallkategori: number
  rot_rut_varde_fran_faktura: number
  rot_rut_utan_enhetligt_varde: number
  ansvarig_saknas_eller_ej_i_personallistan: number
  signerade_som_inte_syns_i_dokumentsignering: number
}

export interface DokumentStatistikAlla {
  fran: string
  till: string
  serie_fran: string
  kronor_synliga: boolean
  summor: Record<SummaNyckel, DokSumma>
  serie_per_manad: ManadRad[]
  per_ansvarig: AnsvarigStat[]
  avstamning_dokumentsignering: Avstamning[]
  ursprung: Record<UrsprungNyckel, Ursprung>
  efter_signering: EfterSignering | null
  atgardslistor: Record<ListNyckel, Atgardslista>
  osakerheter: Osakerheter
}

const TOM_AV: AntalVarde = { antal: 0, varde: 0 }

export const TOM_SUMMA: DokSumma = {
  skickade: TOM_AV,
  signerade: TOM_AV,
  forfallna: TOM_AV,
  avbojda: TOM_AV,
  vantar: TOM_AV,
  vinstandel_av_avgjorda_pct: null,
  vinstandel_av_skickade_pct: null,
  median_dagar_till_signering: null,
  vantande_alder_dagar: null,
  utan_belopp: 0,
  hela_avtalstiden: null,
}

const TOM_LISTA: Atgardslista = { antal: 0, varde: 0, dokument: [] }

export const SUMMA_NYCKLAR: SummaNyckel[] = ['offert', 'offert_privat', 'offert_foretag', 'offert_okand', 'offert_rot_rut', 'avtal']

export const LIST_NYCKLAR: ListNyckel[] = [
  'vantar_svar_over_7_dagar',
  'frist_inom_3_dagar',
  'forfallna_senaste_30_dagarna',
  'signerat_ej_bokat',
  'bokat_ej_fakturerat',
  'avtal_signerat_ej_fakturerat',
  'utkast_aldre_an_3_dagar',
  'aldrig_oppnad',
]

/** Fyller i det som saknas så att visningen aldrig behöver gissa. Talen kommer som tal ur jsonb. */
export function tolkaDokumentStatistik(data: unknown): DokumentStatistikAlla {
  const d = (data ?? {}) as Partial<DokumentStatistikAlla>
  const summor = {} as Record<SummaNyckel, DokSumma>
  for (const k of SUMMA_NYCKLAR) summor[k] = { ...TOM_SUMMA, ...(d.summor?.[k] ?? {}) }
  const listor = {} as Record<ListNyckel, Atgardslista>
  for (const k of LIST_NYCKLAR) {
    const l = d.atgardslistor?.[k]
    listor[k] = l ? { antal: Number(l.antal) || 0, varde: l.varde ?? null, dokument: l.dokument ?? [] } : { ...TOM_LISTA }
  }
  return {
    fran: d.fran ?? '',
    till: d.till ?? '',
    serie_fran: d.serie_fran ?? '',
    kronor_synliga: d.kronor_synliga === true,
    summor,
    serie_per_manad: d.serie_per_manad ?? [],
    per_ansvarig: d.per_ansvarig ?? [],
    avstamning_dokumentsignering: (d.avstamning_dokumentsignering ?? []).map((a) => ({ ...a, skillnader: a.skillnader ?? [] })),
    ursprung: (d.ursprung ?? {}) as Record<UrsprungNyckel, Ursprung>,
    efter_signering: d.efter_signering ?? null,
    atgardslistor: listor,
    osakerheter: (d.osakerheter ?? {}) as Osakerheter,
  }
}

export const dokumentStatistikService = {
  async hamta(fran: string, till: string): Promise<DokumentStatistikAlla> {
    // RPC:n finns inte i de genererade databastyperna
    const rpc = supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>
    const { data, error } = await rpc.call(supabase, 'dokument_statistik', { p_fran: fran, p_till: till })
    if (error) {
      if (error.code === '42501') throw new SaknarBehorighetError('Du saknar behörighet till offerter och avtal.')
      if (error.code === 'PGRST202' || error.code === '42883') throw new Error('Offerter och avtal kan inte visas än: databasfunktionen saknas.')
      throw new Error(error.message)
    }
    return tolkaDokumentStatistik(data)
  },
}
