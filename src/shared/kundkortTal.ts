// src/shared/kundkortTal.ts
//
// EN källa för kundkortets tal: fakturor, intäkter, datum, antal och Att göra.
// BYGGPLAN kundkort 3, avsnitt 3.3 och etapp 1. Rena funktioner utan
// databas och utan React, så att Fakturering, Intäkter, Översikt, huvudet
// och trädet aldrig visar olika siffror för samma kund.
//
// Beslut 2026-12-21 (Christian):
//   - Avtalsintäkt är bara årspremien. Tilläggsstationer och arbete utöver
//     avtalet är merförsäljning.
//   - En faktura räknas som fakturerad först när den är skickad. Utkast och
//     fakturor som väntar på godkännande är "Väntar" och räknas aldrig som
//     fakturerat eller intäkt.
//   - Datum skrivs ÅÅÅÅ-MM-DD.
//
// Intäktsregeln för ärenden (flyttad hit från utils/customerRevenue.ts):
// intäkt är UTFÖRT arbete. Statusen är bara tillförlitlig för ärenden skapade
// i portalen. Företagsärendena slutade uppdateras när ClickUp avvecklades, så
// alla företagsärenden före juni 2026 räknas som utförda. Borttagna ärenden är
// aldrig intäkt.

import type {
  RecordBillingItem,
  RecordCase,
  RecordContract,
  RecordContractSite,
  RecordInvoice,
} from '../hooks/useCustomerRecord'
import { isEndedContract, todayKey } from '../utils/contractLifecycle'
import { sessionLateness } from '../utils/caseCategory'
import { nastaSistaUppsagningsdag } from './avtalsTidslinje'
import { UPPGIFTENS_AVSNITT, WORK_ITEM_TITLE, sortWorkItems, type ContractWorkItem, type WorkItemKind } from './contractWorkItems'
import { GRUPPENS_AVSNITT, type AvsnittId, type FaktureringUnder, type Installningsgrupp } from './kundkortUrl'
import { addDaysIso } from './contractPlanner'
import { exactPeriodAt, exactPeriodIndexContaining, isStartDayMode } from './contractPeriods'

// ---------------------------------------------------------------------------
// Datum
// ---------------------------------------------------------------------------

const SE_DATUM = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Dagens datum i svensk tid, ÅÅÅÅ-MM-DD. */
export function idag(): string {
  return todayKey()
}

/**
 * ÅÅÅÅ-MM-DD. Ett rent datum lämnas som det är (ingen tidszonsomräkning), en
 * tidsstämpel räknas om till svensk tid. Tom sträng när datum saknas.
 */
export function datum(iso: string | null | undefined): string {
  if (!iso) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return SE_DATUM.format(d)
}

type AvtalDatum = Pick<
  RecordContract,
  'contract_start_date' | 'contract_end_date' | 'notice_period_months' | 'terminated_at' | 'effective_end_date'
> & {
  start_date?: string | null
  renewal_mode?: string | null
  contract_length?: string | null
  option_decision_deadline?: string | null
  billing_anchor_month?: number | null
  billing_anchor_mode?: string | null
  billing_frequency?: string | null
}

/**
 * Nästa sista uppsägningsdag. ALLTID nastaSistaUppsagningsdag (samma som
 * Löptid och uppsägningsrutan). null för option, fast avtalstid, uppsagda
 * avtal och avtal utan bindningstid.
 */
export function sistaUppsagningsdag(c: AvtalDatum, today: string = idag()): string | null {
  return nastaSistaUppsagningsdag(
    {
      contract_start_date: c.contract_start_date ?? c.start_date ?? null,
      contract_end_date: c.contract_end_date ?? null,
      notice_period_months: c.notice_period_months ?? null,
      renewal_mode: c.renewal_mode ?? null,
      terminated_at: c.terminated_at ?? null,
      contract_length: c.contract_length ?? null,
    },
    today
  )
}

/** Optionsavtal: sista dag att besluta om optionen, annars null. */
export function beslutOmOptionSenast(c: AvtalDatum): string | null {
  if (c.renewal_mode !== 'option' || c.terminated_at) return null
  return c.option_decision_deadline ? datum(c.option_decision_deadline) : null
}

/**
 * Avtalstidens sista dag. contract_end_date lagras som periodskiftet
 * (exklusivt), så sista dagen är dagen före. Ett satt slutdatum vid
 * uppsägning (effective_end_date) är redan sista dagen.
 */
export function avtaletsSistaDag(c: Pick<AvtalDatum, 'contract_end_date' | 'effective_end_date'>): string | null {
  if (c.effective_end_date) return datum(c.effective_end_date)
  if (!c.contract_end_date) return null
  return addDaysIso(datum(c.contract_end_date), -1)
}

/**
 * Dagen då innevarande avtalsår började, ÅÅÅÅ-MM-DD. Följer samma regel som
 * fakturorna: exakt avtalsdag (billing_anchor_mode = 'start_day') räknar från
 * startdagen, annars börjar året den 1:a i ankarmånaden (billing_anchor_month,
 * startmånaden när den saknas). null utan startdatum.
 */
export function avtalsaretBorjar(c: AvtalDatum, today: string = idag()): string | null {
  const start = c.contract_start_date ?? c.start_date ?? null
  if (!start) return null
  const ref = today < start ? start : today
  if (isStartDayMode({ billing_anchor_mode: c.billing_anchor_mode ?? null, contract_start_date: start })) {
    return exactPeriodAt(start, 12, exactPeriodIndexContaining(start, 12, ref)).periodStart
  }
  const anchor = c.billing_anchor_month ?? Number(start.slice(5, 7))
  const mm = String(anchor).padStart(2, '0')
  const year = Number(ref.slice(0, 4))
  const candidate = `${year}-${mm}-01`
  return candidate <= ref ? candidate : `${year - 1}-${mm}-01`
}

// ---------------------------------------------------------------------------
// Fakturor
// ---------------------------------------------------------------------------

/** Vad fakturan avser. Premie = avtalsintäkt, tillägg och arbete = merförsäljning. */
export type FakturaSlag = 'premie' | 'tillagg' | 'arbete'
export type FakturaLage = 'utkast' | 'skickad' | 'delbetald' | 'betald' | 'forfallen' | 'makulerad'
export type FakturaUrsprung = 'portalen' | 'fortnox_import' | 'import_antagande' | 'underlag'

