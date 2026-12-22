// src/components/admin/customers/record/ContractPremiumSection.tsx
// § 6 Premie och fakturering på avtalspappret i Avtalskartan.
//
// Här bor det som styr årspremiefakturan: årspremie, faktureringsfrekvens,
// ankarmånad och premietrappan (contract_premium_events). Nästa faktura
// härleds ur samma periodregel som fakturaplaneringen använder (perioder
// börjar den första i ankarmånaden). All skrivning går via
// ContractScopeService.setPremium / addPremiumEvent.
//
// Prisjustering (2026-12-01): har avtalet en premietrappa ändras årspremien
// bara via Korrigera pris i panelen (ContractIndexPanels, admin och
// bekräftelse); formuläret här sparar då frekvens och ankarmånad. Pappret
// visar läget under 6.2 och nästa AKI-indexering som kommande steg i trappan.
//
// Fas 2 (docs/avtalskarta-motor-plan.md) gör trappan till fakturakälla och
// lägger till samlad faktura (gemet). Tills dess visar 7.4 att avtalet
// faktureras för sig.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Icon } from '../../../icons/Icon'
import { PREMIUM_REVIEW_NOTE } from '../../../../shared/premiumReview'
import { reviewDateKey } from '../../../../shared/contractReview'
import type { ContractReviewInfo } from '../../../../services/contractReviewService'
import DateField from '../../../ui/DateField'
import {
  BILLING_FREQUENCY_LABEL,
  formatDateSv,
  formatKr,
  type CustomerRecordData,
  type RecordContract,
} from '../../../../hooks/useCustomerRecord'
import { todayKey } from '../../../../utils/contractLifecycle'
import { isStartDayMode, nextPeriodStart } from '../../../../shared/contractPeriods'
import { anchorDayText } from '../../../../shared/contractReview'
import { PANEL_INPUT_CLASS, PAPER_GEAR_CLASS, PAPER_INPUT_CLASS, PAPER_LINK_CLASS, type PaperInk, type SectionMode } from './paperInk'
import { changePercent, formatIndexPercent, formatKr as formatKrPlain, manualIndexWarnings, monthText } from '../../../../shared/contractIndexation'
import { indexPaperText, indexStatusSignal, useContractIndexStatus } from './ContractIndexPanels'
import { useAuth } from '../../../../contexts/AuthContext'
import { MedTips } from './kundkort2/ui'
import { AVTAL_HJALP } from './kundkort2/installningarHjalp'

type PremiumEvent = CustomerRecordData['premiumEvents'][number]

const FREQUENCIES: { value: string; label: string }[] = [
  { value: 'annual', label: 'Årsvis' },
  { value: 'semi_annual', label: 'Halvårsvis' },
  { value: 'quarterly', label: 'Kvartalsvis' },
  { value: 'monthly', label: 'Månadsvis' },
]

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']

const EVENT_LABEL: Record<string, string> = {
  start: 'Start',
  step_up: 'Upptrappning',
  indexation: 'Indexering',
  addition: 'Tillägg',
  adjustment: 'Justering',
  termination: 'Avslut',
}

/**
 * Nästa periodstart efter idag. Perioder börjar den 1:a i ankarmånaden och
 * upprepas enligt frekvensen; första perioden är den som avtalsstarten faller
 * i. Utan frekvens eller startdatum finns ingen nästa faktura att visa.
 */
