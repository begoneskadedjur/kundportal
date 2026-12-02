// Fliken Offerter och avtal: omräkningen från dokument_statistik (alla offerter och avtal) och
// web_inquiry_dokumentstatistik (bara från webbförfrågningar) till det som visas. Rena funktioner utan
// React, testade i dokumentVisning.test.ts. Offert och avtal hålls isär överallt.
//
// Belopp är null när de inte får visas: utan behörigheten Marknadsansvarig ger databasen null för
// dokument_statistik, och för webbunderlaget (som inte döljer själv) gör funktionerna här samma sak.

import type {
  AnsvarigDel,
  AnsvarigStat,
  Atgardslista,
  Avstamning,
  DokSumma,
  Kr,
  ListDokument,
  ListNyckel,
  ManadRad,
  Skillnad,
  SummaNyckel,
  UrsprungNyckel,
} from '../../../../services/dokumentStatistikService'
import { LIST_NYCKLAR } from '../../../../services/dokumentStatistikService'
import type { DokumentStatistik } from '../../../../services/webLeadStatistikService'
import { ansvarigRader, perKategori, type Ansvarigrad, type Typsumma } from '../../webLeads/statistik/dokumentData'
import type { AvtalsLage } from '../urval'

// ---------- Utfall ----------

export type Utfall = 'signerad' | 'vantar' | 'forfallen' | 'avbojd'

export const UTFALL_NAMN: Record<Utfall, string> = {
  signerad: 'Signerade',
  vantar: 'Väntar svar',
  forfallen: 'Förfallna',
  avbojd: 'Avböjda',
}

export interface Utfallsantal {
  signerade: number
  vantar: number
  forfallna: number
  /** null = okänt, avböjda ingår i förfallna (webbunderlaget). */
  avbojda: number | null
}

/** Delarna i den delade stapeln, i fast ordning: signerade, väntar, förfallna, avböjda. */
export function utfallsdelar(u: Utfallsantal): Array<{ id: Utfall; antal: number }> {
  const ut: Array<{ id: Utfall; antal: number }> = [
    { id: 'signerad', antal: u.signerade },
    { id: 'vantar', antal: u.vantar },
    { id: 'forfallen', antal: u.forfallna },
  ]
  if (u.avbojda != null) ut.push({ id: 'avbojd', antal: u.avbojda })
  return ut
}

/** Vinstandel av avgjorda i hela procent: signerade / (signerade + förfallna + avböjda). Null utan avgjorda. */
export function vinstandel(signerade: number, forfallna: number, avbojda: number | null): number | null {
  const avgjorda = signerade + forfallna + (avbojda ?? 0)
  return avgjorda > 0 ? Math.round((100 * signerade) / avgjorda) : null
}

const synlig = (v: Kr | undefined, belopp: boolean): Kr => (belopp ? (v ?? 0) : null)
const plus = (a: Kr, b: Kr): Kr => (a == null || b == null ? null : a + b)

// ---------- De två delarna överst ----------

export type Slag = 'offert' | 'avtal'

export interface SlagOversikt extends Utfallsantal {
  slag: Slag
  skickade: number
  skickatVarde: Kr
  signeratVarde: Kr
  /** Vinstandel av avgjorda. */
  vinstandel: number | null
}

function oversiktFranSumma(slag: Slag, s: DokSumma, lage: AvtalsLage, belopp: boolean): SlagOversikt {
  const hela = slag === 'avtal' && lage === 'hela' ? s.hela_avtalstiden : null
  return {
    slag,
    skickade: s.skickade.antal,
    signerade: s.signerade.antal,
    vantar: s.vantar.antal,
    forfallna: s.forfallna.antal,
    avbojda: s.avbojda.antal,
    skickatVarde: synlig(hela ? hela.skickat_varde : s.skickade.varde, belopp),
    signeratVarde: synlig(hela ? hela.signerat_varde : s.signerade.varde, belopp),
    vinstandel: s.vinstandel_av_avgjorda_pct ?? vinstandel(s.signerade.antal, s.forfallna.antal, s.avbojda.antal),
  }
}

