// src/components/admin/customers/record/AddonDecisionCore.tsx
// "Besluta tillägg": kärnan i kontorets beslut om tilläggsstationer
// (formulär, uträkning och körning). Två skal ramar in den:
//   - AddonDropPrompt: popover vid klicket i gamla avtalskartan.
//   - AddonDecisionModal: centrerad modal i nya kundkortet, med kvitto.
// Skalet får rubrik, brödtext och knapprad via children och bestämmer
// själv ramen. Dragzonen är bara förval; radiovalet avgör:
//   - Tillägg utöver avtalet (förvalt): egen faktura i samband med avtalets
//     årsfaktura, rör aldrig premie, § 4 eller avtalets marginal. Med en
//     faktureringsgrupp vald räknar databasen första fakturan och pro rata
//     med gruppens takt (addon_group_prorata_preview, samma steg som synken).
//   - Lägg till i avtalet: premien höjs i trappan och kostnaden läggs i § 4.
// Efter beslutet (tillägg utöver avtalet): glappfakturan direkt och de
// kommande tilläggsutkasten i fas (syncAddonDraftsNow). Avtal där
// tilläggsstationer beslutas direkt gör samma sak automatiskt när ärendet
// stängs (api/addon-auto-decide.ts).
// Per enhet: "Arbetstid för att hantera tilläggen" (timmar per år × kundens
// timpris), förifylld med teknikerns förslag. Besluten körs ett i taget:
// först stationerna per bricka, sedan arbetstiden per enhet. Faller ett
// stannar körningen, de klara ligger kvar beslutade och raden som brast
// pekas ut. All matte via addonEconomics, aldrig lokalt.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import DateField from '../../../ui/DateField'
import Button from '../../../ui/Button'
import { AddonStationBillingService } from '../../../../services/addonStationBillingService'
import { ContractInvoiceGenerator } from '../../../../services/contractInvoiceGenerator'
import { supabase } from '../../../../lib/supabase'
import { AddonBillingGroupService, type GroupProrataPreview } from '../../../../services/addonBillingGroupService'
import { addonInvoiceCadenceText, describeBillingGroup } from '../../../../shared/addonBillingGroups'
import type { ContractAddonBillingGroup } from '../../../../types/database'
import { todayKey } from '../../../../utils/contractLifecycle'
import {
  addDaysIso,
  computeAddonCalc,
  formatDateShortSv,
  formatHours,
  formatKr,
  monthsLabel,
  premiumRaise,
  timelineForProposal,
  todayIso,
} from '../../../../shared/addonEconomics'
import type { AddonBrick, AddonUnitDecisionInfo } from '../../../../types/addonStations'

export interface AddonPromptBrick {
  brick: AddonBrick
  unitName: string
}

export type AddonDecisionMode = 'separate' | 'included'

/** Det beslutet gäller: avtalet och brickorna (utan skärmläge) */
export interface AddonDecisionPrompt {
  contractId: string
  contractLabel: string
  bricks: AddonPromptBrick[]
  /** Förval: släpp på premien (§ 6) = Lägg till i avtalet, annars Tillägg utöver avtalet */
  zone: 'premium' | 'equipment'
  /** Avtalets årspremie (för "från A till B kr") */
  annualInForce: number | null
}

/** Popoverns läge: beslutet plus var klicket skedde */
export interface AddonDropPromptState extends AddonDecisionPrompt {
  x: number
  y: number
}

export type AddonConfirmBrick = (
  item: AddonPromptBrick,
  input: { effectiveFrom: string; unitPriceAnnual: number; mode: AddonDecisionMode; billingGroupId: string | null }
) => Promise<void>

export type AddonConfirmLabour = (
  unit: { unitId: string; unitName: string },
  input: { hours: number; mode: AddonDecisionMode; effectiveFrom: string }
) => Promise<void>

/** Delarna skalet ramar in */
export interface AddonDecisionParts {
  title: string
  subtitle: string
  body: ReactNode
  footer: ReactNode
  /** Mitt i en körning: stäng inte */
  saving: boolean
}

interface CoreProps {
  prompt: AddonDecisionPrompt
  onClose: () => void
  /** Ett beslut per bricka, i ordning. Kastar den stannar körningen. */
  onConfirmBrick: AddonConfirmBrick
  /** Arbetstiden per enhet, efter stationsbesluten. Kastar den stannar körningen. */
  onConfirmLabour: AddonConfirmLabour
  /** Allt beslutat */
  onAllDone: (summary: AddonDecisionSummary) => void
  /** Stäng efter onAllDone (popovern). Modalen visar kvittot i stället. */
  closeOnDone?: boolean
  children: (parts: AddonDecisionParts) => ReactNode
}

