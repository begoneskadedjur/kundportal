// src/components/admin/index/AkiSideCard.tsx
// Det lilla AKI-kortet överst i faktureringslistans sidopanel (Avtalskunder):
// senaste förändringen på tolv månader för arbetare N, månad och om talet är
// preliminärt, en liten linje över de senaste 24 månaderna med nollinje och
// länken till sidan Följ index. Indexvärdena läses via ContractIndexService
// (cache fem minuter).

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ContractIndexService } from '../../../services/contractIndexService'
import { INDEX_SERIES_TINY, latestTwelveMonthChange, monthText } from '../../../shared/contractIndexation'
import type { IndexValueRow } from '../../../shared/indexSeries'
import { Icon } from '../../icons/Icon'
import { SideCard } from '../invoicing/queue/QueueParts'
import { periodsBack, signedPercent, useRolePrefix, twelveMonthPoints, type TwelveMonthPoint } from './indexChartData'

const SERIES = 'AKI_ARB_N' as const
const MONTHS = 24

function Sparkline({ points }: { points: TwelveMonthPoint[] }) {
  const W = 268
  const H = 58
  const top = 6
  const bottom = 42
  const left = 4
  const right = W - 4
  const vals = points.map((p) => p.percent).filter((v): v is number => v != null)
  if (vals.length < 2) return null
  const max = Math.max(0, ...vals)
  const min = Math.min(0, ...vals)
  const span = max - min || 1
  const x = (i: number) => left + ((right - left) * i) / (points.length - 1)
  const y = (v: number) => top + ((max - v) / span) * (bottom - top)
  // Två banor: heldragen för definitiva tal, streckad för preliminära (bryggar över gränsen)
  let solid = ''
  let dashed = ''
  points.forEach((p, i) => {
    if (p.percent == null) return
    const pt = `${x(i).toFixed(1)} ${y(p.percent).toFixed(1)}`
    const prev = points[i - 1]
    const prevOk = prev && prev.percent != null
    if (!p.preliminary) {
      solid += `${solid && prevOk && !prev.preliminary ? ' L' : ' M'}${pt}`
    } else {
      if (prevOk && prev.percent != null) {
        const pp = `${x(i - 1).toFixed(1)} ${y(prev.percent).toFixed(1)}`
        dashed += prev.preliminary ? ` L${pt}` : ` M${pp} L${pt}`
      } else {
        dashed += ` M${pt}`
      }
    }
  })
  const lastIdx = points.map((p) => p.percent != null).lastIndexOf(true)
  const last = points[lastIdx]
  const first = points.find((p) => p.percent != null)
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto mt-2.5 block"
      role="img"
      aria-label={`Förändringen på tolv månader, ${first ? monthText(first.period) : ''} till ${last ? monthText(last.period) : ''}. Senast ${
        last?.percent != null ? signedPercent(last.percent) : ''
      }.`}
    >
      <line x1={left} y1={y(0)} x2={right} y2={y(0)} className="stroke-slate-600" strokeWidth={1} />
      {solid && <path d={solid.trim()} fill="none" stroke="#20c58f" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
      {dashed && (
        <path d={dashed.trim()} fill="none" stroke="#20c58f" strokeWidth={2} strokeDasharray="4 3" strokeLinejoin="round" strokeLinecap="round" />
      )}
      {last?.percent != null && <circle cx={x(lastIdx)} cy={y(last.percent)} r={3.5} fill="#20c58f" className="stroke-slate-900" strokeWidth={1.5} />}
      {first && (
        <text x={left} y={H - 2} fontSize={10} className="fill-slate-500">
          {first.period.slice(0, 7)}
        </text>
      )}
      {last && (
        <text x={right} y={H - 2} fontSize={10} textAnchor="end" className="fill-slate-500">
          {last.period.slice(0, 7)}
        </text>
      )}
    </svg>
  )
}

export default function AkiSideCard() {
  const prefix = useRolePrefix()
  const [rows, setRows] = useState<IndexValueRow[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    ContractIndexService.getIndexValues({ series: [SERIES] })
      .then((r) => alive && setRows(r))
      .catch((err) => {
        console.warn('[Fakturering] Indexvärdena kunde inte läsas:', err)
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const latest = useMemo(() => (rows ? latestTwelveMonthChange(rows, SERIES) : null), [rows])
  const points = useMemo(() => (rows && latest ? twelveMonthPoints(rows, SERIES, periodsBack(latest.period, MONTHS)) : []), [rows, latest])

  const link = (
    <Link
      to={`${prefix}/folj-index`}
      className="inline-flex items-center gap-0.5 text-xs text-[#20c58f] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
    >
      Följ index
      <Icon name="allman.chevron" size={16} className="w-3.5 h-3.5" />
    </Link>
  )

  return (
    <SideCard title="AKI" action={link}>
      {rows === null && !failed ? (
        <p className="text-xs text-slate-500">Läser indexvärden...</p>
      ) : !latest ? (
        <p className="text-xs text-slate-500">{failed ? 'Indexvärdena kunde inte läsas.' : 'Inga indexvärden hämtade än.'}</p>
      ) : (
        <>
          <div className="flex items-baseline gap-2 -mt-1">
            <span className="text-2xl font-bold text-white tabular-nums">{latest.percent != null ? signedPercent(latest.percent) : '-'}</span>
            <span className="text-xs text-slate-400">på 12 mån</span>
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            {INDEX_SERIES_TINY[SERIES]}, {monthText(latest.period)}, {latest.preliminary ? 'preliminärt' : 'definitivt'}
          </div>
          <Sparkline points={points} />
          <div className="text-[11px] text-slate-500 mt-1">Linjen vid 0 %. Streckat är preliminära tal.</div>
        </>
      )}
    </SideCard>
  )
}