export function oversiktAlla(summor: Record<SummaNyckel, DokSumma>, lage: AvtalsLage, belopp: boolean): Record<Slag, SlagOversikt> {
  return {
    offert: oversiktFranSumma('offert', summor.offert, lage, belopp),
    avtal: oversiktFranSumma('avtal', summor.avtal, lage, belopp),
  }
}

function slaIhop(a: Typsumma, b: Typsumma): Typsumma {
  return {
    skickade: a.skickade + b.skickade,
    signerade: a.signerade + b.signerade,
    vantar: a.vantar + b.vantar,
    forfallna: a.forfallna + b.forfallna,
    sigVarde: a.sigVarde + b.sigVarde,
    vanVarde: a.vanVarde + b.vanVarde,
    forfVarde: a.forfVarde + b.forfVarde,
  }
}

function oversiktFranTyp(slag: Slag, t: Typsumma, belopp: boolean): SlagOversikt {
  return {
    slag,
    skickade: t.skickade,
    signerade: t.signerade,
    vantar: t.vantar,
    forfallna: t.forfallna,
    avbojda: null,
    skickatVarde: synlig(t.sigVarde + t.vanVarde + t.forfVarde, belopp),
    signeratVarde: synlig(t.sigVarde, belopp),
    vinstandel: vinstandel(t.signerade, t.forfallna, null),
  }
}

/** Webbunderlaget: offerter (engångsjobb och till avtalskunder) och avtal. Avböjda ingår i förfallna. */
export function oversiktWebb(dok: DokumentStatistik, lage: AvtalsLage, belopp: boolean): Record<Slag, SlagOversikt> {
  const k = perKategori(dok.dokument, lage)
  return {
    offert: oversiktFranTyp('offert', slaIhop(k.offert_engang, k.offert_avtalskund), belopp),
    avtal: oversiktFranTyp('avtal', k.avtal, belopp),
  }
}

// ---------- Utfall och värde ----------

export type RadTyp = 'grupp' | 'del' | 'summa' | 'alla'

export interface Utfallsrad {
  id: string
  namn: string
  typ: RadTyp
  skickade: number
  skickatVarde: Kr
  signerade: number
  signeratVarde: Kr
  /** null = okänt (ingår i förfallna). */
  avbojda: number | null
  forfallna: number
  forfalletVarde: Kr
  vantar: number
  vantarVarde: Kr
  vinstandel: number | null
  /** Median dagar till signering. null = saknas eller går inte att summera. */
  median: number | null
}

const grupprad = (id: string, namn: string): Utfallsrad => ({
  id,
  namn,
  typ: 'grupp',
  skickade: 0,
  skickatVarde: null,
  signerade: 0,
  signeratVarde: null,
  avbojda: null,
  forfallna: 0,
  forfalletVarde: null,
  vantar: 0,
  vantarVarde: null,
  vinstandel: null,
  median: null,
})

function radFranSumma(id: string, namn: string, typ: RadTyp, s: DokSumma, belopp: boolean, hela: boolean): Utfallsrad {
  const h = hela ? s.hela_avtalstiden : null
  return {
    id,
    namn,
    typ,
    skickade: s.skickade.antal,
    skickatVarde: synlig(h ? h.skickat_varde : s.skickade.varde, belopp),
    signerade: s.signerade.antal,
    signeratVarde: synlig(h ? h.signerat_varde : s.signerade.varde, belopp),
    avbojda: s.avbojda.antal,
    forfallna: s.forfallna.antal,
    forfalletVarde: synlig(h ? h.forfallet_varde : s.forfallna.varde, belopp),
    vantar: s.vantar.antal,
    vantarVarde: synlig(h ? h.vantande_varde : s.vantar.varde, belopp),
    vinstandel: s.vinstandel_av_avgjorda_pct ?? vinstandel(s.signerade.antal, s.forfallna.antal, s.avbojda.antal),
    median: s.median_dagar_till_signering,
  }
}

