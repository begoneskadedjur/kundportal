// src/shared/contractIndexNotice.ts
// Aviseringsmejlet före prisjustering av avtal (2026-12-01). Ren modul utan
// supabase och import.meta.env: urvalet per avtal, beslutet och mejlets
// innehåll som funktioner av indata. Jobbet api/cron/contract-index-notice.ts
// läser databasen, säkrar indexsteget och skickar.
//
// Reglerna (Christian 2026-12-01): aviseringen är AV som förval och går bara
// för avtal där någon har slagit på index_notify. Justeringen står alltid på
// fakturan, mejlet är ett tillägg. Mejlet går 60 dagar före avtalsdagen, en
// gång per avtal och avtalsdag (contracts.index_notified_for).

import { computeTerminationCutoff, toLocalIsoDate, addDaysIso, amountPerPeriodPure, type PlanningContract } from './contractPlanner'
import {
  comparisonMonths,
  computeIndexation,
  effectiveIndexSeries,
  formatIndexPercent,
  formatKr,
  monthText,
  nextContractDay,
  INDEX_SERIES_SHORT,
  type ContractIndexSettings,
  type IndexLimit,
  type IndexMode,
  type IndexPeriodContract,
  type IndexStepLike,
} from './contractIndexation'
import type { IndexSeriesKey, IndexValueRow } from './indexSeries'
import { isValidEmail, resolveDeliveryOwner, type DeliveryCustomer } from './invoiceDelivery'

// ---------------------------------------------------------------------------
// Konstanter

/** Mejlet går så många dagar före avtalsdagen (och fram till dagen före). */
export const INDEX_NOTICE_LEAD_DAYS = 60

/** Högst så många mejl per körning, resten nästa dag. */
export const INDEX_NOTICE_MAX_PER_RUN = 25

/** metadata.kind på avtalshändelsen för ett skickat aviseringsmejl */
export const INDEX_NOTICE_EVENT_KIND = 'index_notice'

/** Avsändaren, samma som övriga kundmejl (api/_lib/forfragan.ts) */
export const INDEX_NOTICE_FROM = 'BeGone Kundportal <noreply@begone.se>'
export const INDEX_NOTICE_REPLY_TO = 'info@begone.se'

/** Kontaktuppgifterna i mejlet (samma som sidfoten i api/email-templates.ts) */
export const INDEX_NOTICE_CONTACT = {
  email: 'info@begone.se',
  phone: '010 280 44 10',
  phoneHref: 'tel:0102804410',
  hours: 'vardagar 08 till 17',
}

// ---------------------------------------------------------------------------
// Typer

export interface NoticeContract extends IndexPeriodContract {
  id: string
  status?: string | null
  type?: string | null
  annual_value: number | string | null
  contract_end_date: string | null
  terminated_at: string | null
  effective_end_date?: string | null
  notice_period_months: number | null
  billing_active: boolean | null
  renewal_mode?: string | null
  template_id?: string | null
  oneflow_contract_id?: string | null
  display_name?: string | null
  label?: string | null
  contract_type?: string | null
  company_name?: string | null
  billing_email?: string | null
  contact_email?: string | null
}

export type NoticeSkip =
  | 'not_enabled'
  | 'mode'
  | 'not_live'
  | 'imported'
  | 'billing_off'
  | 'no_day'
  | 'terminated'
  | 'already_notified'

export const NOTICE_SKIP_TEXT: Record<NoticeSkip, string> = {
  not_enabled: 'Aviseringen är av för avtalet',
  mode: 'Avtalet justeras inte (läget är inte AKI eller manuellt)',
  not_live: 'Avtalet är inte levande',
  imported: 'Importerat avtal, faktureras inte av portalen',
  billing_off: 'Avtalet faktureras inte',
  no_day: 'Ingen avtalsdag inom 60 dagar',
  terminated: 'Avtalet är uppsagt före avtalsdagen',
  already_notified: 'Redan aviserat för avtalsdagen',
}

export type NoticeOutcome = 'send' | 'waiting_for_index' | 'no_increase' | 'manual_missing' | 'too_late' | 'missing_email'

export const NOTICE_OUTCOME_TEXT: Record<NoticeOutcome, string> = {
  send: 'Mejlet går',
  waiting_for_index: 'Väntar på index',
  no_increase: 'Ingen höjning',
  manual_missing: 'Nytt pris saknas',
  too_late: 'För sent: fakturan för perioden har gått till Fortnox',
  missing_email: 'Saknar mejladress',
}

