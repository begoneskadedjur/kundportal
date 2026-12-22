// src/components/admin/customers/record/ContractCasesSection.tsx
//
// Ärendefliken för avtalskunder UTAN Rum nr — "vaktronden" (designskiss
// godkänd aug 2026). Teknikern går en fast rond och kvitterar station för
// station; blyplomben är kvittensmärket.
//
//   Ärendetyper & utrustning — kategoristripp med graverade glyfer som filter
//   Kräver handling          — klartextrader, försvinner när de är åtgärdade
//   Ronden                   — avtalets rytm mot våra utförda besök + pärlband
//   Extraärenden             — artrader på samma tidsaxel + kö äldst först
//   Tempo                    — ledtid bokning → utfört med medianlinjer
//   Ärendeflöde              — klickbar lista som speglar ärendemodalen
//
// Designbeslut (ändra inte utan att fråga): inga KPI-kort, inga piller utom
// statuspillren i flödet, nyckeltal som fetstil i löptext, "våra besök"-språk,
// förklaringar som diskreta klickbara i-poppar.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../../../lib/supabase'
import {
  formatDateSv,
  formatKr,
  VISIT_FREQUENCY_LABEL,
  VISITS_PER_YEAR_BY_FREQUENCY,
  type RecordCase,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
  type RecordInspectionSession,
  type RecordInvoice,
  type RecordSchedule,
} from '../../../../hooks/useCustomerRecord'
import {
  caseCategory,
  daysSince,
  sessionLateness,
  LATENESS_STYLE,
  type Lateness,
} from '../../../../utils/caseCategory'
import { isCompletedStatus, type ClickUpStatus } from '../../../../types/database'
import { visaAttGora } from './kundkort3/useAttGora'
import { grupperaArenden, manadensAntal, type Manadsgrupp } from './kundkort3/arendegrupper'

interface Props {
  root: RecordCustomer
  units: RecordCustomer[]
  cases: RecordCase[]
  inspections: RecordInspectionSession[]
  schedules: RecordSchedule[]
  contracts: RecordContract[]
  invoices: RecordInvoice[]
  /** Avtalets omfattning per enhet: styr vilka enheter som ska ha en rond */
  contractSites: RecordContractSite[]
  onOpenCase: (c: RecordCase) => void
}

type Cat = 'kontroll' | 'extra' | 'etabl'
const CAT: Record<Cat, { label: string; color: string }> = {
  kontroll: { label: 'Kontrollbesök', color: '#56a8e8' },
  extra: { label: 'Extraärenden', color: '#b48be8' },
  etabl: { label: 'Etablering', color: '#d9a04a' },
}
const GREEN = '#2fc98f'
const AMBER = '#e0a83a'
const RED = '#e46a5f'
const DAY = 86_400_000

function toCat(c: RecordCase): Cat {
  const k = caseCategory(c)
  // Avetableringen är avtalets sista kontroll (åtgång före upphämtning)
  return k === 'recurring' || k === 'decommission' ? 'kontroll' : k === 'establishment' ? 'etabl' : 'extra'
}

/** Blå inspektion, lila bekämpning — samma färgspråk som rumsvyn. */
function extraDotColor(c: RecordCase): string {
  return /inspektion|kontroll/i.test(`${c.title} ${c.service_type ?? ''}`) ? '#56a8e8' : CAT.extra.color
}

// ---------------------------------------------------------------------------
// Graverade glyfer