/** Raden för offerter och avtal tillsammans. Medianen går inte att summera. */
function allaRad(a: Utfallsrad, b: Utfallsrad): Utfallsrad {
  const avbojda = a.avbojda == null || b.avbojda == null ? null : a.avbojda + b.avbojda
  return {
    id: 'alla',
    namn: 'Offerter och avtal tillsammans',
    typ: 'alla',
    skickade: a.skickade + b.skickade,
    skickatVarde: plus(a.skickatVarde, b.skickatVarde),
    signerade: a.signerade + b.signerade,
    signeratVarde: plus(a.signeratVarde, b.signeratVarde),
    avbojda,
    forfallna: a.forfallna + b.forfallna,
    forfalletVarde: plus(a.forfalletVarde, b.forfalletVarde),
    vantar: a.vantar + b.vantar,
    vantarVarde: plus(a.vantarVarde, b.vantarVarde),
    vinstandel: vinstandel(a.signerade + b.signerade, a.forfallna + b.forfallna, avbojda),
    median: null,
  }
}

const avtalNamn = (lage: AvtalsLage) => (lage === 'hela' ? 'Avtalsförslag, hela avtalstiden' : 'Avtalsförslag, första året')

export function utfallRaderAlla(summor: Record<SummaNyckel, DokSumma>, lage: AvtalsLage, belopp: boolean): Utfallsrad[] {
  const offerter = radFranSumma('offert', 'Offerter totalt', 'summa', summor.offert, belopp, false)
  const avtal = radFranSumma('avtal', avtalNamn(lage), 'summa', summor.avtal, belopp, lage === 'hela')
  const rader: Utfallsrad[] = [
    grupprad('g_offert', 'Offerter'),
    radFranSumma('offert_privat', 'Offert, privatperson', 'del', summor.offert_privat, belopp, false),
    radFranSumma('offert_foretag', 'Offert, företag', 'del', summor.offert_foretag, belopp, false),
  ]
  // Mallar utan kategori: bara när det finns några, annars går de inte att se
  if (summor.offert_okand.skickade.antal > 0) {
    rader.push(radFranSumma('offert_okand', 'Offert, okänd mall', 'del', summor.offert_okand, belopp, false))
  }
  rader.push(offerter, grupprad('g_avtal', 'Avtalsförslag'), avtal, allaRad(offerter, avtal))
  return rader
}

function radFranTyp(id: string, namn: string, typ: RadTyp, t: Typsumma, belopp: boolean): Utfallsrad {
  return {
    id,
    namn,
    typ,
    skickade: t.skickade,
    skickatVarde: synlig(t.sigVarde + t.vanVarde + t.forfVarde, belopp),
    signerade: t.signerade,
    signeratVarde: synlig(t.sigVarde, belopp),
    avbojda: null,
    forfallna: t.forfallna,
    forfalletVarde: synlig(t.forfVarde, belopp),
    vantar: t.vantar,
    vantarVarde: synlig(t.vanVarde, belopp),
    vinstandel: vinstandel(t.signerade, t.forfallna, null),
    median: null,
  }
}

/** Webbunderlaget: offerterna delas på engångsjobb och till avtalskunder (privat och företag finns inte där). */
export function utfallRaderWebb(dok: DokumentStatistik, lage: AvtalsLage, belopp: boolean): Utfallsrad[] {
  const k = perKategori(dok.dokument, lage)
  const offerter = radFranTyp('offert', 'Offerter totalt', 'summa', slaIhop(k.offert_engang, k.offert_avtalskund), belopp)
  const avtal = radFranTyp('avtal', avtalNamn(lage), 'summa', k.avtal, belopp)
  return [
    grupprad('g_offert', 'Offerter'),
    radFranTyp('offert_engang', 'Offert, engångsjobb', 'del', k.offert_engang, belopp),
    radFranTyp('offert_avtalskund', 'Offert till avtalskund', 'del', k.offert_avtalskund, belopp),
    offerter,
    grupprad('g_avtal', 'Avtalsförslag'),
    avtal,
    allaRad(offerter, avtal),
  ]
}

// ---------- Avstämningen mot Dokumentsignering ----------

