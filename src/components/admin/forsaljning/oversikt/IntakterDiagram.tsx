// Sektion 2 i Översikt: intäkter per intäktsgrupp som staplade kolumner per månad eller vecka, med
// annonskostnaden som linje på samma axel, och kryssrutorna "Räknas mot annonskostnaden" som styr
// summan Ny försäljning, kvoten, staplarna och månadstabellen.

import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { GruppBelopp, GruppId } from '../../../../services/forsaljningOversiktService'
import { kr } from '../../marknad/marknadFormat'
import { Statusrad, Vaxlar } from '../Sektion'
import { tkr } from './berakning'
import { AxelTick, Tecken, Tipsrad, Tipsruta } from './diagramDelar'
import { useOversiktFarger } from './gruppFarger'
import { GRUPPER, OFFERT_ATER_NAMN, nyForsaljning, stapelDelar, type Kryss, type StapelDel } from './oversiktData'
import type { Hink } from './serier'

export type Upplosning = 'manad' | 'vecka'

const DEL_NAMN: Record<StapelDel, string> = {
  ...(Object.fromEntries(GRUPPER.map((g) => [g.id, g.namn])) as Record<GruppId, string>),
  offert_ater: OFFERT_ATER_NAMN,
}

const ALLA_DELAR: StapelDel[] = [...GRUPPER.map((g) => g.id), 'offert_ater']

export function UpplosningVaxel({ varde, onVal }: { varde: Upplosning; onVal: (v: Upplosning) => void }) {
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <span className="text-slate-400">Visa per</span>
      <Vaxlar
        etikett="Visa per"
        varde={varde}
        onVal={onVal}
        val={[
          ['manad', 'Månad'],
          ['vecka', 'Vecka'],
        ]}
      />
    </div>
  )
}

export function Kryssrutor({
  kryss,
  onKryss,
  period,
  offertAterPeriod,
  annonskostnad,
}: {
  kryss: Kryss
  onKryss: (k: Kryss) => void
  period: GruppBelopp
  offertAterPeriod: number
  annonskostnad: number
}) {
  const f = useOversiktFarger()
  const ruta = (id: StapelDel, namn: string, belopp: number, pa: boolean, vaxla: () => void, svag = false) => (
    <label key={id} className="flex items-center gap-2 min-h-[40px] cursor-pointer text-sm text-slate-200">
      <input type="checkbox" checked={pa} onChange={vaxla} className="w-[18px] h-[18px] cursor-pointer" style={{ accentColor: f.grupp[id] }} />
      <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm flex-none" style={{ background: f.grupp[id], opacity: svag ? 0.55 : 1 }} />
      <span>{namn}</span>
      <span className="text-[13px] text-slate-400 tabular-nums">{kr(belopp)}</span>
    </label>
  )
  return (
    <fieldset className="flex flex-wrap gap-x-5 gap-y-0 border-0 p-0 m-0 min-w-0">
      <legend className="p-0 mb-1 text-[13px] text-slate-400">Räknas mot annonskostnaden</legend>
      {GRUPPER.map((g) =>
        ruta(g.id, g.namn, period[g.id], kryss.grupper[g.id], () => onKryss({ ...kryss, grupper: { ...kryss.grupper, [g.id]: !kryss.grupper[g.id] } })),
      )}
      {ruta('offert_ater', OFFERT_ATER_NAMN, offertAterPeriod, kryss.offertAterkommande, () => onKryss({ ...kryss, offertAterkommande: !kryss.offertAterkommande }), true)}
      <span className="flex items-center gap-2 min-h-[40px] text-sm text-slate-200">
        <Tecken farg={f.annonskostnad} typ="linje" />
        <span>Annonskostnad</span>
        <span className="text-[13px] text-slate-400 tabular-nums">{kr(annonskostnad)}</span>
      </span>
    </fieldset>
  )
}

