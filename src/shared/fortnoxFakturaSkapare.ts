// src/shared/fortnoxFakturaSkapare.ts
//
// Kundkort 3, etapp 3 (ändrad 2026-12-21, beslut Christian): inga fler
// importerade fakturor. En Fortnox-faktura som skickats direkt i Fortnox för
// en kund i portalen och som saknas i invoices blir en vanlig portalfaktura:
// samma tabeller (invoices + invoice_items), samma fält och statusar som
// portalens egna skickade fakturor, fortnox_document_number satt så att
// statussynken (api/fortnox/webhook.ts och edge-funktionen fortnox-sync) tar
// över betald, delbetald, förfallen och krediterad. "Importerad" används bara
// för historik som inte finns i Fortnox.
//
// Ren modul utan databas och utan nätverk: Fortnox-faktura (spegelns rad i
// fortnox_fakturor) och kontext in, förslag med invoice + invoice_items ut.
// Läsning och skrivning: api/_lib/fortnoxFakturaSkapare.ts.
//
// Regler:
// - Kund: spegelns kundnummer = customers.customer_number. En enhet med eget
//   kundnummer får fakturan på enheten (som portalens enhetsfakturor).
// - Slag efter raderna: premie (avtalsartiklar, avtalstext, AGREEMENTINVOICE),
//   tillägg (tilläggsstationer) eller arbete. Blandat avgörs av beloppet.
// - Premie kopplas till avtal och period bara när det går att avgöra säkert:
//   ett levande avtal (eller ett av flera som matchar beloppet), perioden ur
//   fakturatexten eller avtalets period runt fakturadatumet, och perioden får
//   inte redan vara fakturerad i portalen. Finns ett utkast för perioden ska
//   utkastet kopplas i stället (scripts/fortnox/koppla-manuella-avtalsfakturor.mjs),
//   ingen ny faktura skapas. Går avtalet inte att avgöra blir fakturan
//   merförsäljning på kunden, med hög osäkerhet.
// - Tillägg och arbete blir merförsäljning (invoice_type 'adhoc') som portalens
//   egna merförsäljningsfakturor. Beslut 2026-12-21: tilläggsstationer är
//   merförsäljning.
// - Krediter som portalen: en helkrediterad faktura blir makulerad
//   (som decideFortnoxInvoiceSync gör), kreditfakturan skapas då inte. Är originalet
//   redan makulerat i portalen skapas inte heller krediten. Delkredit, eller
//   kredit mot en faktura som står kvar som betald i portalen, blir en
//   kreditfaktura med negativa belopp: avtalets premie som kind 'adjustment'
//   (överlappsvakten och unika periodindexet gäller inte justeringar), annars
//   merförsäljning.
//   En helkrediterad faktura skapas direkt som makulerad med noteringen
//   "Krediterad i sin helhet ..." (portalens sätt, se
//   scripts/fortnox/koppla-manuella-avtalsfakturor.mjs). Makulerad täcker
//   ingen period, så den krockar aldrig med överlappsvakten.
// - Kunder vars avtal bara ligger på kundraden (inget i avtalslistan) får
//   ett syntetiskt avtal som i ContractService.buildSyntheticContract:
//   avtalsfakturan får contract_id NULL som portalens egna.
// - Status 'sent' med Fortnox fakturadatum som sent_at, booked_at och
//   created_at. Skrivaren hämtar sedan fakturan i Fortnox och sätter status,
//   saldo och förfallodag med samma regel som webhooken.

import { periodOverlapShare, SAME_PERIOD_SHARE, EDITABLE_STATUSES } from './contractInvoiceMatch'
import { periodContaining, periodStepMonths } from './contractPeriods'

// ---------------------------------------------------------------------------
// Typer in
// ---------------------------------------------------------------------------

export interface SpegelRad {
  beskrivning: string
  artikelnummer: string | null
  antal: number | null
  a_pris: number | null
  totalt: number | null
  husarbete: boolean
  konto?: string | null
}

/** En rad i fortnox_fakturor (nattjobbet api/cron/fortnox-fakturaspegel.ts). */
export interface SpegelFaktura {
  dokumentnummer: number
  fakturadatum: string
  kundnummer: string
  netto: number
  totalt: number
  moms: number
  kredit: boolean
  makulerad: boolean
  /** På en krediterad faktura: kreditfakturans nummer. På kreditfakturan själv oftast null. */
  kreditreferens: number | null
  ert_ordernummer: string | null
  anmarkning: string | null
  rader: SpegelRad[]
  fakturatyp: string | null
  avtalsreferens: number | null
  skattereduktion: string | null
}

export interface KundIn {
  id: string
  customer_number: number | string | null
  parent_customer_id: string | null
  company_name: string | null
  organization_number: string | null
  billing_email: string | null
  contact_email: string | null
  contact_phone: string | null
  billing_address: string | null
  contact_address: string | null
}

