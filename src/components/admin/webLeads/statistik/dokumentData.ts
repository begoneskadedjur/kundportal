// Offerter och avtal till webbförfrågningar (3.138.0): urvalet Räkna med i värdet, summan enligt
// urvalet, kolumnerna i tabellen Från förfrågan till affär och sammanslagningen med
// web_inquiry_statistik, plus summorna per kategori och ansvarig som fliken Offerter och avtal visar i
// läget Bara från webbförfrågningar. Rena funktioner utan React. Talen kommer från RPC:n
// web_inquiry_dokumentstatistik.

import type { DokGrupp, DokKategori, DokumentAnsvarig, DokumentRad, DokumentTyp, StatMatt, StatRad } from '../../../../services/webLeadStatistikService'

// ---------- Urvalet ----------

export type AvtalsLage = 'ar1' | 'hela'

export interface DokUrval {
  /** Huvudbrytaren Visa offerter och avtal. Av = sidan som före 3.138.0. */
  visa: boolean
  signerat: boolean
  vantar: boolean
  forfallet: boolean
  avtal: AvtalsLage
}

export const STANDARD_URVAL: DokUrval = { visa: true, signerat: true, vantar: true, forfallet: false, avtal: 'ar1' }

const NYCKEL = 'begone_leads_webb_dokurval'

export function urvalNyckel(anvandare: string | null | undefined): string {
  return `${NYCKEL}:${anvandare || 'okand'}`
}

/** Tolkar ett sparat urval. Okända eller trasiga värden ger förvalet för det fältet. */
export function tolkaUrval(text: string | null | undefined): DokUrval {
  if (!text) return { ...STANDARD_URVAL }
  try {
    const v = JSON.parse(text) as Partial<Record<keyof DokUrval, unknown>>
    const bool = (x: unknown, std: boolean) => (typeof x === 'boolean' ? x : std)
    return {
      visa: bool(v.visa, STANDARD_URVAL.visa),
      signerat: bool(v.signerat, STANDARD_URVAL.signerat),
      vantar: bool(v.vantar, STANDARD_URVAL.vantar),
      forfallet: bool(v.forfallet, STANDARD_URVAL.forfallet),
      avtal: v.avtal === 'hela' || v.avtal === 'ar1' ? v.avtal : STANDARD_URVAL.avtal,
    }
  } catch {
    return { ...STANDARD_URVAL }
  }
}

/** Läser urvalet ur localStorage. Sidan fungerar utan (privat fönster, blockerad lagring). */
export function lasUrval(anvandare: string | null | undefined): DokUrval {
  try {
    return tolkaUrval(window.localStorage.getItem(urvalNyckel(anvandare)))
  } catch {
    return { ...STANDARD_URVAL }
  }
}

export function sparaUrval(anvandare: string | null | undefined, urval: DokUrval): void {
  try {
    window.localStorage.setItem(urvalNyckel(anvandare), JSON.stringify(urval))
  } catch {
    // Lagringen är inte nödvändig
  }
}

// ---------- Kolumner och belopp ----------

export type DokKolumn = 'dok_sig' | 'dok_van' | 'dok_forf' | 'dok_summa'

export const DOK_RUBRIK: Record<DokKolumn, string> = {
  dok_sig: 'Signerat, inte fakturerat',
  dok_van: 'Väntar svar',
  dok_forf: 'Förfallet',
  dok_summa: 'Summa urval',
}

/** Tabellens nya kolumner i ordning, enligt kryssrutorna. Summa urval när minst en är ikryssad. */
export function synligaKolumner(u: DokUrval | null | undefined): DokKolumn[] {
  if (!u?.visa) return []
  const ut: DokKolumn[] = []
  if (u.signerat) ut.push('dok_sig')
  if (u.vantar) ut.push('dok_van')
  if (u.forfallet) ut.push('dok_forf')
  if (ut.length) ut.push('dok_summa')
  return ut
}

type DokMatt = Pick<StatMatt, 'varde' | 'dok_sig1' | 'dok_sigh' | 'dok_van1' | 'dok_vanh' | 'dok_forf1' | 'dok_forfh'>

/** Delarna enligt avtalsläget (första året eller hela avtalstiden). */
export function delar(r: DokMatt, lage: AvtalsLage): { sig: number; van: number; forf: number } {
  return lage === 'hela'
    ? { sig: r.dok_sigh, van: r.dok_vanh, forf: r.dok_forfh }
    : { sig: r.dok_sig1, van: r.dok_van1, forf: r.dok_forf1 }
}