export interface NoticeRecipient {
  email: string
  /** Var adressen kom ifrån, för summeringen och avtalshändelsen */
  source: 'fakturamejl' | 'fakturamejl_huvudkontor' | 'avtalets_fakturamejl' | 'kontaktperson' | 'kontaktperson_huvudkontor' | 'avtalets_kontaktperson'
}

export type NoticeBasis =
  | {
      kind: 'aki'
      series: IndexSeriesKey
      fromMonth: string
      toMonth: string
      /** AKI:s egen förändring (före gränsen), null om den inte är känd */
      indexPercent: number | null
      limitApplied: IndexLimit | null
      limitPercent: number | null
    }
  | { kind: 'manual' }

export interface NoticeContent {
  customerName: string | null
  contractName: string | null
  contractDay: string
  priceBefore: number
  priceAfter: number
  /** Procenten som gäller, en decimal */
  percent: number
  basis: NoticeBasis
  /** Nytt månadsbelopp för månadsbetalare, annars null */
  monthlyAfter: number | null
}

export interface NoticeDecision {
  outcome: NoticeOutcome
  reason: string
  contractDay: string
  mode: IndexMode | null
  percent: number | null
  priceBefore: number | null
  priceAfter: number | null
  recipient: NoticeRecipient | null
  /** Bara när outcome är send */
  content: NoticeContent | null
}

// ---------------------------------------------------------------------------
// Urvalet

export function isImportedContract(c: Pick<NoticeContract, 'template_id' | 'oneflow_contract_id'>): boolean {
  return c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')
}

/** Samma regel som generate-continuing-contracts (isLive). */
export function isLiveContract(c: Pick<NoticeContract, 'status' | 'terminated_at' | 'effective_end_date' | 'contract_end_date'>, today: string): boolean {
  if (c.status === 'ended') return false
  if (!c.terminated_at) return true
  const last = c.effective_end_date ?? c.contract_end_date
  return !last || last >= today
}

/**
 * Avtalsdagen som ska aviseras i dag: nästa avtalsdag 1 till 60 dagar fram.
 * Samma dag som dueIndexDay(c, today, { leadDays: 60, graceDays: -1 }).
 */
export function noticeDayFor(c: IndexPeriodContract, today: string, leadDays: number = INDEX_NOTICE_LEAD_DAYS): string | null {
  const day = nextContractDay(c, addDaysIso(today, 1))
  if (!day || day > addDaysIso(today, leadDays)) return null
  return day
}

/**
 * Ska avtalet prövas i dag? Ger avtalsdagen, eller orsaken till att det inte
 * prövas. Läser ingenting: fakturalåset och indexsteget prövas efteråt.
 */
export function noticeCandidate(
  c: NoticeContract,
  settings: Pick<ContractIndexSettings, 'index_mode' | 'index_notify' | 'index_notified_for'>,
  today: string
): { day: string; skip: null } | { day: string | null; skip: NoticeSkip } {
  if (!settings.index_notify) return { day: null, skip: 'not_enabled' }
  if (settings.index_mode !== 'aki' && settings.index_mode !== 'manual') return { day: null, skip: 'mode' }
  if (!isLiveContract(c, today)) return { day: null, skip: 'not_live' }
  if (isImportedContract(c)) return { day: null, skip: 'imported' }
  if (c.billing_active === false) return { day: null, skip: 'billing_off' }
  const day = noticeDayFor(c, today)
  if (!day) return { day: null, skip: 'no_day' }
  const cutoff = computeTerminationCutoff(c as unknown as PlanningContract)
  if (cutoff && toLocalIsoDate(cutoff) < day) return { day, skip: 'terminated' }
  if (settings.index_notified_for === day) return { day, skip: 'already_notified' }
  return { day, skip: null }
}

// ---------------------------------------------------------------------------
// Mottagaren

export type NoticeCustomer = DeliveryCustomer

/**
 * Mottagaren av aviseringen. Fakturamejlet på kortet som fakturan går på
 * (resolveDeliveryOwner, samma regel som fakturavägen: en enhet utan eget
 * kundnummer och org.nr faktureras på huvudkontorets kort), sedan kundens
 * fakturamejl med arv från huvudkontoret, avtalets fakturamejl, kundens
 * kontaktperson med arv och sist avtalets kontaktperson. Bara giltiga adresser.
 */