export interface AvtalIn {
  id: string
  customer_id: string | null
  status: string | null
  template_id: string | null
  oneflow_contract_id: string | null
  contract_start_date: string | null
  start_date: string | null
  contract_end_date: string | null
  effective_end_date: string | null
  terminated_at: string | null
  billing_frequency: string | null
  billing_anchor_month: number | null
  billing_anchor_mode: string | null
  annual_value: number | null
  /**
   * Avtalet ligger på kundraden (customers.annual_value, contract_start_date ...)
   * och inte i avtalslistan, som ContractService.buildSyntheticContract.
   * id är 'synth-<customer_id>'. Fakturan får contract_id NULL som portalens
   * egna avtalsfakturor för sådana kunder.
   */
  syntetiskt?: boolean
}

/** Portalens avtalsfakturor (ej makulerade) för kundens avtal. Kundradens avtal: contract_id 'synth-<customer_id>'. */
export interface PortalAvtalsfaktura {
  id: string
  invoice_number: string | null
  contract_id: string | null
  status: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  is_historical: boolean | null
  fortnox_document_number: string | null
  contract_invoice_kind: string | null
}

/** Originalfakturan när den redan finns i portalen. */
export interface PortalOriginal {
  invoice_number: string | null
  status: string | null
  invoice_type: string | null
  contract_invoice_kind: string | null
  contract_id: string | null
  billing_period_start: string | null
  billing_period_end: string | null
}

export interface KreditKontext {
  /** Originalfakturan i spegeln (den som pekar på krediten), null om den inte hittas */
  original: { dokumentnummer: number; netto: number } | null
  /** Originalet finns redan i portalen */
  originalIPortalen: PortalOriginal | null
  /** Förslaget för originalet när originalet också saknas i portalen */
  originalForslag: Forslag | null
}

export interface Kontext {
  kund: KundIn
  /** Kundens avtal och huvudkontorets avtal som täcker enheten */
  avtal: AvtalIn[]
  /** Portalens avtalsfakturor för avtalen ovan, ej makulerade */
  avtalsfakturor: PortalAvtalsfaktura[]
  /** Bara för kreditfakturor */
  kredit?: KreditKontext
  /** Fakturan krediteras av denna kreditfaktura (från spegeln) */
  krediteradAv?: { dokumentnummer: number; netto: number } | null
  /** Fortnox YourReference (fakturamärkning) om skrivaren hämtat fakturan */
  fortnoxReferens?: string | null
}

// ---------------------------------------------------------------------------
// Typer ut
// ---------------------------------------------------------------------------

export type Koppling = 'avtal' | 'tillagg' | 'merforsaljning' | 'kredit' | 'kredit_via_original'
export type Atgard = 'skapa' | 'koppla_utkast' | 'hoppa_over'
export type Osakerhet = 'ingen' | 'lag' | 'hog'
export type Slag = 'premie' | 'tillagg' | 'arbete'

export interface PortalfakturaInsert {
  invoice_number: string
  invoice_type: 'contract' | 'adhoc'
  contract_invoice_kind: 'premium' | 'adjustment'
  customer_id: string
  contract_id: string | null
  case_id: null
  case_type: null
  customer_name: string
  customer_email: string | null
  customer_phone: string | null
  customer_address: string | null
  organization_number: string | null
  subtotal: number
  vat_amount: number
  total_amount: number
  /** 'sent', eller 'cancelled' när fakturan är krediterad i sin helhet i Fortnox */
  status: 'sent' | 'cancelled'
  requires_approval: false
  billing_period_start: string | null
  billing_period_end: string | null
  is_historical: false
  is_consolidated: false
  invoice_marking: string | null
  notes: string | null
  created_at: string
  sent_at: string
  booked_at: string
  fortnox_document_number: string
  credited_fortnox_document_number: string | null
  rot_rut_type: 'ROT' | 'RUT' | null
}

export interface PortalradInsert {
  article_code: string | null
  article_name: string
  quantity: number
  unit_price: number
  total_price: number
  vat_rate: number
  line_kind: 'premium' | 'service' | null
  contract_id: string | null
  rot_rut_type: 'ROT' | 'RUT' | null
}

export interface Forslag {
  dokumentnummer: number
  kundnummer: string
  customer_id: string
  enhet: boolean
  fakturadatum: string
  netto: number
  kredit: boolean
  slag: Slag
  atgard: Atgard
  koppling: Koppling
  contract_id: string | null
  period_start: string | null
  period_end: string | null
  /** Utkastet som ska kopplas i stället (atgard 'koppla_utkast') */
  utkast: string | null
  osakerhet: Osakerhet
  skal: string[]
  invoice: PortalfakturaInsert | null
  items: PortalradInsert[]
}

// ---------------------------------------------------------------------------
// Hjälpare
// ---------------------------------------------------------------------------

/** Avtalsartiklar i Fortnox (premie och avtalsavgifter). */
export const PREMIE_ARTIKLAR = new Set(['8', '31', '32', '36', '37', '38', '39', '42', '129'])
/** Tilläggsstationer i Fortnox. */
export const TILLAGG_ARTIKLAR = new Set(['44', '48', '49', '79', '144'])

