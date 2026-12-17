// api/cron/addon-decision-reminder.ts
// Påminnelsen om tillägg att besluta (3.161.0).
//
// Tilläggsstationer som teknikern satt ut "utöver avtal" faktureras först när
// en faktureringsansvarig (profiles.can_approve_invoices) har beslutat dem.
// När ett tillägg har väntat 2 svenska arbetsdagar från utsättningen går ett
// mejl till alla aktiva faktureringsansvariga: ämne "N tilläggsstationer
// väntar på beslut · Kund", en rad per enhet med tekniker, datum och belopp
// exkl. moms, och en knapp per enhet som öppnar beslutsrutan i kundkortet.
//
// Underlaget är addon_decision_queue (samma lista som Faktureringen, klockan
// och koordinatorns startsida). Mejlet och beloppet byggs i
// src/shared/addonDecisionQueue.ts. Ett mejl per enhet, avtal och
// utsättningsomgång: addon_decision_reminders (unik på enhet, avtal och
// första markeringens dag). Dag 5 tar koordinatorns startsida över, inget
// mejl till.
//
// Körs vardagar 06:30 UTC (vercel.json). På en röd dag skickas inget; nästa
// arbetsdag tar det som väntar.
//
// ?dry=1: skriver ingenting (inte heller cron_runs) och skickar ingenting.
// Svaret listar vad som skulle skickas; ?preview=1 tar med ämne och text.
// CRON_SECRET krävs alltid.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireCronSecret } from '../_lib/cronAuth'
import { withCronLog, type CronRunResult } from '../_lib/cronLogger'
import { baseTemplate } from '../email-templates'
import {
  ADDON_REMINDER_WORKDAYS,
  addonDecisionInvoice,
  buildAddonReminderEmail,
  normalizeQueueRow,
  workdaysSince,
  type AddonQueueRow,
} from '../../src/shared/addonDecisionQueue'
import { isSwedishWorkday } from '../../src/utils/swedishHolidays'

export const config = { maxDuration: 120 }

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY!
const RESEND_API_KEY = process.env.RESEND_API_KEY
const APP_URL = process.env.VITE_APP_URL || 'https://kundportal.vercel.app'
const FROM = 'BeGone Kundportal <noreply@begone.se>'
/** Säkerhetsbälte: högst så många mejl per körning */
const MAX_MAILS_PER_RUN = 40

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

/** Dagens datum i svensk tid, ÅÅÅÅ-MM-DD (jobbet körs i UTC) */
function swedishToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function dayAsDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

interface Approver {
  id: string
  email: string
  name: string | null
  base: '/admin' | '/koordinator'
}

type Detail = {
  customer: string
  units: string[]
  stations: number
  amount_kr: number
  recipients: string[]
  outcome: 'sent' | 'would_send' | 'failed' | 'partial'
  error?: string
  preview?: { subject: string; text: string }
}

async function sendMail(to: string, subject: string, html: string, text: string): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, html, text }),
  })
  if (!response.ok) throw new Error(`Resend ${response.status}: ${await response.text()}`)
}

