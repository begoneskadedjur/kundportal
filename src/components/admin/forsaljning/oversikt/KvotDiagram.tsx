// Sektion 3 i Översikt: intäkt per annonskrona med samma tidsaxel som intäkterna. Två linjer: ny
// försäljning enligt kryssen och spårat till webbförfrågan, och en referenslinje vid 1,0. Ingen
// brytpunktslinje: täckningsgraden för engångsuppdrag går inte att räkna fram pålitligt (se
// kommentaren i FlikOversikt.tsx). Kvoterna per hink räknas i berakning.ts (kvotFor).

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { tal } from '../../marknad/marknadFormat'
import { kvotFor } from './berakning'
import { AxelTick, Tecken, Tipsrad, Tipsruta } from './diagramDelar'
import { useOversiktFarger } from './gruppFarger'
import type { Kryss } from './oversiktData'
import type { Hink } from './serier'

export function KvotDiagram({ hinkar, kryss, periodNy, periodSpar }: { hinkar: Hink[]; kryss: Kryss; periodNy: number | null; periodSpar: number | null }) {
  const f = useOversiktFarger()
  const stark = f.ljust ? '#0f172a' : '#e2e8f0'
  const linjeNy = f.ljust ? '#334155' : '#e2e8f0'
  const rader = hinkar.map((h) => ({ nyckel: h.nyckel, hink: h, ...kvotFor(h, kryss) }))
  const max = Math.max(2, ...rader.flatMap((r) => [r.ny ?? 0, r.spar ?? 0]))
  const tak = max <= 4 ? 4 : max <= 8 ? 8 : max <= 16 ? 16 : Math.ceil(max / 10) * 10

  // Osäker klassning (nivå C): ihålig punkt, så att det syns även utan färg
  const prick =
    (farg: string) =>
    (p: { cx?: number; cy?: number; index?: number; value?: number | null }) => {
      if (p.cx == null || p.cy == null || p.value == null) return <g key={`t${p.index}`} />
      const osaker = rader[p.index ?? 0]?.hink.osaker
      return <circle key={`p${p.index}`} cx={p.cx} cy={p.cy} r={4} fill={osaker ? f.yta : farg} stroke={farg} strokeWidth={2} />
    }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-slate-300">
        <span className="flex items-center gap-2">
          <Tecken farg={linjeNy} typ="linje" />
          Ny försäljning per annonskrona, perioden {periodNy == null ? '–' : tal(periodNy, 2)} (övre talet)
        </span>
        <span className="flex items-center gap-2">
          <Tecken farg={f.sparat} typ="linje" />
          Spårat till webbförfrågan, perioden {periodSpar == null ? '–' : tal(periodSpar, 2)} (undre talet)
        </span>
        <span className="flex items-center gap-2">
          <Tecken farg={f.axel} typ="linje" streckad />
          1,0: intäkt lika med annonskostnad
        </span>
      </div>
      <figure className="min-w-0 m-0" aria-label="Kronor per annonskrona">
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rader} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={f.rutnat} strokeDasharray="2 4" />
              <XAxis
                dataKey="nyckel"
                interval={0}
                height={56}
                padding={{ left: 16, right: 16 }}
                tickLine={false}
                axisLine={{ stroke: f.rutnat }}
                tick={(p: { x?: number; y?: number; index?: number }) => {
                  const r = rader[p.index ?? 0]
                  if (!r) return <g />
                  return (
                    <AxelTick
                      x={p.x}
                      y={p.y}
                      rader={[
                        { text: r.hink.etikett, fill: r.hink.iPerioden ? stark : f.axel, vikt: r.hink.iPerioden ? 600 : 400 },
                        { text: r.nyText, fill: r.ny == null ? f.axel : stark, vikt: 600 },
                        { text: r.sparText, fill: f.sparat },
                      ]}
                    />
                  )
                }}
              />
              <YAxis
                domain={[0, tak]}
                tick={{ fontSize: 11, fill: f.axel }}
                tickLine={false}
                axisLine={false}
                width={64}
                tickFormatter={(v: number) => tal(v, 1)}
              />
              <ReferenceLine y={1} stroke={f.axel} strokeDasharray="4 4" />
              <Tooltip
                cursor={{ stroke: f.rutnat }}
                content={({ active, payload }) => {
                  const r = active ? (payload?.[0]?.payload as (typeof rader)[number] | undefined) : undefined
                  if (!r) return null
                  return (
                    <Tipsruta rubrik={`${r.hink.fran} till ${r.hink.till}`}>
                      <Tipsrad farg={linjeNy} streck namn="Ny försäljning per annonskrona" varde={r.nyText} />
                      <Tipsrad farg={f.sparat} streck namn="Spårat per annonskrona" varde={r.sparText || 'ej mätt'} />
                      {r.hink.osaker && <Tipsrad namn="Ny eller återkommande kund går inte att skilja säkert" varde="" />}
                    </Tipsruta>
                  )
                }}
              />
              <Line type="linear" dataKey="ny" stroke={linjeNy} strokeWidth={2} dot={prick(linjeNy)} connectNulls={false} isAnimationActive={false} />
              <Line type="linear" dataKey="spar" stroke={f.sparat} strokeWidth={2} dot={prick(f.sparat)} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </figure>
    </div>
  )
}