// Avtalstext, samma ord som forsaljning_klassa() använder för Fortnox-fakturor
const RE_PREMIE = /(premie|skadedjursavtal|skadedjursskydd|serviceavtal|(^|[^a-zåäö])avtal($|[^a-zåäö])|förnyelse|förlängning|hyra gnagarstation|månadskostnad|per station och månad|kontrolleras veckovis)/i
const RE_TILLAGG = /(tilläggsstation|tillägg från utsättning)/i
const RE_PERIOD = /(\d{4}-\d{2}-\d{2})\s*(?:t\.?\s?o\.?\s?m\.?|till|-|–)\s*(\d{4}-\d{2}-\d{2})/i
const MANADER = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const RE_MANAD = new RegExp(`avser\\s+(${MANADER.join('|')})\\s+(\\d{4})`, 'i')
const RE_HALSNING = /översänder faktura enligt överenskommelse\.?/gi

/** Tolerans för belopp (kr) och största indexhöjning mot avtalets premie. */
const BELOPP_TOLERANS = 1
const INDEX_MAX = 0.08
/** Fakturan skickas normalt före periodstart (planerarens ledtid 40 dagar). */
const LEDTID_DAGAR = 40
/** Månadsavtal: planerarens ledtid för månadsutkast (MONTHLY_DRAFT_LEAD_DAYS). */
const LEDTID_MANAD_DAGAR = 7
/** Statusar där fakturan nått kunden: perioden räknas som fakturerad. */
const LASTA = new Set(['booked', 'sent', 'overdue', 'paid', 'invoiced'])
/** Avtalsstatusar som kan bära en faktura. */
const AVTAL_STATUSAR = new Set(['active', 'overdue', 'signed', 'ended'])

const ore = (n: number) => Math.round(n * 100) / 100

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return t.toISOString().slice(0, 10)
}

