// src/components/admin/customers/record/useUpcomingInvoices.ts
//
// Kommande fakturor ur avtalskartans planerare, delade av Fakturering och
// intäkter (underfliken Kommande, kundkort3/fakturering/Kommande.tsx, där
// Varför per rad byggs ur planens period och avtalets regel i
// kundkort3/fakturering/regler.ts) och Översiktens tidslinje. Två lager:
//   upcoming  perioder som inte börjat, med eller utan utkast i databasen
//   beyond    första perioden i nästa förlängning per avtal (inte planerad än),
//             med sista uppsägningsdag och dagen utkastet skapas
// Samma periodmatematik som planeraren, aldrig egen räkning i vyerna.
//
// Planen räknas en gång per kundkort: kundkortet räknar och skickar den till
// Fakturering-fliken (shared), som annars räknade samma plan en gång till
// parallellt (fliken är monterad men dold). upcoming = null medan den räknas,
// vyerna visar då en laddningsmarkering.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ContractInvoiceGenerator, type BillingPlanEntry } from '../../../../services/contractInvoiceGenerator'
import { nextRenewal, DEFAULT_INVOICE_LEAD_DAYS, type PlanningContract } from '../../../../shared/contractPlanner'
import { contractDisplayName, formatDateSv, formatKr, formatMonthSv, type RecordContract } from '../../../../hooks/useCustomerRecord'
import type { RecordTimelineEvent } from './ContractTimelineList'

export interface BeyondPeriod {
  contract: RecordContract
  periodStart: string
  periodEnd: string
  invoiceDate: string
  amount: number
  /** Sista dag att säga upp för att slippa perioden */
  noticeDeadline: string | null
  /** Dagen cronen skapar utkastet (dagen efter sista uppsägningsdag) */
  planDate: string
}

export interface UpcomingInvoices {
  /** null = räknar ännu */
  upcoming: BillingPlanEntry[] | null
  error: string | null
  beyond: BeyondPeriod[]
  /** Räkna om planen (Försök igen). Gör inget när planen delas in utifrån. */
  retry: () => void
}

/** Planeraren får räkna så här länge, sedan visas felrutan med Försök igen */
export const PLAN_TIDSGRANS_MS = 15000