type FakturaIn = Pick<
  RecordInvoice,
  | 'id'
  | 'customer_id'
  | 'case_id'
  | 'invoice_type'
  | 'invoice_number'
  | 'status'
  | 'subtotal'
  | 'total_amount'
  | 'billing_period_start'
  | 'is_historical'
  | 'due_date'
  | 'created_at'
> &
  Partial<Pick<RecordInvoice, 'contract_invoice_kind' | 'balance_due' | 'fortnox_document_number' | 'sent_at'>>

const TILLAGG_KINDS = ['equipment', 'equipment_monthly', 'equipment_gap']

/** Statusar där fakturan nått kunden och alltså kan förfalla. */
const SKICKADE = ['sent', 'invoiced', 'booked', 'overdue']

export function fakturaSlag(inv: Pick<FakturaIn, 'invoice_type' | 'contract_invoice_kind'>): FakturaSlag {
  if ((inv.invoice_type ?? '') !== 'contract') return 'arbete'
  return TILLAGG_KINDS.includes(inv.contract_invoice_kind ?? 'premium') ? 'tillagg' : 'premie'
}

/**
 * Fakturans läge. Förfallen kräver att fakturan är SKICKAD: en faktura som
 * väntar på godkännande har aldrig nått kunden, hur gammalt förfallodatumet
 * än är. Fortnox-saldot 0 betyder betald även om statusen hängt kvar.
 */
export function fakturaLage(inv: FakturaIn, today: string = idag()): FakturaLage {
  const s = (inv.status ?? '').toLowerCase()
  if (s === 'cancelled') return 'makulerad'
  if (s === 'paid') return 'betald'
  const balance = inv.balance_due != null ? Number(inv.balance_due) : null
  if (balance === 0) return 'betald'
  if (SKICKADE.includes(s)) {
    if (s === 'overdue' || (inv.due_date && inv.due_date < today)) return 'forfallen'
    return balance != null && balance > 0 && balance < Number(inv.total_amount ?? 0) ? 'delbetald' : 'skickad'
  }
  return 'utkast'
}

/** Bara F-nummer är hämtade ur Fortnox. Övrig historik skapades av importen som antagande. */
export function fakturaUrsprung(inv: Pick<FakturaIn, 'is_historical' | 'invoice_number'>): FakturaUrsprung {
  if (!inv.is_historical) return 'portalen'
  return (inv.invoice_number ?? '').startsWith('F-') ? 'fortnox_import' : 'import_antagande'
}

/** Har fakturan nått kunden (skickad, delbetald, betald eller förfallen)? */
export function arFakturerad(lage: FakturaLage): boolean {
  return lage === 'skickad' || lage === 'delbetald' || lage === 'betald' || lage === 'forfallen'
}

/** Kvar att betala exkl. moms när Fortnox-saldot är känt, annars null. */
export function kvarExMoms(inv: FakturaIn): number | null {
  const balance = inv.balance_due != null ? Number(inv.balance_due) : null
  const total = Number(inv.total_amount ?? 0)
  const subtotal = Number(inv.subtotal ?? 0)
  if (balance == null || balance <= 0 || total <= 0) return null
  return Math.round(balance * (subtotal / total) * 100) / 100
}

/** Fakturadatum: när fakturan skickades, annars periodens start, annars när den skapades. */
export function fakturadatum(inv: Pick<FakturaIn, 'sent_at' | 'billing_period_start' | 'created_at'>): string {
  return datum(inv.sent_at ?? inv.billing_period_start ?? inv.created_at)
}

export interface FakturaSummor {
  /** Skickat, delbetalt, betalt och förfallet. Aldrig utkast eller makulerat. */
  fakturerat: number
  premie: number
  tillagg: number
  arbete: number
  /** tillägg + arbete */
  merforsaljning: number
  /** Utkast och fakturor som väntar på godkännande */
  vantar: number
  vantarAntal: number
  /** Kvar att betala på förfallna fakturor */
  forfallet: number
  forfallnaAntal: number
  /** Fakturerat som är importerad historik (F-nummer och importens antaganden) */
  historik: number
  /** Varav F-nummer hämtade ur Fortnox */
  fortnox: number
  antal: number
}

export function summeraFakturor(invoices: FakturaIn[], today: string = idag()): FakturaSummor {
  const s: FakturaSummor = {
    fakturerat: 0, premie: 0, tillagg: 0, arbete: 0, merforsaljning: 0, vantar: 0, vantarAntal: 0,
    forfallet: 0, forfallnaAntal: 0, historik: 0, fortnox: 0, antal: 0,
  }
  for (const inv of invoices) {
    const lage = fakturaLage(inv, today)
    const belopp = Number(inv.subtotal ?? 0)
    if (lage === 'utkast') {
      s.vantar += belopp
      s.vantarAntal += 1
      continue
    }
    if (!arFakturerad(lage)) continue
    s.fakturerat += belopp
    s.antal += 1
    s[fakturaSlag(inv)] += belopp
    const ursprung = fakturaUrsprung(inv)
    if (ursprung !== 'portalen') s.historik += belopp
    if (ursprung === 'fortnox_import') s.fortnox += belopp
    if (lage === 'forfallen') {
      s.forfallet += kvarExMoms(inv) ?? belopp
      s.forfallnaAntal += 1
    }
  }
  s.merforsaljning = s.tillagg + s.arbete
  return s
}

/** Senaste fakturan som nått kunden, efter fakturadatum, oavsett ursprung. */
export function senasteFaktura<T extends FakturaIn>(invoices: T[], today: string = idag()): { faktura: T; datum: string } | null {
  let best: { faktura: T; datum: string } | null = null
  for (const inv of invoices) {
    if (!arFakturerad(fakturaLage(inv, today))) continue
    const d = fakturadatum(inv)
    if (!best || d > best.datum) best = { faktura: inv, datum: d }
  }
  return best
}

// ---------------------------------------------------------------------------
// Intäkter
// ---------------------------------------------------------------------------