export function resolveNoticeRecipient(args: {
  contract: Pick<NoticeContract, 'billing_email' | 'contact_email'>
  customer: NoticeCustomer | null
  parent: NoticeCustomer | null
}): NoticeRecipient | null {
  const { contract, customer, parent } = args
  const owner = customer ? resolveDeliveryOwner(customer, parent) : null
  const ownerIsParent = !!owner && !!parent && owner.id === parent.id && owner.id !== customer?.id
  const candidates: Array<[string | null | undefined, NoticeRecipient['source']]> = [
    [owner?.billing_email, ownerIsParent ? 'fakturamejl_huvudkontor' : 'fakturamejl'],
    [customer?.billing_email, 'fakturamejl'],
    [parent?.billing_email, 'fakturamejl_huvudkontor'],
    [contract.billing_email, 'avtalets_fakturamejl'],
    [customer?.contact_email, 'kontaktperson'],
    [parent?.contact_email, 'kontaktperson_huvudkontor'],
    [contract.contact_email, 'avtalets_kontaktperson'],
  ]
  for (const [value, source] of candidates) {
    const email = (value ?? '').trim()
    if (isValidEmail(email)) return { email, source }
  }
  return null
}

// ---------------------------------------------------------------------------
// Beslutet

const LIMIT_IN_REFERENCE = /\(([-\d,]+) %\), (högst|lägst) ([-\d,]+) % enligt avtalet\s*$/

const parsePercent = (s: string) => Number(s.replace(',', '.'))

/** Serien ur ett automatiskt stegs index_reference ("AKI arbetare, näringsgren N, ..."). */
function seriesFromReference(ref: string | null | undefined): IndexSeriesKey | null {
  if (!ref) return null
  for (const key of Object.keys(INDEX_SERIES_SHORT) as IndexSeriesKey[]) {
    if (ref.startsWith(INDEX_SERIES_SHORT[key])) return key
  }
  return null
}

/** Gränsen och AKI:s egen procent ur ett automatiskt stegs index_reference. */
export function limitFromReference(ref: string | null | undefined): { indexPercent: number; limitApplied: IndexLimit; limitPercent: number } | null {
  const m = (ref ?? '').match(LIMIT_IN_REFERENCE)
  if (!m) return null
  return { indexPercent: parsePercent(m[1]), limitApplied: m[2] === 'högst' ? 'cap' : 'floor', limitPercent: parsePercent(m[3]) }
}

export function contractDisplayName(c: Pick<NoticeContract, 'display_name' | 'label' | 'contract_type'>): string | null {
  const name = (c.display_name ?? '').trim() || (c.label ?? '').trim() || (c.contract_type ?? '').trim()
  return name || null
}

/**
 * Vad som händer med avtalet i dag. Indata är det som jobbet har läst:
 * premietrappan (med årets automatiska steg om det har lagts in), indexvärdena,
 * om fakturan för perioden redan har gått till Fortnox och mottagaren.
 * Läget 'apply' (steget är inte inlagt ännu, till exempel i torrkörning)
 * räknas som om steget fanns.
 */