function lastOfMonth(iso: string): string {
  const [y, m] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

/**
 * Midnatt svensk tid för ett datum, som tidsstämpel med rätt offset
 * (vintertid +01, sommartid +02). Samma som planerarens parseLocalDate i en
 * svensk webbläsare, men oberoende av serverns tidszon.
 */
export function svenskMidnatt(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  // Prova +01 först; visar Stockholm då 01:00 är det sommartid (+02)
  const vinter = new Date(Date.UTC(y, m - 1, d, -1))
  const timme = Number(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', hour12: false }).format(vinter)
  )
  const t = timme === 0 ? vinter : new Date(Date.UTC(y, m - 1, d, -2))
  return t.toISOString()
}

/** Momssats ur fakturans moms och netto, närmaste av 0, 6, 12 och 25. 25 när netto är 0. */
export function momssats(f: Pick<SpegelFaktura, 'netto' | 'moms'>): number {
  if (!f.netto) return 25
  const p = (f.moms / f.netto) * 100
  return [0, 6, 12, 25].reduce((best, s) => (Math.abs(s - p) < Math.abs(best - p) ? s : best), 25)
}

function radBelopp(r: SpegelRad): number {
  if (r.totalt != null) return Number(r.totalt)
  if (r.antal != null && r.a_pris != null) return ore(Number(r.antal) * Number(r.a_pris))
  return 0
}

function radSlag(r: SpegelRad): Slag {
  const art = r.artikelnummer ?? ''
  if (TILLAGG_ARTIKLAR.has(art) || RE_TILLAGG.test(r.beskrivning)) return 'tillagg'
  if (PREMIE_ARTIKLAR.has(art) || RE_PREMIE.test(r.beskrivning)) return 'premie'
  return 'arbete'
}

/** Fakturans slag efter raderna. Blandat: störst belopp vinner. */
export function fakturansSlag(f: Pick<SpegelFaktura, 'rader' | 'fakturatyp'>): { slag: Slag; blandad: boolean } {
  const summa: Record<Slag, number> = { premie: 0, tillagg: 0, arbete: 0 }
  for (const r of f.rader) summa[radSlag(r)] += Math.abs(radBelopp(r))
  const medBelopp = (Object.keys(summa) as Slag[]).filter((s) => summa[s] > 0)
  if (medBelopp.length === 0) {
    return { slag: f.fakturatyp === 'AGREEMENTINVOICE' ? 'premie' : 'arbete', blandad: false }
  }
  const slag = medBelopp.reduce((a, b) => (summa[b] > summa[a] ? b : a))
  return { slag, blandad: medBelopp.length > 1 }
}

/**
 * Periodtext i raderna eller anmärkningen: "2026-10-01 t.o.m. 2027-09-30"
 * eller "avser januari 2026" (hela månaden).
 */
export function periodUrText(f: Pick<SpegelFaktura, 'rader' | 'anmarkning'>): { start: string; end: string } | null {
  const texter = [...f.rader.map((r) => r.beskrivning), f.anmarkning ?? '']
  for (const t of texter) {
    const m = RE_PERIOD.exec(t ?? '')
    if (m && m[1] <= m[2]) return { start: m[1], end: m[2] }
  }
  for (const t of texter) {
    const m = RE_MANAD.exec(t ?? '')
    if (m) {
      const start = `${m[2]}-${String(MANADER.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-01`
      return { start, end: lastOfMonth(start) }
    }
  }
  return null
}

function arImporterat(c: Pick<AvtalIn, 'template_id' | 'oneflow_contract_id'>): boolean {
  return c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')
}

function avtalStart(c: AvtalIn): string | null {
  return c.contract_start_date ?? c.start_date ?? null
}

/** Sista dagen avtalet kan bära en faktura, null = löper. */
function avtalSlut(c: AvtalIn): string | null {
  if (c.effective_end_date) return c.effective_end_date
  if ((c.status === 'ended' || c.terminated_at) && c.contract_end_date) return c.contract_end_date
  return null
}

/** Avtal som gäller runt fakturadatumet (startar senast 92 dagar efter, slutar tidigast 31 dagar före). */
export function levandeAvtal(avtal: AvtalIn[], fakturadatum: string): AvtalIn[] {
  return avtal.filter((c) => {
    if (!AVTAL_STATUSAR.has(c.status ?? '')) return false
    const start = avtalStart(c)
    if (!start || start > addDays(fakturadatum, 92)) return false
    const slut = avtalSlut(c)
    return !slut || slut >= addDays(fakturadatum, -31)
  })
}

/** Periodens premie enligt avtalet (årspremie delat på perioder per år). */
export function forvantadPremie(c: AvtalIn): number | null {
  if (!c.annual_value || c.annual_value <= 0) return null
  return ore(c.annual_value / (12 / periodStepMonths(c.billing_frequency)))
}

/** Beloppet stämmer med premien: exakt (±1 kr) eller indexerat upp till 8 %. */
export function beloppStammer(netto: number, forvantat: number | null): 'exakt' | 'index' | 'nej' {
  if (forvantat == null) return 'nej'
  if (Math.abs(netto - forvantat) <= BELOPP_TOLERANS) return 'exakt'
  if (netto > forvantat && netto <= forvantat * (1 + INDEX_MAX) + BELOPP_TOLERANS) return 'index'
  return 'nej'
}

function hogst(a: Osakerhet, b: Osakerhet): Osakerhet {
  const r = { ingen: 0, lag: 1, hog: 2 }
  return r[a] >= r[b] ? a : b
}

function rensaAnmarkning(s: string | null): string | null {
  if (!s) return null
  const t = s.replace(RE_HALSNING, '').replace(/\s+\n/g, '\n').replace(/\n{2,}/g, '\n').trim()
  return t === '' ? null : t
}

// ---------------------------------------------------------------------------
// Rader och fakturahuvud
// ---------------------------------------------------------------------------

/**
 * invoice_items ur spegelns rader. Radbeloppen är exkl. moms; fakturor med
 * "priser inkl. moms" (radsumman = netto × (1 + moms)) räknas om. Summan av
 * raderna blir alltid exakt fakturans netto (öresavrundning på största raden).
 */
export function byggRader(
  f: SpegelFaktura,
  opts: { slag: Slag; contractId: string | null; rotRut: 'ROT' | 'RUT' | null }
): PortalradInsert[] {
  const sats = momssats(f)
  const radSumma = f.rader.reduce((s, r) => s + radBelopp(r), 0)
  const inklMoms = sats > 0 && Math.abs(radSumma - f.netto * (1 + sats / 100)) <= BELOPP_TOLERANS && Math.abs(radSumma - f.netto) > BELOPP_TOLERANS
  const faktor = inklMoms ? 1 / (1 + sats / 100) : 1

  const rader: PortalradInsert[] = []
  for (const r of f.rader) {
    const belopp = ore(radBelopp(r) * faktor)
    const namn = (r.beskrivning ?? '').trim()
    if (!namn && belopp === 0) continue
    const art = r.artikelnummer ?? null
    const antal = r.antal != null ? Number(r.antal) : belopp !== 0 ? 1 : 0
    const aPris = r.a_pris != null ? ore(Number(r.a_pris) * faktor) : antal ? ore(belopp / antal) : 0
    const premieRad = opts.slag === 'premie' && radSlag(r) === 'premie'
    rader.push({
      article_code: art,
      article_name: namn || 'Fakturarad',
      quantity: antal,
      unit_price: aPris,
      total_price: belopp,
      vat_rate: sats,
      line_kind: art || belopp !== 0 ? (premieRad ? 'premium' : 'service') : null,
      contract_id: premieRad ? opts.contractId : null,
      rot_rut_type: r.husarbete ? opts.rotRut : null,
    })
  }

  // Inga rader med belopp: en rad med hela beloppet (som portalens generiska rad)
  if (!rader.some((r) => r.total_price !== 0) && f.netto !== 0) {
    rader.push({
      article_code: null,
      article_name: f.kredit ? 'Kreditering' : 'Fakturabelopp',
      quantity: 1,
      unit_price: f.netto,
      total_price: f.netto,
      vat_rate: sats,
      line_kind: 'service',
      contract_id: opts.slag === 'premie' ? opts.contractId : null,
      rot_rut_type: null,
    })
  }

  const diff = ore(f.netto - rader.reduce((s, r) => s + r.total_price, 0))
  if (diff !== 0 && Math.abs(diff) <= BELOPP_TOLERANS * 2) {
    const storst = rader.reduce((a, b) => (Math.abs(b.total_price) > Math.abs(a.total_price) ? b : a))
    storst.total_price = ore(storst.total_price + diff)
    if (storst.quantity === 1) storst.unit_price = storst.total_price
  }
  return rader
}

function byggHuvud(
  f: SpegelFaktura,
  ctx: Kontext,
  val: {
    invoiceType: 'contract' | 'adhoc'
    kind: 'premium' | 'adjustment'
    contractId: string | null
    periodStart: string | null
    periodEnd: string | null
    krediterar: string | null
    notes: string | null
    rotRut: 'ROT' | 'RUT' | null
    makulerad?: boolean
  }
): PortalfakturaInsert {
  const k = ctx.kund
  const datum = svenskMidnatt(f.fakturadatum)
  const prefix = `INV-${f.fakturadatum.slice(0, 4)}${f.fakturadatum.slice(5, 7)}`
  return {
    // Bara prefixet räknas: triggern invoices_assign_free_number sätter löpnumret
    invoice_number: `${prefix}-0001`,
    invoice_type: val.invoiceType,
    contract_invoice_kind: val.kind,
    customer_id: k.id,
    // Kundradens avtal (synth-) har inget contract_id, som portalens egna fakturor
    contract_id: val.contractId && !val.contractId.startsWith('synth-') ? val.contractId : null,
    case_id: null,
    case_type: null,
    customer_name: k.company_name ?? `Kund ${f.kundnummer}`,
    customer_email: k.billing_email ?? k.contact_email,
    customer_phone: k.contact_phone,
    customer_address: k.billing_address ?? k.contact_address,
    organization_number: k.organization_number,
    subtotal: ore(f.netto),
    vat_amount: ore(f.moms),
    total_amount: ore(f.totalt),
    status: val.makulerad ? 'cancelled' : 'sent',
    requires_approval: false,
    billing_period_start: val.periodStart,
    billing_period_end: val.periodEnd,
    is_historical: false,
    is_consolidated: false,
    invoice_marking: ctx.fortnoxReferens?.trim() || null,
    notes: val.notes,
    created_at: datum,
    sent_at: datum,
    booked_at: datum,
    fortnox_document_number: String(f.dokumentnummer),
    credited_fortnox_document_number: val.krediterar,
    rot_rut_type: val.rotRut,
  }
}

// ---------------------------------------------------------------------------
// Avtal och period
// ---------------------------------------------------------------------------

interface AvtalVal {
  avtal: AvtalIn | null
  osakerhet: Osakerhet
  skal: string[]
}

function valjAvtal(f: SpegelFaktura, ctx: Kontext): AvtalVal {
  const levande = levandeAvtal(ctx.avtal, f.fakturadatum)
  if (levande.length === 0) {
    return { avtal: null, osakerhet: 'hog', skal: ['Avtalsfaktura men inget levande avtal i portalen'] }
  }
  const traffar = levande.map((c) => ({ c, b: beloppStammer(f.netto, forvantadPremie(c)) }))
  if (levande.length === 1) {
    const { c, b } = traffar[0]
    const skal: string[] = []
    let o: Osakerhet = 'ingen'
    if (b === 'index') skal.push('Beloppet är avtalets premie med indexhöjning')
    if (b === 'nej') {
      o = 'lag'
      skal.push(`Beloppet skiljer från avtalets premie (${forvantadPremie(c) ?? 'saknas'} kr per period)`)
    }
    if (arImporterat(c)) {
      o = hogst(o, 'lag')
      skal.push('Avtalet är inlagt via import')
    }
    return { avtal: c, osakerhet: o, skal }
  }
  const exakta = traffar.filter((t) => t.b === 'exakt')
  const nara = exakta.length > 0 ? exakta : traffar.filter((t) => t.b === 'index')
  if (nara.length === 1) {
    return { avtal: nara[0].c, osakerhet: 'lag', skal: [`${levande.length} avtal gäller, valt på beloppet`] }
  }
  return { avtal: null, osakerhet: 'hog', skal: [`${levande.length} avtal gäller och beloppet pekar inte ut ett`] }
}

interface PeriodVal {
  start: string | null
  end: string | null
  utkast: string | null
  dubblett: string | null
  osakerhet: Osakerhet
  skal: string[]
}

function overlappar(a: { start: string; end: string }, inv: PortalAvtalsfaktura): number {
  if (!inv.billing_period_start) return 0
  return periodOverlapShare(a, { start: inv.billing_period_start, end: inv.billing_period_end ?? inv.billing_period_start })
}

function valjPeriod(f: SpegelFaktura, c: AvtalIn, ctx: Kontext, helkrediterad: boolean): PeriodVal {
  const egna = ctx.avtalsfakturor.filter(
    (i) => i.contract_id === c.id && (i.contract_invoice_kind ?? 'premium') === 'premium' && i.status !== 'cancelled'
  )
  // Perioden: fakturatexten, annars avtalets period. Börjar en ny period inom
  // ledtiden efter fakturadatumet gäller fakturan den (fakturan skickas före
  // periodstart), annars perioden som innehåller fakturadatumet.
  let k: { start: string; end: string; kalla: 'text' | 'avtal' } | null = null
  const text = periodUrText(f)
  if (text) k = { ...text, kalla: 'text' }
  else {
    const pc = { contract_start_date: avtalStart(c), billing_frequency: c.billing_frequency, billing_anchor_month: c.billing_anchor_month, billing_anchor_mode: c.billing_anchor_mode }
    const nu = periodContaining(pc, f.fakturadatum)
    const ledtid = periodStepMonths(c.billing_frequency) === 1 ? LEDTID_MANAD_DAGAR : LEDTID_DAGAR
    const nasta = periodContaining(pc, addDays(f.fakturadatum, ledtid))
    const p = nasta && nasta.periodStart > f.fakturadatum ? nasta : nu
    if (p) k = { start: p.periodStart, end: p.periodEnd, kalla: 'avtal' }
  }
  if (!k) {
    return { start: null, end: null, utkast: null, dubblett: null, osakerhet: 'hog', skal: ['Perioden går inte att avgöra'] }
  }
  const period = k

  // En helkrediterad faktura skapas makulerad och täcker ingen period
  const fakturerad = helkrediterad
    ? undefined
    : egna.find((i) => (LASTA.has(i.status ?? '') || i.is_historical) && overlappar(period, i) >= SAME_PERIOD_SHARE)
  if (fakturerad) {
    const nr = fakturerad.invoice_number ?? fakturerad.id
    return { start: period.start, end: period.end, utkast: null, dubblett: nr, osakerhet: 'hog', skal: [`Perioden finns redan på ${nr} i portalen`] }
  }
  const skal: string[] = []
  if (period.kalla === 'avtal') skal.push('Perioden härledd ur avtalet (ingen periodtext på fakturan)')
  const utkast = helkrediterad ? undefined : egna.find((i) => EDITABLE_STATUSES.has(i.status ?? '') && overlappar(period, i) > 0)
  return {
    start: period.start,
    end: period.end,
    utkast: utkast ? (utkast.invoice_number ?? utkast.id) : null,
    dubblett: null,
    osakerhet: period.kalla === 'text' ? 'ingen' : 'lag',
    skal,
  }
}

// ---------------------------------------------------------------------------
// Byggfunktionen
// ---------------------------------------------------------------------------

/** Bygger förslaget för en Fortnox-faktura som saknas i invoices. */
export function byggPortalfaktura(f: SpegelFaktura, ctx: Kontext): Forslag {
  const rotRut = f.skattereduktion === 'rot' ? 'ROT' : f.skattereduktion === 'rut' ? 'RUT' : null
  const enhet = !!ctx.kund.parent_customer_id
  const bas = {
    dokumentnummer: f.dokumentnummer,
    kundnummer: f.kundnummer,
    customer_id: ctx.kund.id,
    enhet,
    fakturadatum: f.fakturadatum,
    netto: ore(f.netto),
    kredit: f.kredit,
  }
  const skal: string[] = []
  if (enhet) skal.push('Enhet med eget kundnummer: fakturan läggs på enheten')
  const notesBas = rensaAnmarkning(f.anmarkning)

  if (f.kredit) return byggKredit(f, ctx, { bas, skal, rotRut, notesBas })

  const { slag, blandad } = fakturansSlag(f)
  let osakerhet: Osakerhet = 'ingen'
  if (blandad) {
    osakerhet = 'lag'
    skal.push('Fakturan blandar avtal och arbete: slaget valt efter största beloppet')
  }
  const helkrediterad = !!ctx.krediteradAv && Math.abs(ctx.krediteradAv.netto) + BELOPP_TOLERANS >= Math.abs(f.netto)
  if (ctx.krediteradAv) {
    skal.push(
      helkrediterad
        ? `Krediteras helt av Fortnox ${ctx.krediteradAv.dokumentnummer}: skapas makulerad och räknas inte`
        : `Delkrediteras av Fortnox ${ctx.krediteradAv.dokumentnummer}`
    )
  }
  // Portalens sätt: krediten är en notering på den krediterade fakturan
  const notes = helkrediterad
    ? [`Krediterad i sin helhet i Fortnox med kreditfaktura ${ctx.krediteradAv?.dokumentnummer}.`, notesBas].filter(Boolean).join('\n')
    : notesBas
  // Makulerad räknas aldrig: osäkerheten om kopplingen påverkar inga tal
  const tak = (o: Osakerhet): Osakerhet => (helkrediterad && o === 'hog' ? 'lag' : o)

  if (slag === 'premie') {
    const val = valjAvtal(f, ctx)
    skal.push(...val.skal)
    osakerhet = tak(hogst(osakerhet, val.osakerhet))
    if (val.avtal) {
      if (val.avtal.syntetiskt) skal.push('Avtalet ligger på kundraden: contract_id tomt som på portalens egna fakturor för kunden')
      const p = valjPeriod(f, val.avtal, ctx, helkrediterad)
      skal.push(...p.skal)
      osakerhet = tak(hogst(osakerhet, p.osakerhet))
      if (p.utkast) {
        return {
          ...bas, slag, atgard: 'koppla_utkast', koppling: 'avtal', contract_id: val.avtal.id,
          period_start: p.start, period_end: p.end, utkast: p.utkast, osakerhet,
          skal: [...skal, `Utkastet ${p.utkast} gäller perioden: koppla utkastet till Fortnox-fakturan i stället`],
          invoice: null, items: [],
        }
      }
      const items = byggRader(f, { slag, contractId: val.avtal.syntetiskt ? null : val.avtal.id, rotRut })
      const invoice = byggHuvud(f, ctx, {
        invoiceType: 'contract', kind: 'premium', contractId: val.avtal.id,
        periodStart: p.start, periodEnd: p.end, krediterar: null,
        notes, rotRut, makulerad: helkrediterad,
      })
      return {
        ...bas, slag, atgard: 'skapa', koppling: 'avtal', contract_id: val.avtal.id,
        period_start: p.start, period_end: p.end, utkast: null, osakerhet, skal, invoice, items,
      }
    }
    skal.push('Skapas som merförsäljning på kunden')
  }

  // Merförsäljning: tillägg och arbete, eller premie utan säkert avtal
  const ettAvtal = levandeAvtal(ctx.avtal, f.fakturadatum)
  const contractId = slag === 'tillagg' && ettAvtal.length === 1 && !ettAvtal[0].syntetiskt ? ettAvtal[0].id : null
  const periodStart = `${f.fakturadatum.slice(0, 7)}-01`
  const items = byggRader(f, { slag: slag === 'premie' ? 'arbete' : slag, contractId, rotRut })
  const invoice = byggHuvud(f, ctx, {
    invoiceType: 'adhoc', kind: 'premium', contractId,
    periodStart, periodEnd: lastOfMonth(f.fakturadatum), krediterar: null,
    notes, rotRut, makulerad: helkrediterad,
  })
  return {
    ...bas, slag, atgard: 'skapa', koppling: slag === 'tillagg' ? 'tillagg' : 'merforsaljning',
    contract_id: contractId, period_start: periodStart, period_end: lastOfMonth(f.fakturadatum),
    utkast: null, osakerhet: tak(osakerhet), skal, invoice, items,
  }
}

function byggKredit(
  f: SpegelFaktura,
  ctx: Kontext,
  a: {
    bas: Omit<Forslag, 'slag' | 'atgard' | 'koppling' | 'contract_id' | 'period_start' | 'period_end' | 'utkast' | 'osakerhet' | 'skal' | 'invoice' | 'items'>
    skal: string[]
    rotRut: 'ROT' | 'RUT' | null
    notesBas: string | null
  }
): Forslag {
  const { bas, skal, rotRut } = a
  const k = ctx.kredit
  const orig = k?.original ?? null
  const hel = !!orig && Math.abs(f.netto) + BELOPP_TOLERANS >= Math.abs(orig.netto)
  const tom = (koppling: Koppling, osakerhet: Osakerhet, extra: string[]): Forslag => ({
    ...bas, slag: 'arbete', atgard: 'hoppa_over', koppling, contract_id: null, period_start: null, period_end: null,
    utkast: null, osakerhet, skal: [...skal, ...extra], invoice: null, items: [],
  })

  // Vad krediten ska likna: originalet i portalen, originalets förslag, annars merförsäljning
  let mall: { contractId: string | null; premie: boolean; start: string | null; end: string | null } = {
    contractId: null, premie: false, start: null, end: null,
  }
  let osakerhet: Osakerhet = 'ingen'

  if (k?.originalIPortalen) {
    const o = k.originalIPortalen
    if (o.status === 'cancelled') {
      return tom('kredit_via_original', 'ingen', [`Originalet ${o.invoice_number ?? orig?.dokumentnummer} är redan makulerat i portalen: krediten skapas inte`])
    }
    skal.push(`Krediterar ${o.invoice_number ?? orig?.dokumentnummer} som står som ${o.status ?? 'okänd'} i portalen`)
    mall = {
      contractId: o.contract_id,
      premie: o.invoice_type === 'contract' && (o.contract_invoice_kind ?? 'premium') === 'premium',
      start: o.billing_period_start,
      end: o.billing_period_end,
    }
  } else if (k?.originalForslag) {
    const o = k.originalForslag
    if (hel && o.atgard !== 'hoppa_over') {
      return tom('kredit_via_original', o.osakerhet, [
        `Krediterar Fortnox ${o.dokumentnummer} helt. Originalet ${o.atgard === 'skapa' ? 'skapas makulerat' : 'kopplas och synken makulerar det'}: krediten skapas inte`,
      ])
    }
    osakerhet = hogst(osakerhet, o.osakerhet)
    skal.push(`Delkredit av Fortnox ${o.dokumentnummer}`)
    mall = { contractId: o.contract_id, premie: o.koppling === 'avtal', start: o.period_start, end: o.period_end }
  } else {
    osakerhet = 'lag'
    skal.push(orig ? `Originalet Fortnox ${orig.dokumentnummer} finns varken i portalen eller bland de saknade` : 'Originalfakturan hittas inte i spegeln')
  }

  const radAvtal = mall.contractId && !mall.contractId.startsWith('synth-') ? mall.contractId : null
  const items = byggRader(f, { slag: mall.premie ? 'premie' : 'arbete', contractId: radAvtal, rotRut })
  const periodStart = mall.premie ? mall.start : `${f.fakturadatum.slice(0, 7)}-01`
  const periodEnd = mall.premie ? mall.end : lastOfMonth(f.fakturadatum)
  const krediterar = orig ? String(orig.dokumentnummer) : null
  const notes = [krediterar ? `Kreditering av Fortnox ${krediterar}` : 'Kreditering', a.notesBas].filter(Boolean).join('\n')
  const invoice = byggHuvud(f, ctx, {
    invoiceType: mall.premie ? 'contract' : 'adhoc',
    // Justering: överlappsvakten och periodindexet gäller inte, slaget räknas som premie
    kind: mall.premie ? 'adjustment' : 'premium',
    contractId: mall.contractId,
    periodStart,
    periodEnd,
    krediterar,
    notes,
    rotRut,
  })
  return {
    ...bas, slag: mall.premie ? 'premie' : 'arbete', atgard: 'skapa', koppling: 'kredit',
    contract_id: mall.contractId, period_start: periodStart, period_end: periodEnd, utkast: null,
    osakerhet, skal, invoice, items,
  }
}

// ---------------------------------------------------------------------------
// Alla saknade fakturor
// ---------------------------------------------------------------------------

export interface Underlag {
  /** Fortnox-fakturor som saknas i invoices och tillhör en kund i portalen, ej makulerade */
  saknade: SpegelFaktura[]
  /** Hela spegeln (även matchade) för att hitta krediters original */
  spegel: Pick<SpegelFaktura, 'dokumentnummer' | 'netto' | 'kreditreferens' | 'kredit' | 'makulerad'>[]
  kundPerNummer: Map<string, KundIn>
  /** Avtal per kund-id (kundens egna och huvudkontorets som täcker enheten) */
  avtalPerKund: Map<string, AvtalIn[]>
  avtalsfakturor: PortalAvtalsfaktura[]
  /** Portalens fakturor per Fortnox-nummer (fortnox_document_number, F-nummer eller nummer) */
  portalPerNummer: Map<string, PortalOriginal>
  fortnoxReferens?: Map<number, string | null>
}

/**
 * Förslag för alla saknade fakturor. Fakturor före krediter, i datumordning,
 * så att en kredit ser originalets förslag och två fakturor för samma avtal
 * inte får samma period.
 */
export function byggAlla(u: Underlag): Forslag[] {
  const ordning = [...u.saknade].sort(
    (a, b) => Number(a.kredit) - Number(b.kredit) || a.fakturadatum.localeCompare(b.fakturadatum) || a.dokumentnummer - b.dokumentnummer
  )
  // Original per kreditfaktura: originalets kreditreferens pekar på krediten
  const originalPerKredit = new Map<number, { dokumentnummer: number; netto: number }>()
  for (const s of u.spegel) {
    if (!s.kredit && !s.makulerad && s.kreditreferens) originalPerKredit.set(s.kreditreferens, { dokumentnummer: s.dokumentnummer, netto: s.netto })
  }
  const kreditNetto = new Map(u.spegel.filter((s) => s.kredit && !s.makulerad).map((s) => [s.dokumentnummer, s.netto]))

  const avtalsfakturor = [...u.avtalsfakturor]
  const perNummer = new Map<number, Forslag>()
  const ut: Forslag[] = []
  for (const f of ordning) {
    const kund = u.kundPerNummer.get(f.kundnummer)
    if (!kund) continue
    const ctx: Kontext = {
      kund,
      avtal: u.avtalPerKund.get(kund.id) ?? [],
      avtalsfakturor,
      fortnoxReferens: u.fortnoxReferens?.get(f.dokumentnummer) ?? null,
    }
    if (f.kredit) {
      const orig = originalPerKredit.get(f.dokumentnummer) ?? null
      ctx.kredit = {
        original: orig,
        originalIPortalen: orig ? u.portalPerNummer.get(String(orig.dokumentnummer)) ?? null : null,
        originalForslag: orig ? perNummer.get(orig.dokumentnummer) ?? null : null,
      }
    } else if (f.kreditreferens && kreditNetto.has(f.kreditreferens)) {
      ctx.krediteradAv = { dokumentnummer: f.kreditreferens, netto: kreditNetto.get(f.kreditreferens) as number }
    }
    const forslag = byggPortalfaktura(f, ctx)
    perNummer.set(f.dokumentnummer, forslag)
    ut.push(forslag)
    // Nästa faktura för samma avtal ser perioden som fakturerad
    if (
      forslag.atgard === 'skapa' &&
      forslag.invoice?.invoice_type === 'contract' &&
      forslag.invoice.contract_invoice_kind === 'premium' &&
      forslag.invoice.status !== 'cancelled'
    ) {
      avtalsfakturor.push({
        id: `fortnox-${f.dokumentnummer}`,
        invoice_number: `Fortnox ${f.dokumentnummer}`,
        contract_id: forslag.contract_id,
        status: 'sent',
        billing_period_start: forslag.period_start,
        billing_period_end: forslag.period_end,
        is_historical: false,
        fortnox_document_number: String(f.dokumentnummer),
        contract_invoice_kind: 'premium',
      })
    }
  }
  return ut
}

/** Får förslaget skrivas? Hög osäkerhet skrivs bara när det uttryckligen tillåts. */
export function skaSkrivas(f: Forslag, opts: { medOsakra?: boolean } = {}): boolean {
  if (f.atgard !== 'skapa' || !f.invoice) return false
  return f.osakerhet !== 'hog' || !!opts.medOsakra
}
