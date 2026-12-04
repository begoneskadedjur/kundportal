// src/components/coordinator/manadens-kontroller/delar.tsx
// Små byggstenar för Månadens kontroller: statuspunkt, stapel, plomb och
// teckenförklaring. Färgerna är Tailwind-klasser som ljusa temat mappar om i
// globals.css, så plomber och staplar går att läsa i båda teman.
//
// Punkten följer StatusPunkt i nya arbetsvyn (besokUi.tsx) men har också
// orange (försenat) och svagt grönt (utfört senare), som StatusPunkt saknar.

import type { ReactNode } from 'react'
import type { Ton, Typ } from '../../../services/manadensKontrollerLogik'
import { TEXT, type PlombTyp } from './hjalp'

const PUNKT: Record<Ton, string> = {
  gron: 'bg-[#20c58f]',
  gronsvag: 'bg-[#20c58f]/45',
  orange: 'bg-orange-500',
  bla: 'bg-sky-500',
  gra: 'bg-slate-500',
  gul: 'bg-amber-500',
}

/** Status som platt text med punkt, aldrig piller */
export function Punkt({ ton, children }: { ton: Ton; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap ${TEXT[ton]}`}>
      <span aria-hidden="true" className={`w-2 h-2 rounded-full flex-shrink-0 ${PUNKT[ton]}`} />
      {children}
    </span>
  )
}

const STAPEL: Record<string, string> = {
  utford: 'bg-[#20c58f]',
  utfordSenare: 'bg-[#20c58f]/45',
  kvar: 'bg-slate-600',
  forsenad: 'bg-orange-500',
  inteUtford: 'bg-orange-500',
  pagaende: 'bg-sky-500',
}

/** Stapel med delar i ordning, bredden efter antalet */
export function Stapel({ delar, stor = false }: { delar: [Typ, number][]; stor?: boolean }) {
  const synliga = delar.filter(([, n]) => n > 0)
  return (
    <div aria-hidden="true" className={`flex gap-0.5 ${stor ? 'h-2.5' : 'h-2'} rounded-full overflow-hidden bg-slate-800 min-w-0`}>
      {synliga.map(([typ, n]) => (
        <span key={typ} className={`block h-full min-w-[3px] ${STAPEL[typ]}`} style={{ flex: `${n} 1 0` }} />
      ))}
    </div>
  )
}

/** Plomben: fylld grön med sigill för utförd, ring för bokad, fylld orange eller sky annars */
export function Plomb({ typ }: { typ: PlombTyp }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="block relative flex-shrink-0">
      {typ === 'utford' && (
        <>
          <circle cx="6" cy="6" r="5.2" className="fill-[#20c58f]" />
          <path d="M4.1 4.1l3.8 3.8M7.9 4.1l-3.8 3.8" className="stroke-slate-900" strokeWidth="1.1" strokeLinecap="round" fill="none" />
        </>
      )}
      {typ === 'utfordSenare' && <circle cx="6" cy="6" r="5.2" className="fill-[#20c58f]/45" />}
      {typ === 'forsenad' && <circle cx="6" cy="6" r="5.2" className="fill-orange-500" />}
      {typ === 'pagaende' && <circle cx="6" cy="6" r="5.2" className="fill-sky-500" />}
      {typ === 'bokad' && <circle cx="6" cy="6" r="4.4" className="fill-slate-900 stroke-slate-400" strokeWidth="1.4" />}
    </svg>
  )
}

/** Teckenförklaringen under verktygsraden */
export function Forklaring({ avslutad, stationer, manadNamn, tidigare }: { avslutad: boolean; stationer: boolean; manadNamn: string; tidigare: boolean }) {
  const del = (typ: PlombTyp, text: string) => (
    <span className="inline-flex items-center gap-1.5"><Plomb typ={typ} />{text}</span>
  )
  return (
    <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-slate-400">
      {avslutad ? (
        <>
          {del('utford', 'utförd i månaden')}
          {del('utfordSenare', 'utförd senare')}
          {del('pagaende', 'påbörjad')}
          {del('forsenad', 'inte utförd')}
        </>
      ) : (
        <>
          {del('utford', 'utförd')}
          {del('bokad', 'bokad')}
          {del('forsenad', 'försenad')}
          {del('pagaende', 'påbörjad')}
        </>
      )}
      {tidigare && <span>Tidigare: försenade från månader före {manadNamn}</span>}
      {stationer && <span>Staplarna räknas i stationer</span>}
    </p>
  )
}
