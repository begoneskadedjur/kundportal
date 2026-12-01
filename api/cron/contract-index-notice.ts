// api/cron/contract-index-notice.ts
// Aviseringsmejlet till kunden före prisjustering av avtal (2026-12-01).
//
// Aviseringen är AV som förval (contracts.index_notify) och går bara för avtal
// där någon har slagit på den. Justeringen står alltid på fakturan; mejlet är
// ett tillägg som går 60 dagar före avtalsdagen, en gång per avtal och
// avtalsdag (contracts.index_notified_for).
//
// Körs varje morgon 08:00 UTC, efter sync-scb-index (07:30 UTC). Per avtal:
//   1. Urval: levande avtal med index_notify, läget AKI eller manuellt,
//      faktureras, inte uppsagt före avtalsdagen, nästa avtalsdag 1 till 60
//      dagar fram och inte redan aviserat för den dagen.
//   2. Fakturan för perioden har gått till Fortnox: för sent, inget mejl.
//   3. AKI: indexsteget säkras nu (contractIndexLoader.ensureIndexStep med 60
//      dagars framförhållning), så att procenten låses och blir densamma på
//      fakturan. Saknas indexvärdet: försök igen nästa dag. Ingen höjning:
//      inget mejl, index_notified_for sätts så att avtalet inte prövas om.
//      Premieutkast som redan finns för perioden räknas om till det nya
//      priset innan mejlet går, med fakturajobbets omräkning
//      (api/_lib/indexedPremiumDrafts.ts). Samlade fakturor räknas inte om.
//   4. Manuellt: mejlet går bara när ett steg finns på avtalsdagen.
//   5. Efter skickat mejl: index_notified_for = avtalsdagen och en händelse i
//      avtalets historik (contract_events, event_type 'indexation').
//
// Beslutet och mejlets innehåll: src/shared/contractIndexNotice.ts (ren).
//
// Säkerhetsbälten: högst 25 mejl per körning, aldrig två mejl för samma avtal
// och avtalsdag (index_notified_for och avtalshändelsen), och jobbet skickar
// bara skarpt när INDEX_NOTICE_ENABLED = 'true'. Annars beter det sig som en
// torrkörning och säger det i summeringen.
//
// ?dry=1: skriver ingenting (inte heller cron_runs) och skickar ingenting.
// Svaret listar per avtal vad som skulle hända. ?preview=<contractId> tar med
// mejlets ämne, html och text för det avtalet (bara när inget skickas skarpt).
// CRON_SECRET krävs alltid.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireCronSecret } from '../_lib/cronAuth'
import { withCronLog, type CronRunResult } from '../_lib/cronLogger'
import { baseTemplate } from '../email-templates'
import { INDEX_SETTINGS_COLUMNS, parseIndexSettings, type ContractIndexSettings, type IndexStepLike } from '../../src/shared/contractIndexation'
import {
  ensureIndexStep,
  INDEX_CONTRACT_COLUMNS,
  isLockedInvoice,
  loadIndexValues,
  loadPremiumSteps,
  premiumInvoicesCovering,
  type IndexContractRow,
} from '../../src/shared/contractIndexLoader'
import {
  buildIndexNoticeEmail,
  decideIndexNotice,
  noticeCandidate,
  noticeEventRow,
  resolveNoticeRecipient,
  INDEX_NOTICE_EVENT_KIND,
  INDEX_NOTICE_FROM,
  INDEX_NOTICE_LEAD_DAYS,
  INDEX_NOTICE_MAX_PER_RUN,
  INDEX_NOTICE_REPLY_TO,
  NOTICE_SKIP_TEXT,
  type NoticeContract,
  type NoticeCustomer,
  type NoticeOutcome,
  type NoticeSkip,
} from '../../src/shared/contractIndexNotice'
import type { IndexSeriesKey, IndexValueRow } from '../../src/shared/indexSeries'
import {
  contractSourcesFromRows,
  CONTRACT_SOURCE_ITEM_COLUMNS,
  CONTRACT_SOURCE_STEP_COLUMNS,
  type ContractSourceItemRow,
  type ContractSourceLedgerRow,
  type ContractSourceStepRow,
} from '../../src/shared/contractInvoiceRows'
import { isAddonRulesV2 } from '../../src/shared/addonPlanV2'
import { applyIndexedPremiumDraftRefresh, planIndexedPremiumDraftRefresh } from '../_lib/indexedPremiumDrafts'

