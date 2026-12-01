// src/pages/admin/IndexPage.tsx
// Sidan "Följ index" under Ekonomi & fakturering (admin och koordinator).
// Arbetskostnadsindex (AKI) från SCB för näringsgren N, vad indexeringen ger i
// kronor ur premietrappan och avtalen som justeras de närmaste 90 dagarna.
// Underlaget kommer från ContractIndexService.getOverview och getIndexValues;
// diagrammets och tabellernas tal räknas i components/admin/index/indexChartData.
// Tabellen index_values kan vara tom (före första hämtningen): varje sektion
// visar då en lugn tomrad och knappen "Hämta från SCB nu" fyller den.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ContractIndexService, type IndexOverview, type IndexOverviewRow } from '../../services/contractIndexService'
import {
  INDEX_SERIES_SHORT,
  INDEX_SERIES_TINY,
  formatIndexValue,
  formatKr,
  monthText,
  type IndexModeKey,
} from '../../shared/contractIndexation'
import { indexChangePercent, type IndexSeriesKey, type IndexValueRow } from '../../shared/indexSeries'
import { Icon } from '../../components/icons/Icon'
import { IndexModeMark } from '../../components/admin/index/IndexModeMark'
import IndexChangeChart from '../../components/admin/index/IndexChangeChart'
import { SERIES_COLORS, addMonthsPeriod, useRolePrefix, definitiveThrough, nextPublication, signedKr, signedPercent } from '../../components/admin/index/indexChartData'
import { useTheme } from '../../contexts/ThemeContext'

const CARD = 'rounded-2xl border border-slate-800 bg-slate-900/60'
const TH = 'pb-1.5 border-b border-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-500'
const TD = 'py-1.5 border-b border-slate-800/70'
const SERIES_KEYS: IndexSeriesKey[] = ['AKI_ARB_N', 'AKI_TJM_N']
const MODE_ORDER: IndexModeKey[] = ['aki', 'manual', 'none', 'not_set']

type Tone = 'green' | 'amber' | 'grey'
const TONE_DOT: Record<Tone, string> = { green: 'bg-[#20c58f]', amber: 'bg-amber-400', grey: 'bg-slate-500' }
const TONE_TEXT: Record<Tone, string> = { green: 'text-[#20c58f]', amber: 'text-amber-400', grey: 'text-slate-400' }

function statusTone(label: string): Tone {
  if (label === 'Faktura kräver godkännande' || label === 'Nytt pris saknas') return 'amber'
  if (label.startsWith('Faktura')) return 'green'
  return 'grey'
}

/** Svensk lokal dag, ÅÅÅÅ-MM-DD. */
function todayLocalIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-sm text-slate-500">{children}</p>
}