function Glyph({ kind, size = 42, color }: { kind: Cat | 'station'; size?: number; color?: string }) {
  const c = color ?? (kind === 'station' ? GREEN : CAT[kind].color)
  const thick = size <= 26 ? 0.5 : 0
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none" aria-hidden>
      {kind === 'kontroll' && (
        <>
          <path d="M22 9A13 13 0 1 1 10.74 15.5" stroke={c} strokeWidth={1.6 + thick} strokeLinecap="round" />
          <path d="M10.74 15.5V21M10.74 15.5L5.98 18.25" stroke={c} strokeWidth={1.6 + thick} strokeLinecap="round" />
          <path d="M16.5 23l4 4 8.5-9" stroke={c} strokeWidth={1.8 + thick} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === 'extra' && (
        <>
          <path d="M9 10a3 3 0 0 1 3-3h11l6 6v21a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z" stroke={c} strokeWidth={1.6 + thick} strokeLinejoin="round" />
          <path d="M23 7v6h6" stroke={c} strokeWidth={1.4 + thick} strokeLinejoin="round" />
          <path d="M13 19h12M13 24h12M13 29h7" stroke={c} strokeWidth={1.4 + thick} strokeLinecap="round" />
          <path d="M35 25.5v13M28.5 32H41.5" stroke={c} strokeWidth={2 + thick} strokeLinecap="round" />
        </>
      )}
      {kind === 'etabl' && (
        <>
          <path d="M8 34h28" stroke={c} strokeWidth={1.6 + thick} strokeLinecap="round" />
          <rect x="14" y="24" width="16" height="10" rx="2.5" stroke={c} strokeWidth={1.6 + thick} />
          <path d="M22 27.2l2 2.8h-4z" stroke={c} strokeWidth={1.2 + thick} strokeLinejoin="round" />
          <path d="M22 7v10" stroke={c} strokeWidth={1.6 + thick} strokeLinecap="round" />
          <path d="M18.5 13.5L22 17l3.5-3.5" stroke={c} strokeWidth={1.6 + thick} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === 'station' && (
        <>
          <rect x="7" y="14" width="30" height="19" rx="4.5" stroke={c} strokeWidth={1.6 + thick} />
          <path d="M7 21.5h30" stroke={c} strokeWidth={1.4 + thick} />
          <path d="M22 15.9l2.3 3.2h-4.6z" stroke={c} strokeWidth={1.3 + thick} strokeLinejoin="round" />
          <path d="M12.5 33v-2.4a2.8 2.8 0 0 1 5.6 0V33" stroke={c} strokeWidth={1.4 + thick} />
          <path d="M25.9 33v-2.4a2.8 2.8 0 0 1 5.6 0V33" stroke={c} strokeWidth={1.4 + thick} />
        </>
      )}
    </svg>
  )
}

/** Klocka vars visare passerat spärrstrecket — försenat besök. */
function LateGlyph({ size = 26, color = RED }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none" aria-hidden>
      <circle cx="22" cy="24" r="10" stroke={color} strokeWidth="1.7" />
      <path d="M22 13v-3" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
      <path d="M22 24l6.5-7.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Diskret klickbar förklaring

function InfoDot({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [open])
  return (
    <span ref={ref} className="relative inline-flex self-center">
      <button
        type="button"
        aria-label="Så läser du modulen"
        onClick={() => setOpen((v) => !v)}
        className={`grid h-[17px] w-[17px] place-items-center rounded-full border font-serif text-[10.5px] font-semibold italic leading-none transition-colors ${
          open ? 'border-[#20c58f] text-[#20c58f]' : 'border-slate-700 text-slate-500 hover:border-[#20c58f] hover:text-[#20c58f]'
        }`}
      >
        i
      </button>
      {open && (
        <span className="absolute right-[-4px] top-[25px] z-40 block w-[360px] max-w-[82vw] rounded-xl border border-[#33507a] bg-[#16233a] p-3.5 text-xs font-normal normal-case not-italic leading-relaxed tracking-normal text-slate-300 shadow-2xl">
          {text}
        </span>
      )}
    </span>
  )
}

function SectionHead({ title, aux, info }: { title: string; aux?: string; info?: string }) {
  return (
    <div className="mb-3.5 flex items-baseline gap-3 border-b-[1.5px] border-slate-700 pb-1.5">
      <h2 className="text-[11px] font-bold uppercase tracking-[.15em] text-slate-400">{title}</h2>
      {aux && <span className="ml-auto text-xs text-slate-500">{aux}</span>}
      {info && <InfoDot text={info} />}
    </div>
  )
}

const PANEL_STYLE = {
  background: 'linear-gradient(180deg,#14212f,#101b2c 48px)',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,.05), 0 16px 40px -24px rgba(0,0,0,.7)',
} as const

// ---------------------------------------------------------------------------
// Stationsdata: antal ute/inne + vilka stationer senaste besöket missade

interface StationData {
  outdoor: number
  indoor: number
  missedNames: string[]
  /** Aktiva stationer per enhet (ute + inne), för svärmens vänsterkolumn */
  byUnit: Record<string, number>
}

function useStationData(customerIds: string[], latestSessionId: string | null): StationData | null {
  const [data, setData] = useState<StationData | null>(null)
  const key = customerIds.join(',')
  useEffect(() => {
    let alive = true
    if (customerIds.length === 0) return
    ;(async () => {
      try {
        const [outRes, planRes] = await Promise.all([
          supabase.from('equipment_placements').select('id, customer_id, serial_number, comment, status').in('customer_id', customerIds),
          supabase.from('floor_plans').select('id, customer_id').in('customer_id', customerIds),
        ])
        const out = (outRes.data ?? []) as Array<{ id: string; customer_id: string | null; serial_number: string | null; comment: string | null; status: string | null }>
        const plans = (planRes.data ?? []) as Array<{ id: string; customer_id: string | null }>
        const planIds = plans.map((p) => p.id)
        const planCustomer = new Map(plans.map((p) => [p.id, p.customer_id]))
        const indRes = planIds.length
          ? await supabase.from('indoor_stations').select('id, floor_plan_id, station_number, location_description, status').in('floor_plan_id', planIds)
          : { data: [] }
        const ind = (indRes.data ?? []) as Array<{ id: string; floor_plan_id: string | null; station_number: number | null; location_description: string | null; status: string | null }>
        const activeOut = out.filter((s) => (s.status ?? 'active') !== 'removed')
        const activeInd = ind.filter((s) => (s.status ?? 'active') !== 'removed')

        let missedNames: string[] = []
        if (latestSessionId) {
          const [oi, ii] = await Promise.all([
            supabase.from('outdoor_station_inspections').select('station_id').eq('session_id', latestSessionId),
            supabase.from('indoor_station_inspections').select('station_id').eq('session_id', latestSessionId),
          ])
          const seen = new Set(
            [...((oi.data ?? []) as Array<{ station_id: string }>), ...((ii.data ?? []) as Array<{ station_id: string }>)].map((r) => r.station_id)
          )
          if (seen.size > 0) {
            missedNames = [
              ...activeOut.filter((s) => !seen.has(s.id)).map((s) => s.comment || s.serial_number || 'Utestation'),
              ...activeInd
                .filter((s) => !seen.has(s.id))
                .map((s) => s.location_description || (s.station_number != null ? `Station ${s.station_number}` : 'Innestation')),
            ]
          }
        }
        const byUnit: Record<string, number> = {}
        for (const s of activeOut) if (s.customer_id) byUnit[s.customer_id] = (byUnit[s.customer_id] ?? 0) + 1
        for (const s of activeInd) {
          const cid = s.floor_plan_id ? planCustomer.get(s.floor_plan_id) : null
          if (cid) byUnit[cid] = (byUnit[cid] ?? 0) + 1
        }
        if (alive) setData({ outdoor: activeOut.length, indoor: activeInd.length, missedNames, byUnit })
      } catch {
        if (alive) setData(null)
      }
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, latestSessionId])
  return data
}

// ---------------------------------------------------------------------------

function arcPath(cx: number, cy: number, r: number, frac: number): string {
  const f = Math.min(0.995, Math.max(0.02, frac))
  const a = f * Math.PI * 2
  const x = cx + r * Math.sin(a)
  const y = cy - r * Math.cos(a)
  return `M ${cx} ${cy - r} A ${r} ${r} 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`
}

/** Blyplomben: teknikerns kvittens på ett utfört kontrollbesök. */
function Plomb({ x, y }: { x: number; y: number }) {
  return (
    <>
      <circle cx={x} cy={y} r="4.5" stroke={GREEN} strokeWidth="1.5" fill="#0b1421" />
      <path d={`M${x - 2.8} ${y - 2.8}l5.6 5.6M${x + 2.8} ${y - 2.8}l-5.6 5.6`} stroke={GREEN} strokeWidth="1.1" />
    </>
  )
}

const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC']

interface RondVisit {
  kind: 'done' | 'missed' | 'booked'
  /** completed_at för utfört, scheduled_at annars. Geometrin mappar till x. */
  at: number
  session: RecordInspectionSession
  /** Sessionens egen bokade tid, aldrig en beräknad avtalstid */
  scheduledAt: number | null
  /** Utfört: dagar efter bokad tid. Passerat: dagar sedan bokad tid. */
  driftDays: number | null
  coverage: { inspected: number; total: number } | null
}

/**
 * Status per enhet. "to_book" kräver en uttalad rytm (omfattning, schema
 * eller avtal), aldrig en gissning. LATENESS_STYLE-etiketterna renderas
 * aldrig här: passerade bokningar heter "passerat utan avslut".
 */
type RondUnitStatus = 'missed' | 'to_book' | 'unscheduled' | 'booked' | 'ok' | 'on_demand'
const URGENCY: Record<RondUnitStatus, number> = { missed: 0, to_book: 1, unscheduled: 2, booked: 3, ok: 4, on_demand: 5 }

/** En rad i svärmen: en enhet, oavsett hur många scheman den har. */
interface RondUnitRow {
  unitId: string
  unitName: string
  status: RondUnitStatus
  urgency: number
  /** Vad som gav raden: avtalets omfattning, schema, avtal, eller bara sessioner */
  source: 'site' | 'schedule' | 'contract' | 'orphan'
  serviceMode: 'inspection' | 'on_demand'
  contractId: string | null
  scheduleIds: string[]
  rhythm: { visitsPerYear: number | null; label: string | null }
  /** max(schemastart, avtalsstart, etablering) */
  startsAt: number | null
  establishedAt: number | null
  lastDone: { at: number; session: RecordInspectionSession; beyondWindow: boolean } | null
  nextBooked: { at: number; session: RecordInspectionSession; beyondWindow: boolean } | null
  missed: number
  missedOldestAt: number | null
  daysSinceDone: number | null
  /** Antal, aldrig datum: bokade kommande 12 mån och vad som återstår att boka */
  planning: { booked: number; remaining: number } | null
  /** Bara besök inom fönstret, sorterade på tid */
  visits: RondVisit[]
}

interface RondSummary {
  units: number
  missed: number
  toBook: number
  unscheduled: number
  onDemand: number
  inRhythm: number
  visitsDone12m: number
  nextBooked: RecordInspectionSession | null
  meanGap: number | null
}

interface RondGeometry {
  x: (t: number) => number
  domainStart: number
  domainEnd: number
  todayX: number
  months: Array<{ x: number; label: string; future: boolean }>
  contractStart: number | null
  firstEstablishment: number | null
}

interface RondModel {
  rows: RondUnitRow[]
  summary: RondSummary
  geometry: RondGeometry
  rhythmText: string | null
}

/**
 * Bandet för EN enhet: BOKAT-spåret ovan, UTFÖRT nedan. Detaljvyn som fälls
 * ut från en rad i svärmen. Ritar bara sessioner som finns.
 */

function RondBand({ row, geometry: g, onOpen }: { row: RondUnitRow; geometry: RondGeometry; onOpen: (v: RondVisit) => void }) {
  const [hover, setHover] = useState<{ px: number; label: string; visit: RondVisit | null } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const onMove = (e: React.MouseEvent) => {
    if (!ref.current) return
    const rect = ref.current.getBoundingClientRect()
    const px = e.clientX - rect.left
    const ux = (px / rect.width) * 1000
    if (ux < 20 || ux > 980) {
      setHover(null)
      return
    }
    const frac = (ux - 20) / 960
    const t = g.domainStart + frac * (g.domainEnd - g.domainStart)
    const d = new Date(t)
    let best: RondVisit | null = null
    let bestDiff = 35
    for (const v of row.visits) {
      const diff = Math.abs(g.x(v.at) - ux)
      if (diff < bestDiff) {
        bestDiff = diff
        best = v
      }
    }
    setHover({ px, label: `${MONTH_SHORT[d.getMonth()].toLowerCase()} ${d.getFullYear()}`, visit: best })
  }

  const inDomain = (t: number | null): t is number => t != null && t >= g.domainStart && t <= g.domainEnd
  const establishment = row.establishedAt ?? g.firstEstablishment
  const width = ref.current?.clientWidth ?? 1000

  return (
    <div
      ref={ref}
      className="relative px-1 pt-1.5"
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
    >
      <svg viewBox="0 0 1000 172" className="block w-full overflow-visible" aria-label={row.unitName ? `Kontrollbesök ${row.unitName}` : 'Kontrollbesök'}>
        {/* före etableringen finns inget att kontrollera */}
        {establishment != null && establishment > g.domainStart && (
          <rect x="20" y="6" width={Math.max(0, Math.min(g.x(establishment), 980) - 20)} height="140" fill="rgba(0,0,0,.22)" />
        )}
        {/* framtidszon */}
        <rect x={g.todayX} y="6" width={Math.max(0, 994 - g.todayX)} height="140" fill="rgba(255,255,255,.015)" />
        <line x1={g.todayX} y1="6" x2={g.todayX} y2="146" stroke="#20c58f" strokeOpacity=".45" strokeWidth="1" />
        <path d={`M${g.todayX - 4} 146l4 6 4-6z`} fill="#20c58f" fillOpacity=".6" />
        <text x={g.todayX + 7} y="16" fontSize="9" fill="#20c58f" opacity=".8">
          idag
        </text>

        {/* ramen: avtalsstart och etablering, riktiga datum */}
        {inDomain(g.contractStart) && (
          <g>
            <line x1={g.x(g.contractStart)} y1="6" x2={g.x(g.contractStart)} y2="146" stroke="#3a4c63" strokeWidth="1" strokeDasharray="2 3" />
            <text x={g.x(g.contractStart) + 4} y="140" fontSize="8" letterSpacing="1" fill="#5d6f88">
              AVTALSSTART
            </text>
          </g>
        )}
        {inDomain(establishment) && (
          <g>
            <line x1={g.x(establishment)} y1="6" x2={g.x(establishment)} y2="146" stroke={AMBER} strokeOpacity=".5" strokeWidth="1" strokeDasharray="2 3" />
            <text x={g.x(establishment) + 4} y="130" fontSize="8" letterSpacing="1" fill={AMBER} opacity=".8">
              ETABLERING
            </text>
          </g>
        )}

        {(row.rhythm.label || row.planning) && (
          <text x="20" y="16" fontSize="10.5" fontWeight="600" fill="#c7d2e0">
            {row.unitName ?? 'Övrigt'}
            {row.rhythm.label && (
              <tspan fontWeight="400" fill="#5d6f88">
                {' '}
                · {row.rhythm.label.toLowerCase()}
              </tspan>
            )}
            {row.planning && (
              <tspan fontWeight="400" fill={row.planning.remaining > 0 ? AMBER : '#5d6f88'}>
                {' '}
                · {row.planning.booked} bokade, {row.planning.remaining} att boka
              </tspan>
            )}
          </text>
        )}

        <text x="20" y="34" fontSize="9" letterSpacing="1.5" fill="#5d6f88">
          BOKAT
        </text>
        <line x1="20" y1="46" x2="980" y2="46" stroke="#223247" strokeWidth="1" strokeDasharray="1 4" />
        <text x="20" y="100" fontSize="9" letterSpacing="1.5" fill="#5d6f88">
          UTFÖRT
        </text>
        <line x1="20" y1="112" x2="980" y2="112" stroke="#223247" strokeWidth="1" />

        {row.visits.map((v, i) => {
          if (v.kind === 'done') {
            return (
              <g key={`v-${i}`} className="cursor-pointer" onClick={() => onOpen(v)}>
                {v.coverage &&
                  (v.coverage.inspected >= v.coverage.total ? (
                    <circle cx={g.x(v.at)} cy="112" r="8" stroke={GREEN} strokeOpacity=".55" strokeWidth="1.4" fill="none" />
                  ) : (
                    <path
                      d={arcPath(g.x(v.at), 112, 8, v.coverage.inspected / v.coverage.total)}
                      stroke={v.coverage.inspected / v.coverage.total < 0.9 ? AMBER : GREEN}
                      strokeOpacity=".7"
                      strokeWidth="1.4"
                      fill="none"
                    />
                  ))}
                <Plomb x={g.x(v.at)} y={112} />
              </g>
            )
          }
          if (v.kind === 'missed') {
            return (
              <g key={`v-${i}`} className="cursor-pointer" onClick={() => onOpen(v)}>
                <circle cx={g.x(v.at)} cy="46" r="4.5" stroke={RED} strokeWidth="1.7" fill="none" />
                <line x1={g.x(v.at) + 6} y1="46" x2={Math.max(g.x(v.at) + 6, g.todayX - 2)} y2="46" stroke={RED} strokeWidth="1.3" strokeDasharray="3 3" />
                <text x={Math.min(g.x(v.at) + 18, 840)} y="36" fontSize="9.5" fill={RED}>
                  bokat {formatDateSv(v.session.scheduled_at)} · {v.driftDays} dagar utan avslut
                </text>
              </g>
            )
          }
          return (
            <g key={`v-${i}`} className="cursor-pointer" onClick={() => onOpen(v)}>
              <circle cx={g.x(v.at)} cy="46" r="4.5" stroke="#20c58f" strokeWidth="1.6" strokeDasharray="2.5 2.5" fill="none" />
              <text x={Math.min(g.x(v.at) - 18, 930)} y="32" fontSize="9.5" fill="#20c58f">
                bokat {formatDateSv(v.session.scheduled_at)}
              </text>
            </g>
          )
        })}

        {g.months.map((m, i) => (
          <text key={i} x={m.x} y="164" textAnchor="middle" fontSize="8.5" letterSpacing="1" fill="#5d6f88" opacity={m.future ? 0.7 : 1}>
            {m.label}
          </text>
        ))}
      </svg>

      {hover && (
        <>
          <div className="pointer-events-none absolute bottom-[26px] top-2 z-[3] w-px bg-[#20c58f]/45" style={{ left: hover.px }}>
            <span className="absolute -top-0.5 left-1.5 whitespace-nowrap rounded border border-[#20c58f]/30 bg-[#0b1421] px-1.5 text-[10px] text-[#20c58f]">
              {hover.label}
            </span>
          </div>
          {hover.visit && (
            <div
              className="pointer-events-none absolute top-8 z-[5] w-[250px] rounded-xl border border-[#33507a] bg-[#16233a] p-3 text-xs text-slate-400 shadow-2xl"
              style={{ left: Math.min(Math.max(4, (g.x(hover.visit.at) / 1000) * width + 14), width - 260) }}
            >
              {hover.visit.kind === 'done' && (
                <>
                  <div className="mb-0.5 text-[12.5px] font-semibold text-slate-100">Kontrollbesök · {formatDateSv(hover.visit.session.completed_at)}</div>
                  {hover.visit.session.technician_name && <>{hover.visit.session.technician_name} · </>}
                  {hover.visit.coverage && (
                    <b className="tabular-nums text-slate-100">
                      {hover.visit.coverage.inspected} av {hover.visit.coverage.total}
                    </b>
                  )}
                  {hover.visit.coverage && ' stationer'}
                  {hover.visit.driftDays != null && hover.visit.driftDays > 0 && (
                    <div className={hover.visit.driftDays > 14 ? 'text-[#e0a83a]' : ''}>{hover.visit.driftDays} dagar efter bokad tid</div>
                  )}
                </>
              )}
              {hover.visit.kind === 'missed' && (
                <>
                  <div className="mb-0.5 text-[12.5px] font-semibold text-slate-100">Bokat besök · {formatDateSv(hover.visit.session.scheduled_at)}</div>
                  <span className="font-semibold text-[#e46a5f]">Passerat utan avslut, {hover.visit.driftDays} dagar</span>
                  {hover.visit.session.technician_name && <> · {hover.visit.session.technician_name}</>}
                </>
              )}
              {hover.visit.kind === 'booked' && (
                <>
                  <div className="mb-0.5 text-[12.5px] font-semibold text-slate-100">Nästa besök · {formatDateSv(hover.visit.session.scheduled_at)}</div>
                  Bokat{hover.visit.session.technician_name && <> · {hover.visit.session.technician_name}</>}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Svärmen: en rad per enhet på en gemensam tidsaxel. Vänsterkolumnen bär
// namn och rytm, spåret bär bara besök som finns, högermarginalen bär nästa
// bokning när den ligger bortom fönstret. Bandet ovan är detaljvyn per rad.

const SWARM_COLS = 'grid-cols-[220px_minmax(0,1fr)_92px]'
const STATUS_TEXT: Record<RondUnitStatus, { label: string; dot: string }> = {
  missed: { label: 'passerat utan avslut', dot: 'bg-[#e46a5f]' },
  to_book: { label: 'att boka', dot: 'bg-[#e0a83a]' },
  unscheduled: { label: 'saknar rond', dot: 'bg-slate-500' },
  booked: { label: 'bokad', dot: 'bg-[#20c58f]' },
  ok: { label: 'i fas', dot: 'bg-[#20c58f]/50' },
  on_demand: { label: 'avrop', dot: 'border border-slate-500' },
}
const isoOf = (t: number) => new Date(t).toISOString()
const pct = (g: RondGeometry, t: number) => `${(((g.x(t) - 20) / 960) * 100).toFixed(2)}%`

interface Marker {
  kind: RondVisit['kind']
  at: number
  visits: RondVisit[]
}

/** Besök inom 7 dagar av samma slag blir en punkt med antal i tooltipen */
function mergeMarkers(visits: RondVisit[]): Marker[] {
  const out: Marker[] = []
  for (const v of visits) {
    const last = out[out.length - 1]
    if (last && last.kind === v.kind && v.at - last.at <= 7 * DAY) {
      last.visits.push(v)
      continue
    }
    out.push({ kind: v.kind, at: v.at, visits: [v] })
  }
  return out
}

function RondRow({
  row,
  g,
  stations,
  expanded,
  onToggle,
  onOpen,
}: {
  row: RondUnitRow
  g: RondGeometry
  stations: number | null
  expanded: boolean
  onToggle: () => void
  onOpen: (v: RondVisit) => void
}) {
  const [tip, setTip] = useState<Marker | null>(null)
  const navigate = useNavigate()
  const markers = useMemo(() => mergeMarkers(row.visits), [row.visits])
  const st = STATUS_TEXT[row.status]
  const meta = [stations != null ? `${stations} st` : null, row.rhythm.label?.toLowerCase() ?? (row.serviceMode === 'on_demand' ? 'avrop' : null)]
    .filter(Boolean)
    .join(' · ')
  const shadeTo = row.establishedAt != null && row.establishedAt > g.domainStart ? pct(g, Math.min(row.establishedAt, g.domainEnd)) : null

  return (
    <>
      <div
        className={`grid ${SWARM_COLS} h-[26px] cursor-pointer items-center border-t border-slate-800/70 transition-colors hover:bg-white/[.03] ${expanded ? 'bg-white/[.03]' : ''}`}
        onClick={onToggle}
        role="button"
        aria-expanded={expanded}
        aria-label={`${row.unitName}, ${st.label}`}
      >
        <div className="flex min-w-0 items-baseline gap-1.5 pl-2 pr-2 text-[12.5px]">
          <span className="w-2 shrink-0 text-[8px] text-slate-600">{expanded ? '▾' : '▸'}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              navigate(`/admin/befintliga-kunder/${row.unitId}`)
            }}
            className="min-w-0 truncate text-left text-slate-200 hover:text-[#20c58f]"
            title={row.unitName}
          >
            {row.unitName}
          </button>
          {meta && <span className="shrink-0 font-mono text-[10.5px] text-slate-500">{meta}</span>}
          {row.lastDone?.beyondWindow && (
            <span className="ml-auto shrink-0 font-mono text-[10px] text-slate-600" title="Senaste utförda besöket ligger före fönstret">
              senast {formatDateSv(isoOf(row.lastDone.at))}
            </span>
          )}
        </div>

        <div className="relative h-full" onMouseLeave={() => setTip(null)}>
          {shadeTo && <div className="absolute inset-y-0 left-0 bg-black/20" style={{ width: shadeTo }} />}
          {row.status === 'unscheduled' || (row.status === 'on_demand' && markers.length === 0) ? (
            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10.5px] text-slate-500">{st.label}</span>
          ) : null}
          {markers.map((m, i) => {
            const left = pct(g, m.at)
            const v = m.visits[0]
            const frac = v.coverage ? v.coverage.inspected / Math.max(1, v.coverage.total) : 1
            return (
              <span key={i} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left }}>
                {m.kind === 'missed' && <span className="pointer-events-none absolute left-1/2 top-[-13px] h-[26px] w-px bg-[#e46a5f]/45" />}
                <button
                  type="button"
                  onMouseEnter={() => setTip(m)}
                  onFocus={() => setTip(m)}
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpen(v)
                  }}
                  className={`relative block h-[9px] w-[9px] rounded-full ${
                    m.kind === 'done'
                      ? 'border border-[#20c58f]'
                      : m.kind === 'missed'
                        ? 'bg-[#e46a5f]'
                        : 'border border-dashed border-[#20c58f]/80'
                  }`}
                  style={m.kind === 'done' ? { background: `conic-gradient(#20c58f 0 ${Math.round(frac * 100)}%, transparent 0)` } : undefined}
                  aria-label={
                    m.kind === 'done'
                      ? `Utfört ${formatDateSv(isoOf(m.at))}`
                      : m.kind === 'missed'
                        ? `Bokat ${formatDateSv(isoOf(m.at))}, passerat utan avslut`
                        : `Bokat ${formatDateSv(isoOf(m.at))}`
                  }
                />
                {m.visits.length > 1 && (
                  <span className="pointer-events-none absolute -right-2 -top-2 font-mono text-[8px] text-slate-400">{m.visits.length}</span>
                )}
              </span>
            )
          })}
          {tip && (
            <div
              className="pointer-events-none absolute top-[24px] z-[6] w-[240px] rounded-xl border border-[#33507a] bg-[#16233a] p-2.5 text-[11.5px] text-slate-400 shadow-2xl"
              style={{ left: `min(max(0px, calc(${pct(g, tip.at)} - 120px)), calc(100% - 240px))` }}
            >
              {tip.visits.map((v) => (
                <div key={v.session.id} className="py-0.5">
                  {v.kind === 'done' && (
                    <>
                      <b className="text-slate-100">Kontrollbesök · {formatDateSv(v.session.completed_at)}</b>
                      <div>
                        {v.session.technician_name && <>{v.session.technician_name} · </>}
                        {v.coverage && (
                          <b className="tabular-nums text-slate-100">
                            {v.coverage.inspected} av {v.coverage.total}
                          </b>
                        )}
                        {v.coverage && ' stationer'}
                        {v.driftDays != null && v.driftDays > 0 && <span className={v.driftDays > 14 ? 'text-[#e0a83a]' : ''}> · {v.driftDays} dagar efter bokad tid</span>}
                      </div>
                    </>
                  )}
                  {v.kind === 'missed' && (
                    <>
                      <b className="text-slate-100">Bokat besök · {formatDateSv(v.session.scheduled_at)}</b>
                      <div className="text-[#e46a5f]">
                        Passerat utan avslut, {v.driftDays} dagar{v.session.technician_name && <span className="text-slate-400"> · {v.session.technician_name}</span>}
                      </div>
                    </>
                  )}
                  {v.kind === 'booked' && (
                    <>
                      <b className="text-slate-100">Bokat · {formatDateSv(v.session.scheduled_at)}</b>
                      {v.session.technician_name && <div>{v.session.technician_name}</div>}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 pr-2 pl-2 font-mono text-[10.5px] tabular-nums text-slate-500">
          {row.nextBooked?.beyondWindow ? (
            <span title="Nästa bokade besök, bortom fönstret">nästa {formatDateSv(isoOf(row.nextBooked.at))}</span>
          ) : (
            <>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${st.dot}`} />
              <span className="truncate font-sans">{st.label}</span>
            </>
          )}
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-800/70 bg-black/20">
          <RondBand row={row} geometry={g} onOpen={onOpen} />
          {row.visits.some((v) => v.kind === 'done') && (
            <div className="grid gap-1 px-4 pb-3 text-[11.5px] text-slate-400">
              {row.visits
                .filter((v) => v.kind === 'done')
                .slice(-5)
                .reverse()
                .map((v) => (
                  <button
                    key={v.session.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpen(v)
                    }}
                    className="flex items-baseline gap-3 text-left hover:text-slate-200"
                  >
                    <span className="font-mono tabular-nums text-slate-300">{formatDateSv(v.session.completed_at)}</span>
                    <span>{v.session.technician_name ?? '—'}</span>
                    {v.coverage && (
                      <span className="ml-auto font-mono tabular-nums">
                        {v.coverage.inspected} av {v.coverage.total}
                      </span>
                    )}
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

function RondSwarm({
  model,
  stationsByUnit,
  onOpen,
}: {
  model: RondModel
  stationsByUnit: Record<string, number> | null
  onOpen: (v: RondVisit) => void
}) {
  const { rows, summary, geometry: g } = model
  const [filter, setFilter] = useState<RondUnitStatus | null>(null)
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(rows.length === 1 ? rows[0].unitId : null)
  const [hoverPct, setHoverPct] = useState<string | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  const big = rows.length >= 12
  const q = query.trim().toLowerCase()
  const filtered = rows.filter((r) => (!filter || r.status === filter) && (!q || r.unitName.toLowerCase().includes(q)))
  // Över 12 enheter fälls gruppen "i fas" ihop: allt som kräver något visas alltid
  const inRhythm = (r: RondUnitRow) => r.status === 'booked' || r.status === 'ok'
  const collapsible = big && !filter && !q && !showAll
  const visible = collapsible ? filtered.filter((r, i) => !inRhythm(r) || i < 12) : filtered
  const hidden = filtered.length - visible.length

  const onMove = (e: React.MouseEvent) => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const frac = (e.clientX - rect.left) / rect.width
    setHoverPct(frac >= 0 && frac <= 1 ? `${(frac * 100).toFixed(2)}%` : null)
  }

  const filterBtn = (status: RondUnitStatus, n: number, label: string) => (
    <button
      type="button"
      onClick={() => setFilter(filter === status ? null : status)}
      className={`flex items-center gap-1.5 text-[12px] transition-colors ${filter === status ? 'text-slate-100' : n > 0 ? 'text-slate-300 hover:text-slate-100' : 'text-slate-600'}`}
      aria-pressed={filter === status}
      disabled={n === 0 && filter !== status}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_TEXT[status].dot}`} />
      <b className="tabular-nums">{n}</b> {label}
    </button>
  )

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-slate-800 px-4 py-2.5">
        {filterBtn('missed', rows.filter((r) => r.status === 'missed').length, 'passerat utan avslut')}
        {filterBtn('to_book', summary.toBook, 'att boka')}
        {filterBtn('unscheduled', summary.unscheduled, 'saknar rond')}
        {summary.onDemand > 0 && filterBtn('on_demand', summary.onDemand, 'avrop')}
        <span className="text-[12px] text-slate-500">
          <b className="tabular-nums text-slate-400">{summary.inRhythm}</b> i fas
        </span>
        {big && (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sök enhet…"
            className="ml-auto w-44 rounded-md border border-slate-700 bg-slate-900/60 px-2.5 py-1 text-[12px] text-slate-200 placeholder:text-slate-600 focus:border-[#20c58f] focus:outline-none"
          />
        )}
      </div>

      {/* Axelrubrik */}
      <div className={`grid ${SWARM_COLS} h-7 items-end pb-1`}>
        <div className="pl-6 text-[9px] uppercase tracking-[0.15em] text-slate-600">Enhet</div>
        <div ref={trackRef} className="relative h-full" onMouseMove={onMove} onMouseLeave={() => setHoverPct(null)}>
          {g.months.map((m, i) => (
            <span
              key={i}
              className={`absolute bottom-1 -translate-x-1/2 text-[8.5px] tracking-[0.08em] ${m.future ? 'text-slate-600' : 'text-slate-500'}`}
              style={{ left: `${(((m.x - 20) / 960) * 100).toFixed(2)}%` }}
            >
              {m.label}
            </span>
          ))}
        </div>
        <div className="pl-2 text-[9px] uppercase tracking-[0.15em] text-slate-600">Status</div>
      </div>

      <div className="relative" onMouseMove={onMove} onMouseLeave={() => setHoverPct(null)}>
        {visible.map((r) => (
          <RondRow
            key={r.unitId}
            row={r}
            g={g}
            stations={stationsByUnit?.[r.unitId] ?? null}
            expanded={expanded === r.unitId}
            onToggle={() => setExpanded(expanded === r.unitId ? null : r.unitId)}
            onOpen={onOpen}
          />
        ))}
        {visible.length === 0 && <div className="px-4 py-3 text-xs text-slate-500">Inga enheter matchar.</div>}

        {/* Lodräta linjer över alla rader: idag, avtalsstart, etablering, hovern */}
        <div className="pointer-events-none absolute inset-y-0 z-[2]" style={{ left: 220, right: 92 }}>
          <div className="absolute inset-y-0 w-px bg-[#20c58f]/45" style={{ left: pct(g, Date.now()) }}>
            <span className="absolute -top-0 left-1 text-[8.5px] text-[#20c58f]/80">idag</span>
          </div>
          {g.contractStart != null && g.contractStart >= g.domainStart && g.contractStart <= g.domainEnd && (
            <div className="absolute inset-y-0 w-px border-l border-dashed border-slate-600" style={{ left: pct(g, g.contractStart) }} title="Avtalsstart" />
          )}
          {g.firstEstablishment != null && g.firstEstablishment >= g.domainStart && g.firstEstablishment <= g.domainEnd && (
            <div className="absolute inset-y-0 w-px border-l border-dashed border-[#e0a83a]/60" style={{ left: pct(g, g.firstEstablishment) }} title="Första etablering" />
          )}
          {hoverPct && <div className="absolute inset-y-0 w-px bg-slate-400/30" style={{ left: hoverPct }} />}
        </div>
      </div>

      {hidden > 0 && (
        <button type="button" onClick={() => setShowAll(true)} className="w-full border-t border-slate-800 py-2 text-[12px] text-slate-400 hover:text-slate-100">
          visa {hidden} till i fas
        </button>
      )}
    </div>
  )
}
/** Rubrik för en grupp i ärendeflödet */
function FlowGroupHead({ title, text }: { title: string; text?: string }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      {text && <span className="text-xs text-slate-500">{text}</span>}
    </div>
  )
}

/** Ärendeflödets tabell med kolumnrubriker */
function FlowPanel({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-700" style={PANEL_STYLE}>
      <div className="grid grid-cols-[74px_30px_1fr_108px_86px_74px_92px_22px] gap-3 border-b border-slate-700 px-4 py-2 text-[10.5px] uppercase tracking-[.1em] text-slate-500 max-md:hidden">
        <span>Datum</span>
        <span />
        <span>Ärende</span>
        <span>Tekniker</span>
        <span>Stationer</span>
        <span>Pris</span>
        <span>Status</span>
        <span />
      </div>
      {children}
    </div>
  )
}

/**
 * Månaderna i en grupp, senaste överst. Senaste månaden är öppen, de äldre
 * fällda (vid sökning är alla öppna).
 */
function FlowMonths<T>({
  months,
  openAll,
  renderRow,
}: {
  months: Manadsgrupp<T>[]
  openAll: boolean
  renderRow: (r: T) => ReactNode
}) {
  return (
    <div className="space-y-2">
      {months.map((m, i) => (
        <details key={`${m.nyckel}${openAll ? '-sok' : ''}`} open={openAll || i === 0} className="group/manad">
          <summary className="flex min-h-[44px] cursor-pointer select-none items-center gap-2 rounded-lg px-1 text-sm text-slate-300 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform group-open/manad:rotate-90" />
            <span className="font-medium first-letter:uppercase">{m.rubrik}</span>
            <span className="text-xs text-slate-500">{manadensAntal(m)}</span>
          </summary>
          <div className="mt-1">
            <FlowPanel>{m.rader.map(renderRow)}</FlowPanel>
          </div>
        </details>
      ))}
    </div>
  )
}

export default function ContractCasesSection({
  root,
  units,
  cases,
  inspections,
  schedules,
  contracts,
  invoices,
  contractSites,
  onOpenCase,
}: Props) {
  const [query, setQuery] = useState('')
  const [hoverCat, setHoverCat] = useState<Cat | null>(null)
  const [lockedCat, setLockedCat] = useState<Cat | null>(null)
  const [showAllTempo, setShowAllTempo] = useState(false)

  const activeCat = lockedCat ?? hoverCat

  const nameById = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of [root, ...units]) m.set(c.id, c.company_name ?? c.site_name ?? '')
    return m
  }, [root, units])

  const customerIds = useMemo(() => [root.id, ...units.map((u) => u.id)], [root, units])

  const caseById = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases])

  const invoiceAmounts = useMemo(
    () => new Set(invoices.filter((i) => (i.status ?? '') !== 'cancelled').map((i) => Math.round(Number(i.subtotal ?? 0)))),
    [invoices]
  )

  // -------------------------------------------------------------------------
  // Grunddata: rader, kategorier, sessioner

  const base = useMemo(() => {
    const sessionByCase = new Map<string, RecordInspectionSession>()
    for (const s of inspections) if (s.case_id) sessionByCase.set(s.case_id, s)

    const now = Date.now()
    const yearAgo = now - 365 * DAY

    const rows = cases.map((c) => {
      const session = sessionByCase.get(c.id) ?? null
      const done = session
        ? session.status === 'completed' || !!session.completed_at
        : !!c.completed_date || isCompletedStatus(c.status as ClickUpStatus)
      const date = session?.completed_at ?? session?.scheduled_at ?? c.completed_date ?? c.scheduled_start ?? c.created_at
      const lateness: Lateness = session
        ? sessionLateness(session.scheduled_at, session.status ?? '')
        : done
          ? 'ontime'
          : sessionLateness(c.scheduled_start, 'scheduled')
      return {
        case: c,
        cat: toCat(c),
        session,
        done,
        date,
        lateness,
        unitName: units.length > 0 ? (nameById.get(c.customer_id ?? '') ?? null) : null,
      }
    })

    const counts: Record<Cat, number> = { kontroll: 0, extra: 0, etabl: 0 }
    /** Senaste UTFÖRDA per kategori. Bokningar räknas aldrig som "senast". */
    const latest: Partial<Record<Cat, string>> = {}
    /** Närmaste kommande bokning per kategori */
    const nextBooked: Partial<Record<Cat, string>> = {}
    for (const r of rows) {
      const t = new Date(r.date ?? 0).getTime()
      if (t > now) {
        if (!r.done && (!nextBooked[r.cat] || (r.date ?? '') < (nextBooked[r.cat] as string))) nextBooked[r.cat] = r.date ?? undefined
        continue
      }
      if (t < yearAgo) continue
      // Arkiverad ClickUp-historik syns i flödet men räknas inte
      if (r.case.legacy_archived_at) continue
      counts[r.cat]++
      if (r.done && (!latest[r.cat] || (r.date ?? '') > (latest[r.cat] as string))) latest[r.cat] = r.date ?? undefined
    }
    // Etableringen är en engångshändelse — visa den även om den är äldre än 12 mån
    if (counts.etabl === 0) {
      const etabl = rows.filter((r) => r.cat === 'etabl')
      counts.etabl = etabl.length
      latest.etabl = etabl.filter((r) => r.done).map((r) => r.date ?? '').sort().pop() || undefined
    }

    // Ett ärende som tagits bort tar inte alltid sin session med sig (två
    // sådana hos FEV 2026-09-07). Sessioner vars ärende inte längre finns
    // i listan ska varken kräva handling eller räknas som bokade.
    const liveSessions = inspections.filter((s) => !s.case_id || caseById.has(s.case_id))
    const completedSessions = liveSessions
      .filter((s) => (s.status === 'completed' || !!s.completed_at) && s.completed_at)
      .sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''))
    const lateSessions = liveSessions
      .filter((s) => sessionLateness(s.scheduled_at, s.status ?? '') !== 'ontime')
      .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))
    const bookedSessions = liveSessions
      .filter((s) => s.status === 'scheduled' && Date.parse(s.scheduled_at ?? '') >= now)
      .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))

    return { rows, counts, latest, nextBooked, completedSessions, liveSessions, lateSessions, bookedSessions }
  }, [cases, caseById, inspections, units, nameById])

  const latestDoneSession = base.completedSessions[base.completedSessions.length - 1] ?? null
  const stations = useStationData(customerIds, latestDoneSession?.id ?? null)

  // -------------------------------------------------------------------------
  // Ronden: avtalets rytm mot verkligheten

  const rond = useMemo((): RondModel | null => {
    const nowMs = Date.now()
    const activeSites = contractSites.filter((s) => !s.active_to || Date.parse(s.active_to) >= nowMs)
    const hasRecurring = inspections.length > 0 || schedules.length > 0 || activeSites.length > 0
    if (!hasRecurring) return null

    // Fast fönster: 12 månader bakåt, 6 framåt, hela månader. Samma skala på
    // alla kundkort; det bortom fönstret står som text i marginalen.
    const now = new Date()
    const domainStart = new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime()
    const domainEnd = new Date(now.getFullYear(), now.getMonth() + 7, 0, 23, 59).getTime()
    const X0 = 20
    const XW = 960
    const x = (t: number) => X0 + ((t - domainStart) / (domainEnd - domainStart)) * XW
    const todayX = x(nowMs)
    const months: RondGeometry['months'] = []
    for (let i = 0; i < 18; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 15)
      months.push({ x: x(d.getTime()), label: MONTH_SHORT[d.getMonth()], future: i >= 12 })
    }

    // Ramen: avtalsstart och etablering per enhet ur riktiga datum
    const contractStarts = contracts.map((c) => (c.start_date ? Date.parse(c.start_date) : NaN)).filter((t) => !Number.isNaN(t))
    const contractStart = contractStarts.length ? Math.min(...contractStarts) : null
    const establishedAt = new Map<string, number>()
    for (const r of base.rows) {
      if (r.cat !== 'etabl' || !r.done || !r.date) continue
      const t = Date.parse(r.date)
      if (Number.isNaN(t)) continue
      const cid = r.case.customer_id ?? ''
      const prev = establishedAt.get(cid)
      if (prev == null || t < prev) establishedAt.set(cid, t)
    }
    const firstEstablishment = establishedAt.size ? Math.min(...establishedAt.values()) : null
    const geometry: RondGeometry = { x, domainStart, domainEnd, todayX, months, contractStart, firstEstablishment }

    // En rad per enhet, nycklad på enhets-id. Källor i prioritetsordning:
    // avtalets omfattning, schema, avtal på enheten eller som täcker allt,
    // sessioner utan schema. Aldrig ett avtal som rytm för hela organisationen.
    const unitById = new Map([root, ...units].map((u) => [u.id, u]))
    const contractById = new Map(contracts.map((c) => [c.id, c]))
    const contractsByUnit = new Map<string, RecordContract[]>()
    for (const c of contracts) {
      const k = c.customer_id ?? ''
      contractsByUnit.set(k, [...(contractsByUnit.get(k) ?? []), c])
    }
    const orgContract = contracts.find((c) => c.covers_all_sites) ?? null
    const rhythmFrom = (vpy: number | null | undefined, freq: string | null | undefined): RondUnitRow['rhythm'] | null => {
      const visitsPerYear = vpy ? Number(vpy) : freq ? (VISITS_PER_YEAR_BY_FREQUENCY[freq] ?? null) : null
      if (!visitsPerYear) return null
      const label = freq ? (VISIT_FREQUENCY_LABEL[freq] ?? 'Anpassat schema') : `${visitsPerYear}/år`
      return { visitsPerYear, label }
    }

    type Build = RondUnitRow & { sessions: RecordInspectionSession[]; starts: number[] }
    const rows = new Map<string, Build>()
    const ensure = (unitId: string): Build => {
      const found = rows.get(unitId)
      if (found) return found
      const r: Build = {
        unitId,
        unitName: nameById.get(unitId) ?? unitById.get(unitId)?.company_name ?? 'Enhet',
        status: 'ok',
        urgency: URGENCY.ok,
        source: 'orphan',
        serviceMode: 'inspection',
        contractId: null,
        scheduleIds: [],
        rhythm: { visitsPerYear: null, label: null },
        startsAt: null,
        establishedAt: establishedAt.get(unitId) ?? null,
        lastDone: null,
        nextBooked: null,
        missed: 0,
        missedOldestAt: null,
        daysSinceDone: null,
        planning: null,
        visits: [],
        sessions: [],
        starts: [],
      }
      const est = establishedAt.get(unitId)
      if (est != null) r.starts.push(est)
      rows.set(unitId, r)
      return r
    }
    const applyContract = (r: Build, c: RecordContract | null | undefined) => {
      if (!c) return
      if (!r.contractId) r.contractId = c.id
      if (!r.rhythm.visitsPerYear) r.rhythm = rhythmFrom(c.visits_per_year, c.visit_frequency) ?? r.rhythm
      if (c.start_date) r.starts.push(Date.parse(c.start_date))
    }
    // 1. Omfattning
    for (const s of activeSites) {
      if (!unitById.has(s.customer_id)) continue
      const r = ensure(s.customer_id)
      r.source = 'site'
      if (s.service_mode === 'on_demand') r.serviceMode = 'on_demand'
      // Takt: enhet → del → avtal (avtalet fylls i av applyContract)
      r.rhythm =
        rhythmFrom(s.visits_per_year ?? s.part?.visits_per_year, s.visit_frequency ?? s.part?.visit_frequency) ?? r.rhythm
      applyContract(r, contractById.get(s.contract_id))
    }
    // 2. Scheman
    for (const sch of schedules) {
      if (sch.status === 'cancelled' || !unitById.has(sch.customer_id)) continue
      const r = ensure(sch.customer_id)
      if (r.source === 'orphan') r.source = 'schedule'
      r.scheduleIds.push(sch.id)
      if (!r.rhythm.visitsPerYear) r.rhythm = rhythmFrom(null, sch.frequency) ?? r.rhythm
      if (sch.schedule_start_date) r.starts.push(Date.parse(sch.schedule_start_date))
      applyContract(r, sch.contract_id ? contractById.get(sch.contract_id) : null)
    }
    // 3. Avtal på enheten eller som täcker hela verksamheten
    for (const u of units.length > 0 ? units : [root]) {
      const own = contractsByUnit.get(u.id) ?? []
      if (!rows.has(u.id) && own.length === 0 && !orgContract) continue
      const r = ensure(u.id)
      if (r.source === 'orphan') r.source = 'contract'
      applyContract(r, own[0] ?? orgContract)
    }
    // 4. Sessioner (fallback: en enhet med besök men utan omfattning får ändå en rad)
    for (const s of base.liveSessions) {
      if (!unitById.has(s.customer_id)) continue
      ensure(s.customer_id).sessions.push(s)
    }

    // Besök per rad: bara sessioner som finns. Utfört, bokat, passerat utan avslut.
    const yearAhead = nowMs + 365 * DAY
    const doneInWindow: RecordInspectionSession[] = []
    for (const r of rows.values()) {
      let bookedYear = 0
      for (const s of r.sessions) {
        const total = (s.total_outdoor_stations ?? 0) + (s.total_indoor_stations ?? 0)
        const inspected = (s.inspected_outdoor_stations ?? 0) + (s.inspected_indoor_stations ?? 0)
        const coverage = total > 0 ? { inspected, total } : null
        const scheduledAt = s.scheduled_at ? Date.parse(s.scheduled_at) : null
        if ((s.status === 'completed' || !!s.completed_at) && s.completed_at) {
          const at = Date.parse(s.completed_at)
          if (Number.isNaN(at)) continue
          if (!r.lastDone || at > r.lastDone.at) r.lastDone = { at, session: s, beyondWindow: at < domainStart }
          if (at < domainStart) continue
          doneInWindow.push(s)
          r.visits.push({ kind: 'done', at, session: s, scheduledAt, driftDays: scheduledAt != null ? Math.round((at - scheduledAt) / DAY) : null, coverage })
          continue
        }
        if (s.status !== 'scheduled' || scheduledAt == null || Number.isNaN(scheduledAt)) continue
        // Samma predikat som Kräver handling, så de aldrig säger olika
        if (sessionLateness(s.scheduled_at, s.status ?? '') !== 'ontime') {
          r.missed++
          if (r.missedOldestAt == null || scheduledAt < r.missedOldestAt) r.missedOldestAt = scheduledAt
          if (scheduledAt >= domainStart) {
            r.visits.push({ kind: 'missed', at: scheduledAt, session: s, scheduledAt, driftDays: Math.floor((nowMs - scheduledAt) / DAY), coverage: null })
          }
          continue
        }
        if (scheduledAt >= nowMs) {
          if (!r.nextBooked || scheduledAt < r.nextBooked.at) r.nextBooked = { at: scheduledAt, session: s, beyondWindow: scheduledAt > domainEnd }
          if (scheduledAt <= yearAhead) bookedYear++
          if (scheduledAt <= domainEnd) r.visits.push({ kind: 'booked', at: scheduledAt, session: s, scheduledAt, driftDays: null, coverage: null })
        }
      }
      r.visits.sort((a, b) => a.at - b.at)
      r.startsAt = r.starts.length ? Math.max(...r.starts) : null
      r.daysSinceDone = r.lastDone ? Math.floor((nowMs - r.lastDone.at) / DAY) : null
      if (r.rhythm.visitsPerYear && r.serviceMode === 'inspection' && (r.establishedAt != null || r.sessions.length > 0)) {
        r.planning = { booked: bookedYear, remaining: Math.max(0, r.rhythm.visitsPerYear - bookedYear) }
      }
      // Status. "to_book" kräver en uttalad rytm, aldrig en gissning.
      const vpy = r.rhythm.visitsPerYear
      if (r.missed > 0) r.status = 'missed'
      else if (r.serviceMode === 'on_demand') r.status = 'on_demand'
      else if (r.nextBooked) r.status = 'booked'
      else if (vpy) {
        const overdue = r.lastDone
          ? nowMs - r.lastDone.at > 1.25 * (365 / vpy) * DAY
          : r.startsAt != null && nowMs - r.startsAt > 30 * DAY
        r.status = overdue ? 'to_book' : 'ok'
      } else if (r.scheduleIds.length === 0) r.status = 'unscheduled'
      else r.status = 'ok'
      r.urgency = URGENCY[r.status]
    }

    const list: RondUnitRow[] = [...rows.values()]
      .map((b) => { const { sessions, starts, ...r } = b; void sessions; void starts; return r })
      .sort(
        (a, b) =>
          a.urgency - b.urgency ||
          (a.urgency === URGENCY.missed ? (a.missedOldestAt ?? 0) - (b.missedOldestAt ?? 0) : 0) ||
          (a.urgency === URGENCY.to_book ? (b.daysSinceDone ?? Infinity) - (a.daysSinceDone ?? Infinity) : 0) ||
          (a.urgency === URGENCY.booked ? (a.nextBooked?.at ?? Infinity) - (b.nextBooked?.at ?? Infinity) : 0) ||
          a.unitName.localeCompare(b.unitName, 'sv')
      )

    // Rytmer i klartext: "1 kvartalsvis, 3 halvårsvis"
    const rhythmCounts = new Map<string, number>()
    for (const r of list) if (r.rhythm.label) rhythmCounts.set(r.rhythm.label, (rhythmCounts.get(r.rhythm.label) ?? 0) + 1)
    const rhythmText = [...rhythmCounts.entries()].map(([label, n]) => `${n} ${label.toLowerCase()}`).join(', ') || null

    doneInWindow.sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''))
    const gaps: number[] = []
    for (let i = 1; i < doneInWindow.length; i++) {
      gaps.push((Date.parse(doneInWindow[i].completed_at!) - Date.parse(doneInWindow[i - 1].completed_at!)) / DAY)
    }
    const count = (s: RondUnitStatus) => list.filter((r) => r.status === s).length
    const summary: RondSummary = {
      units: list.length,
      missed: base.lateSessions.length,
      toBook: count('to_book'),
      unscheduled: count('unscheduled'),
      onDemand: count('on_demand'),
      inRhythm: count('booked') + count('ok'),
      visitsDone12m: doneInWindow.length,
      nextBooked: base.bookedSessions[0] ?? null,
      meanGap: doneInWindow.length >= 3 ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    }

    return { rows: list, summary, geometry, rhythmText }
  }, [inspections, schedules, contracts, contractSites, base, units, root, nameById])

  // -------------------------------------------------------------------------
  // Extraärenden + tempo

  const extra = useMemo(() => {
    const now = Date.now()
    const yearAgo = now - 365 * DAY
    // Arkiverad ClickUp-historik (legacy_archived_at) ingår inte i analysen:
    // artrader, intäkt, kön "sålt men inte utfört" och tempot räknas bara på
    // ärenden från och med 2026-05-01. Ärendeflödet nedan visar fortfarande allt.
    const all = base.rows.filter((r) => r.cat === 'extra' && !r.case.legacy_archived_at)
    const inWindow = all.filter((r) => new Date(r.date ?? 0).getTime() >= yearAgo)

    // Artrader: gruppera på skadedjur, största först, max 5 + Övrigt
    const byPest = new Map<string, typeof inWindow>()
    for (const r of inWindow) {
      const key = r.case.pest_type?.trim() || 'Övrigt'
      if (!byPest.has(key)) byPest.set(key, [])
      byPest.get(key)!.push(r)
    }
    const sorted = [...byPest.entries()].sort((a, b) => b[1].length - a[1].length)
    const pestRows = sorted.slice(0, 5)
    const rest = sorted.slice(5).flatMap(([, v]) => v)
    if (rest.length > 0) {
      const existing = pestRows.find(([k]) => k === 'Övrigt')
      if (existing) existing[1].push(...rest)
      else pestRows.push(['Övrigt', rest])
    }

    const isSaleCase = (c: RecordCase) => invoiceAmounts.has(Math.round(Number(c.price ?? 0)))
    const doneRevenue = inWindow
      .filter((r) => r.done && r.case.price != null && !isSaleCase(r.case))
      .reduce((s, r) => s + Number(r.case.price ?? 0), 0)
    const queue = all
      .filter((r) => !r.done)
      .sort((a, b) => a.case.created_at.localeCompare(b.case.created_at))
    const queueSum = queue.reduce((s, r) => s + Number(r.case.price ?? 0), 0)
    const topPest = pestRows[0] ?? null

    // Tempo: ledtid bokning → utfört. ClickUp-importerad historik har
    // created_at = importtidpunkten och skulle ljuga — bara rimliga spann räknas.
    const leadOf = (c: RecordCase) => {
      if (!c.completed_date) return null
      const lead = (Date.parse(c.completed_date) - Date.parse(c.created_at)) / DAY
      if (lead <= 0 || lead > 120) return null
      return lead
    }
    const tempoRows = inWindow
      .filter((r) => r.done && leadOf(r.case) != null)
      .map((r) => {
        const created = Date.parse(r.case.created_at)
        const toDone = leadOf(r.case)!
        const toBookedRaw = r.case.scheduled_start ? (Date.parse(r.case.scheduled_start) - created) / DAY : null
        const toBooked = toBookedRaw != null && toBookedRaw > 0 && toBookedRaw <= toDone ? toBookedRaw : null
        return { row: r, toBooked, toDone }
      })
      .sort((a, b) => b.row.case.created_at.localeCompare(a.row.case.created_at))

    const median = (xs: number[]) => {
      if (!xs.length) return null
      const s = [...xs].sort((a, b) => a - b)
      return s[Math.floor(s.length / 2)]
    }
    const medianBooked = median(tempoRows.map((t) => t.toBooked).filter((v): v is number => v != null))
    const medianDone = median(tempoRows.map((t) => t.toDone))
    const prevRows = all.filter((r) => {
      const t = new Date(r.date ?? 0).getTime()
      return r.done && t < yearAgo && t >= now - 730 * DAY && leadOf(r.case) != null
    })
    const prevMedian = median(prevRows.map((r) => leadOf(r.case)!))
    const slowest = tempoRows.length
      ? tempoRows.reduce((m, t) => (t.toDone > m.toDone ? t : m), tempoRows[0])
      : null

    return { all, inWindow, pestRows, doneRevenue, queue, queueSum, topPest, tempoRows, medianBooked, medianDone, prevMedian, slowest }
  }, [base.rows, invoiceAmounts])

  // -------------------------------------------------------------------------
  // Kräver handling

  const actions = useMemo(() => {
    const list: Array<{ key: string; icon: React.ReactNode; body: React.ReactNode; cta: string; onClick: (() => void) | null }> = []

    // Kontrollbesök som passerat utan avslut och enheter utan schema står i
    // kundkortets Att göra på Översikt (kundkort 3, etapp 5). Här står bara
    // en rad som leder dit, så att samma sak inte visas på två ställen.
    const forsenade = base.lateSessions.length
    const utanRond = rond ? rond.rows.filter((r) => r.status === 'unscheduled').length : 0
    if (forsenade > 0 || utanRond > 0) {
      const delar = [
        forsenade > 0 ? (forsenade === 1 ? 'Ett kontrollbesök har passerat utan avslut' : `${forsenade} kontrollbesök har passerat utan avslut`) : null,
        utanRond > 0 ? (utanRond === 1 ? 'en enhet saknar schema' : `${utanRond} enheter saknar schema`) : null,
      ].filter((d): d is string => !!d)
      const text = delar.join(' och ')
      list.push({
        key: 'att-gora',
        icon: forsenade > 0 ? <LateGlyph /> : <Glyph kind="kontroll" size={26} color={AMBER} />,
        body: (
          <>
            <span className={forsenade > 0 ? 'font-semibold text-[#e46a5f]' : 'font-semibold text-[#e0a83a]'}>{text.charAt(0).toUpperCase() + text.slice(1)}</span>. Det står i
            Att göra på Översikt.
          </>
        ),
        cta: 'Visa i Att göra →',
        onClick: visaAttGora,
      })
    }

    // Sjunkande stationstäckning: tre senaste besöken i strikt fallande täckning
    const last3 = base.completedSessions.slice(-3)
    if (last3.length === 3) {
      const cov = last3.map((s) => {
        const total = (s.total_outdoor_stations ?? 0) + (s.total_indoor_stations ?? 0)
        const insp = (s.inspected_outdoor_stations ?? 0) + (s.inspected_indoor_stations ?? 0)
        return { total, insp, ratio: total > 0 ? insp / total : 1 }
      })
      if (cov.every((c) => c.total > 0) && cov[0].ratio > cov[1].ratio && cov[1].ratio > cov[2].ratio) {
        const c = last3[2].case_id ? caseById.get(last3[2].case_id) : null
        const missed = stations?.missedNames.slice(0, 2) ?? []
        list.push({
          key: 'coverage',
          icon: <Glyph kind="station" size={26} color={AMBER} />,
          body: (
            <>
              Stationstäckningen har sjunkit två besök i rad —{' '}
              <span className="font-semibold tabular-nums text-[#e0a83a]">
                {cov.map((x) => x.insp).join(' → ')} <span className="text-[11px]">av</span> {cov[2].total}
              </span>
              .{missed.length > 0 && <> {missed.join(' och ')} missades senast.</>}
            </>
          ),
          cta: 'Se besöket →',
          onClick: c ? () => onOpenCase(c) : null,
        })
      }
    }

    const oldest = extra.queue[0]
    if (oldest) {
      const wait = daysSince(oldest.case.created_at) ?? 0
      if (wait > 14) {
        list.push({
          key: 'queue',
          icon: <Glyph kind="extra" size={26} color={AMBER} />,
          body: (
            <>
              Äldsta sålda extraärendet har väntat <b className="tabular-nums text-slate-100">{wait} dagar</b> på utförande —{' '}
              <b className="text-slate-100">
                {oldest.case.title}
                {Number(oldest.case.price ?? 0) > 0 && <>, {formatKr(Number(oldest.case.price))}</>}
              </b>
              .
            </>
          ),
          cta: 'Öppna →',
          onClick: () => onOpenCase(oldest.case),
        })
      }
    }

    // Planeringsluckor ur ronden: aldrig "försenat", det ordet är reserverat
    // för bokningar som passerat. Det som inte bokats heter "att boka".
    // Planeringsluckor ur ronden: aldrig "försenat", det ordet är reserverat
    // för bokningar som passerat. Det som inte bokats heter "att boka".
    if (rond) {
      for (const r of rond.rows.filter((r) => r.status === 'to_book').slice(0, 3)) {
        list.push({
          key: `book-${r.unitId}`,
          icon: <Glyph kind="kontroll" size={26} color={AMBER} />,
          body: (
            <>
              {rond.rows.length > 1 ? <b className="text-slate-100">{r.unitName}</b> : 'Avtalet'} har ingen kontroll bokad de kommande 12 månaderna
              {r.rhythm.visitsPerYear ? (
                <>
                  {' '}
                  — avtalet ger <b className="tabular-nums text-slate-100">{r.rhythm.visitsPerYear}</b> per år
                </>
              ) : null}
              {r.lastDone && (
                <>
                  , senast utfört <b className="tabular-nums text-slate-100">{formatDateSv(new Date(r.lastDone.at).toISOString())}</b>
                </>
              )}
              . <span className="font-semibold text-[#e0a83a]">Att boka.</span>
            </>
          ),
          cta: '',
          onClick: null,
        })
      }
    }


    return list
  }, [base, extra.queue, caseById, stations, onOpenCase, rond])

  // -------------------------------------------------------------------------
  // Ärendeflödet

  const flow = useMemo(() => {
    const q = query.trim().toLowerCase()
    return base.rows
      .filter((r) => !activeCat || r.cat === activeCat)
      .filter(
        (r) =>
          !q ||
          (r.case.case_number ?? '').toLowerCase().includes(q) ||
          r.case.title.toLowerCase().includes(q) ||
          (r.case.primary_technician_name ?? '').toLowerCase().includes(q) ||
          (r.case.pest_type ?? '').toLowerCase().includes(q) ||
          (r.unitName ?? '').toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aLate = a.lateness !== 'ontime' && !a.done
        const bLate = b.lateness !== 'ontime' && !b.done
        if (aLate !== bLate) return aLate ? -1 : 1
        return (b.date ?? '').localeCompare(a.date ?? '')
      })
  }, [base.rows, query, activeCat])

  // -------------------------------------------------------------------------


  const openVisitCase = (v: RondVisit) => {
    const c = v.session?.case_id ? caseById.get(v.session.case_id) : null
    if (c) onOpenCase(c)
  }

  const pearlBand = useMemo(() => {
    if (!latestDoneSession) return null
    const total = (latestDoneSession.total_outdoor_stations ?? 0) + (latestDoneSession.total_indoor_stations ?? 0)
    const inspected = (latestDoneSession.inspected_outdoor_stations ?? 0) + (latestDoneSession.inspected_indoor_stations ?? 0)
    if (total === 0) return null
    return { total, inspected, missed: Math.max(0, total - inspected) }
  }, [latestDoneSession])

  const totalCases = base.counts.kontroll + base.counts.extra + base.counts.etabl

  // Ärendeflödet i grupper: öppna, kontroller mot avtalet, avslutade per månad
  const grupper = useMemo(
    () => grupperaArenden(flow.map((r) => ({ ...r, late: !r.done && r.lateness !== 'ontime' }))),
    [flow]
  )

  /** En rad i ärendeflödet (samma rad som före grupperingen) */
  const renderFlowRow = (r: (typeof flow)[number]) => {
    const st = r.session
    const stTotal = st ? (st.total_outdoor_stations ?? 0) + (st.total_indoor_stations ?? 0) : 0
    const stInsp = st ? (st.inspected_outdoor_stations ?? 0) + (st.inspected_indoor_stations ?? 0) : 0
    return (
      <button
        key={r.case.id}
        onClick={() => onOpenCase(r.case)}
        className="group grid w-full grid-cols-[74px_30px_1fr_108px_86px_74px_92px_22px] items-center gap-3 border-t border-slate-800/70 px-4 py-2.5 text-left transition-colors first:border-t-0 hover:bg-[#121f33] max-md:grid-cols-[74px_1fr]"
        style={{ opacity: activeCat && r.cat !== activeCat ? 0.18 : 1 }}
      >
        <span className="text-xs tabular-nums text-slate-500">{formatDateSv(r.date)}</span>
        <span className="max-md:hidden">
          <Glyph kind={r.cat} size={26} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold text-slate-200">
            {r.case.title}
            {r.case.case_number && r.case.case_number !== r.case.title && (
              <span className="ml-1.5 text-[11px] font-normal text-slate-500">{r.case.case_number}</span>
            )}
          </span>
          <span className="block truncate text-[11.5px] text-slate-500">
            {r.case.pest_type}
            {r.unitName && `${r.case.pest_type ? ' · ' : ''}${r.unitName}`}
            {r.case.legacy_archived_at && `${r.case.pest_type || r.unitName ? ' · ' : ''}Arkiv (ClickUp)`}
          </span>
        </span>
        <span className="truncate text-xs text-slate-400 max-md:hidden">{r.case.primary_technician_name ?? ''}</span>
        <span className="text-[11.5px] tabular-nums text-slate-500 max-md:hidden">
          {stTotal > 0 ? (
            <>
              {stInsp} <span className="text-[10px]">av</span> {stTotal} st
            </>
          ) : (
            <span className="text-slate-700">—</span>
          )}
        </span>
        <span className="text-right text-xs tabular-nums text-slate-200 max-md:hidden">
          {r.case.price != null && Number(r.case.price) > 0 ? formatKr(Number(r.case.price)) : <span className="text-slate-600">—</span>}
        </span>
        <span className="max-md:hidden">
          {r.done ? (
            <span className="rounded-full bg-[#34c26b]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#34c26b]">Utfört</span>
          ) : r.lateness !== 'ontime' ? (
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${LATENESS_STYLE[r.lateness].text} bg-amber-500/10`}>
              {LATENESS_STYLE[r.lateness].label} · {daysSince(r.session?.scheduled_at ?? r.case.scheduled_start)} d
            </span>
          ) : (
            <span className="rounded-full bg-[#56a8e8]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#56a8e8]">{r.case.status}</span>
          )}
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-700 transition-colors group-hover:text-[#20c58f] max-md:hidden" />
      </button>
    )
  }

  return (
    <div className="space-y-8">
      {/* ================= Ärendetyper & utrustning ================= */}
      <section>
        <SectionHead title="Ärendetyper & utrustning" aux="senaste 12 mån · hovra för att filtrera flödet, klicka för att låsa" />
        <div className="flex items-stretch max-md:flex-wrap max-md:gap-y-3">
          {(Object.keys(CAT) as Cat[]).map((cat, i) => (
            <button
              key={cat}
              onMouseEnter={() => setHoverCat(cat)}
              onMouseLeave={() => setHoverCat(null)}
              onClick={() => setLockedCat(lockedCat === cat ? null : cat)}
              className={`flex flex-1 items-center gap-3.5 py-1 pr-5 text-left ${i > 0 ? 'border-l border-slate-800 pl-5' : ''}`}
            >
              <Glyph kind={cat} />
              <div>
                <span
                  className={`text-[30px] font-light leading-none tabular-nums tracking-tight ${base.counts[cat] === 0 ? 'text-slate-600' : 'text-slate-100'}`}
                >
                  {base.counts[cat]}
                </span>
                <span className="mt-1 block h-0.5 w-4 rounded-full" style={{ background: CAT[cat].color, opacity: base.counts[cat] === 0 ? 0.25 : 1 }} />
              </div>
              <div>
                <div className={`text-[12.5px] ${lockedCat === cat ? 'font-semibold text-slate-100' : 'text-slate-400'}`}>{CAT[cat].label}</div>
                <div className="text-[11px] text-slate-500">
                  {base.latest[cat]
                    ? `${cat === 'etabl' ? 'utförd' : 'senast'} ${formatDateSv(base.latest[cat] ?? null)}`
                    : base.nextBooked[cat]
                      ? ''
                      : '—'}
                  {base.nextBooked[cat] && (
                    <>
                      {base.latest[cat] ? ' · ' : ''}nästa {formatDateSv(base.nextBooked[cat] ?? null)}
                    </>
                  )}
                </div>
              </div>
            </button>
          ))}
          {stations && stations.outdoor + stations.indoor > 0 && (
            <div className="flex flex-1 items-center gap-3.5 border-l border-slate-800 py-1 pl-5 pr-5">
              <Glyph kind="station" />
              <div>
                <span className="text-[30px] font-light leading-none tabular-nums tracking-tight text-slate-100">
                  {stations.outdoor + stations.indoor}
                </span>
                <span className="mt-1 block h-0.5 w-4 rounded-full" style={{ background: GREEN }} />
              </div>
              <div>
                <div className="text-[12.5px] text-slate-400">Betesstationer</div>
                <div className="text-[11px] tabular-nums text-slate-500">
                  {stations.outdoor} ute · {stations.indoor} inne
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ================= Kräver handling ================= */}
      {actions.length > 0 && (
        <section>
          <SectionHead title="Kräver handling" aux="försvinner när det är åtgärdat" />
          <div className="flex flex-col">
            {actions.map((a, i) => (
              <button
                key={a.key}
                type="button"
                onClick={a.onClick ?? undefined}
                className={`group -mx-2.5 flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-left text-[13px] text-slate-400 transition-colors hover:bg-amber-500/[.06] ${
                  i > 0 ? 'border-t border-dashed border-slate-800' : ''
                } ${a.onClick ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <span className="shrink-0">{a.icon}</span>
                <span className="min-w-0">{a.body}</span>
                {a.onClick && (
                  <span className="ml-auto shrink-0 whitespace-nowrap text-[11px] text-[#20c58f] opacity-0 transition-opacity group-hover:opacity-100">
                    {a.cta}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ================= Ronden ================= */}
      {rond && (
        <section>
          <SectionHead
            title="Ronden — bokat och utfört"
            aux={
              rond.rows.length === 1
                ? rond.rows[0].rhythm.visitsPerYear
                  ? `avtalet ger ${rond.rows[0].rhythm.visitsPerYear} kontrollbesök per år${rond.rows[0].rhythm.label ? ` · ${rond.rows[0].rhythm.label.toLowerCase()}` : ''}`
                  : (rond.rows[0].rhythm.label ?? undefined)
                : `${rond.rows.length} enheter${rond.rhythmText ? ` · ${rond.rhythmText}` : ''}`
            }
            info="En rad per enhet på en gemensam tidsaxel, 12 månader bakåt och 6 framåt. Fylld punkt är ett utfört besök (delvis fylld = delvis stationstäckning), streckad ring ett bokat, röd punkt en bokning som passerat utan avslut. Bokningar bortom fönstret står som datum i högermarginalen. Bara besök som finns i systemet ritas, aldrig en beräknad rytm. Klicka på en rad för enhetens band, på en punkt för ärendet."
          />
          <p className="max-w-[74ch] text-sm text-slate-400">
            {rond.rows.length > 1 && (
              <>
                <b className="tabular-nums text-slate-100">{rond.rows.length} enheter</b>, <b className="tabular-nums text-slate-100">{contracts.length} avtal</b>
                {rond.rhythmText && <> ({rond.rhythmText})</>}.{' '}
              </>
            )}
            {rond.geometry.contractStart != null && (
              <>
                Avtalsstart <b className="tabular-nums text-slate-100">{formatDateSv(new Date(rond.geometry.contractStart).toISOString())}</b>
                {rond.geometry.firstEstablishment != null && (
                  <>
                    , stationer utsatta från{' '}
                    <b className="tabular-nums text-slate-100">{formatDateSv(new Date(rond.geometry.firstEstablishment).toISOString())}</b>
                  </>
                )}
                .{' '}
              </>
            )}
            <b className="tabular-nums text-slate-100">{rond.summary.visitsDone12m}</b> kontrollbesök utförda de senaste 12 månaderna.{' '}
            {rond.summary.missed > 0 ? (
              <span className="font-semibold text-[#e46a5f]">
                {rond.summary.missed === 1 ? 'Ett bokat besök har passerat utan avslut' : `${rond.summary.missed} bokade besök har passerat utan avslut`}.
              </span>
            ) : (
              <>Inga passerade utan avslut.</>
            )}
            {rond.summary.nextBooked && (
              <>
                {' '}
                Nästa är bokat <b className="tabular-nums text-slate-100">{formatDateSv(rond.summary.nextBooked.scheduled_at)}</b>
                {rond.summary.nextBooked.technician_name && (
                  <>
                    {' '}
                    med <b className="text-slate-100">{rond.summary.nextBooked.technician_name}</b>
                  </>
                )}
                .
              </>
            )}
            {rond.rows.length === 1 && rond.rows[0].planning && (
              <>
                {' '}
                Kommande 12 månader: <b className="tabular-nums text-slate-100">{rond.rows[0].planning.booked}</b>{' '}
                {rond.rows[0].planning.booked === 1 ? 'bokad' : 'bokade'}
                {rond.rows[0].planning.remaining > 0 && (
                  <>
                    , <b className="tabular-nums text-slate-100">{rond.rows[0].planning.remaining}</b> återstår att boka
                  </>
                )}
                .
              </>
            )}
            {rond.summary.meanGap != null && (
              <>
                {' '}
                Snittintervall <b className="tabular-nums text-slate-100">{rond.summary.meanGap} dagar</b>.
              </>
            )}
          </p>

          <div className="mt-3.5 overflow-hidden rounded-2xl border border-slate-700" style={PANEL_STYLE}>
            <RondSwarm model={rond} stationsByUnit={stations?.byUnit ?? null} onOpen={openVisitCase} />

            {/* Pärlband — senaste besökets stationstäckning */}
            {pearlBand && (
              <div className="flex flex-wrap items-center gap-4 border-t border-slate-800 px-4 py-3">
                {pearlBand.total <= 28 && (
                  <svg width={pearlBand.total * 14 + 8} height="26" aria-label={`${pearlBand.inspected} av ${pearlBand.total} stationer inspekterade`}>
                    <line x1="4" y1="13" x2={pearlBand.total * 14} y2="13" stroke="#223247" strokeWidth="1" />
                    {Array.from({ length: pearlBand.total }).map((_, i) => {
                      const cx = 8 + i * 14
                      const ok = i < pearlBand.inspected
                      return (
                        <g key={i}>
                          <circle cx={cx} cy="13" r="3" stroke={ok ? GREEN : AMBER} strokeWidth="1.3" fill="none" />
                          {ok && <circle cx={cx} cy="13" r="1.1" fill={GREEN} />}
                        </g>
                      )
                    })}
                  </svg>
                )}
                <span className="max-w-[56ch] text-[12.5px] text-slate-400">
                  Senaste besöket ({formatDateSv(latestDoneSession?.completed_at ?? null)}) täckte{' '}
                  <b className="tabular-nums text-slate-100">
                    {pearlBand.inspected} <span className="text-[11px] text-slate-500">av</span> {pearlBand.total}
                  </b>{' '}
                  stationer
                  {pearlBand.missed > 0 && stations && stations.missedNames.length > 0 && (
                    <>
                      {' '}
                      — <span className="font-semibold text-[#e0a83a]">{stations.missedNames.slice(0, 3).join(', ')}</span>
                      {stations.missedNames.length > 3 && ` och ${stations.missedNames.length - 3} till`} missades
                    </>
                  )}
                  . Täckningen per besök syns som ringen kring varje plomb i tidslinjen ovanför.
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= Extraärenden ================= */}
      {extra.all.length > 0 && (
        <section>
          <SectionHead
            title="Extraärenden — merförsäljning"
            aux="arbete utanför avtalet"
            info="Varje rad är ett skadedjur, varje prick ett ärende på sitt datum — fylld prick är utförd, ihålig är såld men inte utförd. Färgen är ärendets kategori (lila bekämpning, blå inspektion). Raderna delar tidsaxel med ronden ovanför, så säsongsmönstret kan läsas rakt mot kontrollbesöken."
          />
          <p className="max-w-[74ch] text-sm text-slate-400">
            <b className="tabular-nums text-slate-100">{extra.inWindow.length} extraärenden</b> de senaste 12 månaderna
            {extra.doneRevenue > 0 && (
              <>
                , <b className="tabular-nums text-slate-100">{formatKr(extra.doneRevenue)}</b> utfört
              </>
            )}
            {extra.topPest && extra.topPest[1].length > 1 && (
              <>
                {' '}
                — tyngdpunkten är <b className="text-slate-100">{extra.topPest[0].toLowerCase()}</b> ({extra.topPest[1].length} st)
              </>
            )}
            .
            {extra.queue.length > 0 && (
              <>
                {' '}
                <b className="tabular-nums text-slate-100">{extra.queue.length} {extra.queue.length === 1 ? 'ärende' : 'ärenden'}</b> är{' '}
                <span className="font-semibold text-[#e0a83a]">{extra.queue.length === 1 ? 'sålt men ännu inte utfört' : 'sålda men ännu inte utförda'}</span>
                {extra.queueSum > 0 && (
                  <>
                    {' '}
                    (<b className="tabular-nums text-slate-100">{formatKr(extra.queueSum)}</b>)
                  </>
                )}{' '}
                — kön nedanför är sorterad äldst först.
              </>
            )}
          </p>

          <div className="mt-3.5 overflow-hidden rounded-2xl border border-slate-700" style={PANEL_STYLE}>
            {rond && extra.pestRows.length > 0 && (
              <div className="pt-1">
                {extra.pestRows.map(([pest, rows]) => {
                  const sum = rows.filter((r) => r.done).reduce((s, r) => s + Number(r.case.price ?? 0), 0)
                  const dots = rows
                    .map((r) => ({ r, t: new Date(r.date ?? 0).getTime() }))
                    .filter((d) => d.t >= rond.geometry.domainStart)
                    .sort((a, b) => a.t - b.t)
                  let lastX = -99
                  let lane = 0
                  return (
                    <div key={pest} className="grid grid-cols-[120px_1fr_84px] items-center gap-3 px-4 py-[3px] max-md:grid-cols-[90px_1fr_70px]">
                      <span className="truncate text-xs text-slate-400">{pest}</span>
                      <svg viewBox="0 0 860 22" preserveAspectRatio="none" className="block h-[22px] w-full overflow-visible">
                        <line x1="0" y1="11" x2="860" y2="11" stroke="#1a2940" strokeWidth="1" />
                        {dots.map(({ r, t }, i) => {
                          const cx = ((rond.geometry.x(t) - 20) / 960) * 860
                          if (cx - lastX < 14) lane = (lane + 1) % 3
                          else lane = 0
                          lastX = cx
                          const cy = lane === 0 ? 11 : lane === 1 ? 5 : 17
                          const color = extraDotColor(r.case)
                          return (
                            <g key={i} className="cursor-pointer" onClick={() => onOpenCase(r.case)}>
                              {r.done ? (
                                <circle cx={cx} cy={cy} r="3" fill={color}>
                                  <title>{`${formatDateSv(r.date)} · ${r.case.title}${Number(r.case.price ?? 0) > 0 ? ` · ${formatKr(Number(r.case.price))}` : ''}`}</title>
                                </circle>
                              ) : (
                                <circle cx={cx} cy={cy} r="3" fill="none" stroke={color} strokeWidth="1.4">
                                  <title>{`${formatDateSv(r.date)} · ${r.case.title} — såld, ej utförd`}</title>
                                </circle>
                              )}
                            </g>
                          )
                        })}
                      </svg>
                      <span className="text-right text-[11.5px] tabular-nums text-slate-500">{sum > 0 ? formatKr(sum) : ''}</span>
                    </div>
                  )
                })}
                <div className="grid grid-cols-[120px_1fr_84px] gap-3 px-4 pb-2.5 pt-0.5 max-md:grid-cols-[90px_1fr_70px]">
                  <span />
                  <div className="relative h-[14px]">
                    {rond.geometry.months
                      .filter((m) => !m.future)
                      .map((m, i) => (
                        <span
                          key={i}
                          className="absolute top-0 -translate-x-1/2 text-[8.5px] tracking-[.08em] text-slate-600"
                          style={{ left: `${(((m.x - 20) / 960) * 100).toFixed(1)}%` }}
                        >
                          {m.label}
                        </span>
                      ))}
                  </div>
                  <span />
                </div>
              </div>
            )}

            {extra.queue.length > 0 && (
              <div className={rond && extra.pestRows.length > 0 ? 'border-t border-slate-800' : ''}>
                <div className="px-4 pb-0.5 pt-2.5 text-[10.5px] font-bold uppercase tracking-[.12em] text-slate-500">
                  Sålt men inte utfört — äldst först
                </div>
                {extra.queue.map((r) => (
                  <button
                    key={r.case.id}
                    onClick={() => onOpenCase(r.case)}
                    className="group grid w-full grid-cols-[92px_1fr_92px_90px_60px] items-center gap-3 px-4 py-2 text-left text-[12.5px] transition-colors hover:bg-[#b48be8]/[.05] max-md:grid-cols-[92px_1fr]"
                  >
                    <span className="text-xs tabular-nums text-slate-500">skapad {formatDateSv(r.case.created_at)}</span>
                    <span className="min-w-0 truncate text-slate-200">
                      {r.case.title}
                      {r.case.case_number && <span className="ml-1.5 text-[11px] text-slate-500">{r.case.case_number}</span>}
                    </span>
                    <span className="text-xs tabular-nums text-[#e0a83a] max-md:hidden">väntar {daysSince(r.case.created_at)} d</span>
                    <span className="text-right text-xs tabular-nums text-slate-400 max-md:hidden">
                      {Number(r.case.price ?? 0) > 0 ? formatKr(Number(r.case.price)) : ''}
                    </span>
                    <span className="text-right text-[11px] text-[#20c58f] opacity-0 transition-opacity group-hover:opacity-100 max-md:hidden">
                      Öppna →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= Tempo ================= */}
      {extra.tempoRows.length >= 3 && (
        <section>
          <SectionHead
            title="Tempo — från bokning till utfört"
            aux="extraärenden senaste 12 mån · kontrollbesök styrs av schemat och ingår inte"
            info="Alla ärenden är lagda på samma dagskala med bokningsdagen som nollpunkt, så de går att jämföra direkt. Den streckade delen är väntan på inbokat besök, den färgade är tiden fram till utförandet. Uteliggare markeras i bärnsten. Importerad historik utan riktigt bokningsdatum ingår inte."
          />
          <p className="max-w-[74ch] text-sm text-slate-400">
            Vi utför extraärenden i median{' '}
            <b className="tabular-nums text-slate-100">{Math.round(extra.medianDone ?? 0)} dagar</b> efter att bokningen skapats
            {extra.medianBooked != null && (
              <>
                {' '}
                — <b className="tabular-nums text-slate-100">{Math.round(extra.medianBooked)} dagar</b> till inbokat besök och resten till utförande
              </>
            )}
            .
            {extra.prevMedian != null && extra.medianDone != null && (
              <>
                {' '}
                Föregående period var medianen <b className="tabular-nums text-slate-100">{Math.round(extra.prevMedian)} dagar</b>, så tempot har{' '}
                <b className="text-slate-100">{extra.medianDone <= extra.prevMedian ? 'förbättrats' : 'försämrats'}</b>.
              </>
            )}
            {extra.slowest && (
              <>
                {' '}
                Långsammast i år:{' '}
                <b className="text-slate-100">
                  {extra.slowest.row.case.title}, {Math.round(extra.slowest.toDone)} dagar
                </b>
                .
              </>
            )}
          </p>

          {(() => {
            const maxD = Math.max(14, Math.ceil(Math.max(...extra.tempoRows.map((t) => t.toDone)) * 1.12))
            const xd = (d: number) => (d / maxD) * 860
            const medB = extra.medianBooked
            const medD = extra.medianDone
            const visible = showAllTempo ? extra.tempoRows : extra.tempoRows.slice(0, 6)
            const step = Math.max(1, Math.round(maxD / 6))
            return (
              <div className="mt-3.5 overflow-hidden rounded-2xl border border-slate-700" style={PANEL_STYLE}>
                <div className="flex gap-5 px-4 pb-0.5 pt-2 text-[10.5px] text-slate-500">
                  <span>
                    <i className="mr-1.5 inline-block w-[18px] border-t-2 border-dashed border-slate-500 align-middle" />
                    skapad → inbokat besök
                  </span>
                  <span>
                    <i className="mr-1.5 inline-block w-[18px] border-t-2 align-middle" style={{ borderColor: CAT.extra.color }} />
                    inbokat → utfört
                  </span>
                  {medB != null && medD != null && (
                    <span className="ml-auto tabular-nums">
                      lodräta linjer = median {Math.round(medB)} d respektive {Math.round(medD)} d
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-[158px_1fr] px-4 pt-1 max-md:grid-cols-[110px_1fr]">
                  <span />
                  <div className="relative h-[15px]">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <span
                        key={i}
                        className="absolute top-0 -translate-x-1/2 text-[9px] tabular-nums text-slate-600"
                        style={{ left: `${((i * step) / maxD) * 100}%` }}
                      >
                        {i * step} d
                      </span>
                    ))}
                  </div>
                </div>
                <div className="pb-1.5">
                  {visible.map(({ row, toBooked, toDone }) => {
                    const outlier = medD != null && toDone > 2 * medD
                    const color = outlier ? AMBER : extraDotColor(row.case)
                    const knee = toBooked ?? 0
                    return (
                      <button
                        key={row.case.id}
                        onClick={() => onOpenCase(row.case)}
                        className="grid w-full grid-cols-[158px_1fr] items-center gap-0 px-4 py-0.5 text-left transition-opacity hover:opacity-100 max-md:grid-cols-[110px_1fr]"
                      >
                        <span className="truncate pr-3 text-[11.5px] text-slate-500">
                          {formatDateSv(row.case.created_at)} · <span className="text-slate-400">{row.case.pest_type ?? row.case.title}</span>
                        </span>
                        <svg viewBox="0 0 860 18" preserveAspectRatio="none" className="block h-[18px] w-full overflow-visible">
                          {medB != null && <line x1={xd(medB)} y1="2" x2={xd(medB)} y2="16" stroke="#3a4c63" strokeWidth="1" strokeDasharray="3 3" />}
                          {medD != null && <line x1={xd(medD)} y1="2" x2={xd(medD)} y2="16" stroke={CAT.extra.color} strokeOpacity=".5" strokeWidth="1" />}
                          <circle cx="1.5" cy="9" r="2.5" stroke="#64748b" strokeWidth="1.2" fill="none" />
                          {knee > 0 && (
                            <>
                              <line x1="4" y1="9" x2={xd(knee)} y2="9" stroke="#64748b" strokeWidth="1.4" strokeDasharray="3 3" />
                              <line x1={xd(knee)} y1="4" x2={xd(knee)} y2="14" stroke="#64748b" strokeWidth="1.4" />
                            </>
                          )}
                          <line x1={xd(knee)} y1="9" x2={xd(toDone)} y2="9" stroke={color} strokeWidth="1.8" />
                          <circle cx={xd(toDone)} cy="9" r="3.2" fill={color} />
                          <text x={Math.min(xd(toDone) + 9, 800)} y="12.5" fontSize="9.5" fill={outlier ? AMBER : '#5d6f88'}>
                            {Math.round(toDone)} d{outlier ? ' — uteliggare' : ''}
                          </text>
                        </svg>
                      </button>
                    )
                  })}
                </div>
                {extra.tempoRows.length > 6 && (
                  <button
                    onClick={() => setShowAllTempo((v) => !v)}
                    className="mx-4 mb-3 mt-1 block text-xs text-[#20c58f] hover:underline"
                  >
                    {showAllTempo ? 'Visa färre' : `Visa alla ${extra.tempoRows.length} ärenden`}
                  </button>
                )}
              </div>
            )
          })()}
        </section>
      )}

      {/* ================= Ärendeflöde ================= */}
      {/* Grupperat (kundkort 3, etapp 10): öppna, kontroller mot avtalet och
          avslutade ärenden per månad. Raderna är desamma som förut. */}
      <section>
        <SectionHead title="Ärendeflöde" aux="klicka för att öppna i ärendemodalen" />

        {base.rows.length > 8 && (
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Sök ärendenummer, tekniker, skadedjur…"
              className="w-full rounded-lg border border-slate-700 bg-slate-800/50 py-2 pl-9 pr-3 text-sm text-slate-200 placeholder:text-slate-500 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
            />
          </div>
        )}

        {flow.length === 0 ? (
          <div className="overflow-hidden rounded-2xl border border-slate-700" style={PANEL_STYLE}>
            <p className="px-4 py-6 text-sm text-slate-500">
              {query || activeCat ? 'Inga ärenden matchar filtret.' : 'Inga ärenden registrerade för kunden.'}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {grupper.antal.oppna > 0 && (
              <div>
                <FlowGroupHead
                  title="Öppna"
                  text={[
                    grupper.forsenade.length > 0 ? `${grupper.forsenade.length} försenade` : null,
                    grupper.bokade.length > 0 ? `${grupper.bokade.length} bokade` : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                />
                <FlowPanel>{[...grupper.forsenade, ...grupper.bokade].map(renderFlowRow)}</FlowPanel>
              </div>
            )}
            {grupper.antal.kontroller > 0 && (
              <div>
                <FlowGroupHead title="Kontroller mot avtalet" text={`${grupper.antal.kontroller} utförda kontrollbesök`} />
                <FlowMonths months={grupper.kontroller} openAll={!!query.trim()} renderRow={renderFlowRow} />
              </div>
            )}
            {grupper.antal.avslutade > 0 && (
              <div>
                <FlowGroupHead title="Avslutade ärenden" text={`${grupper.antal.avslutade} extraärenden och etableringar`} />
                <FlowMonths months={grupper.avslutade} openAll={!!query.trim()} renderRow={renderFlowRow} />
              </div>
            )}
          </div>
        )}
      </section>

      {totalCases === 0 && extra.all.length === 0 && !rond && (
        <p className="py-8 text-center text-sm text-slate-500">Inga ärenden registrerade för kunden.</p>
      )}
    </div>
  )
}