export function decideIndexNotice(input: {
  contract: NoticeContract
  customerName?: string | null
  settings: ContractIndexSettings
  contractDay: string
  steps: ReadonlyArray<IndexStepLike>
  indexRows: ReadonlyArray<IndexValueRow>
  /** Fakturan för perioden har gått till Fortnox */
  locked: boolean
  recipient: NoticeRecipient | null
}): NoticeDecision {
  const { contract: c, settings, contractDay } = input
  const result = computeIndexation({
    settings,
    steps: input.steps,
    contractDay,
    indexRows: input.indexRows,
    fallbackAnnual: c.annual_value == null ? null : Number(c.annual_value),
  })
  const base: NoticeDecision = {
    outcome: 'no_increase',
    reason: result.reason,
    contractDay,
    mode: settings.index_mode,
    percent: result.percent,
    priceBefore: result.priceBefore,
    priceAfter: result.priceAfter,
    recipient: input.recipient,
    content: null,
  }
  if (input.locked) return { ...base, outcome: 'too_late', reason: NOTICE_OUTCOME_TEXT.too_late }

  let basis: NoticeBasis | null = null
  if (result.state === 'apply') {
    basis = {
      kind: 'aki',
      series: result.series,
      fromMonth: result.fromMonth,
      toMonth: result.toMonth,
      indexPercent: result.indexPercent,
      limitApplied: result.limitApplied,
      limitPercent: result.limitPercent,
    }
  } else if (result.state === 'already_done' || result.state === 'manual_done') {
    const step = result.existingStep
    if (step && step.event_type === 'indexation' && step.source === 'auto_index') {
      const months = comparisonMonths(contractDay)
      const limit = limitFromReference(step.index_reference)
      basis = {
        kind: 'aki',
        series: seriesFromReference(step.index_reference) ?? effectiveIndexSeries(settings),
        fromMonth: months.from,
        toMonth: months.to,
        indexPercent: limit ? limit.indexPercent : result.percent,
        limitApplied: limit?.limitApplied ?? null,
        limitPercent: limit?.limitPercent ?? null,
      }
    } else {
      basis = { kind: 'manual' }
    }
  } else if (result.state === 'waiting_for_index') {
    return { ...base, outcome: 'waiting_for_index' }
  } else if (result.state === 'manual_missing') {
    return { ...base, outcome: 'manual_missing' }
  } else if (result.state === 'no_increase') {
    return { ...base, outcome: 'no_increase' }
  } else {
    // not_set och none kommer inte hit (urvalet), men skickar aldrig
    return { ...base, outcome: 'no_increase', reason: result.reason || 'Avtalet justeras inte' }
  }

  const before = result.priceBefore
  const after = result.priceAfter
  const percent = result.percent
  if (before == null || after == null || percent == null || !(after > before) || !(percent > 0)) {
    return { ...base, outcome: 'no_increase', reason: 'Ingen höjning, inget mejl' }
  }
  if (!input.recipient) return { ...base, outcome: 'missing_email', reason: NOTICE_OUTCOME_TEXT.missing_email }

  const content: NoticeContent = {
    customerName: (input.customerName ?? c.company_name ?? '').trim() || null,
    contractName: contractDisplayName(c),
    contractDay,
    priceBefore: before,
    priceAfter: after,
    percent,
    basis,
    monthlyAfter: c.billing_frequency === 'monthly' ? amountPerPeriodPure(after, 'monthly') : null,
  }
  return { ...base, outcome: 'send', reason: NOTICE_OUTCOME_TEXT.send, content }
}

// ---------------------------------------------------------------------------
// Mejlet

/** "arbetare, näringsgren N" */
function seriesPhrase(series: IndexSeriesKey): string {
  return INDEX_SERIES_SHORT[series].replace(/^AKI\s+/, '')
}

/** Meningen om grunden för justeringen. */
export function noticeBasisText(content: Pick<NoticeContent, 'basis' | 'percent'>): string {
  const b = content.basis
  if (b.kind === 'manual') return `Justeringen är ${formatIndexPercent(content.percent)} %.`
  const index = `Arbetskostnadsindex (AKI) från SCB för ${seriesPhrase(b.series)}, ${monthText(b.fromMonth)} till ${monthText(b.toMonth)}`
  if (b.limitApplied && b.limitPercent != null) {
    const word = b.limitApplied === 'cap' ? 'högst' : 'lägst'
    const limit = `${word} ${formatIndexPercent(b.limitPercent)} % enligt avtalet`
    if (b.indexPercent == null) return `Justeringen följer ${index}, ${limit}.`
    return `${index}: ${formatIndexPercent(b.indexPercent)} %. Justeringen blir ${limit}.`
  }
  return `Justeringen följer ${index}: ${formatIndexPercent(content.percent)} %.`
}

export function noticeSubject(contractDay: string): string {
  return `Prisjustering av ert avtal från ${contractDay}`
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string)
}

/** Inledningen: "Vi justerar priset för avtalet X för Y från 2026-12-01." */
function introText(content: NoticeContent): string {
  const what = content.contractName ? `avtalet ${content.contractName}` : 'ert avtal med oss'
  const who = content.customerName ? ` för ${content.customerName}` : ''
  return `Vi justerar priset för ${what}${who} från ${content.contractDay}.`
}

function priceRows(content: NoticeContent): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['Nuvarande årspremie', formatKr(content.priceBefore)],
    [`Ny årspremie från ${content.contractDay}`, formatKr(content.priceAfter)],
  ]
  if (content.monthlyAfter != null) rows.push([`Nytt månadsbelopp från ${content.contractDay}`, formatKr(content.monthlyAfter)])
  return rows
}

const INVOICE_LINE = (day: string) => `Justeringen står på den första fakturan som gäller från ${day}.`
const VAT_LINE = 'Beloppen är exklusive moms.'
const CONTACT_LINE = `Har ni frågor om justeringen når ni oss på ${INDEX_NOTICE_CONTACT.email} eller ${INDEX_NOTICE_CONTACT.phone}, ${INDEX_NOTICE_CONTACT.hours}.`