export const config = { maxDuration: 300 }

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!
const RESEND_API_KEY = process.env.RESEND_API_KEY

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

const LIVE_STATUSES = ['signed', 'active']

const CUSTOMER_COLUMNS =
  'id, company_name, customer_number, organization_number, parent_customer_id, invoice_delivery_method, billing_email, billing_address, contact_email'

type Row = NoticeContract & IndexContractRow & Record<string, unknown>

type Outcome = NoticeOutcome | 'queued' | 'failed' | 'already_notified'

type Detail = {
  contract_id: string
  customer: string | null
  contract: string | null
  mode: string | null
  contract_day: string
  outcome: Outcome
  reason: string
  percent: number | null
  price_before: number | null
  price_after: number | null
  monthly_after: number | null
  recipient: string | null
  recipient_source: string | null
  /** Indexsteget lades in i körningen (eller skulle ha lagts in i torrkörning) */
  index_step: 'inserted' | 'would_insert' | null
  /** Utkast för perioden som inte har gått till Fortnox */
  open_drafts: number
  /** Premieutkast som räknades om till det nya priset (i torrkörning: skulle räknas om) */
  drafts_refreshed: number
}

/** Dagens datum i svensk tid, ÅÅÅÅ-MM-DD (jobbet körs i UTC). */
function swedishToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

const isMissingColumn = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === '42703' || /index_(mode|series|floor|cap|notify|notified)/.test(error.message ?? ''))

async function sendEmail(args: { to: string; subject: string; html: string; text: string }): Promise<string | null> {
  if (!RESEND_API_KEY) throw new Error('RESEND_API_KEY saknas')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: INDEX_NOTICE_FROM,
      to: [args.to],
      reply_to: INDEX_NOTICE_REPLY_TO,
      subject: args.subject,
      html: args.html,
      text: args.text,
    }),
  })
  if (!response.ok) throw new Error(`Resend ${response.status}: ${await response.text()}`)
  const body = (await response.json().catch(() => null)) as { id?: string } | null
  return body?.id ?? null
}

async function loadContracts(): Promise<{ rows: Row[]; missingColumns: boolean }> {
  const rows: Row[] = []
  const columns = `${INDEX_CONTRACT_COLUMNS}, ${INDEX_SETTINGS_COLUMNS}, type, template_id, oneflow_contract_id, display_name, label, contract_type, company_name, billing_email, contact_email, invoice_reference, diary_number, addon_rules`
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('contracts')
      .select(columns)
      .in('status', LIVE_STATUSES)
      .eq('type', 'contract')
      .eq('index_notify', true)
      .in('index_mode', ['aki', 'manual'])
      .order('id')
      .range(from, from + 999)
    if (error) {
      if (isMissingColumn(error)) return { rows: [], missingColumns: true }
      throw new Error(`Kunde inte läsa avtalen: ${error.message}`)
    }
    rows.push(...((data ?? []) as unknown as Row[]))
    if (!data || data.length < 1000) break
  }
  return { rows, missingColumns: false }
}

