// src/components/admin/sales/BorttagnaArendenDiagram.tsx
// Diagrammen på Avslutade ärenden: trend per månad (staplad per orsak) och framförhållning.
// Färgen följer orsaken (ORSAK_FARG), aldrig rangordningen. Text bär aldrig seriefärgen.

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { formatCurrency } from '../../../utils/formatters'
import {
  ORSAK_FARG, orsakEtikett,
  type OrsakNyckel, type TrendRad, type FramforhallningRad,
} from '../../../services/borttagnaArendenStatistik'

const YTA = 'var(--color-slate-900)'
const AXEL = 'var(--color-slate-400)'
const RUTNAT = 'var(--color-slate-800)'

export function OrsakForklaring({ orsaker }: { orsaker: OrsakNyckel[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {orsaker.map(k => (
        <span key={k} className="flex items-center gap-1.5 text-xs text-slate-300">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: ORSAK_FARG[k] }} />
          {orsakEtikett(k)}
        </span>
      ))}
    </div>
  )
}

interface TrendTipsProps {
  active?: boolean
  payload?: { payload: TrendRad }[]
  orsaker: OrsakNyckel[]
}

function TrendTips({ active, payload, orsaker }: TrendTipsProps) {
  if (!active || !payload?.length) return null
  const rad = payload[0].payload
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-lg min-w-[180px]">
      <p className="text-white font-medium mb-1">{rad.etikett} · {rad.totalt} borttagna</p>
      {orsaker.filter(k => (rad[k] ?? 0) > 0).map(k => (
        <div key={k} className="flex items-center justify-between gap-3 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-300">
            <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: ORSAK_FARG[k] }} />
            {orsakEtikett(k)}
          </span>
          <span className="text-white tabular-nums">{rad[k]}</span>
        </div>
      ))}
    </div>
  )
}

export function TrendDiagram({ data, orsaker }: { data: TrendRad[]; orsaker: OrsakNyckel[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={RUTNAT} strokeWidth={1} />
          <XAxis dataKey="etikett" tick={{ fill: AXEL, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fill: AXEL, fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip content={<TrendTips orsaker={orsaker} />} cursor={{ fill: 'var(--color-slate-700)', opacity: 0.25 }} />
          {orsaker.map((k, i) => (
            <Bar
              key={k}
              dataKey={k}
              stackId="orsak"
              fill={ORSAK_FARG[k]}
              stroke={YTA}
              strokeWidth={2}
              maxBarSize={24}
              radius={i === orsaker.length - 1 ? [4, 4, 0, 0] : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Framförhållning: en rad per grupp, stapel för antal, värde i text bredvid */
export function FramforhallningDiagram({ rader }: { rader: FramforhallningRad[] }) {
  const max = Math.max(1, ...rader.map(r => r.antal))
  const totalt = rader.reduce((s, r) => s + r.antal, 0)
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-[minmax(0,9rem)_1fr_3rem_6.5rem] gap-3 text-[11px] text-slate-500 pb-1">
        <span />
        <span />
        <span className="text-right">Antal</span>
        <span className="text-right">Tappat värde</span>
      </div>
      {rader.map(r => (
        <div
          key={r.grupp}
          className="grid grid-cols-[minmax(0,9rem)_1fr_3rem_6.5rem] gap-3 items-center py-1 rounded hover:bg-slate-800/40"
          title={`${r.etikett}: ${r.antal} ärenden${totalt ? ` (${Math.round((r.antal / totalt) * 100)} %)` : ''}, ${formatCurrency(r.varde)}`}
        >
          <span className="text-xs text-slate-300 truncate">{r.etikett}</span>
          <div className="h-3 flex items-center">
            {r.antal > 0 && (
              <div
                className="h-3 rounded-r"
                style={{ width: `${Math.max(2, (r.antal / max) * 100)}%`, backgroundColor: '#3987e5' }}
              />
            )}
          </div>
          <span className="text-xs text-white text-right tabular-nums">{r.antal}</span>
          <span className="text-xs text-slate-400 text-right tabular-nums">{r.varde > 0 ? formatCurrency(r.varde) : '–'}</span>
        </div>
      ))}
    </div>
  )
}
