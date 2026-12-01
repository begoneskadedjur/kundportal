// src/components/admin/index/indexChartData.ts
// Räknar fram det som indexsidan och AKI-kortet i faktureringslistan ritar:
// förändringen på tolv månader per månad (definitiv eller preliminär),
// senaste definitiva månaden och en försiktig uppskattning av nästa
// publicering hos SCB, plus seriefärgerna och länkprefixet (admin eller
// koordinator). Räknefunktionerna läser bara indexraderna.

import { useLocation } from 'react-router-dom'
import { indexChangePercent, type IndexSeriesKey, type IndexValueRow } from '../../../shared/indexSeries'
import { monthText } from '../../../shared/contractIndexation'

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Linjefärg per serie och tema (arbetare grön, tjänstemän blå). */
export const SERIES_COLORS: Record<'light' | 'dark', Record<IndexSeriesKey, string>> = {
  light: { AKI_ARB_N: '#0f9d74', AKI_TJM_N: '#4f5fd0' },
  dark: { AKI_ARB_N: '#20c58f', AKI_TJM_N: '#8b97f0' },
}

/** Länkprefix efter sidan man står på: /admin eller /koordinator. */
export function useRolePrefix(): string {
  const { pathname } = useLocation()
  return pathname.startsWith('/koordinator') ? '/koordinator' : '/admin'
}

/** '2026-09-01' plus n månader, ger 'ÅÅÅÅ-MM-01'. */
export function addMonthsPeriod(period: string, n: number): string {
  const y = Number(period.slice(0, 4))
  const m = Number(period.slice(5, 7)) - 1 + n
  const yy = y + Math.floor(m / 12)
  const mm = ((m % 12) + 12) % 12
  return `${yy}-${pad2(mm + 1)}-01`
}

/** Sista dagen i månaden, 'ÅÅÅÅ-MM-DD'. */
function lastDayOfMonth(period: string): string {
  const y = Number(period.slice(0, 4))
  const m = Number(period.slice(5, 7))
  const d = new Date(y, m, 0).getDate()
  return `${y}-${pad2(m)}-${pad2(d)}`
}

export interface TwelveMonthPoint {
  period: string
  percent: number | null
  /** Talet vilar på minst ett preliminärt värde (månaden eller året innan) */
  preliminary: boolean
}

function seriesRows(rows: ReadonlyArray<IndexValueRow>, series: IndexSeriesKey): IndexValueRow[] {
  return rows.filter((r) => r.series === series).sort((a, b) => a.period.localeCompare(b.period))
}

/** Senaste månaden som har ett värde i serien, 'ÅÅÅÅ-MM-01'. */
export function latestPeriod(rows: ReadonlyArray<IndexValueRow>, series: IndexSeriesKey): string | null {
  const s = seriesRows(rows, series).filter((r) => r.value_definitive != null || r.value_preliminary != null)
  return s.length ? s[s.length - 1].period.slice(0, 10) : null
}

/** Senaste månaden med definitivt värde, 'ÅÅÅÅ-MM-01'. */
export function definitiveThrough(rows: ReadonlyArray<IndexValueRow>, series: IndexSeriesKey): string | null {
  const s = seriesRows(rows, series).filter((r) => r.value_definitive != null)
  return s.length ? s[s.length - 1].period.slice(0, 10) : null
}

/** Förändringen på tolv månader för varje månad i listan. */
export function twelveMonthPoints(rows: ReadonlyArray<IndexValueRow>, series: IndexSeriesKey, periods: ReadonlyArray<string>): TwelveMonthPoint[] {
  const s = seriesRows(rows, series)
  const byPeriod = new Map(s.map((r) => [r.period.slice(0, 10), r]))
  return periods.map((period) => {
    const prev = addMonthsPeriod(period, -12)
    const percent = indexChangePercent(s, prev, period)
    const a = byPeriod.get(period)
    const b = byPeriod.get(prev)
    const preliminary = percent != null && (a?.value_definitive == null || b?.value_definitive == null)
    return { period, percent, preliminary }
  })
}

/** De senaste n månaderna fram till och med end, äldst först. */
export function periodsBack(end: string, n: number): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) out.push(addMonthsPeriod(end, -i))
  return out
}

/**
 * Försiktig uppskattning av nästa publicering: SCB publicerar en månad ungefär
 * två månader efter månadens slut. Ger månaden som väntas och "slutet av
 * <månad år>", eller null när uppskattningen redan har passerat (då vet vi
 * inte, och raden utelämnas).
 */
export function nextPublication(latest: string | null, todayIso: string): { month: string; aroundText: string } | null {
  if (!latest) return null
  const month = addMonthsPeriod(latest, 1)
  const publishMonth = addMonthsPeriod(month, 2)
  if (todayIso > lastDayOfMonth(publishMonth)) return null
  return { month, aroundText: `slutet av ${monthText(publishMonth)}` }
}

/** "+3,8 %" med tecken, en decimal och decimalkomma. */
export function signedPercent(n: number): string {
  const r = Math.round(n * 10) / 10
  const s = (Number.isInteger(r) ? String(r) : r.toFixed(1)).replace('.', ',')
  return `${r > 0 ? '+' : ''}${s} %`
}

/** "+59 784 kr" med tecken och tusentalsmellanrum. */
export function signedKr(n: number): string {
  const r = Math.round(n)
  const abs = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${r > 0 ? '+' : r < 0 ? '-' : ''}${abs} kr`
}
