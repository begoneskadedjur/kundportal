// src/shared/kundkortTal.ts
//
// EN källa för kundkortets tal: fakturor, intäkter, datum och antal.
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
import { nastaSistaUppsagningsdag } from './avtalsTidslinje'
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