/** Skälet för dokument som personen skapat åt en annan ansvarig: de räknas på den ansvarige. */
export const SKAL_SKAPAT_AT_ANNAN = 'Skapat av personen åt en annan ansvarig'

export type AvstamningsLage = 'stammer' | 'skiljer' | 'utan_lista'

export interface AvstamningsTolkning {
  lage: AvstamningsLage
  /** Antal dokument som personen är ansvarig för (statistikens regel). */
  antal: number
  /** Dokument som personen skapat åt någon annan: syns i personens lista men räknas på den ansvarige. */
  skapadeAtAndra: Skillnad[]
  /** Dokument som räknas olika i statistiken och i personens lista, med skäl. */
  avvikelser: Skillnad[]
  /** Antal som skiljer (0 när det stämmer). */
  skiljer: number
  text: string
}

/**
 * Tolkar avstämningen för en person. Dokument skapade åt en annan ansvarig är förklarade (de räknas på
 * rätt person) och gör inte att raden skiljer. Allt annat är en avvikelse med sitt skäl.
 */
export function tolkaAvstamning(a: Avstamning | undefined, antalStatistik: number): AvstamningsTolkning {
  if (!a) {
    return { lage: 'utan_lista', antal: antalStatistik, skapadeAtAndra: [], avvikelser: [], skiljer: 0, text: 'Ingen egen lista' }
  }
  const skapadeAtAndra = a.skillnader.filter((s) => s.finns_i === 'vyn' && s.skal.startsWith(SKAL_SKAPAT_AT_ANNAN))
  const avvikelser = a.skillnader.filter((s) => !skapadeAtAndra.includes(s))
  const rest = Math.abs(a.antal_statistik - (a.antal_vyn - skapadeAtAndra.length))
  const skiljer = Math.max(avvikelser.length, rest)
  if (skiljer === 0) {
    return { lage: 'stammer', antal: a.antal_statistik, skapadeAtAndra, avvikelser, skiljer, text: `Stämmer, ${a.antal_statistik} av ${a.antal_statistik} dokument` }
  }
  return { lage: 'skiljer', antal: a.antal_statistik, skapadeAtAndra, avvikelser, skiljer, text: `Skiljer ${skiljer}` }
}

// ---------- Per ansvarig ----------

export interface AnsvarigDelVisning extends Utfallsantal {
  skickade: number
  signeratVarde: Kr
}

export interface AnsvarigVisning {
  nyckel: string
  namn: string
  technicianId: string | null
  offerter: AnsvarigDelVisning | null
  avtal: AnsvarigDelVisning | null
  avbojda: number
  /** Förfallet värde, offerter och avtal (avtal alltid första året). */
  forfalletVarde: Kr
  avstamning: AvstamningsTolkning
}

function delVisning(d: AnsvarigDel | null, belopp: boolean, hela: boolean): AnsvarigDelVisning | null {
  if (!d) return null
  return {
    skickade: d.skickade,
    signerade: d.signerade,
    vantar: d.vantar,
    forfallna: d.forfallna,
    avbojda: d.avbojda,
    signeratVarde: synlig(hela ? d.signerat_hela_varde : d.signerat_varde, belopp),
  }
}

function summaDel(delar: Array<AnsvarigDelVisning | null>): AnsvarigDelVisning {
  const ut: AnsvarigDelVisning = { skickade: 0, signerade: 0, vantar: 0, forfallna: 0, avbojda: 0, signeratVarde: 0 }
  for (const d of delar) {
    if (!d) continue
    ut.skickade += d.skickade
    ut.signerade += d.signerade
    ut.vantar += d.vantar
    ut.forfallna += d.forfallna
    ut.avbojda = (ut.avbojda ?? 0) + (d.avbojda ?? 0)
    ut.signeratVarde = plus(ut.signeratVarde, d.signeratVarde)
  }
  return ut
}

export interface PerAnsvarig {
  rader: AnsvarigVisning[]
  totalt: AnsvarigVisning
  /** Största antalet skickade i en rad, för de små staplarnas skala. */
  maxOfferter: number
  maxAvtal: number
  /** Dokument skapade åt en annan ansvarig, i alla personers listor. */
  skapadeAtAndra: number
}