/** Ärendestatusar som betyder att arbetet är utfört. */
const DONE_STATUSES = ['avslutat', 'stängt', 'stangt']
/** Aldrig intäkt, oavsett ålder. */
const CANCELLED_STATUSES = ['borttaget', 'makulerat']
/** Efter detta datum speglar företagsärendens status verkligheten igen. */
const CLICKUP_CUTOFF = '2026-06-01'

export function arendeUtfort(c: Pick<RecordCase, 'status' | 'completed_date' | 'origin' | 'created_at'>): boolean {
  if (CANCELLED_STATUSES.includes((c.status ?? '').toLowerCase())) return false
  if (c.completed_date) return true
  if (DONE_STATUSES.includes((c.status ?? '').toLowerCase())) return true
  if (c.origin === 'business' && c.created_at < CLICKUP_CUTOFF) return true
  return false
}

export function arendeBorttaget(c: Pick<RecordCase, 'status'>): boolean {
  return CANCELLED_STATUSES.includes((c.status ?? '').toLowerCase())
}

/**
 * Underlagsradens slag efter artikeln: "Historisk avtalsfaktura" och premier
 * är årspremie, tilläggsstationer är tillägg, allt annat (sanering,
 * inspektion, engångsfakturor) är arbete utöver avtalet.
 */
export function underlagSlag(b: Pick<RecordBillingItem, 'article_name'> & { case_id?: string | null }): FakturaSlag {
  const namn = (b.article_name ?? '').toLowerCase()
  if (namn.includes('tilläggsstation') || namn.includes('tillägg')) return 'tillagg'
  if (b.case_id) return 'arbete'
  if (namn.includes('avtalsfaktura') || namn.includes('årspremie') || namn.includes('premie')) return 'premie'
  return 'arbete'
}

export interface IntaktsPost {
  id: string
  slag: FakturaSlag
  /** Belopp ex moms */
  amount: number
  /** Datum intäkten hör till */
  date: string
  label: string
  /** Kundraden intäkten hör till, styr fördelningen per enhet */
  customerId: string
  /** Importerad historik (Fortnox, importen, underlag eller ärenden före portalen) */
  historical: boolean
  source: 'invoice' | 'case' | 'billing_item'
  reference: string | null
}

export interface IntaktsSummor {
  total: number
  premie: number
  tillagg: number
  arbete: number
  /** tillägg + arbete */
  merforsaljning: number
  historik: number
  /** Ärenden före portalen utan faktura */
  arenden: number
  /** Underlagsrader utan faktura */
  underlag: number
  antal: number
}

export interface IntaktsUnderlag {
  invoices: FakturaIn[]
  cases: Array<Pick<RecordCase, 'id' | 'customer_id' | 'case_number' | 'title' | 'status' | 'completed_date' | 'origin' | 'created_at' | 'scheduled_start' | 'price'> & { legacy_archived_at?: string | null }>
  billingItems: Array<Pick<RecordBillingItem, 'id' | 'customer_id' | 'billing_period_start' | 'article_name' | 'total_price' | 'status' | 'invoice_number' | 'fortnox_document_number'> & { case_id?: string | null }>
  fallbackCustomerId: string
  today?: string
}

/**
 * Underlagsrader som aldrig blev en faktura i portalen. En rad hör till en
 * faktura (och räknas då inte själv) när någon faktura, även makulerad, har
 * samma kund och periodstart, samma fakturanummer (också som F-nummer) eller
 * samma Fortnox-dokument. Makulerade räknas med eftersom underlag till en
 * makulerad faktura inte är fakturerat (WBAB 2026-09: pro rata-rader).
 */
export function underlagUtanFaktura<B extends IntaktsUnderlag['billingItems'][number]>(
  billingItems: B[],
  invoices: Pick<FakturaIn, 'customer_id' | 'billing_period_start' | 'invoice_number' | 'fortnox_document_number'>[]
): B[] {
  const periodKeys = new Set(invoices.map((i) => `${i.customer_id}|${(i.billing_period_start ?? '').slice(0, 10)}`))
  const numbers = new Set(invoices.map((i) => i.invoice_number).filter((x): x is string => !!x))
  const docs = new Set(invoices.map((i) => i.fortnox_document_number).filter((x): x is string => !!x))
  return billingItems.filter((b) => {
    if (!['paid', 'invoiced', 'sent'].includes(b.status ?? '')) return false
    if (Number(b.total_price ?? 0) === 0) return false
    if (periodKeys.has(`${b.customer_id}|${(b.billing_period_start ?? '').slice(0, 10)}`)) return false
    if (b.invoice_number && (numbers.has(b.invoice_number) || numbers.has(`F-${b.invoice_number}`) || docs.has(b.invoice_number))) return false
    if (b.fortnox_document_number && (docs.has(b.fortnox_document_number) || numbers.has(`F-${b.fortnox_document_number}`))) return false
    return true
  })
}

/**
 * Kundens intäkter: fakturerat (aldrig utkast eller makulerat) + underlag
 * utan faktura + utförda ärenden före portalen utan faktura.
 *
 * Beloppsspärren: ett ärende med samma belopp som en faktura hos kunden är
 * samma pengar (säljärendet bär premien som sedan faktureras separat).
 * Arkiverade ClickUp-ärenden (legacy_archived_at) räknas aldrig.
 */