export interface AddonDecisionSummary {
  bricks: number
  stations: number
  annualKr: number
  mode: AddonDecisionMode
  /** Glappfakturor som skapades direkt vid beslutet (tillägg utöver avtalet) */
  gapInvoices?: { invoiceNumbers: string[]; subtotal: number; invoiceIds?: string[] }
  /** Fakturan kunde inte skapas direkt; nattens planering tar den */
  gapError?: string
  /** Stationer på öppet ärende: beloppet läggs på ärendet i stället */
  openCaseNumbers?: string[]
  /** Underlaget för kvittot i nya kundkortet */
  receipt?: AddonDecisionReceipt
}

/** Vad beslutet blev, räknat i rutan när det kördes */
export interface AddonDecisionReceipt {
  /** Stationer plus arbetstid per år */
  perYear: number
  /** Nästa periodstart enligt avtalet */
  nextStart: string | null
  /** Tillägg utöver avtalet med vanliga regler: perioden från utsättningen */
  period: { from: string; to: string; total: number } | null
  /** Stationer per månad (för sig) */
  monthly: { name: string; count: number; perMonth: number }[]
  /** Tillägg i en faktureringsgrupp */
  group: { name: string; cadenceText: string; firstInvoice: string | null } | null
  /** Lägg till i avtalet: premiehöjningen */
  premium: { from: number; to: number; add: number; effectiveFrom: string; annualKnown: boolean } | null
}

/** Stationernas utsättningsdag och ärende, för "Så faktureras det" */
interface BrickStart {
  startDay: string | null
  openCases: string[]
}

export const brickKey = (b: AddonBrick) => `${b.unitId}|${b.stationTypeId ?? ''}|${b.model}`

/** Svensk kalenderdag ur en tidsstämpel (aldrig rå toISOString, se tidszon-hantering) */
const toLocalDay = (ts: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date(ts))
const labourKey = (unitId: string) => `labour|${unitId}`

const parseNum = (v: string | undefined) => Number((v ?? '').replace(/\s/g, '').replace(',', '.'))
const nf = (n: number) => Math.round(n).toLocaleString('sv-SE')

