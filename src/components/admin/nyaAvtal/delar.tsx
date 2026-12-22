// src/components/admin/nyaAvtal/delar.tsx
// Små byggstenar för sidan Nya avtal.
import type { ReactNode } from 'react'

export const kr = (n: number) => `${n.toLocaleString('sv-SE', { maximumFractionDigits: 2 })} kr`

const TON = {
  gron: ['text-[#20c58f]', 'bg-[#20c58f]'],
  gul: ['text-amber-400', 'bg-amber-500'],
  orange: ['text-orange-400', 'bg-orange-500'],
  gra: ['text-slate-400', 'bg-slate-500'],
} as const

/** Status som platt text med punkt */
export function Status({ ton, children }: { ton: keyof typeof TON; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium ${TON[ton][0]}`}>
      <span aria-hidden="true" className={`w-2 h-2 rounded-full flex-shrink-0 ${TON[ton][1]}`} />
      {children}
    </span>
  )
}

export const FALT =
  'w-full h-11 px-3 bg-slate-950/40 border border-slate-600 rounded-lg text-white text-base lg:text-[15px] tabular-nums ' +
  'focus:outline-none focus:ring-2 focus:ring-[#20c58f] disabled:opacity-60 disabled:cursor-not-allowed'

export function Falt({ etikett, children }: { etikett: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[13px] text-slate-400 mb-1">{etikett}</span>
      {children}
    </label>
  )
}

export function Rubrik({ children }: { children: ReactNode }) {
  return <h3 className="text-[15px] font-semibold text-white mb-3">{children}</h3>
}

export const KNAPP_PRIMAR =
  'min-h-[44px] px-4 rounded-xl bg-[#20c58f] hover:bg-[#1bb07f] text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ' +
  'disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900'
export const KNAPP_SEKUNDAR =
  'min-h-[44px] px-4 rounded-xl border border-slate-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors ' +
  'disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
export const KNAPP_TEXT =
  'min-h-[44px] px-2 text-sm text-slate-400 hover:text-white rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

/** Ett av flera val med förklaring, som ett stort radiokort */
export function Val({ namn, vald, onVal, rubrik, sparrad, children }: { namn: string; vald: boolean; onVal: () => void; rubrik: string; sparrad?: boolean; children: ReactNode }) {
  return (
    <label className={`flex gap-3 p-3.5 rounded-xl border transition-colors focus-within:ring-2 focus-within:ring-[#20c58f] ${vald ? 'border-[#20c58f] bg-[#20c58f]/10' : 'border-slate-600'} ${sparrad ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
      <input type="radio" name={namn} checked={vald} disabled={sparrad} onChange={onVal} className="mt-0.5 w-5 h-5 accent-[#20c58f] [color-scheme:dark] flex-shrink-0" />
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-white">{rubrik}</span>
        <span className="block mt-0.5 text-[13px] text-slate-400">{children}</span>
      </span>
    </label>
  )
}