async function loadCustomers(ids: string[]): Promise<Map<string, NoticeCustomer>> {
  const out = new Map<string, NoticeCustomer>()
  const unique = [...new Set(ids.filter(Boolean))]
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await supabase.from('customers').select(CUSTOMER_COLUMNS).in('id', unique.slice(i, i + 100))
    if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`)
    for (const c of (data ?? []) as unknown as NoticeCustomer[]) out.set(c.id, c)
  }
  return out
}

async function alreadySent(contractId: string, day: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('contract_events')
    .select('id')
    .eq('contract_id', contractId)
    .eq('event_type', 'indexation')
    .contains('metadata', { kind: INDEX_NOTICE_EVENT_KIND, contract_day: day })
    .limit(1)
  if (error) throw new Error(`Kunde inte läsa avtalshändelserna: ${error.message}`)
  return !!data && data.length > 0
}

async function markNotified(contractId: string, day: string): Promise<void> {
  const { error } = await supabase.from('contracts').update({ index_notified_for: day }).eq('id', contractId)
  if (error) throw new Error(`Kunde inte sätta index_notified_for: ${error.message}`)
}

/**
 * Premieutkast som redan finns för perioden får det nya priset, med samma
 * omräkning som fakturajobbet gör efter ett indexsteg
 * (api/_lib/indexedPremiumDrafts.ts): bara redigerbara utkast per avtal som
 * exakt motsvarar planen före steget. Körs för varje AKI-avtal med ett
 * automatiskt steg på avtalsdagen (inlagt nu eller tidigare), så att en
 * omräkning som misslyckades en dag görs nästa; ett redan omräknat eller
 * handändrat utkast motsvarar inte planen före steget och lämnas. Avtal med
 * tilläggsregler v2 räknas inte om här, samma som i fakturajobbet.
 * virtualStep: stegets rad i torrkörning (finns inte i databasen).
 * Torrkörning räknar men skriver inte.
 */
async function refreshDraftsForIndexStep(
  c: Row,
  day: string,
  today: string,
  live: boolean,
  virtualStep: ContractSourceStepRow | null
): Promise<number> {
  if (isAddonRulesV2(c as { addon_rules?: string | null })) return 0
  const [{ data: stepData, error: stepErr }, { data: items, error: itemErr }, { data: ledger, error: ledgerErr }] = await Promise.all([
    supabase.from('contract_premium_events').select(CONTRACT_SOURCE_STEP_COLUMNS).eq('contract_id', c.id),
    supabase
      .from('case_billing_items')
      .select(CONTRACT_SOURCE_ITEM_COLUMNS)
      .eq('case_id', c.id)
      .eq('case_type', 'contract')
      .eq('item_type', 'service')
      .neq('status', 'cancelled'),
    supabase.rpc('contract_addon_ledger', { p_contract_id: c.id }),
  ])
  if (stepErr) throw new Error(`Kunde inte läsa premietrappan: ${stepErr.message}`)
  if (itemErr) throw new Error(`Kunde inte läsa avtalsraderna: ${itemErr.message}`)
  if (ledgerErr) throw new Error(`Kunde inte läsa tilläggsstationerna: ${ledgerErr.message}`)
  const stepRows = (stepData ?? []) as ContractSourceStepRow[]
  const isIdxStep = (s: ContractSourceStepRow) =>
    String(s.effective_from).slice(0, 10) === day && s.event_type === 'indexation' && s.source === 'auto_index'
  const inDb = stepRows.some(isIdxStep)
  if (!inDb && !virtualStep) return 0
  const preSteps = stepRows.filter((s) => !isIdxStep(s))
  const withSteps = inDb ? stepRows : [...preSteps, virtualStep as ContractSourceStepRow]
  const itemRows = (items ?? []) as unknown as ContractSourceItemRow[]
  const ledgerRows = (ledger ?? []) as ContractSourceLedgerRow[]
  const refreshes = await planIndexedPremiumDraftRefresh(supabase, {
    contract: c,
    sources: { ...contractSourcesFromRows(c.id, c, withSteps, itemRows, ledgerRows), equipmentInvoiceMode: 'separate' },
    preIndex: contractSourcesFromRows(c.id, c, preSteps, itemRows, ledgerRows),
    today,
  })
  if (live) for (const r of refreshes) await applyIndexedPremiumDraftRefresh(supabase, r)
  return refreshes.length
}

const hasPriceStepOn = (steps: ReadonlyArray<IndexStepLike>, day: string) =>
  steps.some((s) => String(s.effective_from).slice(0, 10) === day && (s.event_type === 'indexation' || s.event_type === 'adjustment'))

type RunResult = { status: 'success' | 'partial'; summary: Record<string, unknown> }

async function run(opts: { live: boolean; preview: string | null; modeText: string }): Promise<RunResult> {
  const today = swedishToday()
  const counts: Record<string, number> = {
    checked: 0,
    sent: 0,
    would_send: 0,
    waiting_for_index: 0,
    no_increase: 0,
    manual_missing: 0,
    too_late: 0,
    missing_email: 0,
    queued: 0,
    failed: 0,
    already_notified: 0,
    index_steps_inserted: 0,
    drafts_refreshed: 0,
    would_refresh_drafts: 0,
  }
  const skipped: Partial<Record<NoticeSkip, number>> = {}
  const details: Detail[] = []
  const missingEmail: Array<{ contract_id: string; customer: string | null; contract: string | null; contract_day: string }> = []
  const errors: Array<{ contract_id: string; message: string }> = []
  let preview: Record<string, unknown> | null = null

  const { rows, missingColumns } = await loadContracts()
  if (missingColumns) {
    return {
      status: 'success' as const,
      summary: { mode: opts.modeText, today, note: 'Indexkolumnerna saknas i databasen (migrationen 20261201_contract_index_settings.sql)', counts },
    }
  }
  counts.checked = rows.length

  // Urvalet (rent)
  const eligible: Array<{ c: Row; settings: ContractIndexSettings; day: string }> = []
  for (const c of rows) {
    const settings = parseIndexSettings(c)
    const cand = noticeCandidate(c, settings, today)
    if (cand.skip) {
      skipped[cand.skip] = (skipped[cand.skip] ?? 0) + 1
      if (cand.skip === 'already_notified') counts.already_notified++
      if (opts.preview === c.id) preview = { contract_id: c.id, note: NOTICE_SKIP_TEXT[cand.skip] }
      continue
    }
    eligible.push({ c, settings, day: cand.day })
  }
  eligible.sort((a, b) => a.day.localeCompare(b.day) || a.c.id.localeCompare(b.c.id))

  if (eligible.length > 0) {
    const akiSeries = [
      ...new Set(eligible.filter((e) => e.settings.index_mode === 'aki').map((e) => (e.settings.index_series ?? 'AKI_ARB_N') as IndexSeriesKey)),
    ]
    const indexRows: IndexValueRow[] = akiSeries.length > 0 ? await loadIndexValues(supabase, akiSeries) : []
    const customers = await loadCustomers(eligible.map((e) => String(e.c.customer_id ?? '')))
    const parentIds = [...customers.values()].map((c) => c.parent_customer_id ?? '').filter((id) => id && !customers.has(id))
    const parents = await loadCustomers(parentIds)
    const customerById = (id: string | null | undefined) => (id ? customers.get(id) ?? parents.get(id) ?? null : null)

    for (const { c, settings, day } of eligible) {
      const customer = customerById(c.customer_id as string | null)
      const parent = customerById(customer?.parent_customer_id)
      const customerName = (customer?.company_name ?? c.company_name ?? null) || null
      const contractName = ((c.display_name as string | null) ?? '').trim() || (c.label as string | null) || (c.contract_type as string | null) || null
      const detail: Detail = {
        contract_id: c.id,
        customer: customerName,
        contract: contractName,
        mode: settings.index_mode,
        contract_day: day,
        outcome: 'queued',
        reason: '',
        percent: null,
        price_before: null,
        price_after: null,
        monthly_after: null,
        recipient: null,
        recipient_source: null,
        index_step: null,
        open_drafts: 0,
        drafts_refreshed: 0,
      }
      details.push(detail)

      // Högst 25 mejl per körning: resten väntar till nästa dag (inget läses eller skrivs)
      if (counts.sent + counts.would_send >= INDEX_NOTICE_MAX_PER_RUN) {
        detail.outcome = 'queued'
        detail.reason = `Högst ${INDEX_NOTICE_MAX_PER_RUN} mejl per körning, prövas nästa dag`
        counts.queued++
        continue
      }

      try {
        // Aldrig två mejl för samma avtal och avtalsdag
        if (await alreadySent(c.id, day)) {
          detail.outcome = 'already_notified'
          detail.reason = 'Mejlet är redan skickat (avtalshändelsen finns)'
          counts.already_notified++
          if (opts.live) await markNotified(c.id, day)
          continue
        }

        const covering = await premiumInvoicesCovering(supabase, c.id, day)
        const locked = covering.some(isLockedInvoice)
        detail.open_drafts = covering.filter((inv) => !isLockedInvoice(inv)).length

        let steps: IndexStepLike[]
        if (settings.index_mode === 'aki' && !locked) {
          const r = await ensureIndexStep(supabase, {
            contract: c,
            indexRows,
            today,
            settings,
            createdBy: 'system',
            dryRun: !opts.live,
            leadDays: INDEX_NOTICE_LEAD_DAYS,
            graceDays: -1,
          })
          if (r.error) throw new Error(`Indexsteget kunde inte läggas in: ${r.error}`)
          if (r.contractDay && r.contractDay !== day) throw new Error(`Avtalsdagen skiljer sig: ${r.contractDay} mot ${day}`)
          steps = r.steps
          if (r.inserted) {
            detail.index_step = 'inserted'
            counts.index_steps_inserted++
            await supabase.from('contract_events').insert({
              contract_id: c.id,
              event_type: 'indexation',
              title: `Indexering gäller från ${day}`,
              detail: `${r.result?.priceBefore?.toLocaleString('sv-SE')} → ${r.result?.priceAfter?.toLocaleString('sv-SE')} kr/år · ${r.result?.indexReference ?? ''}`,
              metadata: { source: 'auto_index', percent: r.result?.percent ?? null, by: 'contract-index-notice' },
              created_by_name: 'Prisjusteringsavisering',
            })
          } else if (!opts.live && r.shouldInsert) {
            detail.index_step = 'would_insert'
          }
          // Utkast som redan finns för perioden får det nya priset innan kunden får beskedet
          const virtualStep =
            detail.index_step === 'would_insert' && r.result?.priceAfter != null
              ? {
                  effective_from: day,
                  annual_value: r.result.priceAfter,
                  event_type: 'indexation',
                  source: 'auto_index',
                  percent: r.result.percent,
                  note: r.result.invoiceText ?? '',
                }
              : null
          detail.drafts_refreshed = await refreshDraftsForIndexStep(c, day, today, opts.live, virtualStep)
          counts[opts.live ? 'drafts_refreshed' : 'would_refresh_drafts'] += detail.drafts_refreshed
        } else {
          steps = await loadPremiumSteps(supabase, c.id)
        }

        const recipient = resolveNoticeRecipient({ contract: c, customer, parent })
        const decision = decideIndexNotice({ contract: c, customerName, settings, contractDay: day, steps, indexRows, locked, recipient })
        detail.outcome = decision.outcome
        detail.reason = decision.reason
        detail.percent = decision.percent
        detail.price_before = decision.priceBefore
        detail.price_after = decision.priceAfter
        detail.monthly_after = decision.content?.monthlyAfter ?? null
        detail.recipient = recipient?.email ?? null
        detail.recipient_source = recipient?.source ?? null

        if (decision.outcome === 'no_increase') {
          counts.no_increase++
          if (opts.live) await markNotified(c.id, day)
          continue
        }
        if (decision.outcome === 'missing_email') {
          counts.missing_email++
          missingEmail.push({ contract_id: c.id, customer: customerName, contract: contractName, contract_day: day })
          continue
        }
        if (decision.outcome !== 'send' || !decision.content || !recipient) {
          counts[decision.outcome] = (counts[decision.outcome] ?? 0) + 1
          continue
        }

        const email = buildIndexNoticeEmail(decision.content)
        const html = baseTemplate(email.html, email.subject)
        if (opts.preview === c.id && !opts.live) {
          preview = { contract_id: c.id, to: recipient.email, from: INDEX_NOTICE_FROM, reply_to: INDEX_NOTICE_REPLY_TO, subject: email.subject, html, text: email.text }
        }

        if (!opts.live) {
          counts.would_send++
          continue
        }

        // Skarpt: priset måste vara låst i trappan innan kunden får det
        if (!hasPriceStepOn(steps, day)) throw new Error('Steget på avtalsdagen saknas i premietrappan, inget mejl')

        let resendId: string | null
        try {
          resendId = await sendEmail({ to: recipient.email, subject: email.subject, html, text: email.text })
        } catch (mailErr) {
          detail.outcome = 'failed'
          detail.reason = `Mejlet kunde inte skickas: ${mailErr instanceof Error ? mailErr.message : String(mailErr)}`
          counts.failed++
          console.error(`[contract-index-notice] ${c.id}: ${detail.reason}`)
          errors.push({ contract_id: c.id, message: detail.reason })
          continue
        }
        counts.sent++
        // Mejlet har gått: fel här loggas men stoppar inte körningen. Avtalshändelsen
        // skrivs först, den hindrar ett andra mejl även om markeringen misslyckas.
        const { error: evErr } = await supabase
          .from('contract_events')
          .insert(noticeEventRow({ contractId: c.id, content: decision.content, recipient, sentAt: swedishToday(), resendId }))
        if (evErr) errors.push({ contract_id: c.id, message: `Mejlet skickat men avtalshändelsen kunde inte skrivas: ${evErr.message}` })
        try {
          await markNotified(c.id, day)
        } catch (markErr) {
          errors.push({ contract_id: c.id, message: `Mejlet skickat men ${markErr instanceof Error ? markErr.message : String(markErr)}` })
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        detail.outcome = 'failed'
        detail.reason = message
        counts.failed++
        errors.push({ contract_id: c.id, message })
      }
    }
  }

  if (opts.preview && !preview) preview = { contract_id: opts.preview, note: 'Avtalet finns inte i urvalet (aviseringen av, fel läge eller inte levande)' }

  return {
    status: errors.length > 0 ? ('partial' as const) : ('success' as const),
    summary: {
      mode: opts.modeText,
      today,
      window: `avtalsdagar 1 till ${INDEX_NOTICE_LEAD_DAYS} dagar fram`,
      counts,
      skipped,
      missing_email: missingEmail,
      details,
      errors,
      ...(opts.preview ? { preview } : {}),
    },
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const dry = req.query.dry === '1' || req.query.dry === 'true'
  const enabled = process.env.INDEX_NOTICE_ENABLED === 'true'
  const live = !dry && enabled
  const modeText = live ? 'skarp' : dry ? 'torrkörning (dry=1)' : 'torrkörning: INDEX_NOTICE_ENABLED är inte true, inget skickas'
  const previewParam = typeof req.query.preview === 'string' && req.query.preview.trim() ? req.query.preview.trim() : null

  // dry=1 skriver ingenting, inte heller loggraden i cron_runs
  const result: CronRunResult<Record<string, unknown>> = dry
    ? await run({ live: false, preview: previewParam, modeText }).catch((err) => ({
        status: 'failed' as const,
        summary: {} as Record<string, unknown>,
        errorMessage: err instanceof Error ? err.message : String(err),
      }))
    : await withCronLog<Record<string, unknown>>('contract-index-notice', () => run({ live, preview: live ? null : previewParam, modeText }))

  if (result.status === 'failed') {
    return res.status(500).json({ success: false, error: result.errorMessage, ...result.summary })
  }
  return res.status(200).json({ success: true, ...result.summary })
}
