// Tidsaxeln i fliken Översikt: månader (forsaljning_manader) eller veckor (serie_vecka i
// forsaljning_oversikt) som hinkar med samma fält, så att diagrammen och tabellen kan dela dem.

import type {
  AdsAndring,
  ForsaljningManad,
  ForsaljningOversikt,
  GruppBelopp,
  OffertAterkommande,
} from '../../../../services/forsaljningOversiktService'
import { GRUPP_IDN } from '../../../../services/forsaljningOversiktService'
import { andringarPerHink, manadEtikett, overlappar } from './oversiktData'

/** Formulären och spårningen till webbförfrågan startade veckan som börjar 2026-10-05. */
export const SPARAT_FRAN = '2026-10-05'

export interface Hink {
  nyckel: string
  /** Axelns etikett: "okt" eller "V41". */
  etikett: string
  /** Rad under etiketten: "i perioden", "pågår", veckans första dag. */
  under: string
  fran: string
  till: string
  iPerioden: boolean
  /** Ofärdig månad (pågår) eller vecka som klipps av perioden: ritas svagare. */
  ofardig: boolean
  /** Månaden pågår: ingen kvot. */
  pagar: boolean
  /** Klassningen håller bara för engång och avtal (nivå C): kvoten är osäker. */
  osaker: boolean
  grupper: GruppBelopp
  offertAter: Partial<GruppBelopp>
  /** Null = ingen Google Ads-data för hinken. */
  annonskostnad: number | null
  /** Google Ads-data finns bara för en del av hinken. */
  annonsDelvis: boolean
  /** Null = spårningen fanns inte än. */
  sparat: number | null
  belopp: number
  kanal: { portal: number; fortnox: number; portalEngang: number | null; fortnoxEngang: number | null }
  /** Nummer på ändringar i Google Ads med datum i hinken, "1 till 7". */
  andringar: string | null
  /** Bara månader: hur långt klassningen håller och förklaringen i klartext. */
  niva?: 'A' | 'B' | 'C' | null
  nivaText?: string | null
}

const tomGrupp = (): GruppBelopp => Object.fromEntries(GRUPP_IDN.map((id) => [id, 0])) as GruppBelopp

function annons(fran: string, till: string, kostnad: number, adsFran: string | null) {
  if (adsFran && till < adsFran) return { annonskostnad: null, annonsDelvis: false }
  return { annonskostnad: kostnad, annonsDelvis: !!adsFran && fran < adsFran }
}

export function manadsHinkar(
  manader: ForsaljningManad[],
  offert: OffertAterkommande | null,
  andringar: AdsAndring[],
  period: { fran: string; till: string },
  adsFran: string | null,
): Hink[] {
  const medAr = new Set(manader.map((m) => m.manad.slice(0, 4))).size > 1
  const offertPer = new Map((offert?.manader ?? []).map((m) => [m.manad, m.grupper]))
  const ut = manader
    .filter((m) => m.status !== 'ingen_historik' && m.status !== 'kommande')
    .map((m): Hink => {
      const i = overlappar(m.fran, m.till, period.fran, period.till)
      const pagar = m.status === 'pagar'
      const grupper = tomGrupp()
      for (const id of GRUPP_IDN) grupper[id] = m.grupper[id].belopp
      return {
        nyckel: m.manad,
        etikett: manadEtikett(m.manad, medAr),
        under: pagar ? 'pågår' : i ? 'i perioden' : '',
        fran: m.fran,
        till: m.till,
        iPerioden: i,
        ofardig: pagar,
        pagar,
        osaker: m.niva === 'C',
        grupper,
        offertAter: offertPer.get(m.manad) ?? {},
        ...annons(m.fran, m.till, m.annonskostnad, adsFran),
        sparat: m.till < SPARAT_FRAN ? null : m.sparat.webb.belopp,
        belopp: m.belopp,
        kanal: {
          portal: m.kanal.portal.belopp,
          fortnox: m.kanal.fortnox.belopp,
          portalEngang: m.kanal.portal.engang_belopp,
          fortnoxEngang: m.kanal.fortnox.engang_belopp,
        },
        andringar: null,
        niva: m.niva,
        nivaText: m.niva_text,
      }
    })
  const per = andringarPerHink(andringar, ut.map((h) => ({ nyckel: h.nyckel, fran: h.fran, till: h.till })))
  return ut.map((h) => ({ ...h, andringar: per[h.nyckel] ?? null }))
}

export function veckoHinkar(
  o: ForsaljningOversikt,
  offert: OffertAterkommande | null,
  andringar: AdsAndring[],
  adsFran: string | null,
): Hink[] {
  const offertPer = new Map((offert?.veckor ?? []).map((m) => [m.vecka, m.grupper]))
  const ut = o.serie_vecka.map((w): Hink => ({
    nyckel: w.vecka,
    etikett: `V${w.vecka.slice(-2)}`,
    under: w.hel_vecka ? w.fran.slice(5) : `${w.fran.slice(5)} till ${w.till.slice(5)}`,
    fran: w.fran,
    till: w.till,
    iPerioden: true,
    ofardig: !w.hel_vecka,
    pagar: false,
    osaker: false,
    grupper: { ...w.grupper },
    offertAter: offertPer.get(w.vecka) ?? {},
    ...annons(w.fran, w.till, w.annonskostnad, adsFran),
    sparat: w.till < SPARAT_FRAN ? null : w.sparat_webb,
    belopp: w.belopp,
    kanal: { portal: w.kanal.portal, fortnox: w.kanal.fortnox, portalEngang: null, fortnoxEngang: null },
    andringar: null,
  }))
  const per = andringarPerHink(andringar, ut.map((h) => ({ nyckel: h.nyckel, fran: h.fran, till: h.till })))
  return ut.map((h) => ({ ...h, andringar: per[h.nyckel] ?? null }))
}