export function perAnsvarigVisning(per: AnsvarigStat[], avst: Avstamning[], lage: AvtalsLage, belopp: boolean): PerAnsvarig {
  const avstFor = (id: string | null, namn: string) => avst.find((a) => (id ? a.technician_id === id : a.namn === namn))
  const rader: AnsvarigVisning[] = per.map((p) => ({
    nyckel: p.technician_id ?? `namn:${p.namn}`,
    namn: p.namn,
    technicianId: p.technician_id,
    offerter: delVisning(p.offerter, belopp, false),
    avtal: delVisning(p.avtal, belopp, lage === 'hela'),
    avbojda: p.totalt.avbojda,
    forfalletVarde: synlig(p.totalt.forfallet_varde, belopp),
    // Utan personallistan finns ingen egen Dokumentsignering att stämma av mot
    avstamning: p.technician_id ? tolkaAvstamning(avstFor(p.technician_id, p.namn), p.totalt.skickade) : tolkaAvstamning(undefined, p.totalt.skickade),
  }))
  // Personer som inte är ansvariga för något men har dokument som räknas olika
  for (const a of avst) {
    if (rader.some((r) => r.technicianId && r.technicianId === a.technician_id)) continue
    const t = tolkaAvstamning(a, 0)
    if (t.lage !== 'skiljer') continue
    rader.push({ nyckel: a.technician_id ?? `namn:${a.namn}`, namn: a.namn, technicianId: a.technician_id, offerter: null, avtal: null, avbojda: 0, forfalletVarde: synlig(0, belopp), avstamning: t })
  }

  const skiljer = rader.reduce((s, r) => s + r.avstamning.skiljer, 0)
  const antal = rader.reduce((s, r) => s + r.avstamning.antal, 0)
  const totalt: AnsvarigVisning = {
    nyckel: 'totalt',
    namn: 'Totalt',
    technicianId: null,
    offerter: summaDel(rader.map((r) => r.offerter)),
    avtal: summaDel(rader.map((r) => r.avtal)),
    avbojda: rader.reduce((s, r) => s + r.avbojda, 0),
    forfalletVarde: rader.reduce<Kr>((s, r) => plus(s, r.forfalletVarde), belopp ? 0 : null),
    avstamning: {
      lage: skiljer ? 'skiljer' : 'stammer',
      antal,
      skapadeAtAndra: rader.flatMap((r) => r.avstamning.skapadeAtAndra),
      avvikelser: rader.flatMap((r) => r.avstamning.avvikelser),
      skiljer,
      text: skiljer ? `Skiljer ${skiljer}` : `Stämmer, ${antal} av ${antal} dokument`,
    },
  }
  return {
    rader,
    totalt,
    maxOfferter: Math.max(0, ...rader.map((r) => r.offerter?.skickade ?? 0)),
    maxAvtal: Math.max(0, ...rader.map((r) => r.avtal?.skickade ?? 0)),
    skapadeAtAndra: totalt.avstamning.skapadeAtAndra.length,
  }
}

/** Webbunderlaget: en rad per person utan uppdelning på slag och utan avstämning. */
export function perAnsvarigWebb(dok: DokumentStatistik, lage: AvtalsLage, belopp: boolean): Array<Ansvarigrad & { sigKr: Kr; forfKr: Kr }> {
  return ansvarigRader(dok.ansvariga, 'webb', lage).map((r) => ({ ...r, sigKr: synlig(r.sigVarde, belopp), forfKr: synlig(r.forfVarde, belopp) }))
}

// ---------- Att agera på ----------

/** Bokning och fakturering i portalen är pålitliga från oktober 2026; äldre signerade bokades utanför kopplingen. */
export const BOKNING_PALITLIG_FRAN = '2026-10-01'

