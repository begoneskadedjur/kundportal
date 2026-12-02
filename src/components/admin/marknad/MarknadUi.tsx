// Gemensamma byggstenar (förut sidan Marknad): sektion, sorterbar tabellrubrik, statuspunkt, tomt läge.
// Inga piller: status visas som platt text med statuspunkt.

import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'

export function Sektion({ titel, under, hoger, children }: { titel: string; under?: ReactNode; hoger?: ReactNode; children: ReactNode }) {
  return (
    <section className="bg-slate-800/40 border border-slate-700 rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white">{titel}</h2>
          {under && <p className="text-xs text-slate-400 mt-0.5">{under}</p>}
        </div>
        {hoger}
      </div>
      {children}
    </section>
  )
}

export function Punkt({ farg }: { farg: string }) {
  return <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${farg}`} aria-hidden="true" />
}

export type Riktning = 'asc' | 'desc'

export function SortRubrik<K extends string>({
  falt,
  aktiv,
  riktning,
  onSort,
  children,
  hoger = true,
}: {
  falt: K
  aktiv: K
  riktning: Riktning
  onSort: (f: K) => void
  children: ReactNode
  hoger?: boolean
}) {
  const ar = falt === aktiv
  return (
    <th
      scope="col"
      aria-sort={ar ? (riktning === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`px-2 py-2 font-medium whitespace-nowrap ${hoger ? 'text-right' : 'text-left'}`}
    >
      <button
        type="button"
        onClick={() => onSort(falt)}
        className={`inline-flex items-center gap-1 hover:text-white ${ar ? 'text-white' : ''}`}
      >
        {children}
        {ar && (riktning === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </button>
    </th>
  )
}

export function Tomt({ children }: { children: ReactNode }) {
  return <div className="py-8 text-center text-sm text-slate-500">{children}</div>
}
