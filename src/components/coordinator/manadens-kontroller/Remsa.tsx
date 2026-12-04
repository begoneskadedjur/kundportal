// src/components/coordinator/manadens-kontroller/Remsa.tsx
// Månadsremsan för en tekniker: en kolumn per dag med plomber, helger tonade,
// dagens datum markerat. Innevarande månad har rutan Tidigare först, med
// försenade (och påbörjade) från månader före. Remsan rullar i sidled i sin
// egen behållare, sidan gör det aldrig.

import type { ManadsLage, TeknikerRad } from '../../../services/manadensKontrollerLogik'
import { veckodag } from '../../../services/teknikerDagService'
import { Plomb } from './delar'
import { isoVecka, plomberPerDag } from './hjalp'

const SYNLIGA_DAGNR = [1, 5, 10, 15, 20, 25]

interface Props {
  rad: TeknikerRad
  dagar: string[]
  idag: string
  lage: ManadsLage
  manadNamn: string
}

export function Remsa({ rad, dagar, idag, lage, manadNamn }: Props) {
  const perDag = plomberPerDag(rad.poster)
  const visaTidigare = lage === 'innevarande'
  const s = rad.summa
  const tid = s.forsenadeTidigare
  const pagTid = s.pagaendeTidigare
  const sista = dagar.length

  const aria = lage === 'avslutad'
    ? `${manadNamn} dag för dag för ${rad.namn}: ${s.antal.utford} utförda i månaden, ${s.antal.utfordSenare} utförda senare, ${s.antal.pagaende} påbörjade, ${s.antal.inteUtford} inte utförda`
    : `${manadNamn} dag för dag för ${rad.namn}: ${visaTidigare ? `${tid} försenade från tidigare månader, ${s.forsenadeIManaden} försenade i ${manadNamn}, ` : ''}${s.antal.utford} utförda, ${s.antal.kvar} bokade${s.antal.pagaende ? `, ${s.antal.pagaende} påbörjade` : ''}`

  const kolumner = `${visaTidigare ? '68px ' : ''}repeat(${dagar.length}, minmax(15px, 1fr))`

  return (
    <div className="overflow-x-auto overflow-y-hidden rounded-[10px] pb-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]" tabIndex={0} role="group" aria-label={aria}>
      <div className="grid" style={{ gridTemplateColumns: kolumner, minWidth: visaTidigare ? 533 : 465 }}>
        {visaTidigare && (
          <div className="mr-1 px-0.5 py-1 rounded-lg bg-slate-800 flex flex-col items-center justify-center gap-px text-center">
            <span className="text-[11px] leading-tight text-slate-400">tidigare</span>
            <span className={`text-[17px] leading-tight tabular-nums ${tid ? 'font-bold text-orange-400' : 'font-medium text-slate-500'}`}>{tid}</span>
            {pagTid > 0 && <span className="text-[11px] leading-tight font-semibold text-sky-400 tabular-nums">{pagTid} påbörjade</span>}
          </div>
        )}
        {dagar.map(dag => {
          const nr = Number(dag.slice(8))
          const vd = veckodag(dag)
          const helg = vd >= 6
          const arIdag = dag === idag
          const plomber = perDag.get(dag) ?? []
          const visa = plomber.slice(0, 3)
          const mer = plomber.length - visa.length
          return (
            <div key={dag} className={`relative min-w-0 flex flex-col items-center ${arIdag ? 'bg-[#20c58f]/10' : helg ? 'bg-slate-800/50' : ''}`}>
              <span className="h-3.5 self-start pl-px text-[10px] leading-[14px] text-slate-500 whitespace-nowrap overflow-visible">
                {vd === 1 || nr === 1 ? `v${isoVecka(dag)}` : ''}
              </span>
              <span className="relative h-[54px] w-full flex flex-col items-center justify-end gap-0.5 pb-[3px]">
                {arIdag && <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-0.5 -ml-px rounded-sm bg-[#20c58f]/55" />}
                {visa.map((t, i) => <Plomb key={i} typ={t} />)}
                {mer > 0 && <span className="relative text-[10px] font-bold leading-[11px] text-slate-300 tabular-nums">+{mer}</span>}
              </span>
              <span className={`h-4 leading-4 text-[11px] tabular-nums whitespace-nowrap ${arIdag ? 'font-bold text-[#20c58f]' : 'text-slate-400'}`}>
                {arIdag ? 'idag' : SYNLIGA_DAGNR.includes(nr) || nr === sista ? nr : ''}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
