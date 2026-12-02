// Underlaget till rapporten för perioden (PDF). Hämtar samma data som flikarna med samma tjänster, så
// att rapporten visar samma tal som sidan. Varje del får fallera för sig: avsnittet som saknar sitt
// underlag säger det, resten av rapporten byggs ändå.

import { hamtaOversiktData, type OversiktData } from '../oversikt/useOversiktData'
import { webLeadStatistikService, type WebLeadStatistik } from '../../../../services/webLeadStatistikService'
import { dokumentStatistikService, type DokumentStatistikAlla } from '../../../../services/dokumentStatistikService'
import { forsaljningMarknadService, type AnnonsTjanst } from '../../../../services/forsaljningMarknadService'
import { adsAtgarderService, type AdsAtgarder } from '../../../../services/adsAtgarderService'

export interface RapportData {
  oversikt: OversiktData
  /** Förfrågningarna per månad (web_inquiry_statistik med gran manad). */
  forfragningar: WebLeadStatistik | null
  dokument: DokumentStatistikAlla | null
  perTjanst: AnnonsTjanst[] | null
  atgarder: AdsAtgarder | null
  fel: Partial<Record<'forfragningar' | 'dokument' | 'perTjanst' | 'atgarder', string>>
}

const felText = (e: unknown) => (e instanceof Error ? e.message : 'Okänt fel.')

export async function hamtaRapportData(fran: string, till: string): Promise<RapportData> {
  const [oversikt, inq, dok, tj, atg] = await Promise.allSettled([
    hamtaOversiktData(fran, till),
    webLeadStatistikService.hamta(fran, till, 'manad'),
    dokumentStatistikService.hamta(fran, till),
    forsaljningMarknadService.annonserPerTjanst(fran, till),
    adsAtgarderService.hamta(fran, till),
  ] as const)
  if (oversikt.status === 'rejected') throw oversikt.reason
  const fel: RapportData['fel'] = {}
  if (inq.status === 'rejected') fel.forfragningar = felText(inq.reason)
  if (dok.status === 'rejected') fel.dokument = felText(dok.reason)
  if (tj.status === 'rejected') fel.perTjanst = felText(tj.reason)
  if (atg.status === 'rejected') fel.atgarder = felText(atg.reason)
  return {
    oversikt: oversikt.value,
    forfragningar: inq.status === 'fulfilled' ? inq.value : null,
    dokument: dok.status === 'fulfilled' ? dok.value : null,
    perTjanst: tj.status === 'fulfilled' ? tj.value : null,
    atgarder: atg.status === 'fulfilled' ? atg.value : null,
    fel,
  }
}
