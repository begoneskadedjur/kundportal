// Räkningen av formulären på begone.se (fm_formular_matning) omräknad för sektionen Formulären på begone.se
// i fliken Förfrågningar: summa per sida för vald enhet, stegen med tappet och detaljerna för en sida.
// Rena funktioner utan React, så att de går att pröva (formularMatningData.test.ts).

import type { FormularDetaljrad, FormularSidrad } from '../../../../services/forsaljningMarknadService'

/** Dagen räkningen startade på begone.se. */
export const MATNING_START = '2026-12-03'

export type EnhetVal = 'alla' | 'mobil' | 'dator'

export const ENHET_VAL: Array<[EnhetVal, string]> = [
  ['alla', 'Alla'],
  ['mobil', 'Mobil'],
  ['dator', 'Dator'],
]

/** Antalen för en sida summerade över vald enhet. */
export type Sidsumma = Omit<FormularSidrad, 'enhet'>

const TAL_NYCKLAR = [
  'visningar',
  'starter',
  'steg_1b',
  'steg_2',
  'steg_3',
  'skickade',
  'sparade',
  'misslyckade',
  'avbrott',
  'felmeddelanden',
  'telefonklick',
] as const

function tom(sida: string): Sidsumma {
  return {
    sida,
    visningar: 0,
    starter: 0,
    steg_1b: 0,
    steg_2: 0,
    steg_3: 0,
    skickade: 0,
    sparade: 0,
    misslyckade: 0,
    avbrott: 0,
    felmeddelanden: 0,
    telefonklick: 0,
  }
}

const medEnhet = (enhet: EnhetVal) => (r: { enhet: string }) => enhet === 'alla' || r.enhet === enhet

/** En rad per sida för vald enhet, flest visningar först (sedan flest påbörjade, sedan sökvägen). */
export function perSida(rader: FormularSidrad[], enhet: EnhetVal): Sidsumma[] {
  const karta = new Map<string, Sidsumma>()
  for (const r of rader.filter(medEnhet(enhet))) {
    const s = karta.get(r.sida) ?? tom(r.sida)
    for (const k of TAL_NYCKLAR) s[k] += r[k]
    karta.set(r.sida, s)
  }
  return [...karta.values()].sort((a, b) => b.visningar - a.visningar || b.starter - a.starter || a.sida.localeCompare(b.sida, 'sv'))
}

/** Alla sidor tillsammans. */
export function summa(sidor: Sidsumma[]): Sidsumma {
  const s = tom('')
  for (const r of sidor) for (const k of TAL_NYCKLAR) s[k] += r[k]
  return s
}

/** Detaljen för en sida, vald enhet och händelse: en rad per nyckel, störst först. */
export function detaljFor(
  detalj: FormularDetaljrad[],
  sida: string,
  enhet: EnhetVal,
  handelse: FormularDetaljrad['handelse'],
): Array<{ nyckel: string; antal: number }> {
  const karta = new Map<string, number>()
  for (const d of detalj) {
    if (d.sida !== sida || d.handelse !== handelse || !medEnhet(enhet)(d)) continue
    karta.set(d.nyckel, (karta.get(d.nyckel) ?? 0) + d.antal)
  }
  return [...karta.entries()]
    .filter(([, antal]) => antal > 0)
    .map(([nyckel, antal]) => ({ nyckel, antal }))
    .sort((a, b) => b.antal - a.antal || a.nyckel.localeCompare(b.nyckel, 'sv'))
}

export interface Trappsteg {
  id: 'visningar' | 'starter' | 'steg_2' | 'steg_3' | 'sparade'
  namn: string
  antal: number
  /** Skillnaden mot steget före (positivt = tapp). Null för första steget. */
  tapp: number | null
  /** Tappet som andel av steget före, null när steget före är 0 eller för första steget. */
  tappAndel: number | null
}

const TRAPPA: Array<[Trappsteg['id'], string]> = [
  ['visningar', 'Såg formuläret'],
  ['starter', 'Påbörjade'],
  ['steg_2', 'Nådde steg 2, Var'],
  ['steg_3', 'Nådde steg 3, Kontakt'],
  ['sparade', 'Skickade'],
]

/** Stegen från visning till skickad, med tappet mellan stegen uppskattat ur antalen. */
export function trappa(s: Sidsumma): Trappsteg[] {
  return TRAPPA.map(([id, namn], i) => {
    const antal = s[id]
    if (i === 0) return { id, namn, antal, tapp: null, tappAndel: null }
    const fore = s[TRAPPA[i - 1]![0]]
    return { id, namn, antal, tapp: fore - antal, tappAndel: fore ? (fore - antal) / fore : null }
  })
}

// ---------- Namn på koderna ----------

export const FALT_NAMN: Record<string, string> = {
  djur: 'Skadedjur',
  kundtyp: 'Privat eller företag',
  foretag: 'Företag',
  postnummer: 'Postnummer',
  namn: 'Namn',
  telefon: 'Telefon',
  epost: 'E-post',
  behov: 'Behov',
  verksamhet: 'Verksamhet',
  bilder: 'Bilder',
}

export const FEL_NAMN: Record<string, string> = {
  nat: 'Nätfel hos besökaren',
  server: 'Fel i kundportalen',
  validering: 'Uppgift som inte godkändes',
  for_manga: 'För många försök',
  '': 'Okänd orsak',
}

export const TEL_PLATS_NAMN: Record<string, string> = {
  header: 'Sidhuvudet',
  bottenrad: 'Bottenraden på mobilen',
  hero: 'Toppen av sidan',
  faq: 'Frågor och svar',
  avslut: 'Avslutet längst ned',
  formular: 'I formuläret',
  film: 'Filmen',
  sidfot: 'Sidfoten',
  ovrigt: 'Övrigt',
}

export const FORM_PLATS_NAMN: Record<string, string> = {
  hero: 'Formuläret i toppen',
  avslut: 'Formuläret längst ned',
  sida: 'Formuläret på sidan',
  '': 'Okänd plats',
}

export const STEG_NAMN: Record<string, string> = {
  '1': 'I steg 1, Vad gäller det',
  '1b': 'I följdfrågan i steg 1',
  '2': 'I steg 2, Var',
  '3': 'I steg 3, Kontakt',
  '': 'Okänt steg',
}

export const namnFor = (karta: Record<string, string>, nyckel: string) => karta[nyckel] ?? nyckel