const LISTA: Record<ListNyckel, { namn: string; steg: string; avtalOrd: string; ton: 'varning' | 'neutral' }> = {
  vantar_svar_over_7_dagar: { namn: 'Väntar svar, äldre än 7 dagar', steg: 'Ring kunden.', avtalOrd: 'avtalsförslag', ton: 'varning' },
  frist_inom_3_dagar: { namn: 'Fristen går ut inom 3 dagar', steg: 'Förläng fristen och påminn, eller ring.', avtalOrd: 'avtalsförslag', ton: 'varning' },
  forfallna_senaste_30_dagarna: {
    namn: 'Förfallna senaste 30 dagarna, kan räddas',
    steg: 'Förläng fristen och ring, störst värde först.',
    avtalOrd: 'avtalsförslag',
    ton: 'varning',
  },
  signerat_ej_bokat: { namn: 'Signerat men inte bokat, sedan oktober', steg: 'Kontoret bokar in.', avtalOrd: 'avtal', ton: 'varning' },
  bokat_ej_fakturerat: { namn: 'Bokat men inte fakturerat', steg: 'Utfört arbete utan faktura. Fakturera eller stäng.', avtalOrd: 'avtal', ton: 'varning' },
  avtal_signerat_ej_fakturerat: { namn: 'Signerat avtal utan faktura', steg: 'Lägg upp avtalsfakturering.', avtalOrd: 'avtal', ton: 'varning' },
  utkast_aldre_an_3_dagar: { namn: 'Utkast äldre än 3 dagar', steg: 'Skicka eller radera.', avtalOrd: 'avtalsförslag', ton: 'neutral' },
  aldrig_oppnad: { namn: 'Aldrig öppnad, väntar svar', steg: 'Kontrollera e-postadressen och ring.', avtalOrd: 'avtalsförslag', ton: 'neutral' },
}

export interface AgeraRad {
  nyckel: ListNyckel
  namn: string
  /** Offerter, avtal eller båda, med antal. */
  galler: string
  antal: number
  varde: Kr
  /** Dokumenten saknar värde (utkast). */
  utanVarde: boolean
  steg: string
  ton: 'varning' | 'neutral' | 'ok'
  dokument: ListDokument[]
  /** Signerat men inte bokat: de som skapades före BOKNING_PALITLIG_FRAN och inte visas. */
  aldre: { antal: number; varde: Kr } | null
}

const ordOffert = (n: number) => (n === 1 ? 'offert' : 'offerter')

/** Gäller: Offerter: 5, Avtal: 7 eller Båda: 1 offert, 3 avtalsförslag. */
export function gallerText(dokument: ListDokument[], avtalOrd: string): string {
  const avtal = dokument.filter((d) => d.slag === 'avtal').length
  const offerter = dokument.length - avtal
  if (offerter && avtal) return `Båda: ${offerter} ${ordOffert(offerter)}, ${avtal} ${avtalOrd}`
  if (offerter) return `Offerter: ${offerter}`
  if (avtal) return `${avtalOrd.charAt(0).toUpperCase()}${avtalOrd.slice(1)}: ${avtal}`
  return 'Inga'
}

const summaVarde = (dok: ListDokument[], belopp: boolean): Kr => (belopp ? dok.reduce((s, d) => s + (d.varde ?? 0), 0) : null)

export function ageraRader(listor: Record<ListNyckel, Atgardslista>, belopp: boolean): AgeraRad[] {
  return LIST_NYCKLAR.map((nyckel) => {
    const l = listor[nyckel]
    const def = LISTA[nyckel]
    let dokument = l.dokument
    let antal = l.antal
    let varde: Kr = synlig(l.varde, belopp)
    let aldre: AgeraRad['aldre'] = null
    if (nyckel === 'signerat_ej_bokat') {
      dokument = l.dokument.filter((d) => d.skapad >= BOKNING_PALITLIG_FRAN)
      antal = dokument.length
      varde = summaVarde(dokument, belopp)
      aldre = { antal: l.antal - antal, varde: belopp && l.varde != null && varde != null ? l.varde - varde : null }
    }
    let steg = def.steg
    if (nyckel === 'vantar_svar_over_7_dagar' && dokument.length) {
      const aldst = dokument.reduce((a, d) => (d.dagar > a.dagar ? d : a), dokument[0]!)
      steg += ` Det äldsta, ${aldst.slag === 'avtal' ? 'ett avtalsförslag' : 'en offert'}, har väntat ${aldst.dagar} dagar.`
    }
    return {
      nyckel,
      namn: def.namn,
      galler: gallerText(dokument, def.avtalOrd),
      antal,
      varde,
      utanVarde: antal > 0 && dokument.every((d) => d.varde == null || d.varde === 0),
      steg,
      ton: antal === 0 ? 'ok' : def.ton,
      dokument,
      aldre,
    }
  })
}

