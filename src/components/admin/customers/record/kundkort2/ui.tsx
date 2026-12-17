// src/components/admin/customers/record/kundkort2/ui.tsx
// Små delar för kundkortet i Avtalskarta 2: kort, rubrik med länk, faktarad
// och källa per fält. Stil som teknikervyn (besokUi, utrustningUi).

import type { ReactNode } from 'react'

export { StatusPunkt } from '../../../../technician/ny/besokUi'
import { LANK } from './styles'

export function Paragraf({
  nr,
  rubrik,
  lank,
  onLank,
  children,
}: {
  nr?: number
  rubrik: string
  lank?: string
  onLank?: () => void
  children: ReactNode
}) {
  return (
    <section className="px-5 py-4 border-t border-slate-800 first:border-t-0">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h3 className="text-[15px] font-semibold text-slate-100">
          {nr != null && <span className="text-slate-500 font-normal mr-1.5">§ {nr}</span>}
          {rubrik}
        </h3>
        {lank && onLank && (
          <button type="button" onClick={onLank} className={LANK}>
            {lank}
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

/** En rad i ett faktablock: etikett, värde och valfri not till höger. */
export function FaktaRad({ etikett, varde, not, onClick, stark }: { etikett: ReactNode; varde?: ReactNode; not?: ReactNode; onClick?: () => void; stark?: boolean }) {
  const inner = (
    <>
      <span className={`min-w-0 truncate ${stark ? 'font-semibold text-slate-100' : 'text-slate-200'}`}>{etikett}</span>
      <span className={`min-w-0 text-slate-300 ${stark ? 'font-semibold text-slate-100' : ''}`}>{varde}</span>
      <span className={`min-w-0 text-right tabular-nums ${stark ? 'font-semibold text-slate-100' : 'text-slate-400'}`}>{not}</span>
    </>
  )
  const cls = 'w-full grid grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)_minmax(0,1fr)] gap-3 items-center min-h-[44px] py-2 text-sm text-left border-b border-slate-800/70 last:border-b-0'
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${cls} hover:bg-slate-800/40 rounded-lg px-2 -mx-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]`}>
        {inner}
      </button>
    )
  }
  return <div className={cls}>{inner}</div>
}

/** Etikett, källa till höger och fältet under (inställningarna i kundkortet). */
export function Falt({ etikett, kalla, children, htmlFor }: { etikett: string; kalla?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-sm text-slate-300">
          {etikett}
        </label>
        {kalla && <span className="text-xs text-slate-500">{kalla}</span>}
      </div>
      {children}
    </div>
  )
}

export function TomText({ children }: { children: ReactNode }) {
  return <p className="text-sm text-slate-500 py-2">{children}</p>
}
