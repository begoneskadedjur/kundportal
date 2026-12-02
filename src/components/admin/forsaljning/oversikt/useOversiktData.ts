// Hämtar allt fliken Översikt behöver, för perioden och för månadsserien. Varje del får fallera för sig:
// sektionen som saknar sitt underlag visar felet, resten av fliken visas ändå.

import { useEffect, useState } from 'react'
import {
  forsaljningOversiktService as svc,
  type AdsAtgarder,
  type DokumentAntal,
  type ForsaljningManad,
  type ForsaljningOversikt,
  type OffertAterkommande,
} from '../../../../services/forsaljningOversiktService'
import { marknadService, SaknarBehorighetError, type MarknadOversikt, type MarknadUtfall } from '../../../../services/marknadService'
import { webLeadStatistikService, type StatRad } from '../../../../services/webLeadStatistikService'
import { serieIntervall } from './oversiktData'

export interface Forfragningar {
  /** Perioden: alla förfrågningar (utan skräp, befintlig kund och arkiverade) och vunna. */
  n: number
  vunna: number
}

export interface OversiktData {
  serie: { fran: string; till: string }
  oversikt: ForsaljningOversikt | null
  offert: OffertAterkommande | null
  manader: ForsaljningManad[] | null
  offertSerie: OffertAterkommande | null
  forfragningar: Forfragningar | null
  /** Förfrågningar per månad (ÅÅÅÅ-MM), hela månader i serien. */
  forfragningarPerManad: Record<string, number> | null
  dokument: DokumentAntal | null
  dokumentSerie: DokumentAntal | null
  ads: MarknadOversikt | null
  utfall: MarknadUtfall | null
  atgarder: AdsAtgarder | null
  fel: Partial<Record<'oversikt' | 'manader' | 'offert' | 'forfragningar' | 'dokument' | 'ads' | 'atgarder', string>>
}

const felText = (e: unknown) =>
  e instanceof SaknarBehorighetError ? 'Kräver behörigheten Marknadsansvarig.' : e instanceof Error ? e.message : 'Okänt fel.'

function tidPerManad(rader: StatRad[]): Record<string, number> {
  const ut: Record<string, number> = {}
  for (const r of rader) if (r.g === 'tid_alla' && r.b) ut[r.b.slice(0, 7)] = (ut[r.b.slice(0, 7)] ?? 0) + r.n
  return ut
}

/**
 * Hämtar allt för perioden och månadsserien. Varje del får fallera för sig (fel per del i fel).
 * Används av fliken (useOversiktData) och av rapporten (PDF), så att båda visar samma tal.
 */
export async function hamtaOversiktData(fran: string, till: string): Promise<OversiktData> {
  const serie = serieIntervall(fran, till)
  const [o, off, man, offS, inq, inqS, dok, dokS, ads, utf, atg] = await Promise.allSettled([
    svc.oversikt(fran, till),
    svc.offertAterkommande(fran, till),
    svc.manader(serie.fran, serie.till),
    svc.offertAterkommande(serie.fran, serie.till),
    webLeadStatistikService.hamta(fran, till, 'manad'),
    webLeadStatistikService.hamta(serie.fran, serie.till, 'manad'),
    svc.dokumentAntal(fran, till),
    svc.dokumentAntal(serie.fran, serie.till),
    marknadService.oversikt(fran, till),
    marknadService.utfall(fran, till),
    svc.adsAtgarder(serie.fran, till),
  ] as const)
  const v = <T,>(r: PromiseSettledResult<T>): T | null => (r.status === 'fulfilled' ? r.value : null)
  const f = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? felText(r.reason) : undefined)
  const totalt = inq.status === 'fulfilled' ? inq.value.rader.find((r) => r.g === 'totalt') : undefined
  const fel: OversiktData['fel'] = {}
  const satt = (k: keyof OversiktData['fel'], ...r: Array<PromiseSettledResult<unknown>>) => {
    const t = r.map(f).find(Boolean)
    if (t) fel[k] = t
  }
  satt('oversikt', o)
  satt('manader', man)
  satt('offert', off, offS)
  satt('forfragningar', inq, inqS)
  satt('dokument', dok, dokS)
  satt('ads', ads, utf)
  satt('atgarder', atg)
  return {
    serie,
    oversikt: v(o),
    offert: v(off),
    manader: v(man),
    offertSerie: v(offS),
    forfragningar: totalt ? { n: totalt.n, vunna: totalt.vunna } : null,
    forfragningarPerManad: inqS.status === 'fulfilled' ? tidPerManad(inqS.value.rader) : null,
    dokument: v(dok),
    dokumentSerie: v(dokS),
    ads: v(ads),
    utfall: v(utf),
    atgarder: v(atg),
    fel,
  }
}

export function useOversiktData(fran: string, till: string, giltig: boolean, omladdning: number) {
  const [data, setData] = useState<OversiktData | null>(null)
  const [laddar, setLaddar] = useState(false)

  useEffect(() => {
    if (!giltig) return
    let aktiv = true
    setLaddar(true)
    hamtaOversiktData(fran, till)
      .then((d) => {
        if (aktiv) setData(d)
      })
      .finally(() => {
        if (aktiv) setLaddar(false)
      })
    return () => {
      aktiv = false
    }
  }, [fran, till, giltig, omladdning])

  return { data, laddar }
}