export function intakter(input: IntaktsUnderlag): { poster: IntaktsPost[]; summor: IntaktsSummor; fakturor: FakturaSummor } {
  const today = input.today ?? idag()
  const { invoices, cases, billingItems, fallbackCustomerId } = input
  const poster: IntaktsPost[] = []

  for (const inv of invoices) {
    if (!arFakturerad(fakturaLage(inv, today))) continue
    poster.push({
      id: inv.id,
      slag: fakturaSlag(inv),
      amount: Number(inv.subtotal ?? 0),
      date: inv.billing_period_start ?? fakturadatum(inv),
      label: inv.invoice_number ?? 'Faktura',
      customerId: inv.customer_id,
      historical: !!inv.is_historical,
      source: 'invoice',
      reference: inv.invoice_number,
    })
  }

  for (const b of underlagUtanFaktura(billingItems, invoices)) {
    poster.push({
      id: b.id,
      slag: underlagSlag(b),
      amount: Number(b.total_price ?? 0),
      date: b.billing_period_start,
      label: b.invoice_number ? (/^\d+$/.test(b.invoice_number) ? `F-${b.invoice_number}` : b.invoice_number) : (b.article_name ?? 'Historisk faktura'),
      customerId: b.customer_id,
      historical: true,
      source: 'billing_item',
      reference: b.fortnox_document_number ?? b.invoice_number,
    })
  }

  // Spärrarna gäller alla fakturor som inte är makulerade, även utkast: ett
  // ärende som blivit ett utkast är på väg att faktureras, inte gjort utanför portalen.
  const live = invoices.filter((i) => (i.status ?? '') !== 'cancelled')
  const invoicedCaseIds = new Set(live.map((i) => i.case_id).filter(Boolean))
  const invoiceAmounts = new Set(live.map((i) => Math.round(Number(i.subtotal ?? 0))))
  for (const c of cases) {
    if (c.legacy_archived_at) continue
    const amount = Number(c.price ?? 0)
    if (amount <= 0) continue
    if (!arendeUtfort(c)) continue
    if (invoicedCaseIds.has(c.id)) continue
    if (invoiceAmounts.has(Math.round(amount))) continue
    poster.push({
      id: c.id,
      slag: 'arbete',
      amount,
      date: c.completed_date ?? c.scheduled_start ?? c.created_at,
      label: c.case_number ?? c.title,
      customerId: c.customer_id ?? fallbackCustomerId,
      historical: true,
      source: 'case',
      reference: c.case_number,
    })
  }

  poster.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  return { poster, summor: summeraIntakter(poster), fakturor: summeraFakturor(invoices, today) }
}

export function summeraIntakter(poster: IntaktsPost[]): IntaktsSummor {
  const s: IntaktsSummor = { total: 0, premie: 0, tillagg: 0, arbete: 0, merforsaljning: 0, historik: 0, arenden: 0, underlag: 0, antal: poster.length }
  for (const p of poster) {
    s.total += p.amount
    s[p.slag] += p.amount
    if (p.historical) s.historik += p.amount
    if (p.source === 'case') s.arenden += p.amount
    if (p.source === 'billing_item') s.underlag += p.amount
  }
  s.merforsaljning = s.tillagg + s.arbete
  return s
}

// ---------------------------------------------------------------------------
// Antal
// ---------------------------------------------------------------------------

export interface EnhetsAntal {
  regioner: number
  /** Vanliga enheter, aldrig regioner */
  enheter: number
  /** Alla kundrader under huvudkontoret */
  totalt: number
}

/** Regioner räknas aldrig som enheter. Regioner finns bara hos regionskunder. */
export function raknaEnheter(
  root: { is_regional?: boolean | null },
  units: Array<{ is_regional?: boolean | null }>
): EnhetsAntal {
  const regioner = root.is_regional ? units.filter((u) => u.is_regional).length : 0
  return { regioner, enheter: units.length - regioner, totalt: units.length }
}

/** Samma regel när bara id:n och en regionsfråga finns (trädet). */
export function raknaEnheterAvId(ids: string[], arRegion: ((id: string) => boolean) | null | undefined): EnhetsAntal {
  const regioner = arRegion ? ids.filter((id) => arRegion(id)).length : 0
  return { regioner, enheter: ids.length - regioner, totalt: ids.length }
}

/** Samma regel när bara antalen finns (huvudet). */
export function raknaEnheterAvAntal(regionskund: boolean, antalRader: number, antalRegioner: number): EnhetsAntal {
  const regioner = regionskund ? Math.min(antalRegioner, antalRader) : 0
  return { regioner, enheter: antalRader - regioner, totalt: antalRader }
}

type AvtalForEnhet = Pick<RecordContract, 'id' | 'customer_id' | 'status' | 'template_id' | 'oneflow_contract_id' | 'effective_end_date' | 'contract_end_date' | 'terminated_at'> & {
  covers_all_sites?: boolean | null
  billing_active?: boolean | null
}

function arImporterat(c: Pick<AvtalForEnhet, 'template_id' | 'oneflow_contract_id'>): boolean {
  return c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')
}

/**
 * Avtalen som gäller för en enhet: avtal där enheten själv är kund, levande
 * avtal som täcker alla enheter (covers_all_sites) och levande avtal där
 * enheten har en aktiv omfattningsrad (contract_sites). Samma regel som
 * coveredByContracts i useCustomerRecord.
 */
export function avtalForEnhet<C extends AvtalForEnhet>(
  unit: { id: string },
  contracts: C[],
  contractSites: Array<Pick<RecordContractSite, 'contract_id' | 'customer_id' | 'active_to'>> = [],
  today: string = idag()
): C[] {
  const out = new Map<string, C>()
  for (const c of contracts) if (c.customer_id === unit.id) out.set(c.id, c)
  const live = contracts.filter(
    (c) => (c.status as string) !== 'trashed' && !arImporterat(c) && !isEndedContract(c as Parameters<typeof isEndedContract>[0], today)
  )
  for (const c of live) if (c.covers_all_sites) out.set(c.id, c)
  const liveById = new Map(live.map((c) => [c.id, c]))
  for (const cs of contractSites) {
    if (cs.customer_id !== unit.id) continue
    if (cs.active_to && cs.active_to < today) continue
    const c = liveById.get(cs.contract_id)
    if (c) out.set(c.id, c)
  }
  return Array.from(out.values())
}

// ---------------------------------------------------------------------------
// Att göra (etapp 5, BYGGPLAN 3.3)
// ---------------------------------------------------------------------------
//
// En lista som slår ihop fyra källor så att inget står två gånger:
//   1. arbetslistan (contract_work_items) och det trädet ser per enhet
//      (saknar schema, inte etablerad)
//   2. avtalets kompletthet (computeCompleteness, contractCompleteness.ts)
//   3. Kräver handling för kontroller: bokade kontrollbesök som passerat
//      utan avslut (samma predikat som ContractCasesSection, sessionLateness)
//   4. anteckningar med passerad uppföljning (noteTodos i kundkort2/notes.ts)
//
// Varje rad har en nyckel per sak och avtal. Samma sak från flera källor
// blir EN rad (tillägg att besluta från arbetslistan och komplettheten,
// fakturan att skapa och perioden utan faktura, avtalsdagen och
// faktureringsvillkoren, enheter utan schema från trädet och komplettheten).
// Likadana saker på flera enheter slås ihop till en rad med antal. Varje rad
// bär sitt avsnitt, så menyns siffror och Översiktens lista räknas ur samma
// rader (attGoraPerAvsnitt).

