// Delar som diagrammen i fliken Översikt delar: axeletikett i flera rader (så att varje stapel bär sina
// värden och diagrammet går att läsa utan färg), tooltip och format för axeln.

import type { ReactNode } from 'react'

export interface TickRad {
  text: string
  fill: string
  vikt?: number
}

/** Axeletikett för Recharts XAxis: en rad per post, centrerad under stapeln. */
export function AxelTick({ x, y, rader }: { x?: number; y?: number; rader: TickRad[] }) {
  return (
    <g transform={`translate(${x ?? 0},${y ?? 0})`}>
      <text textAnchor="middle" fontSize={11}>
        {rader.map((r, i) => (
          <tspan key={i} x={0} dy={i === 0 ? 12 : 14} fill={r.fill} fontWeight={r.vikt ?? 400}>
            {r.text}
          </tspan>
        ))}
      </text>
    </g>
  )
}

/** Tooltipens ram. */
export function Tipsruta({ rubrik, children }: { rubrik: ReactNode; children: ReactNode }) {
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 shadow-lg text-xs min-w-[200px]">
      <div className="text-slate-300 mb-1 font-medium">{rubrik}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  )
}

export function Tipsrad({ farg, namn, varde, streck = false }: { farg?: string; namn: string; varde: string; streck?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-white">
      {farg ? (
        <span
          className={streck ? 'inline-block w-3 h-0 border-t-2' : 'inline-block w-2 h-2 rounded-sm'}
          style={streck ? { borderColor: farg } : { background: farg }}
        />
      ) : (
        <span className="inline-block w-2" />
      )}
      <span className="text-slate-300">{namn}</span>
      <span className="ml-auto pl-3 tabular-nums">{varde}</span>
    </div>
  )
}

/** Teckenruta för teckenförklaringar: fylld ruta eller linje. */
export function Tecken({ farg, typ = 'ruta', streckad = false }: { farg: string; typ?: 'ruta' | 'linje'; streckad?: boolean }) {
  if (typ === 'linje')
    return <span aria-hidden="true" className="inline-block w-4 h-0 border-t-2 flex-none" style={{ borderColor: farg, borderTopStyle: streckad ? 'dashed' : 'solid' }} />
  return <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm flex-none" style={{ background: farg }} />
}