export default function IndexPage() {
  const prefix = useRolePrefix()
  const { resolvedTheme } = useTheme()
  const colors = SERIES_COLORS[resolvedTheme === 'light' ? 'light' : 'dark']
  const [overview, setOverview] = useState<IndexOverview | null>(null)
  const [rows, setRows] = useState<IndexValueRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)

  const load = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      if (force) ContractIndexService.clearIndexCache()
      // Översikten läser indexvärdena först, sedan ger cachen samma rader här
      const ov = await ContractIndexService.getOverview()
      const values = await ContractIndexService.getIndexValues()
      setOverview(ov)
      setRows(values)
    } catch (err) {
      console.error('[Följ index] Kunde inte läsa översikten:', err)
      setError(err instanceof Error ? err.message : String(err))
      toast.error('Kunde inte läsa indexsidan')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleSync = async () => {
    setSyncing(true)
    try {
      const res = await ContractIndexService.syncFromScbNow()
      const parts = (res.series ?? []).map((s) => {
        const key = String(s.series ?? '') as IndexSeriesKey
        const name = INDEX_SERIES_TINY[key] ?? String(s.series ?? '')
        if (s.error) return `${name}: fel (${String(s.error)})`
        const written = Number(s.written ?? 0)
        const latest = s.latest_period ? String(s.latest_period).slice(0, 7) : null
        return `${name}: ${written} ${written === 1 ? 'månad sparad' : 'månader sparade'}${latest ? `, senaste ${latest}` : ''}`
      })
      const text = parts.length > 0 ? parts.join('. ') : 'Inga serier hämtades'
      if (res.success) toast.success(`Hämtat från SCB. ${text}.`, { duration: 6000 })
      else toast.error(res.error ? `SCB-hämtningen misslyckades: ${res.error}` : `SCB-hämtningen misslyckades. ${text}.`, { duration: 8000 })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'SCB-hämtningen misslyckades')
    } finally {
      setSyncing(false)
      await load(true)
    }
  }

  const today = overview?.today ?? todayLocalIso()
  const newestPeriod = useMemo(() => {
    const ps = SERIES_KEYS.map((k) => overview?.latest[k]?.period).filter((p): p is string => !!p)
    return ps.sort()[ps.length - 1] ?? null
  }, [overview])
  const nextPub = nextPublication(newestPeriod, today)

  const currentYear = Number(today.slice(0, 4))
  const yearRow = overview?.years.find((y) => y.year === currentYear) ?? null

  // Jämförelsemånader för avtal som följer AKI de närmaste 90 dagarna (markeras i månadstabellen)
  const comparisonMonths = useMemo(
    () => new Set((overview?.upcoming ?? []).filter((u) => u.mode === 'aki' && u.series === 'AKI_ARB_N').map((u) => u.result.toMonth)),
    [overview]
  )
  const recentMonths = useMemo(() => {
    const s = rows.filter((r) => r.series === 'AKI_ARB_N').sort((a, b) => b.period.localeCompare(a.period))
    return s.slice(0, 8).map((r) => ({
      period: r.period.slice(0, 10),
      prel: r.value_preliminary,
      def: r.value_definitive,
      change: indexChangePercent(s, addMonthsPeriod(r.period.slice(0, 10), -12), r.period.slice(0, 10)),
    }))
  }, [rows])
  const defThrough = definitiveThrough(rows, 'AKI_ARB_N')

  const hasValues = rows.length > 0

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
      {/* Sidhuvud */}
      <div>
        <nav aria-label="Brödsmula" className="flex items-center gap-1.5 text-xs text-slate-500">
          <span>BeGone</span>
          <Icon name="allman.chevron" size={16} className="w-3 h-3" />
          <Link to={`${prefix}/fakturering`} className="hover:text-white">
            Ekonomi &amp; fakturering
          </Link>
          <Icon name="allman.chevron" size={16} className="w-3 h-3" />
          <span className="text-slate-300 font-medium">Index</span>
        </nav>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-3 text-xl sm:text-2xl font-bold text-white">
              <Icon name="kund.prisjustering" size={24} className="text-[#20c58f]" />
              Följ index
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Arbetskostnadsindex (AKI) från SCB, privat sektor, näringsgren N: uthyrning, fastighetsservice, resetjänster och andra stödtjänster.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-3 min-h-[40px] rounded-lg border border-slate-700 bg-slate-900/60 text-sm text-slate-200 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
          >
            <Icon name={syncing ? 'allman.laddar' : 'allman.aterstall'} size={16} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Hämtar från SCB...' : 'Hämta från SCB nu'}
          </button>
        </div>
      </div>

      {error && !overview && (
        <div className={`${CARD} p-4 text-sm text-slate-300`}>
          Sidan kunde inte läsas: {error}
          <button type="button" onClick={() => load(true)} className="ml-2 text-[#20c58f] hover:underline">
            Försök igen
          </button>
        </div>
      )}

      {/* Nyckeltal */}
      <div className="grid sm:grid-cols-3 border-y border-slate-700">
        {SERIES_KEYS.map((k, i) => {
          const l = overview?.latest[k] ?? null
          return (
            <div key={k} className={`py-3.5 ${i === 0 ? 'sm:pr-5' : 'sm:px-5 sm:border-l border-slate-800'} ${i > 0 ? 'border-t sm:border-t-0' : ''}`}>
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-400">
                <span className="inline-block w-2.5 h-0.5" style={{ background: colors[k] }} />
                {INDEX_SERIES_SHORT[k]}
              </div>
              {l ? (
                <>
                  <div className="mt-1.5 flex items-baseline gap-3 tabular-nums">
                    <span className="text-3xl font-bold text-white">{formatIndexValue(l.value)}</span>
                    {l.percent != null && <span className="text-[15px] font-semibold text-white">{signedPercent(l.percent)} på 12 mån</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    {monthText(l.period)}, {l.preliminary ? 'preliminärt' : 'definitivt'} · 2008-01 = 100
                  </div>
                </>
              ) : (
                <div className="mt-1.5 text-sm text-slate-500">{loading ? 'Läser...' : 'Inga värden hämtade än'}</div>
              )}
            </div>
          )
        })}
        <div className="py-3.5 sm:px-5 sm:border-l border-t sm:border-t-0 border-slate-800">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Senast hämtat från SCB</div>
          <div className="mt-1.5 text-3xl font-bold font-mono tracking-tight text-white">{overview?.lastFetched ?? (loading ? '...' : 'Aldrig')}</div>
          {nextPub && (
            <div className="mt-0.5 text-xs text-slate-400">
              Nästa publicering omkring {nextPub.aroundText} ({monthText(nextPub.month)})
            </div>
          )}
        </div>
      </div>

      {/* Diagram */}
      <section aria-labelledby="index-diagram" className={`${CARD} px-5 pt-4 pb-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="index-diagram" className="text-[15px] font-semibold text-white">
              Förändring på tolv månader, senaste 36 månaderna
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">Procent jämfört med samma månad året innan. Heldragen linje är definitiva tal, streckad är preliminära.</p>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-slate-300 pt-0.5">
            {SERIES_KEYS.map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <svg width="22" height="8" aria-hidden="true">
                  <path d="M1 4h20" stroke={colors[k]} strokeWidth="2" strokeLinecap="round" />
                </svg>
                {k === 'AKI_ARB_N' ? 'Arbetare' : 'Tjänstemän'}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <svg width="22" height="8" aria-hidden="true">
                <path d="M1 4h20" className="stroke-slate-400" strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" />
              </svg>
              Preliminärt
            </span>
          </div>
        </div>
        {loading && !hasValues ? <Empty>Läser indexvärden...</Empty> : <IndexChangeChart rows={rows} />}
        <p className="mt-1 text-[11px] text-slate-500">
          Källa: SCB, tabellerna AKIAM07 och AKITM07. Definitiva tal där de finns, annars preliminära.
        </p>
      </section>

      {/* Vad indexeringen ger i kronor */}
      <section aria-labelledby="index-kronor" className={`${CARD} p-5`}>
        <h2 id="index-kronor" className="text-[15px] font-semibold text-white">
          Vad indexeringen ger i kronor
        </h2>
        <p className="mt-0.5 mb-4 text-xs text-slate-400">Summor över avtalen, per år, ur premietrappan.</p>
        <div className="grid gap-7 lg:grid-cols-2 items-start">
          <div className="min-w-0">
            {yearRow ? (
              <>
                <div className="text-[26px] font-bold text-white tabular-nums">{signedKr(yearRow.increase)} per år</div>
                <div className="mt-0.5 text-xs text-slate-400">
                  indexeringen {yearRow.year}, {yearRow.contracts} avtal
                  {yearRow.averagePercent != null ? `, i snitt ${signedPercent(yearRow.averagePercent).replace('+', '')}` : ''}
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-500">{loading ? 'Läser...' : `Ingen indexering inlagd ${currentYear} än.`}</div>
            )}
            <h3 className="mt-4 mb-1.5 text-[13px] font-semibold text-white">Indexering per år</h3>
            {overview && overview.years.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px] tabular-nums">
                    <thead>
                      <tr>
                        <th className={`${TH} text-left`}>År</th>
                        <th className={`${TH} text-right`}>Avtal</th>
                        <th className={`${TH} text-right`}>Höjning per år</th>
                        <th className={`${TH} text-right`}>Snitt</th>
                        <th className={`${TH} text-right`}>Premiesumma efter</th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-200">
                      {overview.years.map((y) => {
                        const current = y.year === currentYear
                        const cls = current ? 'font-semibold text-white' : ''
                        return (
                          <tr key={y.year} className={current ? 'bg-[#20c58f]/10' : ''}>
                            <td className={`${TD} ${cls} ${current ? 'pl-1' : ''}`}>
                              {y.year}
                              {y.year > currentYear && <span className="ml-1 text-[11.5px] font-normal text-slate-400">(inlagt hittills)</span>}
                            </td>
                            <td className={`${TD} ${cls} text-right`}>{y.contracts}</td>
                            <td className={`${TD} ${cls} text-right`}>{signedKr(y.increase)}</td>
                            <td className={`${TD} ${cls} text-right`}>{y.averagePercent != null ? `${signedPercent(y.averagePercent).replace('+', '')}` : '-'}</td>
                            <td className={`${TD} ${cls} text-right ${current ? 'pr-1' : ''}`}>{formatKr(y.premiumAfter)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-slate-400">
                  Höjningen är skillnaden mot föregående steg i premietrappan.
                  {overview.years
                    .filter((y) => y.contracts > y.contractsWithPrevious)
                    .map((y) => {
                      const n = y.contracts - y.contractsWithPrevious
                      return ` ${n === 1 ? 'Ett avtal' : `${n} avtal`} ${y.year} saknar tidigare pris och räknas inte in i höjningen.`
                    })
                    .join('')}
                </p>
              </>
            ) : (
              <Empty>{loading ? 'Läser...' : 'Ingen indexering finns i premietrappan än.'}</Empty>
            )}
          </div>

          <div className="min-w-0 lg:border-l lg:border-slate-800 lg:pl-7">
            <h3 className="mb-1.5 text-[13px] font-semibold text-white">Om nästa års justering följer AKI</h3>
            {overview ? (
              <>
                <p className="text-[13px] leading-relaxed text-slate-300">
                  Premiesumma i dag <b className="text-white tabular-nums">{formatKr(overview.premiumToday.total)}</b> per år, {overview.premiumToday.contracts} avtal med
                  premie.
                </p>
                {overview.premiumToday.percent != null && overview.premiumToday.increase != null ? (
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-300">
                    Med senaste AKI för arbetare, {signedPercent(overview.premiumToday.percent)}:{' '}
                    <b className="text-white tabular-nums">{signedKr(overview.premiumToday.increase)} per år.</b>
                  </p>
                ) : (
                  <p className="mt-1 text-[13px] text-slate-500">Räkneexemplet visas när AKI för arbetare är hämtat.</p>
                )}
                <div className="overflow-x-auto mt-3">
                  <table className="w-full text-[13px] tabular-nums">
                    <thead>
                      <tr>
                        <th className={`${TH} text-left`}>Betalar</th>
                        <th className={`${TH} text-right`}>Avtal</th>
                        <th className={`${TH} text-right`}>Premiesumma</th>
                        <th className={`${TH} text-right`}>Höjning</th>
                        <th className={`${TH} text-left pl-3`}>Andel</th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-200">
                      {overview.premiumToday.rows.map((r) => (
                        <tr key={r.group}>
                          <td className={TD}>{r.label}</td>
                          <td className={`${TD} text-right`}>{r.contracts}</td>
                          <td className={`${TD} text-right`}>{formatKr(r.premium)}</td>
                          <td className={`${TD} text-right font-semibold text-white`}>{r.increase != null ? signedKr(r.increase) : '-'}</td>
                          <td className={`${TD} pl-3`}>
                            <span className="flex items-center gap-1.5">
                              <span className="block w-24 h-2">
                                <span className="block h-2 rounded-r bg-[#20c58f]" style={{ width: `${Math.max(r.share > 0 ? 4 : 0, r.share)}%` }} />
                              </span>
                              <span className="text-[11px] text-slate-400">{r.share} %</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
                  Räkneexempel. Den verkliga summan beror på vilka avtal som följer AKI, justeras manuellt eller inte justeras.
                </p>
              </>
            ) : (
              <Empty>{loading ? 'Läser...' : 'Ingen premie att visa.'}</Empty>
            )}
          </div>
        </div>
      </section>

      {/* Senaste månaderna och avtalen de närmaste 90 dagarna */}
      <div className="grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)] items-start">
        <section aria-labelledby="index-manader" className={`${CARD} p-4`}>
          <h2 id="index-manader" className="text-sm font-semibold text-white">
            Senaste månaderna
          </h2>
          <p className="mt-0.5 mb-2.5 text-xs text-slate-400">{INDEX_SERIES_SHORT.AKI_ARB_N}</p>
          {recentMonths.length === 0 ? (
            <Empty>{loading ? 'Läser...' : 'Inga indexvärden hämtade än.'}</Empty>
          ) : (
            <>
              <table className="w-full text-[13px] tabular-nums">
                <thead>
                  <tr>
                    <th className={`${TH} text-left`}>Månad</th>
                    <th className={`${TH} text-right`}>Preliminärt</th>
                    <th className={`${TH} text-right`}>Definitivt</th>
                    <th className={`${TH} text-right`}>12 mån</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {recentMonths.map((m) => {
                    const marked = comparisonMonths.has(m.period)
                    return (
                      <tr key={m.period} className={marked ? 'bg-[#20c58f]/10' : ''} title={marked ? 'Jämförelsemånad för ett avtal som justeras de närmaste 90 dagarna' : undefined}>
                        <td className={`${TD} font-mono ${marked ? 'pl-1' : ''}`}>{m.period.slice(0, 7)}</td>
                        <td className={`${TD} text-right`}>{m.prel != null ? formatIndexValue(m.prel) : '-'}</td>
                        <td className={`${TD} text-right ${m.def == null ? 'text-slate-500' : ''}`}>{m.def != null ? formatIndexValue(m.def) : 'ej än'}</td>
                        <td className={`${TD} text-right font-semibold text-white ${marked ? 'pr-1' : ''}`}>{m.change != null ? signedPercent(m.change) : '-'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="mt-2.5 text-[11.5px] leading-relaxed text-slate-400">
                {defThrough ? `Definitiva tal finns till och med ${defThrough.slice(0, 7)}.` : 'Inga definitiva tal än.'} Förändringen räknas på definitivt tal
                där det finns, annars på preliminärt.
                {[...comparisonMonths].some((p) => recentMonths.some((m) => m.period === p)) &&
                  ' Markerad månad är jämförelsemånad för ett avtal som justeras de närmaste 90 dagarna.'}
              </p>
            </>
          )}
        </section>

        <section aria-labelledby="index-avtal" className={`${CARD} p-4 min-w-0`}>
          <h2 id="index-avtal" className="text-sm font-semibold text-white">
            Avtal som justeras de närmaste 90 dagarna
          </h2>
          <p className="mt-0.5 mb-2.5 text-xs text-slate-400 font-mono">
            {overview ? `${overview.today} till ${overview.windowEnd}` : ''}
          </p>
          {!overview || overview.upcoming.length === 0 ? (
            <Empty>{loading ? 'Läser...' : 'Inga avtal justeras de närmaste 90 dagarna.'}</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px] tabular-nums">
                <thead>
                  <tr>
                    <th className={`${TH} text-left`}>Kund</th>
                    <th className={`${TH} text-left`}>Avtalsdag</th>
                    <th className={`${TH} text-left`}>Läge</th>
                    <th className={`${TH} text-right`}>Procent</th>
                    <th className={`${TH} text-right`}>Premie före</th>
                    <th className={`${TH} text-right`}>Premie efter</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {overview.upcoming.map((u) => (
                    <UpcomingRow key={`${u.contractId}-${u.contractDay}`} u={u} prefix={prefix} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Räknaren över alla aktiva avtal */}
      {overview && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-700 text-[13px]" aria-label={`Alla aktiva avtal: ${overview.countsText}`}>
          <span className="font-semibold text-white">Alla aktiva avtal</span>
          {MODE_ORDER.map((m, i) => (
            <span key={m} className="inline-flex items-center gap-4">
              {i > 0 && (
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
              )}
              <IndexModeMark mode={m} suffix={String(overview.counts[m] ?? 0)} className="text-[13px]" />
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function UpcomingRow({ u, prefix }: { u: IndexOverviewRow; prefix: string }) {
  const tone = statusTone(u.statusLabel)
  const r = u.result
  const waiting = r.state === 'waiting_for_index'
  return (
    <tr className="align-top">
      <td className={`${TD} py-2 pr-2`}>
        {u.customerId ? (
          <Link to={`${prefix}/befintliga-kunder/${u.customerId}`} className="font-medium text-white hover:text-[#20c58f] hover:underline">
            {u.customerName ?? 'Okänd kund'}
          </Link>
        ) : (
          <span className="font-medium text-white">{u.customerName ?? 'Okänd kund'}</span>
        )}
        <div className="text-[11.5px] text-slate-400">
          {u.seriesText}
          {u.contractLabel ? ` · ${u.contractLabel}` : ''}
        </div>
      </td>
      <td className={`${TD} py-2 font-mono text-xs`}>{u.contractDay}</td>
      <td className={`${TD} py-2`}>
        <span className={`inline-flex items-center gap-1.5 text-xs ${TONE_TEXT[tone]}`}>
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${TONE_DOT[tone]}`} />
          {u.statusLabel}
        </span>
      </td>
      <td className={`${TD} py-2 text-right ${r.percent != null ? 'font-semibold text-white' : 'text-slate-400'}`}>
        {r.percent != null ? signedPercent(r.percent) : waiting ? 'räknas då' : '-'}
      </td>
      <td className={`${TD} py-2 text-right text-slate-400`}>{r.priceBefore != null ? formatKr(r.priceBefore) : '-'}</td>
      <td className={`${TD} py-2 text-right ${r.priceAfter != null ? 'font-semibold text-white' : 'text-slate-400'}`}>
        {r.priceAfter != null ? formatKr(r.priceAfter) : '-'}
      </td>
    </tr>
  )
}