export function IntakterDiagram({ hinkar, kryss, notis }: { hinkar: Hink[]; kryss: Kryss; notis?: string | null }) {
  const f = useOversiktFarger()
  const rader = hinkar.map((h) => {
    const delar = stapelDelar(h.grupper, h.offertAter, kryss)
    return {
      nyckel: h.nyckel,
      hink: h,
      ny: nyForsaljning(h.grupper, h.offertAter, kryss),
      annons: h.annonskostnad,
      ...Object.fromEntries(delar.map((d) => [d.id, d.varde])),
    }
  })
  const synliga = ALLA_DELAR.filter((d) => (d === 'offert_ater' ? kryss.offertAterkommande : kryss.grupper[d]))
  const iPer = hinkar.filter((h) => h.iPerioden)
  const markera = iPer.length > 0 && iPer.length < hinkar.length
  const stark = f.ljust ? '#0f172a' : '#e2e8f0'

  return (
    <div className="flex flex-col gap-2">
      <figure className="min-w-0 m-0" aria-label="Intäkter per intäktsgrupp och annonskostnad">
        <div className="h-[340px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rader} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={f.rutnat} strokeDasharray="2 4" />
              {markera && (
                <ReferenceArea x1={iPer[0]!.nyckel} x2={iPer[iPer.length - 1]!.nyckel} fill={f.axel} fillOpacity={0.08} ifOverflow="extendDomain" />
              )}
              <XAxis
                dataKey="nyckel"
                interval={0}
                height={70}
                tickLine={false}
                axisLine={{ stroke: f.rutnat }}
                tick={(p: { x?: number; y?: number; index?: number }) => {
                  const r = rader[p.index ?? 0]
                  if (!r) return <g />
                  const h = r.hink
                  return (
                    <AxelTick
                      x={p.x}
                      y={p.y}
                      rader={[
                        { text: h.etikett, fill: h.iPerioden ? stark : f.axel, vikt: h.iPerioden ? 600 : 400 },
                        { text: tkr(r.ny), fill: stark },
                        { text: h.under, fill: f.axel },
                        { text: h.andringar ? `ändr. ${h.andringar}` : '', fill: f.andring },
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
                  const h = r.hink
                  return (
                    <Tipsruta rubrik={`${h.fran} till ${h.till}${h.pagar ? ', pågår' : ''}`}>
                      {synliga.map((d) => (
                        <Tipsrad
                          key={d}
                          farg={f.grupp[d]}
                          namn={DEL_NAMN[d]}
                          varde={kr(d === 'offert_ater' ? Number((r as Record<string, unknown>)[d] ?? 0) : h.grupper[d as GruppId])}
                        />
                      ))}
                      <Tipsrad namn="Ny försäljning" varde={kr(r.ny)} />
                      <Tipsrad farg={f.annonskostnad} streck namn="Annonskostnad" varde={h.annonskostnad == null ? 'ej mätt' : kr(h.annonskostnad)} />
                      {h.andringar && <Tipsrad farg={f.andring} namn="Ändringar i Google Ads" varde={h.andringar} />}
                    </Tipsruta>
                  )
                }}
              />
              {synliga.map((d, i) => (
                <Bar
                  key={d}
                  dataKey={d}
                  name={DEL_NAMN[d]}
                  stackId="s"
                  fill={f.grupp[d]}
                  fillOpacity={d === 'offert_ater' ? 0.55 : 1}
                  stroke={f.yta}
                  strokeWidth={1}
                  maxBarSize={44}
                  radius={i === synliga.length - 1 ? [4, 4, 0, 0] : undefined}
                  isAnimationActive={false}
                >
                  {rader.map((r) => (
                    <Cell key={r.nyckel} fillOpacity={(d === 'offert_ater' ? 0.55 : 1) * (r.hink.ofardig ? 0.45 : 1)} />
                  ))}
                </Bar>
              ))}
              <Line
                type="linear"
                dataKey="annons"
                name="Annonskostnad"
                stroke={f.annonskostnad}
                strokeWidth={2}
                dot={{ r: 3.5, fill: f.annonskostnad, stroke: f.yta, strokeWidth: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </figure>
      {notis && <Statusrad ton="varning">{notis}</Statusrad>}
    </div>
  )
}