export type AttGoraKalla = 'arbetslista' | 'enheter' | 'kompletthet' | 'kontroller' | 'anteckningar'

/** Vad knappen på raden gör. Kundkortet översätter till sina handlingar. */
export type AttGoraHandling =
  | { typ: 'besluta'; contractId: string | null; unitId: string | null }
  | { typ: 'fakturakontroll' }
  | { typ: 'uppgift'; workItem: ContractWorkItem }
  | { typ: 'grupp'; contractId: string; grupp: Installningsgrupp; focusAnchor: boolean }
  | { typ: 'avsnitt'; avsnitt: AvsnittId; under: FaktureringUnder | null; enhet: { contractId: string | null; unitId: string } | null }
  | { typ: 'arende'; caseId: string }
  | { typ: 'anteckning'; noteId: string }

export interface AttGoraRad {
  /** En nyckel per sak (och avtal): samma nyckel blir aldrig två rader */
  nyckel: string
  /** Avsnittet raden räknas till i menyn */
  avsnitt: AvsnittId
  /** Källorna som bidragit till raden */
  kallor: AttGoraKalla[]
  rubrik: string
  text: string
  /** Knappens text */
  knapp: string
  handling: AttGoraHandling
  contractId: string | null
  /** Hur många saker raden slår ihop (enheter, uppgifter, besök) */
  antal: number
}

/** En rad ur komplettheten (missing och warnings ur computeCompleteness) */
export interface AttGoraKompletthet {
  key: string
  label: string
  hint: string
  group: Installningsgrupp
  vital: boolean
}

export interface AttGoraAvtal {
  id: string
  namn: string
  /** Enheterna i avtalet och det trädet ser */
  enheter: Array<{ id: string; namn: string; saknarSchema: boolean; ejEtablerad: boolean }>
  /** Avtalet utan enheter: kunden själv är platsen. null när avtalet har enheter. */
  egen: { id: string | null; saknarSchema: boolean; ejEtablerad: boolean } | null
  /** Kompletthetens saknade delar och varningar. null = inte räknad (laddar eller del vald). */
  kompletthet: AttGoraKompletthet[] | null
}

export interface AttGoraKontroll {
  id: string
  caseId: string | null
  scheduledAt: string | null
  tekniker: string | null
}

export interface AttGoraAnteckning {
  id: string
  rubrik: string
  text: string
}

export interface AttGoraUnderlag {
  arbetslista: ContractWorkItem[]
  /** Avtalen i urvalet, i visningsordning */
  avtal: AttGoraAvtal[]
  /**
   * Hela kunden är vald: arbetslistans rader vars avtal inte står bland
   * avtalen (till exempel ett avslutat avtal) tas också med.
   */
  helaKunden: boolean
  /** Enheterna i urvalet. null = hela avtalen (då visas även avtalets egna punkter). */
  enheter: ReadonlySet<string> | null
  forsenade: AttGoraKontroll[]
  anteckningar: AttGoraAnteckning[]
  /** Kunden har flera avtal: avtalets namn står efter rubriken */
  visaAvtal: boolean
  idag: string
}

/**
 * Bokade kontrollbesök som passerat utan avslut, äldst först. Samma predikat
 * som Kräver handling i ContractCasesSection: sessioner vars ärende tagits
 * bort räknas inte.
 */
export function forsenadeKontroller<S extends { case_id: string | null; scheduled_at: string | null; status: string | null }>(
  sessions: S[],
  caseIds: ReadonlySet<string>
): S[] {
  return sessions
    .filter((s) => (!s.case_id || caseIds.has(s.case_id)) && sessionLateness(s.scheduled_at, s.status ?? '') !== 'ontime')
    .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))
}

function dagarMellan(fran: string, till: string): number {
  const a = Date.UTC(Number(fran.slice(0, 4)), Number(fran.slice(5, 7)) - 1, Number(fran.slice(8, 10)))
  const b = Date.UTC(Number(till.slice(0, 4)), Number(till.slice(5, 7)) - 1, Number(till.slice(8, 10)))
  return Math.round((b - a) / 86_400_000)
}

/** "A, B och C", "A, B, C och 4 till" */
function upprakning(delar: string[], max = 3): string {
  if (delar.length <= 1) return delar[0] ?? ''
  if (delar.length <= max) return `${delar.slice(0, -1).join(', ')} och ${delar[delar.length - 1]}`
  return `${delar.slice(0, max).join(', ')} och ${delar.length - max} till`
}

const st = (n: number, en: string, flera: string) => `${n} ${n === 1 ? en : flera}`

/** Kompletthetens rubrik när en vital del saknas (etiketten är bara namnet på delen) */
const KOMPLETTHET_RUBRIK: Record<string, string> = {
  type: 'Avtalstyp saknas',
  scope: 'Omfattning saknas',
  premium: 'Årspremie saknas',
  billing: 'Faktureringsvillkor saknas',
  plan: 'Fakturaplanen är inte gjord',
  followup: 'Besöksfrekvens saknas',
  term: 'Löptid och uppsägningstid saknas',
  signature: 'Signeringsdatum saknas',
  pricelist: 'Prislista för avrop saknas',
  labour: 'Arbetstid saknas för marginalen',
}

/** Arbetslistans uppgifter som slås ihop per avtal när de är flera */
const FLERA_UPPGIFTER: Partial<Record<WorkItemKind, (n: number) => string>> = {
  coverage_cancelled: (n) => `${n} makulerade fakturor att rätta`,
  coverage_conflict: (n) => `Dubbel täckning på ${n} ställen`,
  addon_no_case: (n) => `${n} stationer utan ärende`,
}