/** Typen på ett dokument i listorna, utskriven. */
export function slagText(d: Pick<ListDokument, 'slag' | 'status'>): string {
  switch (d.slag) {
    case 'avtal':
      return d.status === 'signed' || d.status === 'active' ? 'Avtal' : 'Avtalsförslag'
    case 'offert_privat':
      return 'Offert, privatperson'
    case 'offert_foretag':
      return 'Offert, företag'
    default:
      return 'Offert'
  }
}

// ---------- Skickat per månad ----------

export type ManadMatt = 'antal' | 'varde'

const MANAD = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

export interface ManadStapel {
  manad: string
  etikett: string
  signerad: number
  vantar: number
  forfallen: number
  avbojd: number
  /** Bara i värde: väntar eller avböjda när en månad har avböjda (värdet för avböjda finns inte per månad). */
  ovrigt: number
  summa: number
}

/**
 * Staplarna per månad för ett slag. Antal: signerade, väntar, förfallna, avböjda. Värde (avtal alltid
 * första året): signerat, förfallet och resten som väntar svar, eller som väntar eller avböjda om
 * månaden har avböjda.
 */
export function manadsserie(serie: ManadRad[], slag: Slag, matt: ManadMatt): ManadStapel[] {
  const flerAr = new Set(serie.map((r) => r.manad.slice(0, 4))).size > 1
  return serie.map((r) => {
    const m = r[slag]
    const nr = Number(r.manad.slice(5, 7))
    const etikett = `${MANAD[nr - 1] ?? r.manad}${flerAr ? ` ${r.manad.slice(2, 4)}` : ''}`
    if (matt === 'antal') {
      return { manad: r.manad, etikett, signerad: m.signerade, vantar: m.vantar, forfallen: m.forfallna, avbojd: m.avbojda, ovrigt: 0, summa: m.skickade }
    }
    const sig = m.signerat_varde ?? 0
    const forf = m.forfallet_varde ?? 0
    const rest = Math.max(0, (m.skickat_varde ?? 0) - sig - forf)
    return {
      manad: r.manad,
      etikett,
      signerad: sig,
      vantar: m.avbojda > 0 ? 0 : rest,
      forfallen: forf,
      avbojd: 0,
      ovrigt: m.avbojda > 0 ? rest : 0,
      summa: m.skickat_varde ?? 0,
    }
  })
}

// ---------- Ursprung och fakturerat ----------

export const URSPRUNG: Array<[UrsprungNyckel, string]> = [
  ['webbforfragan', 'Webbförfrågan'],
  ['webbforfragan_via_arende', 'Webbförfrågan via ärende'],
  ['arende', 'Ärende'],
  ['b2b_lead', 'B2B-lead'],
  ['manuell', 'Manuellt skapat'],
]

export interface Faktureringsdelar {
  total: number
  engang: { direkt: number; efterOffert: number; summa: number }
  avtal: { avtal: number; avtalskund: number; summa: number }
}

/** Hur de vunna förfrågningarna fakturerades. Summan är Värde, vunna i fliken Förfrågningar. */
export function faktureringsdelar(f: DokumentStatistik['fakturerat']): Faktureringsdelar {
  const engang = { direkt: f.direkt, efterOffert: f.efter_offert, summa: f.direkt + f.efter_offert }
  const avtal = { avtal: f.avtal, avtalskund: f.avtalskund, summa: f.avtal + f.avtalskund }
  return { total: engang.summa + avtal.summa, engang, avtal }
}
