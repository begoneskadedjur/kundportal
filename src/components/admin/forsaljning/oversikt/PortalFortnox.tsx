// Sektion 4 i Översikt: det som fakturerats från portalen och det som skapats för hand i Fortnox,
// staplat per månad med andelen från portalen utskriven, och en tabell per intäktsgrupp för perioden.
// Christian följer övergången till portalen med den här delen.

import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ForsaljningSummor } from '../../../../services/forsaljningOversiktService'
import { kr, tal } from '../../marknad/marknadFormat'
import { procentText as pct, tkr } from './berakning'
import { AxelTick, Tecken, Tipsrad, Tipsruta } from './diagramDelar'
import { useOversiktFarger } from './gruppFarger'
import { GRUPPER, andelAv } from './oversiktData'
import type { Hink } from './serier'

export type KanalVal = 'engang' | 'allt'

export function PortalFortnoxDiagram({ hinkar, val }: { hinkar: Hink[]; val: KanalVal }) {
  const f = useOversiktFarger()
  const stark = f.ljust ? '#0f172a' : '#e2e8f0'
  const rader = hinkar.map((h) => {
    const p = val === 'allt' ? h.kanal.portal : (h.kanal.portalEngang ?? 0)
    const fo = val === 'allt' ? h.kanal.fortnox : (h.kanal.fortnoxEngang ?? 0)
    const andel = andelAv(Math.max(0, p), Math.max(0, fo))
    return { nyckel: h.nyckel, hink: h, portal: Math.max(0, p), fortnox: Math.max(0, fo), p, fo, andel, andelText: andel == null ? '' : pct(andel) }
  })
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-slate-300">
        <span className="flex items-center gap-2">
          <Tecken farg={f.portal} />
          Fakturerat från portalen (nedre delen)
        </span>
        <span className="flex items-center gap-2">
          <Tecken farg={f.fortnox} />
          Skapat för hand i Fortnox (övre delen)
        </span>
        <span className="text-slate-400">Talet över stapeln är andelen från portalen.</span>
      </div>
      <figure className="min-w-0 m-0" aria-label="Fakturerat från portalen och för hand i Fortnox per månad">
        <div className="h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rader} margin={{ top: 20, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={f.rutnat} strokeDasharray="2 4" />
              <XAxis
                dataKey="nyckel"
                interval={0}
                height={56}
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
                        { text: tkr(r.p), fill: f.portal },
                        { text: tkr(r.fo), fill: f.fortnox },
                      ]}
                    />
                  )
                }}
              />
              <YAxis tick={{ fontSize: 11, fill: f.axel }} tickLine={false} axisLine={false} width={64} tickFormatter={tkr} />
              <Tooltip
                cursor={{ fill: f.rutnat, opacity: 0.35 }}
                content={({ active, payload }) => {
                  const r = active ? (payload?.[0]?.payload as (typeof rader)[number] | undefined) : undefined
                  if (!r) return null
                  return (
                    <Tipsruta rubrik={`${r.hink.fran} till ${r.hink.till}${r.hink.pagar ? ', pågår' : ''}`}>
                      <Tipsrad farg={f.portal} namn="Från portalen" varde={kr(r.p)} />
                      <Tipsrad farg={f.fortnox} namn="För hand i Fortnox" varde={kr(r.fo)} />
                      <Tipsrad namn="Andel från portalen" varde={pct(r.andel)} />
                    </Tipsruta>
                  )
                }}
              />
              <Bar dataKey="portal" stackId="k" fill={f.portal} stroke={f.yta} strokeWidth={1} maxBarSize={44} isAnimationActive={false}>
                {rader.map((r) => (
                  <Cell key={r.nyckel} fillOpacity={r.hink.ofardig ? 0.45 : 1} />
                ))}
              </Bar>
              <Bar dataKey="fortnox" stackId="k" fill={f.fortnox} stroke={f.yta} strokeWidth={1} maxBarSize={44} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {rader.map((r) => (
                  <Cell key={r.nyckel} fillOpacity={r.hink.ofardig ? 0.45 : 1} />
                ))}
                <LabelList dataKey="andelText" position="top" fill={stark} fontSize={11} fontWeight={600} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
    </div>
  )
}

export function PortalFortnoxTabell({ period }: { period: ForsaljningSummor }) {
  const f = useOversiktFarger()
  const rader = [
    ...GRUPPER.map((g) => ({ id: g.id, namn: g.namn, p: period.grupper[g.id].portal, fo: period.grupper[g.id].fortnox, summa: false })),
    {
      id: 'alla',
      namn: 'Allt fakturerat',
      p: { belopp: period.kanal.portal.belopp, antal_fakturor: period.kanal.portal.antal_fakturor },
      fo: { belopp: period.kanal.fortnox.belopp, antal_fakturor: period.kanal.fortnox.antal_fakturor },
      summa: true,
    },
  ]
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full min-w-[760px] text-[13px] tabular-nums">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">Intäktsgrupp, perioden</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Från portalen</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Fakturor</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">För hand i Fortnox</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Fakturor</th>
            <th scope="col" className="px-2 py-2 text-left font-medium w-[240px]">Andel från portalen</th>
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => {
            const andel = andelAv(Math.max(0, r.p.belopp), Math.max(0, r.fo.belopp))
            return (
              <tr key={r.id} className={r.summa ? 'border-t border-slate-600 font-semibold text-white' : 'border-b border-slate-700/50 text-slate-200'}>
                <th scope="row" className={`px-2 py-2 text-left ${r.summa ? 'font-semibold' : 'font-medium'}`}>
                  {r.namn}
                </th>
                <td className="px-2 py-2 text-right whitespace-nowrap">{kr(r.p.belopp)}</td>
                <td className="px-2 py-2 text-right text-slate-400">{tal(r.p.antal_fakturor)}</td>
                <td className="px-2 py-2 text-right whitespace-nowrap">{kr(r.fo.belopp)}</td>
                <td className="px-2 py-2 text-right text-slate-400">{tal(r.fo.antal_fakturor)}</td>
                <td className="px-2 py-2">
                  <span className="flex items-center gap-2">
                    <span className="flex-1 h-2.5 rounded flex overflow-hidden" style={{ background: andel == null ? f.tomt : f.fortnox }} aria-hidden="true">
                      <span className="block h-full" style={{ width: `${((andel ?? 0) * 100).toFixed(1)}%`, background: f.portal }} />
                    </span>
                    <span className="w-11 text-right">{pct(andel)}</span>
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