function arbetsuppgiftensId(w: ContractWorkItem): string {
  return `${w.kind}|${w.contract_id ?? ''}|${w.unit_id ?? ''}|${w.invoice_id ?? ''}|${w.case_id ?? ''}|${(w.station_ids ?? []).join(',')}`
}

/**
 * Bygger Att göra för urvalet. Ren funktion: samma underlag ger samma rader,
 * i samma ordning. Ordningen: enheter utan schema, tillägg att besluta,
 * enheter som inte är etablerade, fakturor, faktureringsvillkor, arbetslistans
 * övriga uppgifter, försenade kontroller, avtalets kompletthet, anteckningar.
 */
export function byggAttGora(u: AttGoraUnderlag): AttGoraRad[] {
  const avtalById = new Map(u.avtal.map((a) => [a.id, a]))
  const iUrval = (id: string | null | undefined) => !u.enheter || (!!id && u.enheter.has(id))
  // Arbetslistans rader utan avtal hör till avtalet som har enheten
  const avtalForEnhet = new Map<string, string>()
  for (const a of u.avtal) {
    for (const e of a.enheter) if (!avtalForEnhet.has(e.id)) avtalForEnhet.set(e.id, a.id)
    if (a.egen?.id && !avtalForEnhet.has(a.egen.id)) avtalForEnhet.set(a.egen.id, a.id)
  }
  const avtalsNamn = (cid: string | null) => (u.visaAvtal && cid ? avtalById.get(cid)?.namn ?? null : null)
  const medAvtal = (rubrik: string, cid: string | null) => {
    const namn = avtalsNamn(cid)
    return namn ? `${rubrik}, ${namn}` : rubrik
  }

  // ---- Arbetslistan per sak ----
  const tillagg = new Map<string, ContractWorkItem[]>()
  const faktura = new Map<string, ContractWorkItem[]>()
  const villkor = new Map<string, ContractWorkItem[]>()
  const ovriga = new Map<string, ContractWorkItem[]>()
  const sedda = new Set<string>()
  const lagg = (m: Map<string, ContractWorkItem[]>, k: string, w: ContractWorkItem) => m.set(k, [...(m.get(k) ?? []), w])
  for (const w of sortWorkItems(u.arbetslista)) {
    if (u.enheter && !iUrval(w.unit_id)) continue
    const cid = w.contract_id ?? avtalForEnhet.get(w.unit_id ?? '') ?? null
    if (!u.helaKunden && !(cid && avtalById.has(cid))) continue
    const id = arbetsuppgiftensId(w)
    if (sedda.has(id)) continue
    sedda.add(id)
    const k = cid ?? ''
    if (w.kind === 'addon_decide') lagg(tillagg, k, w)
    else if (w.kind === 'gap_invoice') lagg(faktura, k, w)
    else if (w.kind === 'anchor_verify') lagg(villkor, k, w)
    else lagg(ovriga, `${w.kind}|${k}`, w)
  }

  // ---- Trädet och komplettheten per avtal ----
  const schema = new Map<string, { enheter: { id: string; namn: string }[]; egen: boolean; kompletthet: AttGoraKompletthet | null }>()
  const etablering = new Map<string, { enheter: { id: string; namn: string }[]; egen: boolean }>()
  const kompTillagg = new Map<string, AttGoraKompletthet>()
  const kompFaktura = new Map<string, AttGoraKompletthet>()
  const kompVillkor = new Map<string, AttGoraKompletthet>()
  const kompEgna: { cid: string; item: AttGoraKompletthet }[] = []
  for (const a of u.avtal) {
    const s = { enheter: [] as { id: string; namn: string }[], egen: false, kompletthet: null as AttGoraKompletthet | null }
    const e = { enheter: [] as { id: string; namn: string }[], egen: false }
    for (const enh of a.enheter) {
      if (!iUrval(enh.id)) continue
      // Inte etablerad går före saknar schema (ingen station, inget att kontrollera än)
      if (enh.ejEtablerad) e.enheter.push({ id: enh.id, namn: enh.namn })
      else if (enh.saknarSchema) s.enheter.push({ id: enh.id, namn: enh.namn })
    }
    if (a.egen && (!u.enheter || iUrval(a.egen.id))) {
      if (a.egen.ejEtablerad) e.egen = true
      else if (a.egen.saknarSchema) s.egen = true
    }
    // Komplettheten gäller hela avtalet: bara när inga enheter är valda
    if (!u.enheter && a.kompletthet) {
      for (const item of a.kompletthet) {
        if (item.key === 'bricks') kompTillagg.set(a.id, item)
        else if (item.key === 'uncovered') kompFaktura.set(a.id, item)
        else if (item.key === 'plan') {
          if (!kompFaktura.has(a.id)) kompFaktura.set(a.id, item)
        } else if (item.key === 'billing') kompVillkor.set(a.id, item)
        else if (item.key === 'frequency_check') {
          if (!kompVillkor.has(a.id)) kompVillkor.set(a.id, item)
        } else if (item.key === 'schedule') s.kompletthet = item
        else kompEgna.push({ cid: a.id, item })
      }
    }
    if (s.enheter.length > 0 || s.egen || s.kompletthet) schema.set(a.id, s)
    if (e.enheter.length > 0 || e.egen) etablering.set(a.id, e)
  }

  const rader: AttGoraRad[] = []
  const nycklar = new Set<string>()
  const ny = (r: AttGoraRad) => {
    if (nycklar.has(r.nyckel)) return
    nycklar.add(r.nyckel)
    rader.push(r)
  }
  const avtalsOrdning = [...u.avtal.map((a) => a.id), '']
  const ordnade = <T,>(m: Map<string, T>): [string, T][] => {
    const ut: [string, T][] = []
    for (const id of avtalsOrdning) if (m.has(id)) ut.push([id, m.get(id) as T])
    for (const [id, v] of m) if (!avtalsOrdning.includes(id)) ut.push([id, v])
    return ut
  }

  // 1. Enheter utan schema (Ärenden och kontroller; schemat skapas i avtalets Uppföljning)
  for (const [cid, s] of ordnade(schema)) {
    const n = s.enheter.length
    if (n === 0 && !s.egen && !s.kompletthet) continue
    const kallor: AttGoraKalla[] = []
    if (n > 0 || s.egen) kallor.push('enheter')
    if (s.kompletthet) kallor.push('kompletthet')
    const rubrik =
      n > 1
        ? `${n} enheter saknar schema`
        : n === 1
          ? `${s.enheter[0].namn} saknar schema`
          : s.egen
            ? 'Avtalet saknar schema'
            : (s.kompletthet as AttGoraKompletthet).label
    const text =
      n > 1
        ? 'Enheterna har kontroller enligt takt men inget aktivt schema. Skapa schema ur avtalet för alla på en gång.'
        : n === 1
          ? 'Enheten har kontroller enligt takt men inget aktivt schema.'
          : s.egen
            ? 'Inget aktivt schema för kontrollerna.'
            : (s.kompletthet as AttGoraKompletthet).hint
    ny({
      nyckel: `schema:${cid}`,
      avsnitt: 'arenden',
      kallor,
      rubrik: medAvtal(rubrik, cid),
      text,
      knapp: 'Skapa schema',
      handling: { typ: 'avsnitt', avsnitt: 'arenden', under: null, enhet: null },
      contractId: cid,
      antal: Math.max(1, n),
    })
  }

  // 2. Tillägg att besluta (arbetslistan, annars komplettheten)
  for (const cid of new Set([...ordnade(tillagg).map(([id]) => id), ...ordnade(kompTillagg).map(([id]) => id)])) {
    const lista = tillagg.get(cid) ?? []
    const komp = kompTillagg.get(cid) ?? null
    const kallor: AttGoraKalla[] = []
    if (lista.length > 0) kallor.push('arbetslista')
    if (komp) kallor.push('kompletthet')
    const contractId = cid || null
    if (lista.length === 0 && komp) {
      ny({
        nyckel: `tillagg:${cid}`,
        avsnitt: 'stationer',
        kallor,
        rubrik: medAvtal(komp.label, contractId),
        text: komp.hint,
        knapp: 'Besluta',
        handling: { typ: 'besluta', contractId, unitId: null },
        contractId,
        antal: 1,
      })
      continue
    }
    // Per enhet: stationer som väntar
    const perEnhet = new Map<string, { namn: string; antal: number }>()
    for (const w of lista) {
      const id = w.unit_id ?? ''
      const p = perEnhet.get(id) ?? { namn: w.unit_name ?? 'enheten', antal: 0 }
      p.antal += w.station_count || 1
      perEnhet.set(id, p)
    }
    const totalt = [...perEnhet.values()].reduce((s, p) => s + p.antal, 0)
    const enda = perEnhet.size === 1 ? [...perEnhet.entries()][0] : null
    ny({
      nyckel: `tillagg:${cid}`,
      avsnitt: 'stationer',
      kallor,
      rubrik: medAvtal(
        enda ? `${st(enda[1].antal, 'tilläggsstation', 'tilläggsstationer')} att besluta på ${enda[1].namn}` : `Tillägg att besluta på ${perEnhet.size} enheter`,
        contractId
      ),
      text: enda
        ? 'Välj om de ingår i premien eller faktureras som tillägg.'
        : `${st(totalt, 'tilläggsstation väntar', 'tilläggsstationer väntar')} på beslut: ${upprakning(
            [...perEnhet.values()].map((p) => `${p.antal} på ${p.namn}`)
          )}.`,
      knapp: 'Besluta',
      handling: { typ: 'besluta', contractId: lista[0].contract_id ?? contractId, unitId: enda && enda[0] ? enda[0] : null },
      contractId,
      antal: perEnhet.size,
    })
  }

  // 3. Enheter som ingår men saknar stationer (Stationer och tillägg)
  for (const [cid, e] of ordnade(etablering)) {
    const n = e.enheter.length
    const enda = n === 1 ? e.enheter[0] : null
    ny({
      nyckel: `etablering:${cid}`,
      avsnitt: 'stationer',
      kallor: ['enheter'],
      rubrik: medAvtal(n > 1 ? `${n} enheter är inte etablerade` : enda ? `${enda.namn} är inte etablerad` : 'Inte etablerad', cid),
      text: n > 0 ? 'Ingår i avtalet men saknar stationer.' : 'Kunden saknar stationer.',
      knapp: 'Visa',
      handling: { typ: 'avsnitt', avsnitt: 'stationer', under: null, enhet: enda ? { contractId: cid, unitId: enda.id } : null },
      contractId: cid,
      antal: Math.max(1, n),
    })
  }

  // 4. Fakturor att skapa och perioder utan faktura (Kontrollera fakturorna)
  for (const cid of new Set([...ordnade(faktura).map(([id]) => id), ...ordnade(kompFaktura).map(([id]) => id)])) {
    const lista = faktura.get(cid) ?? []
    const komp = kompFaktura.get(cid) ?? null
    const contractId = cid || null
    const kallor: AttGoraKalla[] = []
    if (lista.length > 0) kallor.push('arbetslista')
    if (komp) kallor.push('kompletthet')
    ny({
      nyckel: `faktura:${cid}`,
      avsnitt: 'fakturering',
      kallor,
      rubrik: medAvtal(lista.length > 0 ? WORK_ITEM_TITLE.gap_invoice : (komp as AttGoraKompletthet).label === 'Fakturaplan' ? KOMPLETTHET_RUBRIK.plan : (komp as AttGoraKompletthet).label, contractId),
      text: lista.length > 0 ? lista[0].instruction : (komp as AttGoraKompletthet).hint,
      knapp: 'Kontrollera fakturorna',
      handling: { typ: 'fakturakontroll' },
      contractId,
      antal: Math.max(1, lista.length),
    })
  }

  // 5. Avtalsdagen och faktureringsvillkoren (§ 6)
  for (const cid of new Set([...ordnade(villkor).map(([id]) => id), ...ordnade(kompVillkor).map(([id]) => id)])) {
    const lista = villkor.get(cid) ?? []
    const komp = kompVillkor.get(cid) ?? null
    const contractId = cid || null
    const kallor: AttGoraKalla[] = []
    if (lista.length > 0) kallor.push('arbetslista')
    if (komp) kallor.push('kompletthet')
    if (lista.length > 0) {
      const plats = UPPGIFTENS_AVSNITT.anchor_verify
      const w = lista[0]
      ny({
        nyckel: `villkor:${cid}`,
        avsnitt: plats.avsnitt,
        kallor,
        rubrik: medAvtal(WORK_ITEM_TITLE.anchor_verify, contractId),
        text: w.instruction,
        knapp: 'Kontrollera',
        handling: w.contract_id ? { typ: 'grupp', contractId: w.contract_id, grupp: 'fakturering', focusAnchor: true } : { typ: 'uppgift', workItem: w },
        contractId,
        antal: lista.length,
      })
      continue
    }
    if (!komp || !contractId) continue
    ny({
      nyckel: `villkor:${cid}`,
      avsnitt: GRUPPENS_AVSNITT.fakturering.avsnitt,
      kallor,
      rubrik: medAvtal(komp.vital ? KOMPLETTHET_RUBRIK.billing : komp.label, contractId),
      text: komp.hint,
      knapp: komp.vital ? 'Fyll i' : 'Kontrollera',
      handling: { typ: 'grupp', contractId, grupp: 'fakturering', focusAnchor: false },
      contractId,
      antal: 1,
    })
  }

  // 6. Arbetslistans övriga uppgifter (makulerad faktura, dubbel täckning, station utan ärende)
  for (const [nyckel, lista] of ovriga) {
    const w = lista[0]
    const contractId = nyckel.slice(nyckel.indexOf('|') + 1) || null
    const plats = UPPGIFTENS_AVSNITT[w.kind]
    const flera = lista.length > 1 ? FLERA_UPPGIFTER[w.kind] : undefined
    ny({
      nyckel: `uppgift:${nyckel}`,
      avsnitt: plats.avsnitt,
      kallor: ['arbetslista'],
      rubrik: medAvtal(
        flera ? flera(lista.length) : w.unit_name ? `${WORK_ITEM_TITLE[w.kind]}, ${w.unit_name}` : WORK_ITEM_TITLE[w.kind],
        contractId
      ),
      text: lista.length > 1 ? `${w.instruction} ${st(lista.length - 1, 'till av samma slag', 'till av samma slag')}.` : w.instruction,
      knapp: 'Öppna',
      handling: { typ: 'uppgift', workItem: w },
      contractId,
      antal: lista.length,
    })
  }

  // 7. Kontrollbesök som passerat utan avslut (Kräver handling)
  if (u.forsenade.length > 0) {
    const forsta = u.forsenade[0]
    const dag = datum(forsta.scheduledAt)
    const n = u.forsenade.length
    const dagar = dag ? Math.max(1, dagarMellan(dag, u.idag)) : null
    ny({
      nyckel: 'kontroller:forsenade',
      avsnitt: 'arenden',
      kallor: ['kontroller'],
      rubrik: n === 1 ? `Kontrollbesöket ${dag} har passerat utan avslut` : `${n} kontrollbesök har passerat utan avslut`,
      text:
        n === 1
          ? `${dagar != null ? `Försenat ${st(dagar, 'dag', 'dagar')}.` : 'Försenat.'}${forsta.tekniker ? ` Tekniker: ${forsta.tekniker}.` : ''} Avsluta eller boka om besöket.`
          : `Det äldsta var bokat ${dag}. Avsluta eller boka om besöken.`,
      knapp: n === 1 && forsta.caseId ? 'Öppna ärendet' : 'Visa',
      handling: n === 1 && forsta.caseId ? { typ: 'arende', caseId: forsta.caseId } : { typ: 'avsnitt', avsnitt: 'arenden', under: null, enhet: null },
      contractId: null,
      antal: n,
    })
  }

  // 8. Avtalets kompletthet (det som inte redan stått ovan)
  for (const { cid, item } of kompEgna) {
    // Kod på enheterna fylls i under Enheter. Utan enheter är kunden själv
    // platsen: Er referens fylls i i avtalets grupp Referenser.
    const harEnheter = (avtalById.get(cid)?.enheter.length ?? 0) > 0
    const refs = item.key === 'refs' && harEnheter
    // Årspremien anges under Priser, inte i faktureringsreglerna
    const premie = item.key === 'premium'
    ny({
      nyckel: `komplett:${cid}:${item.key}`,
      avsnitt: refs ? 'enheter' : premie ? 'priser' : GRUPPENS_AVSNITT[item.group].avsnitt,
      kallor: ['kompletthet'],
      rubrik: medAvtal(
        item.key === 'refs' && !harEnheter
          ? 'Er referens saknas'
          : item.vital
            ? KOMPLETTHET_RUBRIK[item.key] ?? `${item.label} saknas`
            : KOMPLETTHET_RUBRIK[item.key] ?? item.label,
        cid
      ),
      text: item.hint,
      knapp: refs ? 'Fyll i koder' : 'Fyll i',
      handling: refs
        ? { typ: 'avsnitt', avsnitt: 'enheter', under: null, enhet: null }
        : premie
          ? { typ: 'avsnitt', avsnitt: 'priser', under: null, enhet: null }
          : { typ: 'grupp', contractId: cid, grupp: item.group, focusAnchor: false },
      contractId: cid,
      antal: 1,
    })
  }

  // 9. Anteckningar med passerad uppföljning
  for (const a of u.anteckningar) {
    ny({
      nyckel: `anteckning:${a.id}`,
      avsnitt: 'anteckningar',
      kallor: ['anteckningar'],
      rubrik: a.rubrik,
      text: a.text,
      knapp: 'Öppna',
      handling: { typ: 'anteckning', noteId: a.id },
      contractId: null,
      antal: 1,
    })
  }

  return rader
}

/** Antal rader per avsnitt för menyn. Översikt = alla rader. */
export function attGoraPerAvsnitt(rader: AttGoraRad[]): Partial<Record<AvsnittId, number>> {
  const ut: Partial<Record<AvsnittId, number>> = {}
  for (const r of rader) ut[r.avsnitt] = (ut[r.avsnitt] ?? 0) + 1
  if (rader.length > 0) ut.oversikt = rader.length
  return ut
}