/**
 * Mejlets ämne, innehåll (html utan ram, jobbet lägger det i baseTemplate ur
 * api/email-templates.ts) och ren text.
 */
export function buildIndexNoticeEmail(content: NoticeContent): { subject: string; html: string; text: string } {
  const subject = noticeSubject(content.contractDay)
  const basis = noticeBasisText(content)
  const rows = priceRows(content)

  const p = (s: string, extra = '') => `<p style="margin: 0 0 16px 0; color: #4a5568; font-size: 15px; line-height: 1.6;${extra}" class="text-secondary">${s}</p>`
  const tableRows = rows
    .map(
      ([label, value]) => `
          <tr>
            <td style="padding: 6px 0; color: #4a5568; font-size: 14px;">${escapeHtml(label)}</td>
            <td style="padding: 6px 0; color: #1a202c; font-size: 14px; font-weight: 600; text-align: right; white-space: nowrap;">${escapeHtml(value)}</td>
          </tr>`
    )
    .join('')

  const html = `
    <h2 style="margin: 0 0 20px 0; color: #1a202c; font-size: 20px; font-weight: 600;" class="text-primary">${escapeHtml(subject)}</h2>
    ${p('Hej,')}
    ${p(escapeHtml(introText(content)))}
    <div class="card" style="background-color: #f7fafc; border-left: 4px solid #20c58f; padding: 16px 20px; margin: 0 0 8px 0; border-radius: 8px;">
      <table style="width: 100%; border-collapse: collapse;">${tableRows}
      </table>
    </div>
    ${p(VAT_LINE, ' font-size: 13px; color: #718096;')}
    ${p(escapeHtml(basis))}
    ${p(escapeHtml(INVOICE_LINE(content.contractDay)))}
    ${p(
      `Har ni frågor om justeringen når ni oss på <a href="mailto:${INDEX_NOTICE_CONTACT.email}" style="color: #20c58f; text-decoration: none;">${INDEX_NOTICE_CONTACT.email}</a> eller <a href="${INDEX_NOTICE_CONTACT.phoneHref}" style="color: #20c58f; text-decoration: none;">${INDEX_NOTICE_CONTACT.phone}</a>, ${INDEX_NOTICE_CONTACT.hours}.`
    )}
    ${p('Med vänlig hälsning<br>Begone Skadedjur', ' margin-top: 24px;')}`

  const text = [
    'Hej,',
    '',
    introText(content),
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    VAT_LINE,
    '',
    basis,
    '',
    INVOICE_LINE(content.contractDay),
    '',
    CONTACT_LINE,
    '',
    'Med vänlig hälsning',
    'Begone Skadedjur',
    '',
    'Begone Skadedjur & Sanering AB, org.nr 559378-9208',
    `Tel ${INDEX_NOTICE_CONTACT.phone}, ${INDEX_NOTICE_CONTACT.email}, www.begone.se`,
  ].join('\n')

  return { subject, html, text }
}

// ---------------------------------------------------------------------------
// Avtalshändelsen

/** Raden i contract_events efter ett skickat mejl. sentAt: lokal ÅÅÅÅ-MM-DD. */
export function noticeEventRow(args: {
  contractId: string
  content: NoticeContent
  recipient: NoticeRecipient
  sentAt: string
  resendId: string | null
}): {
  contract_id: string
  event_type: 'indexation'
  title: string
  detail: string
  metadata: Record<string, unknown>
  created_by_name: string
} {
  const { content, recipient } = args
  return {
    contract_id: args.contractId,
    event_type: 'indexation',
    title: `Prisjustering aviserad till kunden inför ${content.contractDay}`,
    detail: `Mejl ${args.sentAt} till ${recipient.email}: årspremien ${formatKr(content.priceBefore)} blir ${formatKr(content.priceAfter)} från ${
      content.contractDay
    } (${formatIndexPercent(content.percent)} %)`,
    metadata: {
      kind: INDEX_NOTICE_EVENT_KIND,
      contract_day: content.contractDay,
      to: recipient.email,
      to_source: recipient.source,
      sent_on: args.sentAt,
      percent: content.percent,
      price_before: content.priceBefore,
      price_after: content.priceAfter,
      basis: content.basis.kind,
      resend_id: args.resendId,
    },
    created_by_name: 'Prisjusteringsavisering',
  }
}
