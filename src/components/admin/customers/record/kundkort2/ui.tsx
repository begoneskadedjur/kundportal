// src/components/admin/customers/record/kundkort2/ui.tsx
// Små delar för kundkortet i Avtalskarta 2: kort, rubrik med länk, faktarad
// och källa per fält. Stil som teknikervyn (besokUi, utrustningUi).

import type { ReactNode } from 'react'

export { StatusPunkt } from '../../../../technician/ny/besokUi'
import { LANK, SEKTION_LANK } from './styles'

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

// ---------------------------------------------------------------------------
// Översiktens sektionsstil (samma uttryck som flikarna Ärenden och Utrustning):
// versal rubrik med linje under, stora tunna siffror med lodräta linjer emellan,
// korta fakta och tabeller med kolumnrubriker. Inga kort.

/** Rubrikraden: versal rubrik, valfritt paragrafnummer och innehåll till höger */
export function SektionsRubrik({ nr, rubrik, children }: { nr?: number; rubrik: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b-[1.5px] border-slate-700 pb-1.5 mb-3.5">
      <h3 className="text-[11px] font-bold uppercase tracking-[.15em] text-slate-400">
        {nr != null && <span className="text-slate-600 mr-1">§ {nr}</span>}
        {rubrik}
      </h3>
      {children && <div className="ml-auto flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1 min-w-0">{children}</div>}
    </div>
  )
}

/** En sektion med rubrikrad, valfri länk och innehåll */
export function Sektion({
  nr,
  rubrik,
  hoger,
  lank,
  onLank,
  label,
  className,
  children,
}: {
  nr?: number
  rubrik: ReactNode
  /** Sammanfattning eller källa till höger i rubriken (liten text) */
  hoger?: ReactNode
  lank?: string
  onLank?: () => void
  label?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section aria-label={label} className={`min-w-0 ${className ?? ''}`}>
      <SektionsRubrik nr={nr} rubrik={rubrik}>
        {hoger != null && hoger !== false && <span className="text-xs text-slate-500">{hoger}</span>}
        {lank && onLank && (
          <button type="button" onClick={onLank} className={SEKTION_LANK}>
            {lank}
          </button>
        )}
      </SektionsRubrik>
      {children}
    </section>
  )
}

/**
 * Rad med stora tunna siffror och lodräta linjer emellan. Kolumnerna fyller
 * bredden och radbryts på smal skärm; linjen till vänster om första kolumnen
 * i varje rad klipps bort.
 */
export function Siffror({ children, min = 136 }: { children: ReactNode; min?: number }) {
  return (
    <div className="overflow-hidden">
      <div className="-ml-[21px] grid gap-y-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>
        {children}
      </div>
    </div>
  )
}

export type SiffraTon = 'neutral' | 'tom' | 'gul' | 'rod' | 'gron'
const SIFFRA_TON: Record<SiffraTon, string> = {
  neutral: 'text-slate-100',
  tom: 'text-slate-600',
  gul: 'text-amber-300',
  rod: 'text-red-300',
  gron: 'text-[#20c58f]',
}

/** En siffra i Siffror: värdet stort och tunt, etikett och not under */
export function Siffra({
  varde,
  enhet,
  etikett,
  not,
  ton = 'neutral',
  liten,
  notTon,
}: {
  varde: ReactNode
  /** Liten enhet efter värdet (kr/år) */
  enhet?: ReactNode
  etikett: ReactNode
  not?: ReactNode
  ton?: SiffraTon
  /** Mindre siffror (löptidens datum) */
  liten?: boolean
  notTon?: SiffraTon
}) {
  const lang = typeof varde === 'string' && varde.length > 9
  const storlek = liten ? 'text-[19px]' : lang ? 'text-[22px] sm:text-[24px]' : 'text-[30px]'
  return (
    <div className="border-l border-slate-800 pl-5 pr-2 py-1 min-w-0">
      <div className={`${storlek} font-light leading-none tabular-nums tracking-tight break-words ${SIFFRA_TON[ton]}`}>
        {varde}
        {enhet && <span className="ml-1 text-base text-slate-400">{enhet}</span>}
      </div>
      <div className={`text-[12.5px] text-slate-400 ${liten ? 'mt-1' : 'mt-1.5'}`}>{etikett}</div>
      {not ? <div className={`text-[11px] ${notTon ? SIFFRA_TON[notTon] : 'text-slate-500'}`}>{not}</div> : null}
    </div>
  )
}

/** Korta fakta: etikett till vänster, värdet och en liten not efter */
export function FaktaLista({ children }: { children: ReactNode }) {
  return <dl className="text-sm">{children}</dl>
}

export function Fakta({ etikett, children, not, bred }: { etikett: ReactNode; children?: ReactNode; not?: ReactNode; bred?: boolean }) {
  return (
    <div className="flex gap-3 py-1.5 min-w-0">
      <dt className={`${bred ? 'w-36' : 'w-28 sm:w-32'} text-slate-500 shrink-0`}>{etikett}</dt>
      <dd className="min-w-0 text-slate-100 break-words">
        {children}
        {not ? <span className="text-xs text-slate-500"> · {not}</span> : null}
      </dd>
    </div>
  )
}

/** Pilen längst till höger i en klickbar tabellrad, grön vid hover */
export function RadPil() {
  return (
    <svg aria-hidden="true" className="h-3.5 w-3.5 text-slate-600 group-hover:text-[#20c58f]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

/**
 * Kompakt fältrad för inställningarna: etikett och källa till vänster, fältet
 * till höger. På smal skärm står etiketten över fältet.
 */
export function FaltRad({ etikett, kalla, children, htmlFor }: { etikett: ReactNode; kalla?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)] gap-x-4 gap-y-1 py-2 border-b border-slate-800/70 last:border-b-0 min-w-0">
      <div className="min-w-0 sm:pt-2">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm text-slate-400">
            {etikett}
          </label>
        ) : (
          <span className="block text-sm text-slate-400">{etikett}</span>
        )}
        {kalla && <span className="block text-[11px] text-slate-500">{kalla}</span>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