export default function AddonDecisionCore({ prompt, onClose, onConfirmBrick, onConfirmLabour, onAllDone, closeOnDone = true, children }: CoreProps) {
  const [mode, setMode] = useState<AddonDecisionMode>(prompt.zone === 'premium' ? 'included' : 'separate')
  const [date, setDate] = useState(todayKey())
  // Användaren har själv valt datum: skriv inte över med nästa periodstart
  const [dateTouched, setDateTouched] = useState(false)
  const [priceByKey, setPriceByKey] = useState<Record<string, string>>({})
  const [missingByKey, setMissingByKey] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [infoByUnit, setInfoByUnit] = useState<Record<string, AddonUnitDecisionInfo | null>>({})
  const [hoursByUnit, setHoursByUnit] = useState<Record<string, string>>({})
  const [infoLoading, setInfoLoading] = useState(true)
  const [progress, setProgress] = useState<{ done: number; failedKey: string | null; error: string | null } | null>(null)
  const items = prompt.bricks
  const included = mode === 'included'
  // Faktureringsgrupper (bara avtal med nya tilläggsregler har några)
  const [billingGroups, setBillingGroups] = useState<ContractAddonBillingGroup[]>([])
  const [billingGroupId, setBillingGroupId] = useState<string>('')
  useEffect(() => {
    let cancelled = false
    AddonBillingGroupService.list(prompt.contractId)
      .then((g) => {
        if (!cancelled) setBillingGroups(g)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [prompt.contractId])

  // Enheterna i brickorna, i brickornas ordning
  const units = useMemo(() => {
    const seen = new Map<string, string>()
    for (const { brick, unitName } of items) if (!seen.has(brick.unitId)) seen.set(brick.unitId, unitName)
    return Array.from(seen, ([unitId, unitName]) => ({ unitId, unitName }))
  }, [items])
  const unitsKey = units.map((u) => u.unitId).join(',')

  // Pris per rad ur kundens prislista, en fråga per unik enhet + stationstyp
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const seen = new Map<string, Promise<number | null>>()
    Promise.all(
      items.map(async ({ brick }) => {
        const lookupKey = `${brick.unitId}|${brick.stationTypeId ?? ''}`
        let p = seen.get(lookupKey)
        if (!p) {
          p = AddonStationBillingService.getAddonPrices(brick.unitId, brick.stationTypeId ?? undefined)
            .then((r) => r.perYear)
            .catch(() => null)
          seen.set(lookupKey, p)
        }
        return [brickKey(brick), await p] as const
      })
    )
      .then((rows) => {
        if (cancelled) return
        const prices: Record<string, string> = {}
        const missing: Record<string, boolean> = {}
        for (const [key, perYear] of rows) {
          if (perYear != null && perYear > 0) prices[key] = String(perYear)
          else missing[key] = true
        }
        setPriceByKey(prices)
        setMissingByKey(missing)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map(({ brick }) => brickKey(brick)).join(',')])

  // Utsättningsdag och ärende per bricka: perioden räknas från utsättningen,
  // inte från dagen beslutet tas. Öppet ärende = beloppet läggs på ärendet.
  const [startByKey, setStartByKey] = useState<Record<string, BrickStart>>({})
  useEffect(() => {
    let cancelled = false
    const outdoor = items.flatMap(({ brick }) => brick.outdoorIds)
    const indoor = items.flatMap(({ brick }) => brick.indoorIds)
    type Row = { id: string; addon_effective_from: string | null; placed_at: string | null; case: { case_number: string | null; status: string | null } | null }
    const sel = 'id, addon_effective_from, placed_at, case:cases!placed_case_id(case_number, status)'
    Promise.all([
      outdoor.length ? supabase.from('equipment_placements').select(sel).in('id', outdoor) : Promise.resolve({ data: [] }),
      indoor.length ? supabase.from('indoor_stations').select(sel).in('id', indoor) : Promise.resolve({ data: [] }),
    ])
      .then(([o, i]) => {
        if (cancelled) return
        const byId = new Map<string, Row>()
        for (const r of [...((o.data ?? []) as unknown as Row[]), ...((i.data ?? []) as unknown as Row[])]) byId.set(r.id, r)
        const next: Record<string, BrickStart> = {}
        for (const { brick } of items) {
          const rows = [...brick.outdoorIds, ...brick.indoorIds].map((id) => byId.get(id)).filter((r): r is Row => !!r)
          const days = rows.map((r) => r.addon_effective_from ?? (r.placed_at ? toLocalDay(r.placed_at) : null)).filter((d): d is string => !!d).sort()
          const open = rows
            .filter((r) => r.case && !/avslutat|borttag/i.test(r.case.status ?? ''))
            .map((r) => r.case!.case_number ?? '')
            .filter(Boolean)
          next[brickKey(brick)] = { startDay: days[0] ?? null, openCases: [...new Set(open)] }
        }
        setStartByKey(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map(({ brick }) => brickKey(brick)).join(',')])

  // Underlag per enhet: teknikerns förslag, timmar i dag, timpris, nästa periodstart
  useEffect(() => {
    let cancelled = false
    setInfoLoading(true)
    Promise.all(units.map(async (u) => [u.unitId, await AddonStationBillingService.getUnitDecisionInfo(u.unitId, prompt.contractId).catch(() => null)] as const))
      .then((rows) => {
        if (cancelled) return
        const info: Record<string, AddonUnitDecisionInfo | null> = {}
        const hours: Record<string, string> = {}
        for (const [unitId, d] of rows) {
          info[unitId] = d
          // Talfältet (type=number) vill ha punkt, inte komma
          if (d) hours[unitId] = String(d.proposal_hours ?? d.labour_hours_now ?? 0)
        }
        setInfoByUnit(info)
        setHoursByUnit(hours)
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitsKey, prompt.contractId])

  const price = (key: string) => parseNum(priceByKey[key])
  const allPriced = items.every(({ brick }) => price(brickKey(brick)) > 0)
  const stations = items.reduce((s, { brick }) => s + brick.count, 0)
  const stationsAnnual = items.reduce((s, { brick }) => s + (price(brickKey(brick)) > 0 ? price(brickKey(brick)) * brick.count : 0), 0)

  // Arbetstiden per enhet: timmar, timmar i dag, timpris
  const labour = units.map((u) => {
    const info = infoByUnit[u.unitId] ?? null
    const raw = hoursByUnit[u.unitId]
    const hours = raw == null || raw.trim() === '' ? 0 : parseNum(raw)
    const now = info?.labour_hours_now ?? 0
    const rate = info?.hourly_price ?? null
    return {
      ...u,
      info,
      hours: Number.isFinite(hours) && hours >= 0 ? hours : NaN,
      now,
      rate,
      annual: rate != null && Number.isFinite(hours) ? hours * rate : 0,
      increase: rate != null && Number.isFinite(hours) ? Math.max(hours - now, 0) * rate : 0,
    }
  })
  const hoursValid = labour.every((l) => !l.info || Number.isFinite(l.hours))
  // Timpris saknas och timmarna ändras: RPC:n skulle kasta, säg det innan
  const rateMissing = labour.some((l) => l.info && l.rate == null && Number.isFinite(l.hours) && l.hours !== l.now)
  // Enheter där arbetstiden ska beslutas (0 h och 0 h i dag = inget att göra)
  const labourSteps = labour.filter((l) => l.info && Number.isFinite(l.hours) && !(l.hours === 0 && l.now === 0) && !(l.rate == null && l.hours === l.now))
  const labourAnnual = labour.reduce((s, l) => s + l.annual, 0)
  const labourIncrease = labour.reduce((s, l) => s + l.increase, 0)
  const perYear = stationsAnnual + labourAnnual

  // Nästa periodstart och slutdatum: samma avtal, läs första enhetens underlag
  const firstInfo = labour.find((l) => l.info)?.info ?? null
  const nextStart = firstInfo?.next_period_start ?? null
  const today = todayIso()

  // Lägg till i avtalet gäller från nästa periodstart som förval: tiden fram
  // till dess är redan betald via pro rata på ärendet, annars betalar kunden
  // samma tid två gånger
  useEffect(() => {
    if (nextStart && !dateTouched) setDate(nextStart)
  }, [nextStart, dateTouched])

  // Vald faktureringsgrupp (bara för tillägg utöver avtalet)
  const selectedGroup = !included && billingGroupId ? (billingGroups.find((g) => g.id === billingGroupId) ?? null) : null
  const selectedGroupId = selectedGroup?.id ?? null

  // Gruppens första faktura och pro rata per bricka, räknat i databasen med
  // samma steg som synken efter beslutet. Väntar en stund efter prisändring.
  const [groupPreviewByKey, setGroupPreviewByKey] = useState<Record<string, GroupProrataPreview | null>>({})
  const [groupPreviewLoading, setGroupPreviewLoading] = useState(false)
  const groupPriceSig = items.map(({ brick }) => `${brickKey(brick)}=${priceByKey[brickKey(brick)] ?? ''}`).join(',')
  useEffect(() => {
    if (!selectedGroupId || loading) {
      setGroupPreviewByKey({})
      setGroupPreviewLoading(false)
      return
    }
    let cancelled = false
    setGroupPreviewLoading(true)
    const timer = window.setTimeout(() => {
      Promise.all(
        items.map(async ({ brick }) => {
          const key = brickKey(brick)
          const p = parseNum(priceByKey[key])
          if (!(p > 0)) return [key, null] as const
          const r = await AddonBillingGroupService.prorataPreview(prompt.contractId, selectedGroupId, brick.outdoorIds, brick.indoorIds, p).catch(() => null)
          return [key, r] as const
        })
      )
        .then((rows) => {
          if (!cancelled) setGroupPreviewByKey(Object.fromEntries(rows))
        })
        .finally(() => {
          if (!cancelled) setGroupPreviewLoading(false)
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroupId, loading, groupPriceSig, prompt.contractId])

  // Gruppens del: tidigaste första faktura och stationernas pro rata.
  // null utan vald grupp (då gäller avtalets vanliga takt, som förut).
  const groupView = useMemo(() => {
    if (!selectedGroup) return null
    let first: string | null = null
    let total = 0
    let complete = !groupPreviewLoading
    for (const { brick } of items) {
      const r = groupPreviewByKey[brickKey(brick)]
      if (!r) {
        complete = false
        continue
      }
      total += r.total
      if (r.firstInvoice && (!first || r.firstInvoice < first)) first = r.firstInvoice
    }
    return { cadence: selectedGroup.cadence, first, stationsTotal: total, complete }
  }, [selectedGroup, groupPreviewByKey, groupPreviewLoading, items])

  // Det som faktureras nu, pro rata till nästa periodstart (samma formel som
  // RPC:n). Med en grupp kommer stationernas del från databasen (groupView);
  // arbetstiden följer alltid avtalets nästa periodstart.
  const firstPeriod = useMemo(() => {
    if (!nextStart) return null
    let stationsTotal = 0
    let labourTotal = 0
    let fraction = 0
    let months = 0
    for (const { brick } of items) {
      const p = price(brickKey(brick))
      if (!(p > 0)) continue
      const t = timelineForProposal({ fromDate: today, startDate: nextStart, perUnitAnnual: p, quantityNow: brick.count, unit: 'station', model: brick.model })
      stationsTotal += t.totalNow
      fraction = t.fraction
      months = t.months
    }
    for (const l of labour) {
      if (l.rate == null || !Number.isFinite(l.hours)) continue
      const delta = Math.max(l.hours - l.now, 0)
      const t = timelineForProposal({ fromDate: today, startDate: nextStart, perUnitAnnual: l.rate, quantityNow: delta, quantityAnnual: l.hours, unit: 'timme' })
      labourTotal += t.totalNow
      fraction = t.fraction
      months = t.months
    }
    if (groupView) {
      // Grupp vald: inget belopp förrän databasens svar finns för alla brickor
      if (!groupView.complete) return null
      return { total: groupView.stationsTotal + labourTotal, fraction, months: null as number | null }
    }
    return { total: stationsTotal + labourTotal, fraction, months: months as number | null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextStart, today, items, priceByKey, hoursByUnit, infoByUnit, groupView])

  // "Så faktureras det": från utsättningsdagen till dagen före nästa
  // periodstart (samma formel som glappfakturan), därefter per år enligt
  // avtalet. Per månad visas för sig. Bara vanliga regler; med en
  // faktureringsgrupp gäller gruppens takt (texten i radiovalet).
  const billingView = useMemo(() => {
    if (included || !nextStart || groupView) return null
    let gapTotal = 0
    let from: string | null = null
    const monthly: { name: string; count: number; perMonth: number }[] = []
    const open = new Set<string>()
    for (const { brick } of items) {
      const p = price(brickKey(brick))
      if (!(p > 0)) continue
      const st = startByKey[brickKey(brick)]
      for (const c of st?.openCases ?? []) open.add(c)
      const start = st?.startDay ?? today
      if (!from || start < from) from = start
      if (brick.model === 'per_month') {
        monthly.push({ name: brick.stationTypeName, count: brick.count, perMonth: Math.round((p / 12) * 100) / 100 })
        continue
      }
      gapTotal += timelineForProposal({ fromDate: start, startDate: nextStart, perUnitAnnual: p, quantityNow: brick.count, unit: 'station', model: 'per_year' }).totalNow
    }
    return { from, to: addDaysIso(nextStart, -1), gapTotal: Math.round(gapTotal * 100) / 100, monthly, openCases: [...open].sort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [included, nextStart, groupView, items, priceByKey, startByKey, today])

  // Första fakturan för tillägget: gruppens när en grupp är vald
  const firstInvoice = groupView ? (groupView.complete ? groupView.first : null) : nextStart

  const raise = premiumRaise(prompt.annualInForce, stationsAnnual + labourIncrease)

  // Tilläggets kalkyl: utrustningen för brickornas stationer (obeslutade, per typ)
  const calc = useMemo(() => {
    let equipmentCost = 0
    for (const u of units) {
      const info = infoByUnit[u.unitId]
      if (!info) continue
      const types = new Set(items.filter((i) => i.brick.unitId === u.unitId).map((i) => i.brick.stationTypeId ?? ''))
      equipmentCost += info.pending_articles.filter((a) => types.has(a.station_type_id ?? '')).reduce((s, a) => s + (Number(a.cost) || 0), 0)
    }
    const totalHours = labour.reduce((s, l) => s + (Number.isFinite(l.hours) ? l.hours : 0), 0)
    const pricedHours = labour.reduce((s, l) => s + (l.rate != null && Number.isFinite(l.hours) ? l.hours : 0), 0)
    return computeAddonCalc({
      equipmentCost,
      annualStationRevenue: stationsAnnual,
      labourHours: totalHours,
      // Viktat timpris över enheterna (oftast samma prislista)
      labourRate: pricedHours > 0 ? labourAnnual / pricedHours : firstInfo?.hourly_price ?? null,
      labourCostPerHour: firstInfo?.hourly_cost ?? null,
      firstPeriodRevenue: firstPeriod?.total ?? 0,
      firstPeriodFraction: firstPeriod?.fraction ?? 0,
      startDate: nextStart,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, infoByUnit, items, hoursByUnit, priceByKey, firstPeriod, nextStart])

  const totalSteps = items.length + labourSteps.length
  const valid = !loading && !infoLoading && allPriced && hoursValid && !rateMissing && (!included || !!date)
  const saving = progress != null && progress.failedKey == null && progress.done < totalSteps

  const confirm = async () => {
    if (!valid) return
    // Fortsätt efter ett fel: hoppa över de steg som redan blev klara
    const startAt = progress?.failedKey ? progress.done : 0
    setProgress({ done: startAt, failedKey: null, error: null })
    let done = startAt
    const effectiveFrom = included ? date : todayKey()
    for (let i = startAt; i < totalSteps; i++) {
      const isBrick = i < items.length
      const key = isBrick ? brickKey(items[i].brick) : labourKey(labourSteps[i - items.length].unitId)
      try {
        if (isBrick) {
          const item = items[i]
          await onConfirmBrick(item, {
            effectiveFrom,
            unitPriceAnnual: price(brickKey(item.brick)),
            mode,
            billingGroupId: !included && billingGroupId ? billingGroupId : null,
          })
        } else {
          const l = labourSteps[i - items.length]
          await onConfirmLabour({ unitId: l.unitId, unitName: l.unitName }, { hours: l.hours, mode, effectiveFrom })
        }
        done = i + 1
        setProgress({ done, failedKey: null, error: null })
      } catch (err) {
        setProgress({ done, failedKey: key, error: err instanceof Error ? err.message : 'Beslutet kunde inte sparas' })
        return
      }
    }
    // Tillägg utöver avtalet: fakturan från utsättningsdagen skapas direkt,
    // inte vid nattens planering (avtalskarta 2, etapp 1). Misslyckas det
    // står beslutet kvar och nattens planering skapar fakturan.
    let gapInvoices: AddonDecisionSummary['gapInvoices']
    let gapError: string | undefined
    if (!included) {
      try {
        const r = await ContractInvoiceGenerator.createGapInvoicesNow(prompt.contractId)
        if (r.createdIds.length > 0) gapInvoices = { invoiceNumbers: r.invoiceNumbers, subtotal: r.subtotal, invoiceIds: r.createdIds }
      } catch (err) {
        gapError = err instanceof Error ? err.message : 'Fakturan kunde inte skapas'
      }
      // Kommande tilläggsutkast i fas direkt (årsutkastet för en ny
      // referenskod, nya stationer på befintliga utkast). Misslyckas det tar
      // nattens omräkning det.
      try {
        await ContractInvoiceGenerator.syncAddonDraftsNow(prompt.contractId)
      } catch (err) {
        console.warn('[Besluta tillägg] Kommande tilläggsutkast kunde inte räknas om:', err)
      }
    }
    const receipt: AddonDecisionReceipt = {
      perYear,
      nextStart,
      period:
        billingView && billingView.from && billingView.gapTotal > 0
          ? { from: billingView.from, to: billingView.to, total: billingView.gapTotal }
          : null,
      monthly: billingView?.monthly ?? [],
      group: selectedGroup
        ? { name: selectedGroup.name, cadenceText: addonInvoiceCadenceText(selectedGroup.cadence), firstInvoice: firstInvoice ?? null }
        : null,
      premium: included
        ? { from: raise.from, to: raise.to, add: raise.add, effectiveFrom, annualKnown: prompt.annualInForce != null }
        : null,
    }
    onAllDone({
      bricks: items.length,
      stations,
      annualKr: included ? stationsAnnual + labourIncrease : perYear,
      mode,
      gapInvoices,
      gapError,
      openCaseNumbers: billingView?.openCases.length ? billingView.openCases : undefined,
      receipt,
    })
    if (closeOnDone) onClose()
  }

  const stepDone = (key: string) => {
    if (!progress) return false
    const idx = items.findIndex((i) => brickKey(i.brick) === key)
    const li = labourSteps.findIndex((l) => labourKey(l.unitId) === key)
    const at = idx >= 0 ? idx : li >= 0 ? items.length + li : -1
    return at >= 0 && at < progress.done
  }

  // Esc stänger (inte mitt i en körning)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saving, onClose])

  const multiUnit = units.length > 1
  const busyLoading = loading || infoLoading
  const paybackTone = calc.paybackNever ? 'text-amber-400' : 'text-[#20c58f]'
  const paybackText = calc.paybackNever
    ? 'Betalar inte tillbaka utrustningen med dagens priser'
    : calc.paybackLabel === 'direkt'
      ? 'Betalt tillbaka direkt'
      : `Betalt tillbaka cirka ${calc.paybackLabel}`

  const radioClass = 'mt-[3px] h-3.5 w-3.5 border-slate-600 bg-slate-800 text-[#20c58f] focus:ring-[#20c58f]'

  const body = (
      <div className="space-y-3">
        {/* Vad teknikern satte ut */}
        <section className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
          <div className="text-xs font-medium text-slate-400 mb-2">Vad teknikern satte ut</div>
          <div className="space-y-1">
            {units.map((u) => {
              const l = labour.find((x) => x.unitId === u.unitId)!
              const unitBricks = items.filter((i) => i.brick.unitId === u.unitId)
              const lKey = labourKey(u.unitId)
              const lFailed = progress?.failedKey === lKey
              return (
                <div key={u.unitId} className={multiUnit ? 'pt-1 first:pt-0' : ''}>
                  {multiUnit && <div className="text-[11px] font-semibold text-slate-300 mb-0.5 truncate">{u.unitName}</div>}
                  {unitBricks.map(({ brick, unitName }) => {
                    const key = brickKey(brick)
                    const p = price(key)
                    const missing = missingByKey[key] && !(p > 0)
                    const failed = progress?.failedKey === key
                    const isDone = stepDone(key)
                    return (
                      <div key={key} className={`flex items-center gap-2 text-xs py-0.5 rounded ${failed ? 'bg-red-500/10' : ''}`}>
                        <span
                          className={`shrink-0 ${isDone ? 'text-[#20c58f]' : failed ? 'text-red-400' : missing ? 'text-amber-400' : 'text-[#c084fc]'}`}
                          aria-hidden
                        >
                          ●
                        </span>
                        <span className="min-w-0 flex-1 truncate text-slate-200" title={`${brick.stationTypeName} · ${unitName}`}>
                          {brick.stationTypeName}
                          {brick.model === 'per_month' && <span className="text-slate-500"> · per månad</span>}
                        </span>
                        <span className="w-10 text-right tabular-nums text-slate-300 shrink-0">{brick.count} st</span>
                        <span className="shrink-0 inline-flex items-center gap-1 text-slate-400">
                          <input
                            value={priceByKey[key] ?? ''}
                            onChange={(e) => setPriceByKey((prev) => ({ ...prev, [key]: e.target.value }))}
                            inputMode="decimal"
                            disabled={isDone || saving}
                            className="w-16 px-1.5 py-0.5 bg-slate-800 border border-slate-700 text-slate-200 text-xs text-right rounded-md tabular-nums focus:outline-none focus:ring-2 focus:ring-[#20c58f] disabled:opacity-50"
                            placeholder={loading ? '…' : 'pris'}
                            aria-label={`Årspris per station ${brick.stationTypeName} ${unitName}`}
                          />
                          kr per år
                        </span>
                        <span className="w-[4.5rem] text-right tabular-nums text-slate-100 shrink-0">{p > 0 ? formatKr(p * brick.count) : ''}</span>
                      </div>
                    )
                  })}
                  {/* Arbetstid för att hantera tilläggen, per enhet */}
                  {l.info ? (
                    <div className={`flex items-start gap-2 text-xs py-0.5 rounded ${lFailed ? 'bg-red-500/10' : ''}`}>
                      <span className={`shrink-0 ${stepDone(lKey) ? 'text-[#20c58f]' : lFailed ? 'text-red-400' : l.rate == null ? 'text-amber-400' : 'text-slate-500'}`} aria-hidden>
                        ●
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-slate-200">Arbetstid för att hantera tilläggen</span>
                        <span className="block text-[11px] text-slate-500 truncate">
                          {l.info.proposal_case_number ? `Teknikerns förslag vid ${l.info.proposal_case_number}` : 'Inget förslag från teknikern'}
                          {l.now > 0 ? ` · ${formatHours(l.now)} h i dag` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1 text-slate-400">
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          value={hoursByUnit[u.unitId] ?? ''}
                          onChange={(e) => setHoursByUnit((prev) => ({ ...prev, [u.unitId]: e.target.value }))}
                          disabled={stepDone(lKey) || saving}
                          className="w-14 px-1.5 py-0.5 bg-slate-800 border border-slate-700 text-slate-200 text-xs text-right rounded-md tabular-nums focus:outline-none focus:ring-2 focus:ring-[#20c58f] disabled:opacity-50"
                          aria-label={`Timmar per år för att hantera tilläggen på ${u.unitName}`}
                        />
                        {l.rate != null ? `h × ${nf(l.rate)}` : 'h'}
                      </span>
                      <span className="w-[4.5rem] text-right tabular-nums text-slate-100 shrink-0">{l.rate != null ? formatKr(l.annual) : ''}</span>
                    </div>
                  ) : !infoLoading ? (
                    <div className="text-[11px] text-slate-500 pl-4">Arbetstiden kunde inte läsas för enheten.</div>
                  ) : null}
                </div>
              )
            })}
          </div>
          <div className="flex items-baseline gap-2 mt-2 pt-2 border-t border-slate-700/50 text-xs">
            <span className="flex-1 font-medium text-slate-300">Per år</span>
            <span className="tabular-nums font-semibold text-slate-100">{busyLoading ? '' : formatKr(perYear)}</span>
          </div>
          {busyLoading && (
            <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <Loader2 className="w-3 h-3 animate-spin" /> hämtar priser och arbetstid
            </span>
          )}
          {!loading && !allPriced && <p className="mt-1 text-[11px] text-amber-400">Pris saknas i prislistan på en eller flera rader. Ange pris.</p>}
          {!infoLoading && rateMissing && (
            <p className="mt-1 text-[11px] text-amber-400">Timpris saknas i kundens prislista (tjänst 135). Lägg in det innan arbetstiden ändras.</p>
          )}
          {!hoursValid && <p className="mt-1 text-[11px] text-amber-400">Ange timmar som 0 eller mer.</p>}
          {progress?.error && (
            <p className="mt-1 text-[11px] text-red-400">
              {progress.error} De {progress.done} första stegen är sparade, resten står kvar.
            </p>
          )}
        </section>

        {/* Så faktureras det: från utsättningen, därefter enligt avtalet */}
        {billingView && !busyLoading && (
          <section className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <div className="text-xs font-medium text-slate-400 mb-2">Så faktureras det</div>
            <div className="rounded-lg overflow-hidden border border-slate-700/60">
              {billingView.gapTotal > 0 && billingView.from && (
                <div className="flex items-start gap-3 px-3 py-2 bg-[#20c58f]/10 border-l-2 border-[#20c58f]">
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-semibold text-slate-100 tabular-nums">
                      Från {billingView.from} till och med {billingView.to}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {billingView.openCases.length > 0
                        ? `Läggs på ärende ${billingView.openCases.join(', ')} och faktureras när det stängs`
                        : 'Faktureras direkt när du godkänner'}
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-sm font-bold text-slate-100 tabular-nums">{formatKr(billingView.gapTotal)}</span>
                    <span className="block text-[11px] text-slate-500">en gång</span>
                  </span>
                </div>
              )}
              {billingView.monthly.map((m) => (
                <div key={m.name} className="flex items-start gap-3 px-3 py-2 border-t border-slate-700/60 first:border-t-0">
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-semibold text-slate-100">
                      {m.name}, {m.count} st per månad
                    </span>
                    <span className="block text-[11px] text-slate-400">Från {billingView.from} på samma faktura till nästa månadsperiod, sedan varje månad</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-sm font-bold text-slate-100 tabular-nums">{formatKr(m.perMonth * m.count)}</span>
                    <span className="block text-[11px] text-slate-500">per månad</span>
                  </span>
                </div>
              ))}
              <div className="flex items-start gap-3 px-3 py-2 border-t border-slate-700/60">
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-semibold text-slate-100 tabular-nums">Därefter enligt avtal, från {nextStart}</span>
                  <span className="block text-[11px] text-slate-400">Med årsfakturan för tilläggen, varje avtalsår</span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-bold text-slate-100 tabular-nums">{formatKr(perYear)}</span>
                  <span className="block text-[11px] text-slate-500">per år</span>
                </span>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">Belopp exklusive moms. Perioden räknas från utsättningsdagen, inte från dagen beslutet tas.</p>
          </section>
        )}

        {/* Hur ska tillägget faktureras? */}
        <fieldset className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl" disabled={saving || (progress?.failedKey != null && progress.done > 0)}>
          <legend className="sr-only">Hur ska tillägget faktureras?</legend>
          <div className="text-xs font-medium text-slate-400 mb-2" aria-hidden>
            Hur ska tillägget faktureras?
          </div>
          <label className="flex items-start gap-2 cursor-pointer mb-2.5">
            <input type="radio" name="addon-decision-mode" checked={mode === 'separate'} onChange={() => setMode('separate')} className={radioClass} />
            <span className="text-xs">
              <span className="block font-medium text-slate-100">Tillägg utöver avtalet</span>
              <span className="block text-slate-300 mt-0.5">
                {addonInvoiceCadenceText(groupView?.cadence)}
                {firstInvoice ? `, första ${formatDateShortSv(firstInvoice)}` : ''}.
                {groupView && firstPeriod && firstPeriod.total > 0 && (
                  <>
                    {' '}
                    Nu faktureras <span className="tabular-nums">{formatKr(firstPeriod.total)}</span>
                    {firstPeriod.months != null ? ` för ${monthsLabel(firstPeriod.months)}` : ''}.
                  </>
                )}
                {groupView && groupPreviewLoading && (
                  <span className="ml-1 inline-flex items-center gap-1 text-slate-500">
                    <Loader2 className="w-3 h-3 animate-spin" /> räknar med gruppens takt
                  </span>
                )}
              </span>
              <span className="block text-slate-500 mt-0.5">
                Premien och avtalets innehåll rörs inte. Tilläggen slutar när avtalet slutar. Utrustning och arbetstid räknas i tilläggets kalkyl.
              </span>
            </span>
          </label>
          {!included && billingGroups.length > 0 && (
            <label className="block mb-2.5 pl-5">
              <span className="block text-xs font-medium text-slate-400 mb-1">Faktureringsgrupp</span>
              <select
                value={billingGroupId}
                onChange={(e) => setBillingGroupId(e.target.value)}
                aria-label="Faktureringsgrupp"
                className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              >
                <option value="">Vanliga regler (med avtalets tilläggsfaktura)</option>
                {billingGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {describeBillingGroup(g)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="radio" name="addon-decision-mode" checked={mode === 'included'} onChange={() => setMode('included')} className={radioClass} />
            <span className="text-xs">
              <span className="block font-medium text-slate-100">Lägg till i avtalet</span>
              <span className="block text-slate-300 mt-0.5 tabular-nums">
                Årspremien höjs med {formatKr(raise.add)}
                {prompt.annualInForce != null ? `, från ${nf(raise.from)} till ${formatKr(raise.to)}` : ''}, och faktureras med avtalet.
              </span>
              <span className="block text-slate-500 mt-0.5">
                Stationerna och arbetstiden blir en del av avtalets innehåll, och kostnaden läggs i § 4.
              </span>
            </span>
          </label>
          {included && (
            <label className="block mt-2.5 pl-5">
              <span className="block text-xs font-medium text-slate-400 mb-1">Gäller från</span>
              <DateField
                value={date}
                onChange={(v) => { setDateTouched(true); setDate(v) }}
                aria-label="Gäller från"
                className="w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              />
            </label>
          )}
        </fieldset>

        {/* Tilläggets kalkyl (intern) */}
        <section className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
          <div className="text-xs font-medium text-slate-400 mb-1.5">Tilläggets kalkyl</div>
          {busyLoading ? (
            <span className="text-[11px] text-slate-500">räknar</span>
          ) : (
            <>
              <div className={`text-xs font-medium ${paybackTone}`}>
                <span aria-hidden>● </span>
                {paybackText}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                Utrustning {formatKr(calc.equipmentCost)} en gång · intäkt {formatKr(calc.annualRevenue)} per år · arbetstid {formatKr(calc.annualLabourCost)} per år
              </div>
            </>
          )}
        </section>
      </div>
  )

  const footer = (
    <>
      <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
        {progress?.failedKey ? 'Stäng' : 'Avbryt'}
      </Button>
      <Button variant="primary" size="sm" onClick={() => void confirm()} disabled={!valid || saving} loading={saving}>
        {saving
          ? `Sparar ${Math.min(progress!.done + 1, totalSteps)} av ${totalSteps}`
          : progress?.failedKey
            ? 'Försök igen'
            : !included && billingView && billingView.gapTotal > 0 && billingView.openCases.length === 0
              ? 'Godkänn och skapa faktura'
              : 'Godkänn'}
      </Button>
    </>
  )

  return children({
    title: 'Besluta tillägg',
    subtitle: `${units.map((u) => u.unitName).join(', ')} · ${prompt.contractLabel}`,
    body,
    footer,
    saving,
  })
}
