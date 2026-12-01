// src/components/admin/index/IndexChangeChart.tsx
// Diagrammet "Förändring på tolv månader, senaste 36 månaderna" på sidan
// Följ index. En linje per serie, heldragen för definitiva tal och streckad
// för preliminära, nollinje, årsskiften på månadsaxeln och tooltip med månad,
// värde och om talet är preliminärt. Recharts. Linjefärgerna väljs efter
// temat; rutnät och axlar skrivs över i ljust läge i globals.css.

import { useMemo } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useTheme } from '../../../contexts/ThemeContext'
import { formatIndexPercent, monthName, monthText } from '../../../shared/contractIndexation'
import type { IndexSeriesKey, IndexValueRow } from '../../../shared/indexSeries'
import { SERIES_COLORS, latestPeriod, periodsBack, signedPercent, twelveMonthPoints, type TwelveMonthPoint } from './indexChartData'

const MONTHS = 36

const SERIES_NAME: Record<IndexSeriesKey, string> = { AKI_ARB_N: 'Arbetare', AKI_TJM_N: 'Tjänstemän' }

interface Datum {
  period: string
  AKI_ARB_N_def: number | null
  AKI_ARB_N_prel: number | null
  AKI_TJM_N_def: number | null
  AKI_TJM_N_prel: number | null
  points: Record<IndexSeriesKey, TwelveMonthPoint>
}

const KEYS: IndexSeriesKey[] = ['AKI_ARB_N', 'AKI_TJM_N']

function useIndexChartData(rows: ReadonlyArray<IndexValueRow>) {
  return useMemo(() => {
    const ends = KEYS.map((k) => latestPeriod(rows, k)).filter((p): p is string => !!p)
    if (ends.length === 0) return null
    const end = ends.sort()[ends.length - 1]
    const periods = periodsBack(end, MONTHS)
    const bySeries = Object.fromEntries(KEYS.map((k) => [k, twelveMonthPoints(rows, k, periods)])) as Record<IndexSeriesKey, TwelveMonthPoint[]>
    const data: Datum[] = periods.map((period, i) => {
      const d = { period, points: {} } as Datum
      for (const k of KEYS) {
        const p = bySeries[k][i]
        const next = bySeries[k][i + 1]
        d.points[k] = p
        d[`${k}_def`] = p.percent != null && !p.preliminary ? p.percent : null
        // Streckat: preliminära punkter, plus sista definitiva punkten så att linjen hänger ihop
        d[`${k}_prel`] = p.percent != null && (p.preliminary || (next?.preliminary && next.percent != null)) ? p.percent : null
      }
      return d
    })
    const hasAny = data.some((d) => KEYS.some((k) => d.points[k].percent != null))
    if (!hasAny) return null
    const firstPrel = data.find((d) => KEYS.some((k) => d.points[k].preliminary))?.period ?? null
    return { data, periods, firstPrel, end }
  }, [rows])
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: Datum }> }) {
  if (!active || !payload || payload.length === 0) return null
  const d = payload[0].payload
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs shadow-xl">
      <div className="font-semibold text-white mb-1">{monthText(d.period)}</div>
      {KEYS.map((k) => {
        const p = d.points[k]
        return (
          <div key={k} className="flex items-baseline justify-between gap-4 text-slate-300">
            <span>{SERIES_NAME[k]}</span>
            <span className="tabular-nums text-white">
              {p.percent != null ? signedPercent(p.percent) : 'saknas'}
              {p.percent != null && <span className="text-slate-400 ml-1">{p.preliminary ? 'preliminärt' : 'definitivt'}</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export default function IndexChangeChart({ rows }: { rows: ReadonlyArray<IndexValueRow> }) {
  const { resolvedTheme } = useTheme()
  const theme = resolvedTheme === 'light' ? 'light' : 'dark'
  const colors = SERIES_COLORS[theme]
  const chart = useIndexChartData(rows)

  if (!chart) {
    return <p className="py-10 text-center text-sm text-slate-500">Inga indexvärden hämtade än. Hämta från SCB för att se förändringen.</p>
  }

  const ticks = chart.periods.filter((p) => ['01', '04', '07', '10'].includes(p.slice(5, 7)))
  const januaries = chart.periods.filter((p) => p.slice(5, 7) === '01')
  const gridColor = theme === 'light' ? '#e2e8f0' : '#1e293b'
  const zeroColor = theme === 'light' ? '#94a3b8' : '#64748b'
  const tickColor = theme === 'light' ? '#475569' : '#94a3b8'
  const shade = theme === 'light' ? '#f1f5f9' : '#1e293b'
  const last = chart.data[chart.data.length - 1]
  const summary = KEYS.map((k) => {
    const p = last.points[k]
    return p.percent != null ? `${SERIES_NAME[k]} ${formatIndexPercent(p.percent)} procent` : null
  })
    .filter(Boolean)
    .join(', ')

  return (
    <div
      className="h-[290px] w-full mt-2"
      role="img"
      aria-label={`Linjediagram: förändring på tolv månader för AKI arbetare och tjänstemän, näringsgren N, ${monthText(chart.periods[0])} till ${monthText(
        chart.end
      )}. ${summary}.`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chart.data} margin={{ top: 18, right: 16, bottom: 4, left: 0 }}>
          {chart.firstPrel && (
            <ReferenceArea
              x1={chart.firstPrel}
              x2={chart.end}
              fill={shade}
              fillOpacity={theme === 'light' ? 1 : 0.5}
              stroke="none"
              ifOverflow="extendDomain"
              label={{
                value: `Preliminära tal, ${chart.firstPrel.slice(0, 7)} till ${chart.end.slice(0, 7)}`,
                position: 'insideTopLeft',
                fontSize: 11,
                fill: tickColor,
              }}
            />
          )}
          <CartesianGrid stroke={gridColor} vertical={false} />
          {januaries.map((p) => (
            <ReferenceLine key={p} x={p} stroke={gridColor} strokeDasharray="2 3" />
          ))}
          <XAxis
            dataKey="period"
            ticks={ticks}
            interval={0}
            tickFormatter={(p: string) => (p.slice(5, 7) === '01' ? p.slice(0, 4) : monthName(p).slice(0, 3))}
            tick={{ fontSize: 11, fill: tickColor }}
            tickLine={false}
            axisLine={{ stroke: gridColor }}
          />
          <YAxis
            width={44}
            tickFormatter={(v: number) => `${formatIndexPercent(v)} %`}
            tick={{ fontSize: 11, fill: tickColor }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            domain={[(min: number) => Math.min(0, Math.floor(min)), (max: number) => Math.max(1, Math.ceil(max))]}
          />
          <ReferenceLine y={0} stroke={zeroColor} strokeWidth={1} />
          <Tooltip content={<ChartTooltip />} cursor={{ stroke: zeroColor, strokeDasharray: '2 3' }} />
          {KEYS.map((k) => (
            <Line
              key={`${k}_def`}
              type="linear"
              dataKey={`${k}_def`}
              stroke={colors[k]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
          {KEYS.map((k) => (
            <Line
              key={`${k}_prel`}
              type="linear"
              dataKey={`${k}_prel`}
              stroke={colors[k]}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              activeDot={{ r: 4 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