/** Avvisar när löftet inte blivit klart inom ms (snurran får aldrig snurra utan slut). */
export function medTidsgrans<T>(p: Promise<T>, ms: number, text: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(text)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

export function useUpcomingInvoices(
  rootId: string,
  contracts: RecordContract[],
  invoiceCount: number,
  /** Planen som redan räknas av kundkortet. Anges den räknar kroken inte själv. */
  shared?: { upcoming: BillingPlanEntry[] | null; error: string | null }
): UpcomingInvoices {
  const [ownUpcoming, setUpcoming] = useState<BillingPlanEntry[] | null>(null)
  const [ownError, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const useShared = shared !== undefined

  // Planen läses om när ett avtal sägs upp eller uppsägningen ångras (samma
  // antal avtal och fakturor, men annan sista dag), så att utkasten som finns
  // till och med sista dagen står kvar i listan och tidslinjen
  const contractsKey = contracts.map((c) => `${c.id}:${c.terminated_at ?? ''}:${c.effective_end_date ?? ''}`).join('|')
  // Första planen delas med avtalets inställningsgrupper (planCombinedShared),
  // omräkningar efter ändringar räknas färskt. Nyckeln, inte antalet
  // körningar, avgör (StrictMode kör effekten två gånger)
  const forraNyckel = useRef<string | null>(null)
  useEffect(() => {
    if (useShared) return
    if (contracts.length === 0) {
      setUpcoming([])
      return
    }
    let cancelled = false
    setUpcoming(null)
    setError(null)
    const nyckel = `${rootId}|${contractsKey}|${invoiceCount}|${attempt}`
    const fresh = forraNyckel.current !== null && forraNyckel.current !== nyckel
    forraNyckel.current = nyckel
    ;(async () => {
      try {
        const plans = await medTidsgrans(
          ContractInvoiceGenerator.planCombinedShared(rootId, { fresh }),
          PLAN_TIDSGRANS_MS,
          'Kunde inte räkna fram kommande fakturor inom 15 sekunder.'
        )
        const merged = ContractInvoiceGenerator.mergePlans(rootId, plans)
        // Kommande = perioder som inte börjat: både utkast som redan finns
        // (keep/update) och sådana planeraren skulle skapa (create/later).
        const today = new Date().toISOString().slice(0, 10)
        const list = merged.entries
          .filter(
            (e) =>
              e.planned &&
              e.planned.periodStart >= today &&
              (e.action === 'create' || e.action === 'keep' || e.action === 'update' || e.action === 'later')
          )
          .sort((a, b) => (a.planned!.periodStart + (a.kind ?? 'premium')).localeCompare(b.planned!.periodStart + (b.kind ?? 'premium')))
        if (!cancelled) setUpcoming(list)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Kunde inte räkna fram kommande fakturor')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [rootId, contractsKey, invoiceCount, useShared, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const upcoming = useShared ? shared.upcoming : ownUpcoming
  const error = useShared ? shared.error : ownError

  const beyond = useMemo<BeyondPeriod[]>(() => {
    const known = new Set((upcoming ?? []).map((e) => `${e.contractId ?? ''}|${e.planned!.periodStart}`))
    const out: BeyondPeriod[] = []
    for (const c of contracts) {
      const pc = c as unknown as PlanningContract
      if (pc.terminated_at || pc.billing_active === false) continue
      // Nästa förlängning som inte är planerad än: den planeras dagen efter
      // sista uppsägningsdag (contractPlanner.nextRenewal, samma regel som cronen).
      const next = nextRenewal(pc, { leadDays: DEFAULT_INVOICE_LEAD_DAYS })
      if (!next || known.has(`${c.id}|${next.period.periodStart}`)) continue
      out.push({
        contract: c,
        periodStart: next.period.periodStart,
        periodEnd: next.period.periodEnd,
        invoiceDate: next.period.invoiceDate,
        amount: next.period.amount,
        noticeDeadline: next.noticeDeadline,
        planDate: next.planDate,
      })
    }
    return out.sort((a, b) => a.periodStart.localeCompare(b.periodStart))
  }, [contracts, upcoming])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { upcoming, error, beyond, retry }
}

/**
 * Tidslinjehändelser för kommande fakturor. Datumet är dagen fakturan skapas
 * (utkast) eller kommer att skapas, det är den dagen något händer hos oss.
 */
export function buildUpcomingInvoiceEvents(
  upcoming: BillingPlanEntry[] | null,
  beyond: BeyondPeriod[],
  contracts: RecordContract[]
): RecordTimelineEvent[] {
  const names = new Map(contracts.map((c) => [c.id, contractDisplayName(c)]))
  const events: RecordTimelineEvent[] = []
  for (const e of upcoming ?? []) {
    const p = e.planned
    if (!p) continue
    const exists = e.action !== 'create' && e.action !== 'later' && !!e.existingId
    const tag = e.consolidated ? 'Samlingsfaktura' : e.contractLabel ?? (e.contractId ? names.get(e.contractId) : undefined) ?? undefined
    events.push({
      date: p.invoiceDate,
      kind: 'invoice',
      title: `Faktura ${formatMonthSv(p.periodStart)}`,
      detail: exists
        ? `${formatKr(p.subtotal)} · utkast finns, skickas till Fortnox när det godkänts`
        : `${formatKr(p.subtotal)} · skapas ${formatDateSv(p.invoiceDate)}`,
      tag,
    })
  }
  for (const b of beyond) {
    events.push({
      date: b.invoiceDate,
      kind: 'invoice',
      title: `Faktura ${formatMonthSv(b.periodStart)}`,
      detail:
        `${formatKr(b.amount)} · utkastet skapas ${formatDateSv(b.planDate)} om avtalet inte sägs upp` +
        (b.noticeDeadline ? ` senast ${formatDateSv(b.noticeDeadline)}` : ''),
      tag: contractDisplayName(b.contract),
    })
  }
  return events
}
