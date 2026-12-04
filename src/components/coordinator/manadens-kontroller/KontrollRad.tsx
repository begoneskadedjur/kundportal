// src/components/coordinator/manadens-kontroller/KontrollRad.tsx
// En kontroll i en lista: kund, när, stationer och knapparna Öppna (ärendet,
// där koordinatorn flyttar tid och byter tekniker) och Schema (kundens
// återkommande schema). Kontroller utan ärende får bara Schema.

import type { ReactNode } from 'react'
import { Icon } from '../../icons/Icon'
import type { Post } from '../../../services/manadensKontrollerLogik'
import { frequencyLabel } from '../../../services/technicianEquipmentService'
import { IKONKNAPP, RADKNAPP, RADKNAPP_PRIMAR, dagarMellan } from '../../technician/ny/utrustning/utrustningUi'
import { kortDag, stationText } from './hjalp'

export type RadSort = 'forsenad' | 'pagaende' | 'dag' | 'utford'

export interface RadAtgarder {
  onOppna: (caseId: string) => void
  onSchema: (p: Post) => void
}

interface Props extends RadAtgarder {
  p: Post
  sort: RadSort
  idag: string
  /** Primär Öppna-knapp (försenade och påbörjade) */
  primar?: boolean
  /** Teknikerns namn, i Att reda ut */
  tekniker?: string
  dold?: boolean
}

function Dagblock({ dag, idag, gron }: { dag: string; idag: string; gron?: boolean }) {
  return (
    <span className="w-14 flex-shrink-0 text-center">
      <span className="block font-mono text-[15px] font-semibold text-white tabular-nums">{dag.slice(5)}</span>
      <span className={`block text-[12px] ${gron ? 'font-medium text-[#20c58f]' : 'text-slate-400'}`}>{kortDag(dag, idag)}</span>
    </span>
  )
}

export function KontrollRad({ p, sort, idag, primar = false, tekniker, dold = false, onOppna, onSchema }: Props) {
  const k = p.k
  const dag = k.dag
  const metaDelar = [stationText(k.stationer), frequencyLabel(k.frekvens)?.toLowerCase()]
  if (tekniker) metaDelar.unshift(tekniker)
  if ((sort === 'utford' || p.typ === 'utfordSenare') && dag && k.utfordDag && dag !== k.utfordDag) {
    metaDelar.push(sort === 'utford' ? `planerad ${dag}` : `utförd ${k.utfordDag}`)
  }
  const meta = metaDelar.filter(Boolean).join(', ')

  let rad2: ReactNode = null
  if (sort === 'forsenad' && dag) {
    const n = dagarMellan(dag, idag)
    const nar = n <= 0 ? 'Idag' : n === 1 ? '1 dag sedan' : `${n} dagar sedan`
    rad2 = <p className="text-[13px] font-medium text-orange-400">{nar}, bokad <span className="font-mono tabular-nums">{dag}</span></p>
  } else if (sort === 'pagaende') {
    rad2 = (
      <p className="text-[13px] font-medium text-sky-400">
        <span className="tabular-nums">{k.kontrollerade} av {k.stationer}</span> stationer kontrollerade, inte avslutad
      </p>
    )
  }

  return (
    <li className="flex items-center gap-2 py-2.5 pl-3.5 pr-2.5 min-w-0" hidden={dold}>
      {sort === 'forsenad' && <span aria-hidden="true" className="self-stretch w-1 rounded-full bg-orange-500 flex-shrink-0" />}
      {sort === 'pagaende' && <span aria-hidden="true" className="self-stretch w-1 rounded-full bg-sky-500 flex-shrink-0" />}
      {(sort === 'dag' || sort === 'utford') && (dag || k.utfordDag) && (
        <Dagblock dag={sort === 'utford' ? (k.utfordDag || dag)! : dag!} idag={idag} gron={sort === 'utford'} />
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-px">
        <p className="text-[15px] font-semibold text-white leading-snug break-words">{k.kund}</p>
        {rad2}
        {meta && <p className="text-[13px] text-slate-400">{meta}{sort === 'pagaende' && dag ? `, bokad ${dag}` : ''}</p>}
        {k.arendetAvslutat && <p className="text-[13px] font-medium text-amber-400">Ärendet är avslutat</p>}
      </div>
      {k.arende && (
        <button
          type="button"
          onClick={() => onOppna(k.arende!.id)}
          className={primar ? RADKNAPP_PRIMAR : RADKNAPP}
          aria-label={`Öppna ärendet för kontrollen hos ${k.kund}`}
        >
          Öppna
        </button>
      )}
      <button type="button" onClick={() => onSchema(p)} className={IKONKNAPP} aria-label="Öppna kundens schema" title="Kundens schema">
        <Icon name="kund.schema" size={20} />
      </button>
    </li>
  )
}