async function run(opts: { live: boolean; preview: boolean }): Promise<CronRunResult<Record<string, unknown>>> {
  const today = swedishToday()
  if (!isSwedishWorkday(dayAsDate(today))) {
    return { status: 'success', summary: { today, skipped: 'Inte en arbetsdag, inget skickas' } }
  }

  const { data, error } = await supabase.rpc('addon_decision_queue')
  if (error) throw new Error(`addon_decision_queue: ${error.message}`)
  const rows = ((data ?? []) as Record<string, unknown>[]).map(normalizeQueueRow)
  const due = rows.filter((r) => r.marked_day && workdaysSince(r.marked_day, today) >= ADDON_REMINDER_WORKDAYS)

  // Redan påminda omgångar
  const unitIds = [...new Set(due.map((r) => r.unit_id))]
  const done = new Set<string>()
  if (unitIds.length > 0) {
    const { data: sent, error: sentError } = await supabase
      .from('addon_decision_reminders')
      .select('unit_id, contract_id, marked_day')
      .in('unit_id', unitIds)
    if (sentError) throw new Error(`addon_decision_reminders: ${sentError.message}`)
    for (const s of (sent ?? []) as Array<{ unit_id: string; contract_id: string; marked_day: string }>) {
      done.add(`${s.unit_id}|${s.contract_id}|${String(s.marked_day).slice(0, 10)}`)
    }
  }
  const keyOf = (r: AddonQueueRow) => `${r.unit_id}|${r.contract_id}|${r.marked_day}`
  const toSend = due.filter((r) => !done.has(keyOf(r)))

  if (toSend.length === 0) {
    return { status: 'success', summary: { today, pending: rows.length, due: due.length, already_reminded: due.length, sent: 0, details: [] } }
  }

  // Mottagarna: alla aktiva faktureringsansvariga med e-post
  const { data: profs, error: profError } = await supabase
    .from('profiles')
    .select('id, email, display_name, role, is_admin')
    .eq('can_approve_invoices', true)
    .eq('is_active', true)
  if (profError) throw new Error(`profiles: ${profError.message}`)
  const approvers: Approver[] = ((profs ?? []) as Array<{ id: string; email: string | null; display_name: string | null; role: string | null; is_admin: boolean | null }>)
    .filter((p) => !!p.email)
    .map((p) => ({
      id: p.id,
      email: p.email as string,
      name: p.display_name?.trim() ? p.display_name.trim().split(/\s+/)[0] : null,
      base: p.role === 'admin' || p.is_admin ? '/admin' : '/koordinator',
    }))
  if (approvers.length === 0) {
    return { status: 'partial', summary: { today, due: toSend.length, sent: 0 }, errorMessage: 'Ingen aktiv faktureringsansvarig med e-post' }
  }

  // Ett mejl per kund och mottagare
  const byRoot = new Map<string, AddonQueueRow[]>()
  for (const r of toSend) byRoot.set(r.root_customer_id, [...(byRoot.get(r.root_customer_id) ?? []), r])

  const details: Detail[] = []
  let mails = 0
  let failures = 0
  for (const [, list] of byRoot) {
    const customer = list[0].root_name
    const amount = list.reduce((s, r) => s + addonDecisionInvoice(r, today).total, 0)
    const detail: Detail = {
      customer,
      units: list.map((r) => r.unit_name),
      stations: list.reduce((s, r) => s + r.station_count, 0),
      amount_kr: Math.round(amount * 100) / 100,
      recipients: [],
      outcome: opts.live ? 'sent' : 'would_send',
    }
    const sentTo: string[] = []
    const errors: string[] = []
    for (const a of approvers) {
      const mail = buildAddonReminderEmail({ customerName: customer, rows: list, today, appUrl: APP_URL, base: a.base, recipientName: a.name })
      if (!detail.preview && opts.preview) detail.preview = { subject: mail.subject, text: mail.text }
      detail.recipients.push(a.email)
      if (!opts.live) continue
      if (mails >= MAX_MAILS_PER_RUN) {
        errors.push(`Gränsen ${MAX_MAILS_PER_RUN} mejl per körning nådd`)
        break
      }
      try {
        await sendMail(a.email, mail.subject, baseTemplate(mail.html, mail.subject), mail.text)
        sentTo.push(a.email)
        mails++
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err))
      }
    }

    if (opts.live) {
      if (sentTo.length > 0) {
        // Omgången är påmind: inget nytt mejl för samma enhet, avtal och utsättning
        const { error: insError } = await supabase.from('addon_decision_reminders').upsert(
          list.map((r) => ({
            root_customer_id: r.root_customer_id,
            unit_id: r.unit_id,
            contract_id: r.contract_id,
            marked_day: r.marked_day,
            station_count: r.station_count,
            amount_kr: Math.round(addonDecisionInvoice(r, today).total * 100) / 100,
            recipients: sentTo,
          })),
          { onConflict: 'unit_id,contract_id,marked_day', ignoreDuplicates: true }
        )
        if (insError) errors.push(`Påminnelsen kunde inte sparas: ${insError.message}`)
      }
      if (errors.length > 0) {
        failures++
        detail.outcome = sentTo.length > 0 ? 'partial' : 'failed'
        detail.error = errors.join('; ')
      }
    }
    details.push(detail)
  }

  return {
    status: failures === 0 ? 'success' : failures === details.length ? 'failed' : 'partial',
    summary: {
      today,
      mode: opts.live ? 'skarp' : 'torrkörning',
      pending: rows.length,
      due: due.length,
      already_reminded: due.length - toSend.length,
      customers: details.length,
      mails,
      details,
    },
    errorMessage: failures > 0 ? `${failures} kund(er) fick inte alla mejl` : undefined,
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const dry = req.query.dry === '1' || req.query.dry === 'true'
  const preview = req.query.preview === '1' || req.query.preview === 'true'
  const live = !dry && !!RESEND_API_KEY

  // dry=1 skriver ingenting, inte heller loggraden i cron_runs
  const result: CronRunResult<Record<string, unknown>> = dry
    ? await run({ live: false, preview }).catch((err) => ({
        status: 'failed' as const,
        summary: {} as Record<string, unknown>,
        errorMessage: err instanceof Error ? err.message : String(err),
      }))
    : await withCronLog<Record<string, unknown>>('addon-decision-reminder', () => run({ live, preview: false }))

  if (result.status === 'failed') {
    return res.status(500).json({ success: false, error: result.errorMessage, ...result.summary })
  }
  return res.status(200).json({ success: true, ...result.summary })
}
