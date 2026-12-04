// src/components/coordinator/manadens-kontroller/hjalp.ts
// Texter, dagar och plombtyper för Månadens kontroller (ingen JSX).

import type { Matt, Post, Ton, Typ } from '../../../services/manadensKontrollerLogik'
import { antalText, dagarMellan } from '../../technician/ny/utrustning/utrustningUi'

export const TEXT: Record<Ton, string> = {
  gron: 'text-[#20c58f]',
  gronsvag: 'text-[#20c58f]',
  orange: 'text-orange-400',
  bla: 'text-sky-400',
  gra: 'text-slate-400',
  gul: 'text-amber-400',
}

export type PlombTyp = 'utford' | 'utfordSenare' | 'forsenad' | 'pagaende' | 'bokad'

export function plombTyp(typ: Typ): PlombTyp | null {
  switch (typ) {
    case 'utford': return 'utford'
    case 'utfordSenare': return 'utfordSenare'
    case 'forsenad':
    case 'inteUtford': return 'forsenad'
    case 'pagaende': return 'pagaende'
    case 'kvar': return 'bokad'
    default: return null
  }
}

export function stationText(n: number): string {
  return n > 0 ? antalText(n, 'station', 'stationer') : 'inga stationer registrerade'
}

/** Ett tal med rätt ord för läget Antal kontroller eller Antal stationer */
export function talText(n: number, matt: Matt, kontrollOrd: [string, string], stationOrd: [string, string]): string {
  return matt === 'stationer' ? antalText(n, stationOrd[0], stationOrd[1]) : antalText(n, kontrollOrd[0], kontrollOrd[1])
}

const VECKODAG = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör']

export function veckodagKort(dag: string): string {
  const [y, m, d] = dag.split('-').map(Number)
  return VECKODAG[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()]
}

/** "idag", "imorgon", "igår" eller veckodagen */
export function kortDag(dag: string, idag: string): string {
  const n = dagarMellan(idag, dag)
  if (n === 0) return 'idag'
  if (n === 1) return 'imorgon'
  if (n === -1) return 'igår'
  return veckodagKort(dag)
}

export function isoVecka(dag: string): number {
  const [y, m, d] = dag.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  const dn = (t.getUTCDay() + 6) % 7
  t.setUTCDate(t.getUTCDate() - dn + 3)
  const forsta = new Date(Date.UTC(t.getUTCFullYear(), 0, 4))
  const fdn = (forsta.getUTCDay() + 6) % 7
  forsta.setUTCDate(forsta.getUTCDate() - fdn + 3)
  return 1 + Math.round((t.getTime() - forsta.getTime()) / (7 * 86_400_000))
}

/** Plombdagarna för remsan, i en fast ordning per dag */
export function plomberPerDag(poster: Post[]): Map<string, PlombTyp[]> {
  const ordning: PlombTyp[] = ['utford', 'utfordSenare', 'pagaende', 'forsenad', 'bokad']
  const m = new Map<string, PlombTyp[]>()
  for (const p of poster) {
    const typ = plombTyp(p.typ)
    if (!typ || !p.plombDag) continue
    const lista = m.get(p.plombDag) ?? []
    lista.push(typ)
    m.set(p.plombDag, lista)
  }
  m.forEach(l => l.sort((a, b) => ordning.indexOf(a) - ordning.indexOf(b)))
  return m
}