/** Fakturerat plus de ikryssade delarna. Huvudbrytaren av: bara fakturerat. */
export function summaUrval(r: DokMatt, u: DokUrval): number {
  if (!u.visa) return r.varde
  const d = delar(r, u.avtal)
  return r.varde + (u.signerat ? d.sig : 0) + (u.vantar ? d.van : 0) + (u.forfallet ? d.forf : 0)
}

/** Värdet i en av tabellens nya kolumner (för cell och sortering). */
export function kolumnVarde(r: DokMatt, kolumn: DokKolumn, u: DokUrval): number {
  if (kolumn === 'dok_summa') return summaUrval(r, u)
  const d = delar(r, u.avtal)
  return kolumn === 'dok_sig' ? d.sig : kolumn === 'dok_van' ? d.van : d.forf
}

/** Lägger dokumentvärdena på statistikens rader med samma grupp och nyckel. */
export function medDokument(rader: StatRad[], dok: DokumentRad[] | null | undefined): StatRad[] {
  if (!dok?.length) return rader
  const m = new Map(dok.map((d) => [`${d.g}\u0000${d.k}`, d]))
  return rader.map((r) => {
    if (r.b != null) return r
    const d = m.get(`${r.g}\u0000${r.k}`)
    return d
      ? { ...r, dok_sig1: d.sig1, dok_sigh: d.sigh, dok_van1: d.van1, dok_vanh: d.vanh, dok_forf1: d.forf1, dok_forfh: d.forfh }
      : r
  })
}

// ---------- Offerter och avtal ----------

export interface Typsumma {
  skickade: number
  signerade: number
  vantar: number
  forfallna: number
  sigVarde: number
  vanVarde: number
  forfVarde: number
}

const TOM_TYP: Typsumma = { skickade: 0, signerade: 0, vantar: 0, forfallna: 0, sigVarde: 0, vanVarde: 0, forfVarde: 0 }

/** Antal och värde per kategori (och totalt) enligt avtalsläget. */
export function perKategori(dokument: DokumentTyp[], lage: AvtalsLage): Record<DokKategori | 'alla', Typsumma> {
  const ut: Record<DokKategori | 'alla', Typsumma> = {
    offert_engang: { ...TOM_TYP },
    offert_avtalskund: { ...TOM_TYP },
    avtal: { ...TOM_TYP },
    alla: { ...TOM_TYP },
  }
  const falt: Record<DokGrupp, ['signerade' | 'vantar' | 'forfallna', 'sigVarde' | 'vanVarde' | 'forfVarde']> = {
    signerad: ['signerade', 'sigVarde'],
    vantar: ['vantar', 'vanVarde'],
    forfallen: ['forfallna', 'forfVarde'],
  }
  for (const d of dokument) {
    const [antal, varde] = falt[d.grupp] ?? []
    if (!antal || !varde) continue
    const belopp = lage === 'hela' ? d.hela : d.ar1
    for (const t of [ut[d.kategori], ut.alla]) {
      if (!t) continue
      t.skickade += d.n
      t[antal] += d.n
      t[varde] += belopp
    }
  }
  return ut
}

// ---------- Per ansvarig ----------

export interface Ansvarigrad {
  namn: string
  ovriga: boolean
  skickade: number
  signerade: number
  vantar: number
  forfallna: number
  sigVarde: number
  forfVarde: number
}

/** En rad per person, flest skickade först, Övriga sist. */
export function ansvarigRader(lista: DokumentAnsvarig[], underlag: 'webb' | 'alla', lage: AvtalsLage): Ansvarigrad[] {
  return lista
    .filter((a) => a.underlag === underlag)
    .map((a) => ({
      namn: a.person ?? 'Övriga',
      ovriga: a.person == null,
      skickade: a.skickade,
      signerade: a.signerade,
      vantar: a.vantar,
      forfallna: a.forfallna,
      sigVarde: lage === 'hela' ? a.sig_hela : a.sig_ar1,
      forfVarde: lage === 'hela' ? a.forf_hela : a.forf_ar1,
    }))
    .sort(
      (a, b) =>
        Number(a.ovriga) - Number(b.ovriga) || b.skickade - a.skickade || b.signerade - a.signerade || a.namn.localeCompare(b.namn, 'sv'),
    )
}