export function nextInvoicePeriodStart(
  contract: Pick<RecordContract, 'billing_frequency' | 'billing_anchor_month' | 'contract_start_date' | 'start_date' | 'contract_end_date'> & {
    billing_anchor_mode?: string | null
  },
  today: string = todayKey()
): string | null {
  const start = contract.contract_start_date ?? contract.start_date
  if (!start || !contract.billing_frequency || contract.billing_frequency === 'on_demand') return null
  // Exakt avtalsdag (steg 12): samma periodregel som planeraren och SQL,
  // perioderna börjar på avtalsdagen. Gamla läget nedan är oförändrat.
  if (isStartDayMode({ billing_anchor_mode: contract.billing_anchor_mode ?? null, contract_start_date: contract.contract_start_date })) {
    const next = nextPeriodStart(
      {
        contract_start_date: contract.contract_start_date,
        billing_frequency: contract.billing_frequency,
        billing_anchor_month: contract.billing_anchor_month ?? null,
        billing_anchor_mode: contract.billing_anchor_mode ?? null,
      },
      today
    )
    if (!next || (contract.contract_end_date && next > contract.contract_end_date)) return null
    return next
  }
  const stepMonths =
    contract.billing_frequency === 'monthly'
      ? 1
      : contract.billing_frequency === 'quarterly'
        ? 3
        : contract.billing_frequency === 'semi_annual'
          ? 6
          : 12
  const startYear = Number(start.slice(0, 4))
  const startMonth = Number(start.slice(5, 7))
  const anchor = contract.billing_anchor_month ?? startMonth
  // Gå bakåt från ankarmånaden tills vi är på eller före avtalsstarten
  let y = startYear
  let m = anchor
  while (y * 12 + m > startYear * 12 + startMonth) {
    m -= stepMonths
    if (m < 1) {
      m += 12
      y -= 1
    }
  }
  // Stega framåt tills periodstarten ligger efter idag
  const key = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}-01`
  let guard = 0
  while (key(y, m) <= today && guard < 600) {
    m += stepMonths
    if (m > 12) {
      m -= 12
      y += 1
    }
    guard += 1
  }
  const next = key(y, m)
  if (contract.contract_end_date && next > contract.contract_end_date) return null
  return next
}

/** Årspremien delad på antalet fakturor per år (avrundad), samma som nästa faktura utan plan */
export function periodAmount(annual: number, frequency: string | null): number {
  const divisor = frequency === 'monthly' ? 12 : frequency === 'quarterly' ? 4 : frequency === 'semi_annual' ? 2 : 1
  return Math.round(annual / divisor)
}

/** Rad ur fakturaplanen som rör det här avtalet (från ContractInvoiceGenerator). */
export interface PremiumPlanEntry {
  action: string
  /** Fakturatyp: premium, equipment (tillägg per år), equipment_monthly (tillägg per månad) */
  kind?: string
  periodStart: string
  periodEnd: string
  /** Fakturans belopp exkl. moms (hela fakturan vid samlad) */
  subtotal: number
  invoiceDate: string
  dueDate: string
  existingStatus?: string | null
  /** Utkastet som perioden har i portalen (för märkningen "ändrat för hand") */
  existingId?: string | null
  consolidated?: boolean
  reason?: string
  /** Perioden har börjat och fakturan finns i Fortnox, men utkastet är inte kopplat (Fortnox-kontrollen) */
  fortnoxUnlinked?: boolean
  /** Fakturans rader som Fortnox får dem (förhandsvisning i panelen) */
  rows?: Array<{ name: string; quantity: number; unit_price: number; total_price: number; contract_id?: string | null }>
}

interface Props {
  contract: RecordContract
  premiumEvents: PremiumEvent[]
  /** Årsvärdet som gäller idag (ur trappan, annars annual_value) */
  annualInForce: number | null
  ink: PaperInk
  archived: boolean
  /** Kundens faktureringsläge (gemet) */
  invoiceMode?: 'per_contract' | 'consolidated'
  /** Fakturaplanens rader för avtalet, i periodordning */
  planEntries?: PremiumPlanEntry[]
  /** Utkast som är ändrade för hand (ContractDraftSync.getHandEditedFlags) */
  handEditedIds?: ReadonlySet<string>
  /** Koppla en Fortnox-faktura till en passerad period utan faktura */
  onLinkFortnox?: (period: { periodStart: string; periodEnd: string; expectedSubtotal: number | null; kind?: string }) => void
  onSavePremium?: (input: { annualValue: number | null; billingFrequency: string | null; billingAnchorMonth: number | null }) => Promise<void>
  /** Bekräfta premie uträknad ur Oneflows produkttabell (contracts.premium_needs_review) */
  onConfirmPremium?: () => Promise<void>
  /** Kontrollerat avtal (src/shared/contractReview.ts): läget och vem/när */
  review?: ContractReviewInfo | null
  /** Markera som kontrollerat. Samma behörighet som att ändra premien. */
  onMarkReviewed?: () => Promise<void>
  onAddPremiumEvent?: (input: {
    eventType: 'step_up' | 'indexation' | 'adjustment'
    effectiveFrom: string
    annualValue: number
    note: string | null
  }) => Promise<void>
  /** paper = läsning på pappret (default), settings = formulären öppna i panelen */
  mode?: SectionMode
  /** Kugghjulet i rubriken: öppna panelen på Fakturering */
  onOpenSettings?: () => void
  /** Avropsavtal: hur kundens ärenden faktureras (customers.adhoc_invoice_grouping). Saknas = raden visas inte. */
  adhocGrouping?: 'per_case' | 'monthly_batch'
  /** Inmatningsfältens klass i settings-läget (nya kundkortet skickar sin egen) */
  inputClass?: string
  /**
   * Kundkort 3, etapp 9: vilken del som visas i settings-läget.
   * premie = kontrollerat, premie att bekräfta, första årspremien och trappan
   * med stegen (Priser och prislista). fakturering = frekvens, ankarmånad,
   * perioder utan faktura och nästa faktura. allt = som förut.
   */
  del?: 'allt' | 'premie' | 'fakturering'
  /** Trappan ritas av avsnittet självt (tabell): här visas bara stegformuläret */
  utanTrappvy?: boolean
  /** Avsnittets egna knappar (Lägg till steg, Indexjustering): formuläret öppnas när nyckeln ändras */
  stegBegaran?: { typ: 'step_up' | 'indexation'; nyckel: number } | null
}

/** Nästa faktura, tillägg och luckor ur fakturaplanen. Delas av § 6 och pulsen. */
export function premiumSummary(input: {
  contract: RecordContract
  annualInForce: number | null
  planEntries?: PremiumPlanEntry[]
  today?: string
}) {
  const { contract, annualInForce, planEntries } = input
  const today = input.today ?? todayKey()
  const frequency = contract.billing_frequency ?? null
  const frequencyLabel = frequency ? BILLING_FREQUENCY_LABEL[frequency] ?? frequency : null
  const anchor = contract.billing_anchor_month ?? null
  const nextStart = nextInvoicePeriodStart(contract, today)
  const paused = contract.billing_active === false
  const pausedUntil = paused && contract.billing_paused_until ? formatDateSv(contract.billing_paused_until) : null
  const allEntries = planEntries ?? []
  const entries = allEntries.filter((e) => !e.kind || e.kind === 'premium')
  const equipmentEntries = allEntries.filter((e) => e.kind === 'equipment' || e.kind === 'equipment_monthly')
  const uncovered = allEntries.filter((e) => e.action === 'uncovered')
  const nextEntry = entries.find((e) => e.periodStart > today && e.action !== 'uncovered' && e.action !== 'delete')
  const nextEquipment = equipmentEntries.find((e) => e.periodStart >= today.slice(0, 7) + '-01' && e.action !== 'uncovered' && e.action !== 'delete')
  const nextLabel: { date: string; text: string } | null = nextEntry
    ? {
        date: nextEntry.periodStart,
        text:
          nextEntry.existingStatus && ['booked', 'sent', 'paid'].includes(nextEntry.existingStatus)
            ? `${formatKr(nextEntry.subtotal)} · ${nextEntry.existingStatus === 'paid' ? 'betald' : 'skickad'}`
            : nextEntry.existingStatus
              ? `${formatKr(nextEntry.subtotal)} · utkast${nextEntry.consolidated ? ', samlad' : ''}`
              : `${formatKr(nextEntry.subtotal)} · skapas ${formatDateSv(nextEntry.invoiceDate)}${nextEntry.consolidated ? ', samlad' : ''}`,
      }
    : nextStart
      ? { date: nextStart, text: annualInForce ? formatKr(periodAmount(annualInForce, frequency)) : 'belopp saknas' }
      : null
  return { today, frequency, frequencyLabel, anchor, nextStart, paused, pausedUntil, entries, equipmentEntries, uncovered, nextEntry, nextEquipment, nextLabel }
}

export const PREMIUM_MONTHS = MONTHS

/**
 * "årsvis · avtalsdag 30 juni" i exakt läge, annars "årsvis · juli" som
 * tidigare (eller bara frekvensen när ankarmånad saknas).
 */
function billingCadenceText(
  contract: Pick<RecordContract, 'contract_start_date'> & { billing_anchor_mode?: string | null },
  frequencyLabel: string,
  anchor: number | null
): string {
  if (contract.billing_anchor_mode === 'start_day' && contract.contract_start_date) {
    return `${frequencyLabel.toLowerCase()} · avtalsdag ${anchorDayText(contract.contract_start_date)}`
  }
  return `${frequencyLabel.toLowerCase()}${anchor ? ` · ${MONTHS[anchor - 1]}` : ''}`
}

export default function ContractPremiumSection({
  contract,
  premiumEvents,
  annualInForce,
  ink,
  archived,
  onSavePremium,
  onConfirmPremium,
  review,
  onMarkReviewed,
  onAddPremiumEvent,
  invoiceMode,
  planEntries,
  handEditedIds,
  onLinkFortnox,
  mode = 'paper',
  onOpenSettings,
  adhocGrouping,
  inputClass: inputClassOverride,
  del = 'allt',
  utanTrappvy = false,
  stegBegaran = null,
}: Props) {
  const settings = mode === 'settings'
  // Delningen gäller bara settings-läget; pappret visar allt som förut
  const visaPremie = !settings || del !== 'fakturering'
  const visaFakturering = !settings || del !== 'premie'
  const inputClass = settings ? (inputClassOverride ?? PANEL_INPUT_CLASS) : PAPER_INPUT_CLASS
  const [editing, setEditing] = useState(settings)
  const [stepForm, setStepForm] = useState<null | { eventType: 'step_up' | 'indexation' }>(null)
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // Premie att bekräfta: avtal gjort direkt i Oneflow (src/shared/premiumReview.ts).
  // Knappen bara för den som får ändra premien (samma villkor som redigeringen).
  const needsReview = contract.premium_needs_review === true
  const canConfirm = needsReview && !archived && !!onSavePremium && !!onConfirmPremium
  const confirm = async () => {
    if (!onConfirmPremium) return
    setConfirming(true)
    try {
      await onConfirmPremium()
    } catch {
      // Felet visas av anroparen
    } finally {
      setConfirming(false)
    }
  }

  // Kontrollerat avtal: knappen bara för den som får ändra premien
  const [marking, setMarking] = useState(false)
  const canMarkReviewed = !archived && !!onSavePremium && !!onMarkReviewed
  const reviewKind = review?.state ?? 'ej'
  const markReviewed = async () => {
    if (!onMarkReviewed) return
    setMarking(true)
    try {
      await onMarkReviewed()
    } catch {
      // Felet visas av anroparen
    } finally {
      setMarking(false)
    }
  }
  const reviewedWho = review?.reviewedAt
    ? `${reviewDateKey(review.reviewedAt)}${review.reviewedByName ? ` av ${review.reviewedByName}` : ''}`
    : null

  const [annualInput, setAnnualInput] = useState(settings && annualInForce != null ? String(annualInForce) : '')
  const [freqInput, setFreqInput] = useState(settings ? (contract.billing_frequency ?? 'annual') : '')
  const [anchorInput, setAnchorInput] = useState(settings && contract.billing_anchor_month ? String(contract.billing_anchor_month) : '')

  const [stepDate, setStepDate] = useState('')
  const [stepValue, setStepValue] = useState('')
  const [stepPercent, setStepPercent] = useState('')
  const [stepNote, setStepNote] = useState('')

  const { today, frequencyLabel, anchor, nextStart, paused, pausedUntil, uncovered, nextEntry, nextEquipment } = premiumSummary({ contract, annualInForce, planEntries })
  const sortedEvents = [...premiumEvents].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  // Pappret läser, panelen redigerar: stegknapparna finns bara i panelen
  // Manuell indexering och steg i trappan: bara admin, med bekräftelse (beslut 2026-12-02,
  // samma regel som Korrigera pris). Andra ser låsraden.
  const { isAdmin } = useAuth()
  const canStep = settings && !archived && !!onAddPremiumEvent && isAdmin
  const stepLocked = settings && !archived && !!onAddPremiumEvent && !isAdmin
  const [stepConfirm, setStepConfirm] = useState(false)
  // Prisjusteringen (2026-12-01): läget på pappret, nästa indexering i trappan
  // och gränserna för varningen vid "+ indexjustering"
  const indexStatus = useContractIndexStatus(contract.id, indexStatusSignal(contract, premiumEvents))
  // Har avtalet en premietrappa ändras årspremien bara via Korrigera pris
  // (admin och bekräftelse). Första startpriset sätts som förut i formuläret.
  const hasPremiumSteps = premiumEvents.length > 0

  const savePremium = async () => {
    if (!onSavePremium) return
    // Delat läge: den dolda halvan sparas med avtalets nuvarande värden, aldrig
    // med ett fält som lästes in när delen visades (andra halvan kan ha sparats sedan)
    const annual =
      hasPremiumSteps || (settings && del === 'fakturering')
        ? annualInForce
        : annualInput.trim()
          ? Number(annualInput.replace(/\s/g, '').replace(',', '.'))
          : null
    if (annual != null && !(annual >= 0)) return
    const frekvens = settings && del === 'premie' ? (contract.billing_frequency ?? 'annual') : freqInput || null
    const ankare = settings && del === 'premie' ? (contract.billing_anchor_month ?? null) : anchorInput ? Number(anchorInput) : null
    setSaving(true)
    try {
      await onSavePremium({
        annualValue: annual,
        billingFrequency: frekvens,
        billingAnchorMonth: ankare,
      })
      if (!settings) setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  const openStep = (eventType: 'step_up' | 'indexation') => {
    setStepDate(nextStart ?? today)
    setStepValue('')
    setStepPercent(eventType === 'indexation' ? '' : '')
    setStepNote(eventType === 'indexation' ? 'AKI' : '')
    setStepConfirm(false)
    setStepForm({ eventType })
  }

  // Avsnittets knappar öppnar formuläret, en gång per nyckel
  const begarNyckel = stegBegaran?.nyckel ?? null
  useEffect(() => {
    if (stegBegaran) openStep(stegBegaran.typ)
    // Bara när avsnittet ber om ett nytt formulär
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [begarNyckel])

  /** Nya årspremien ur formuläret (belopp, eller procent på dagens premie), NaN om ogiltig */
  const stepNewValue = (() => {
    if (!stepForm) return NaN
    const base = annualInForce ?? 0
    let value = stepValue.trim() ? Number(stepValue.replace(/\s/g, '').replace(',', '.')) : NaN
    if (stepForm.eventType === 'indexation' && !stepValue.trim() && stepPercent.trim()) {
      const pct = Number(stepPercent.replace(',', '.'))
      if (Number.isFinite(pct)) value = Math.round(base * (1 + pct / 100))
    }
    return value
  })()
  const stepValid = Number.isFinite(stepNewValue) && stepNewValue > 0 && /^\d{4}-\d{2}-\d{2}$/.test(stepDate)
  // Premien som gäller före steget: senaste steget före datumet, annars dagens
  const stepOldValue = (() => {
    const before = sortedEvents.filter((e) => e.effective_from.slice(0, 10) < stepDate)
    const last = before[before.length - 1]
    return last ? Number(last.annual_value) : annualInForce
  })()
  const stepChangePct = stepValid ? changePercent(stepOldValue, Math.round(stepNewValue)) : null
  const stepConfirmText = stepValid
    ? `Årspremien ändras ${stepOldValue ? `från ${formatKrPlain(stepOldValue)} ` : ''}till ${formatKrPlain(stepNewValue)} från ${stepDate}${
        stepChangePct != null ? ` (${stepChangePct > 0 ? '+' : ''}${formatIndexPercent(stepChangePct)} %)` : ''
      }. Utkast som inte har gått till Fortnox räknas om.`
    : ''

  const saveStep = async () => {
    if (!onAddPremiumEvent || !stepForm || !stepValid) return
    const value = stepNewValue
    setSaving(true)
    try {
      await onAddPremiumEvent({
        eventType: stepForm.eventType,
        effectiveFrom: stepDate,
        annualValue: value,
        note:
          stepForm.eventType === 'indexation' && stepPercent.trim()
            ? `${stepNote.trim() ? `${stepNote.trim()} ` : ''}${stepPercent.replace('.', ',')} %`.trim()
            : stepNote.trim() || null,
      })
      setStepForm(null)
      setStepConfirm(false)
    } catch {
      // Felet visas av anroparen som toast, även tjänstens adminspärr
    } finally {
      setSaving(false)
    }
  }

  // Varningen vid manuell indexjustering: procenten mot avtalets Lägst och Högst.
  // Varning, inte spärr: knappen blir "Spara ändå".
  const stepPct = (() => {
    if (stepForm?.eventType !== 'indexation') return null
    if (stepPercent.trim()) {
      const p = Number(stepPercent.trim().replace(',', '.'))
      return Number.isFinite(p) ? p : null
    }
    const v = stepValue.trim() ? Number(stepValue.replace(/\s/g, '').replace(',', '.')) : NaN
    return Number.isFinite(v) ? changePercent(annualInForce, v) : null
  })()
  const stepWarnings = stepPct != null && indexStatus ? manualIndexWarnings(stepPct, indexStatus.settings) : []

  // Nästa indexering som kommande steg i trappan (bara när avtalet följer AKI)
  const nextIndex = indexStatus?.settings.index_mode === 'aki' ? indexStatus.next : null
  const virtualStep =
    nextIndex &&
    (nextIndex.state === 'apply' || nextIndex.state === 'waiting_for_index') &&
    !sortedEvents.some((e) => e.effective_from.slice(0, 10) === nextIndex.contractDay)
      ? nextIndex
      : null
  const stairCount = sortedEvents.length + (virtualStep ? 1 : 0)

  // Nästa fakturas utkast ändrat för hand: räknas inte om automatiskt
  const nextHandEdited = !!nextEntry?.existingId && !!handEditedIds?.has(nextEntry.existingId)

  const rowStyle = { borderColor: ink.rule }
  const numStyle = { color: ink.muted }

  return (
    <div className={settings ? '' : 'mt-3.5 group/para'}>
      {!settings && (
        <div className="flex items-baseline gap-2 border-b-[1.5px] pb-1" style={{ borderColor: ink.primary }}>
          <h4 className="text-xs font-bold uppercase tracking-[0.12em]" style={{ color: ink.primary }}>
            § 6 · Premie och fakturering
          </h4>
          {onOpenSettings && !archived && (
            <button type="button" onClick={onOpenSettings} className={PAPER_GEAR_CLASS} style={{ borderColor: ink.rule, color: ink.muted }} title="Inställningar för fakturering" aria-label="Inställningar för fakturering">
              ⚙
            </button>
          )}
          <span className="ml-auto font-sans text-[10.5px] tabular-nums" style={{ color: ink.muted }}>
            {paused
              ? (pausedUntil ? `fakturering pausad till ${pausedUntil}` : 'fakturering pausad tills vidare')
              : frequencyLabel
                ? `faktureras ${billingCadenceText(contract, frequencyLabel, anchor)}`
                : ''}
          </span>
        </div>
      )}

      {/* Kontrollerat avtal: stämt mot signerat avtal och Fortnox. Spärrar ingenting. */}
      {/* I panelen bara när kundkortet skickar läget (gamla kartan visar det på pappret) */}
      {visaPremie && (!settings || review !== undefined) && (review !== undefined || canMarkReviewed) && (
        <div className="flex items-start gap-2 py-1.5 border-b border-dotted font-sans text-[12px]" style={rowStyle}>
          <span
            className="mt-px flex-shrink-0"
            style={{ color: reviewKind === 'ok' ? ink.positive : reviewKind === 'andrad' ? ink.warn : ink.muted }}
          >
            <Icon name={reviewKind === 'ok' ? 'kund.avtal-kontrollerat' : reviewKind === 'andrad' ? 'kund.avtal-andrat' : 'dok.avtal'} size={16} />
          </span>
          <span className="flex-1 min-w-0" style={{ color: ink.secondary }}>
            {reviewKind === 'ok' ? (
              <>
                <b style={{ color: ink.positive }}>Kontrollerat</b>
                {reviewedWho ? ` ${reviewedWho}` : ''}
              </>
            ) : reviewKind === 'andrad' ? (
              <>
                <b style={{ color: ink.warn }}>Ändrat efter kontrollen</b>
                {reviewedWho ? ` · senast kontrollerat ${reviewedWho}` : ''}
                <span className="block">
                  {(review?.changes ?? []).map((c) => (
                    <span key={c} className="block">{c}</span>
                  ))}
                </span>
              </>
            ) : (
              <span style={{ color: ink.muted }}>Ej kontrollerat mot signerat avtal och Fortnox</span>
            )}
          </span>
          {canMarkReviewed && reviewKind !== 'ok' && (
            <button
              type="button"
              onClick={() => void markReviewed()}
              disabled={marking}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold rounded-lg px-2.5 py-1 border hover:brightness-110 disabled:opacity-50 flex-shrink-0"
              style={{ borderColor: ink.rule, color: ink.primary }}
              title="Premie, period och kundnummer stämmer med signerat avtal och Fortnox"
            >
              {marking ? <Loader2 className="w-3 h-3 animate-spin" /> : <Icon name="kund.avtal-kontrollerat" size={16} />}
              Markera som kontrollerat
            </button>
          )}
        </div>
      )}

      {visaPremie && needsReview && (
        <div className="flex items-start gap-2 py-1.5 border-b border-dotted font-sans text-[12px]" style={rowStyle}>
          <span className="mt-[5px] w-2 h-2 rounded-full bg-amber-400 flex-shrink-0" aria-hidden />
          <span className="flex-1" style={{ color: ink.secondary }}>
            {contract.premium_review_note || PREMIUM_REVIEW_NOTE} Avtalsfakturan godkänns inte förrän premien är bekräftad.
          </span>
          {canConfirm && (
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={confirming}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#fff] bg-[#20c58f] rounded-lg px-2.5 py-1 hover:brightness-110 disabled:opacity-50 flex-shrink-0"
              title="Premien stämmer med avtalet"
            >
              {confirming ? <Loader2 className="w-3 h-3 animate-spin" /> : <Icon name="allman.bock" size={16} />}
              Bekräfta premien
            </button>
          )}
        </div>
      )}

      {!editing ? (
        <>
          <div className="flex items-center gap-2.5 py-1.5 border-b border-dotted text-[13px]" style={rowStyle}>
            <span className="font-sans text-[10.5px] w-6 tabular-nums" style={numStyle}>6.1</span>
            <span className="font-semibold">Årspremie</span>
            <span className="flex-1 border-b border-dotted mx-1 translate-y-1" style={rowStyle} />
            <span className="font-bold tabular-nums" style={{ color: annualInForce ? ink.primary : ink.warn }}>
              {annualInForce ? `${formatKr(annualInForce)}/år` : 'ej satt'}
            </span>
          </div>
          <div className="flex items-center gap-2.5 py-1.5 border-b border-dotted text-[13px]" style={rowStyle}>
            <span className="font-sans text-[10.5px] w-6 tabular-nums" style={numStyle}>6.2</span>
            <span className="font-semibold">Faktureras</span>
            <span className="flex-1 border-b border-dotted mx-1 translate-y-1" style={rowStyle} />
            <span className="font-sans text-[12px] tabular-nums" style={{ color: frequencyLabel ? ink.secondary : ink.warn }}>
              {frequencyLabel
                ? billingCadenceText(contract, frequencyLabel, anchor)
                : 'villkor saknas'}
              {frequencyLabel ? (invoiceMode === 'consolidated' ? ' · på kundens samlingsfaktura' : ' · egen faktura') : ''}
            </span>
          </div>
          {/* Prisjustering: läget och aviseringen. Ställs in i panelen (Fakturering). */}
          {!settings && indexStatus && (
            <div className="flex items-center gap-2.5 py-1.5 border-b border-dotted text-[13px]" style={rowStyle}>
              <span className="font-sans text-[10.5px] w-6 tabular-nums" style={numStyle} />
              <span className="font-semibold">Prisjustering</span>
              <span className="flex-1 border-b border-dotted mx-1 translate-y-1" style={rowStyle} />
              <span
                className="inline-flex items-center gap-1 font-sans text-[12px]"
                style={{ color: indexStatus.settings.index_mode == null ? ink.muted : ink.secondary }}
              >
                {indexStatus.settings.index_mode === 'aki' && (
                  <span style={{ color: ink.positive }}>
                    <Icon name="kund.prisjustering" size={16} />
                  </span>
                )}
                {indexPaperText(indexStatus.settings)}
              </span>
            </div>
          )}
          {!settings && adhocGrouping && (
            <div className="flex items-center gap-2.5 py-1.5 border-b border-dotted text-[13px]" style={rowStyle}>
              <span className="font-sans text-[10.5px] w-6 tabular-nums" style={numStyle} />
              <span className="font-semibold">Ärenden faktureras</span>
              <span className="flex-1 border-b border-dotted mx-1 translate-y-1" style={rowStyle} />
              <span className="font-sans text-[12px]" style={{ color: ink.secondary }}>
                {adhocGrouping === 'monthly_batch' ? 'samlat per månad' : 'per ärende'}
              </span>
            </div>
          )}
          {/* Nästa faktura står på pappret: fel syns på skärmen, inte hos
              kunden. Raderna (som Fortnox får dem) finns i panelen. Talet
              kommer ur fakturaplaneraren på riktiga data, aldrig egen räkning. */}
          {!settings && nextEntry && (
            <div className="flex items-center gap-2.5 py-1.5 border-b border-dotted text-[13px]" style={rowStyle}>
              <span className="font-sans text-[10.5px] w-6 tabular-nums" style={numStyle}>6.3</span>
              <span className="font-semibold">Nästa faktura</span>
              <span className="flex-1 border-b border-dotted mx-1 translate-y-1" style={rowStyle} />
              <span className="font-sans text-[12px] tabular-nums whitespace-nowrap" style={{ color: ink.secondary }}>
                {formatDateSv(nextEntry.invoiceDate)} · <b style={{ color: ink.primary }}>{formatKr(nextEntry.subtotal)}</b>
                {nextEntry.rows && nextEntry.rows.length > 0 ? ` · ${nextEntry.rows.length} rad${nextEntry.rows.length === 1 ? '' : 'er'}` : ''}
                {nextEntry.existingStatus ? ` · ${nextEntry.existingStatus === 'draft' ? 'utkast finns' : nextEntry.existingStatus}` : ''}
                {nextHandEdited && (
                  <>
                    {' · '}
                    <span className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle" style={{ background: ink.warn }} aria-hidden />
                    <span style={{ color: ink.warn }}>ändrat för hand</span>
                  </>
                )}
                {onOpenSettings && !archived && (
                  <>
                    {' · '}
                    <button type="button" onClick={onOpenSettings} className="underline decoration-dotted" style={{ color: ink.muted }}>
                      visa raderna
                    </button>
                  </>
                )}
              </span>
            </div>
          )}
          {!settings && nextEquipment && (
            <div className="flex items-center gap-2.5 py-1.5 border-b border-dotted text-[13px]" style={rowStyle}>
              <span className="font-sans text-[10.5px] w-6 tabular-nums" style={numStyle}>6.4</span>
              <span className="font-semibold">Nästa tilläggsfaktura</span>
              <span className="flex-1 border-b border-dotted mx-1 translate-y-1" style={rowStyle} />
              <span className="font-sans text-[12px] tabular-nums whitespace-nowrap" style={{ color: ink.secondary }}>
                {formatDateSv(nextEquipment.invoiceDate)} · <b style={{ color: ink.primary }}>{formatKr(nextEquipment.subtotal)}</b>
                {nextEquipment.kind === 'equipment_monthly' ? '/mån' : ''}
                {nextEquipment.rows && nextEquipment.rows.length > 0 ? ` · ${nextEquipment.rows.length} rad${nextEquipment.rows.length === 1 ? '' : 'er'}` : ''}
              </span>
            </div>
          )}
        </>
      ) : settings && del === 'premie' && hasPremiumSteps ? null : (
        <div className="font-sans py-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center text-[12px]" style={{ color: ink.secondary }}>
          {/* Första startpriset sätts här. Finns trappan ändras priset via Korrigera pris. */}
          {visaPremie && !hasPremiumSteps && (
            <>
              <MedTips hjalp={AVTAL_HJALP.arspremie} etikett="Årspremie">
                <label htmlFor={`premium-annual-${contract.id}`}>Årspremie (kr/år)</label>
              </MedTips>
              <input
                id={`premium-annual-${contract.id}`}
                className={inputClass}
                inputMode="numeric"
                value={annualInput}
                onChange={(e) => setAnnualInput(e.target.value)}
                placeholder="t.ex. 6842"
                autoFocus={del === 'allt'}
              />
            </>
          )}
          {visaFakturering && (
          <>
          <MedTips hjalp={AVTAL_HJALP.frekvens} etikett="Frekvens">
            <label htmlFor={`premium-freq-${contract.id}`}>Frekvens</label>
          </MedTips>
          <select id={`premium-freq-${contract.id}`} className={inputClass} value={freqInput} onChange={(e) => setFreqInput(e.target.value)}>
            {FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <MedTips hjalp={AVTAL_HJALP.ankarmanad} etikett="Ankarmånad">
            <label htmlFor={`premium-anchor-${contract.id}`}>Ankarmånad</label>
          </MedTips>
          <select id={`premium-anchor-${contract.id}`} className={inputClass} value={anchorInput} onChange={(e) => setAnchorInput(e.target.value)}>
            <option value="">Från avtalsstart</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1)}>
                {m}
              </option>
            ))}
          </select>
          </>
          )}
          <div className="col-span-2 flex items-center gap-3 pt-1">
            <button
              onClick={() => void savePremium()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#fff] bg-[#20c58f] rounded-lg px-3 py-1.5 hover:brightness-110 disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3 h-3 animate-spin" />}
              Spara
            </button>
            {!settings && (
              <button onClick={() => setEditing(false)} disabled={saving} className={PAPER_LINK_CLASS} style={{ color: ink.muted }}>
                Avbryt
              </button>
            )}
            {visaFakturering && (
            <span className="ml-auto text-[10.5px]" style={{ color: ink.muted }}>
              {isStartDayMode({ billing_anchor_mode: contract.billing_anchor_mode ?? null, contract_start_date: contract.contract_start_date })
                ? 'Perioder börjar på avtalsdagen, ankarmånaden används inte.'
                : 'Perioder börjar den 1:a i ankarmånaden.'}
            </span>
            )}
          </div>
        </div>
      )}

      {/* Premietrappa */}
      <div className={visaPremie && !utanTrappvy ? 'pt-2.5' : ''}>
        {visaPremie && !utanTrappvy && (
        <div className="font-sans text-[9.5px] font-bold uppercase tracking-[0.14em] mb-1" style={{ color: ink.muted }}>
          <MedTips hjalp={AVTAL_HJALP.premietrappa} etikett="Premietrappa">
            <span>Premietrappa</span>
          </MedTips>
        </div>
        )}
        {!visaPremie || utanTrappvy ? null : sortedEvents.length === 0 ? (
          <p className="font-sans text-[11px] italic py-1" style={{ color: ink.muted }}>
            Ingen startpunkt ännu. Sätts automatiskt när årspremien sparas.
          </p>
        ) : (
          <div className="flex items-start gap-0 font-sans overflow-x-auto py-1">
            {sortedEvents.map((ev, i) => {
              const future = ev.effective_from > today
              const isCurrent =
                !future && (i === sortedEvents.length - 1 || sortedEvents[i + 1].effective_from > today)
              // Indexering visar procenten: stegets egen, annars mot steget före
              const storedPct = ev.percent == null || ev.percent === '' ? null : Number(ev.percent)
              const pct =
                ev.event_type === 'indexation'
                  ? storedPct != null && Number.isFinite(storedPct)
                    ? storedPct
                    : changePercent(i > 0 ? Number(sortedEvents[i - 1].annual_value) : null, Number(ev.annual_value))
                  : null
              return (
                <div key={ev.id} className="relative flex-1 min-w-[104px] pt-4" title={ev.note ?? undefined}>
                  <span
                    className="absolute top-[5px] left-0 right-0 h-[2px]"
                    style={{
                      background: ink.secondary,
                      left: i === 0 ? '50%' : 0,
                      right: i === stairCount - 1 ? '50%' : 0,
                    }}
                  />
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full"
                    style={
                      future
                        ? { background: 'transparent', border: `2px dashed ${ink.muted}` }
                        : { background: isCurrent ? '#20c58f' : ink.primary, boxShadow: `0 0 0 1.5px ${ink.sheet}` }
                    }
                  />
                  <div className="text-[10px] text-center tabular-nums" style={{ color: ink.muted }}>
                    {formatDateSv(ev.effective_from)}
                  </div>
                  <div className="text-[11px] font-bold text-center" style={{ color: future ? ink.muted : ink.primary }}>
                    {EVENT_LABEL[ev.event_type] ?? ev.event_type}
                  </div>
                  <div className="text-[12px] text-center tabular-nums" style={{ color: future ? ink.muted : ink.primary }}>
                    {formatKr(Number(ev.annual_value))}
                  </div>
                  {pct != null && (
                    <div className="text-[10.5px] text-center tabular-nums" style={{ color: future ? ink.muted : ink.positive }}>
                      {pct > 0 ? '+' : ''}
                      {formatIndexPercent(pct)} %{isCurrent ? ' · gäller nu' : ''}
                    </div>
                  )}
                </div>
              )
            })}
            {virtualStep && (
              <div className="relative flex-[1.2] min-w-[120px] pt-4" title={virtualStep.reason}>
                <span className="absolute top-[5px] left-0 right-1/2 h-0 border-t-2 border-dashed" style={{ borderColor: ink.muted }} />
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full"
                  style={{ background: 'transparent', border: `2px dashed ${ink.muted}` }}
                />
                <div className="text-[10px] text-center tabular-nums" style={{ color: ink.muted }}>
                  {formatDateSv(virtualStep.contractDay)}
                </div>
                <div className="text-[11px] font-bold text-center" style={{ color: ink.muted }}>
                  Indexering
                </div>
                {virtualStep.state === 'apply' && virtualStep.priceAfter != null && virtualStep.percent != null ? (
                  <>
                    <div className="text-[12px] text-center tabular-nums" style={{ color: ink.muted }}>
                      {formatKr(virtualStep.priceAfter)}
                    </div>
                    <div className="text-[10.5px] text-center tabular-nums" style={{ color: ink.muted }}>
                      +{formatIndexPercent(virtualStep.percent)} % · kommande
                    </div>
                  </>
                ) : (
                  <div className="text-[11px] text-center leading-snug px-2" style={{ color: ink.muted }}>
                    räknas ut när AKI för {monthText(virtualStep.toValue == null ? virtualStep.toMonth : virtualStep.fromMonth)} finns
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {visaPremie && !utanTrappvy && stepLocked && (
          <div className="mt-1 flex items-center gap-1.5 font-sans text-[11.5px]" style={{ color: ink.muted }}>
            <Icon name="allman.las" size={16} />
            Bara administratörer kan indexera och lägga steg i premietrappan.
          </div>
        )}
        {visaPremie && !utanTrappvy && canStep && !stepForm && (
          <div className="flex gap-4 pt-1 font-sans">
            <button onClick={() => openStep('step_up')} className={PAPER_LINK_CLASS} style={{ color: ink.muted }}>
              + lägg till steg
            </button>
            <button onClick={() => openStep('indexation')} className={PAPER_LINK_CLASS} style={{ color: ink.muted }}>
              + indexjustering
            </button>
          </div>
        )}
        {visaFakturering && settings && uncovered.length > 0 && (
          <div className="mt-3 space-y-1.5">
            <div className="font-sans text-[9.5px] font-bold uppercase tracking-[0.14em]" style={{ color: ink.muted }}>
              Perioder utan faktura i portalen
            </div>
            {uncovered.map((u) => (
              <div key={u.periodStart} className="flex items-center gap-2 px-2.5 py-1.5 rounded-md font-sans text-[11.5px] leading-relaxed" style={{ border: `1px dashed ${ink.rule}`, color: ink.secondary }}>
                <span>
                  {u.kind === 'equipment' || u.kind === 'equipment_monthly' ? 'Tillägg ' : ''}
                  <b style={{ color: ink.primary }}>{formatDateSv(u.periodStart)} t.o.m. {formatDateSv(u.periodEnd)}</b>
                  {u.subtotal > 0 ? ` · ${formatKr(u.subtotal)}` : ''}
                </span>
                {onLinkFortnox && !archived && (
                  <button
                    onClick={() => onLinkFortnox({ periodStart: u.periodStart, periodEnd: u.periodEnd, expectedSubtotal: u.subtotal || null, kind: u.kind })}
                    className={`${PAPER_LINK_CLASS} ml-auto shrink-0`}
                    style={{ color: ink.positive }}
                  >
                    koppla Fortnox-faktura
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {/* Fakturaförhandsvisning: nästa fakturas rader exakt som Fortnox får dem.
            Textrader (0 kr) är det som ingår utan debitering. */}
        {visaFakturering && settings && nextEntry && (
          <div className="mt-3">
            <div className="font-sans text-[9.5px] font-bold uppercase tracking-[0.14em]" style={{ color: ink.muted }}>
              Nästa faktura · {formatDateSv(nextEntry.invoiceDate)} · {formatDateSv(nextEntry.periodStart)} t.o.m. {formatDateSv(nextEntry.periodEnd)}
              {nextHandEdited && (
                <span className="ml-2 normal-case tracking-normal font-normal text-[11px]" style={{ color: ink.warn }}>
                  <span className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle" style={{ background: ink.warn }} aria-hidden />
                  ändrat för hand
                </span>
              )}
            </div>
            {nextEntry.rows && nextEntry.rows.length > 0 ? (
              <div className="mt-1.5 rounded-md font-sans text-[11.5px]" style={{ border: `1px solid ${ink.rule}` }}>
                {nextEntry.rows.filter((r) => r.total_price > 0).map((r, i) => (
                  <div key={`r-${i}`} className="flex items-baseline gap-3 px-2.5 py-1.5" style={{ borderBottom: `1px dashed ${ink.rule}`, color: ink.primary }}>
                    <span className="min-w-0 flex-1 truncate" title={r.name}>{r.name}</span>
                    <span className="shrink-0 tabular-nums" style={{ color: ink.secondary }}>{r.quantity} st</span>
                    <span className="shrink-0 tabular-nums font-semibold">{formatKr(r.total_price)}</span>
                  </div>
                ))}
                {nextEntry.rows.some((r) => r.total_price <= 0) && (
                  <div className="px-2.5 pt-1.5 pb-0.5 text-[9.5px] font-bold uppercase tracking-[0.12em]" style={{ color: ink.muted }}>
                    Ingår utan debitering
                  </div>
                )}
                {nextEntry.rows.filter((r) => r.total_price <= 0).map((r, i) => (
                  <div key={`z-${i}`} className="flex items-baseline gap-3 px-2.5 py-1" style={{ color: ink.muted }}>
                    <span className="min-w-0 flex-1 truncate" title={r.name}>{r.name}</span>
                    <span className="shrink-0 tabular-nums">0 kr</span>
                  </div>
                ))}
                <div className="flex items-baseline gap-3 px-2.5 py-1.5" style={{ color: ink.primary }}>
                  <span className="flex-1 font-semibold">Summa exkl. moms</span>
                  <span className="shrink-0 tabular-nums font-semibold">{formatKr(nextEntry.subtotal)}</span>
                </div>
              </div>
            ) : (
              <div className="mt-1 font-sans text-[11.5px]" style={{ color: ink.secondary }}>
                {formatKr(nextEntry.subtotal)} · raderna byggs när fakturan planeras
              </div>
            )}
          </div>
        )}
        {visaPremie && stepForm && canStep && (
          <div className="font-sans mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center text-[12px]" style={{ color: ink.secondary }}>
            <span className="col-span-2 font-semibold" style={{ color: ink.primary }}>
              {stepForm.eventType === 'indexation' ? 'Indexjustering' : 'Nytt steg i premietrappan'}
            </span>
            <label htmlFor={`step-date-${contract.id}`}>Gäller från</label>
            <DateField id={`step-date-${contract.id}`} className={`${inputClass} pl-7 w-full`} value={stepDate} onChange={setStepDate} />
            {stepForm.eventType === 'indexation' && (
              <>
                <label htmlFor={`step-pct-${contract.id}`}>Procent</label>
                <input
                  id={`step-pct-${contract.id}`}
                  className={inputClass}
                  inputMode="decimal"
                  value={stepPercent}
                  onChange={(e) => setStepPercent(e.target.value)}
                  placeholder="t.ex. 3,1"
                />
              </>
            )}
            <label htmlFor={`step-value-${contract.id}`}>{stepForm.eventType === 'indexation' ? 'eller nytt belopp' : 'Ny årspremie'}</label>
            <input
              id={`step-value-${contract.id}`}
              className={inputClass}
              inputMode="numeric"
              value={stepValue}
              onChange={(e) => setStepValue(e.target.value)}
              placeholder={annualInForce ? `nu ${formatKr(annualInForce)}` : 'kr/år'}
            />
            <label htmlFor={`step-note-${contract.id}`}>Notering</label>
            <input
              id={`step-note-${contract.id}`}
              className={inputClass}
              value={stepNote}
              onChange={(e) => setStepNote(e.target.value)}
              placeholder={stepForm.eventType === 'indexation' ? 't.ex. AKI näringsgren N, dec 2026' : 't.ex. ny enhet ansluter'}
            />
            {stepWarnings.length > 0 && (
              <div className="col-span-2 space-y-0.5">
                {stepWarnings.map((w) => (
                  <div key={w} className="flex items-start gap-2 text-[11.5px]" style={{ color: ink.warn }}>
                    <span className="mt-[6px] w-1.5 h-1.5 rounded-full flex-shrink-0 bg-amber-400" aria-hidden />
                    {w}
                  </div>
                ))}
              </div>
            )}
            {!stepConfirm ? (
              <div className="col-span-2 flex items-center gap-3 pt-1">
                <button
                  onClick={() => stepValid && setStepConfirm(true)}
                  disabled={saving || !stepValid}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#fff] bg-[#20c58f] rounded-lg px-3 py-1.5 hover:brightness-110 disabled:opacity-50"
                >
                  {stepWarnings.length > 0 ? 'Spara ändå' : 'Spara steg'}
                </button>
                <button onClick={() => setStepForm(null)} disabled={saving} className={PAPER_LINK_CLASS} style={{ color: ink.muted }}>
                  Avbryt
                </button>
              </div>
            ) : (
              <div className="col-span-2 rounded-lg border p-3 space-y-2.5" style={{ borderColor: ink.rule }}>
                <p className="text-[12px] leading-relaxed" style={{ color: ink.secondary }}>
                  <b style={{ color: ink.primary }}>Bekräfta ändringen.</b> {stepConfirmText}
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setStepConfirm(false)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-md border hover:border-[#20c58f] disabled:opacity-50"
                    style={{ borderColor: ink.rule, color: ink.primary }}
                  >
                    Avbryt
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveStep()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-md bg-[#20c58f] text-[#fff] font-semibold hover:brightness-110 disabled:opacity-50"
                  >
                    {saving && <Loader2 className="w-3 h-3 animate-spin" />}
                    Bekräfta
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
