// src/components/admin/customers/record/kundkort2/notes.ts
// Anteckningarna på kundkortet: vilka som hör till urvalet i trädet, var en
// ny anteckning hamnar, ordningen, vad som ger orange punkt och vilka
// uppföljningar som blir rader i Att göra. Rena funktioner, testade.

import type { CustomerNote, CustomerNoteTarget } from '../../../../../types/customerNotes'
import { partLabel } from './agreement'
import { findContract, type Selection, type TreeModel } from './selection'
import type { TodoItem } from './todos'

/** Anteckningarna som hör till urvalet. Kunden visar allt, även enheternas. */
export function filterNotes(notes: CustomerNote[], sel: Selection, model: TreeModel, rootId: string): CustomerNote[] {
  if (sel.kind === 'kund') return notes
  if (sel.kind === 'enhet') {
    return notes.filter(
      (n) => n.customer_id === sel.unitId && (!n.contract_id || !sel.contractId || n.contract_id === sel.contractId)
    )
  }
  const tc = findContract(model, sel.contractId)
  if (!tc) return []
  const cid = tc.contract.id
  if (sel.kind === 'avtal') {
    const own = new Set(tc.units.map((u) => u.unitId))
    if (tc.contract.customer_id) own.add(tc.contract.customer_id)
    own.delete(rootId)
    return notes.filter((n) => n.contract_id === cid || (!n.contract_id && own.has(n.customer_id)))
  }
  if (sel.kind === 'del') {
    const part = tc.parts.find((p) => p.part.id === sel.partId)
    const units = new Set((part?.units ?? []).map((u) => u.unitId))
    return notes.filter((n) => {
      if (n.part_id) return n.part_id === sel.partId
      if (n.contract_id && n.contract_id !== cid) return false
      return units.has(n.customer_id)
    })
  }
  // Avrop: enheternas anteckningar utan del
  const units = new Set(tc.avrop.map((u) => u.unitId))
  return notes.filter((n) => !n.part_id && (!n.contract_id || n.contract_id === cid) && units.has(n.customer_id))
}

/**
 * Var en ny anteckning hamnar. Avropet har ingen egen kundrad, där skrivs
 * anteckningen på avtalet eller en enhet (null = ingen ny anteckning här).
 */
export function noteTarget(sel: Selection, model: TreeModel, rootId: string): CustomerNoteTarget | null {
  if (sel.kind === 'kund') return { customer_id: rootId, contract_id: null, part_id: null }
  if (sel.kind === 'enhet') return { customer_id: sel.unitId, contract_id: sel.contractId, part_id: null }
  if (sel.kind === 'avrop') return null
  const tc = findContract(model, sel.contractId)
  if (!tc) return null
  const owner = tc.contract.customer_id ?? rootId
  return { customer_id: owner, contract_id: tc.contract.id, part_id: sel.kind === 'del' ? sel.partId : null }
}

/** Uppföljningsdatum i dag eller tidigare och inte klar. */
export function isOverdue(n: CustomerNote, today: string): boolean {
  return !n.done_at && !!n.follow_up_date && n.follow_up_date <= today
}

/** Ger orange punkt i trädet: viktig och inte klar, eller förfallen uppföljning. */
export function isFlagged(n: CustomerNote, today: string): boolean {
  return (!n.done_at && n.kind === 'viktigt') || isOverdue(n, today)
}

/** Öppna först: viktigt, sedan närmaste uppföljning, sedan nyast. Klara sist, senast klar först. */
export function sortNotes(notes: CustomerNote[]): CustomerNote[] {
  return [...notes].sort((a, b) => {
    if (!!a.done_at !== !!b.done_at) return a.done_at ? 1 : -1
    if (a.done_at && b.done_at) return b.done_at.localeCompare(a.done_at)
    if ((a.kind === 'viktigt') !== (b.kind === 'viktigt')) return a.kind === 'viktigt' ? -1 : 1
    if (a.follow_up_date !== b.follow_up_date) {
      if (!a.follow_up_date) return 1
      if (!b.follow_up_date) return -1
      return a.follow_up_date.localeCompare(b.follow_up_date)
    }
    return b.created_at.localeCompare(a.created_at)
  })
}

/**
 * Var anteckningen sitter, när den är mer precis än urvalet: enhetens namn,
 * delen eller (hos en kund med flera avtal) avtalet. null = samma som urvalet.
 */
export function noteWhere(
  n: CustomerNote,
  sel: Selection,
  model: TreeModel,
  rootId: string,
  names: { unit: (id: string) => string | null; contract: (contractId: string) => string }
): string | null {
  if (sel.kind === 'enhet') return null
  const tc = findContract(model, n.contract_id)
  const owner = tc?.contract.customer_id ?? null
  if (n.customer_id !== rootId && n.customer_id !== owner) return names.unit(n.customer_id)
  if (n.part_id && sel.kind !== 'del') {
    const p = tc?.parts.find((x) => x.part.id === n.part_id)
    if (p) return partLabel(p.part)
  }
  if (tc && sel.kind === 'kund' && model.contracts.length > 1) return names.contract(tc.contract.id)
  return null
}

/** Förfallna uppföljningar som rader i Att göra. */
export function noteTodos(notes: CustomerNote[], today: string, where: (n: CustomerNote) => string | null): TodoItem[] {
  return sortNotes(notes.filter((n) => isOverdue(n, today))).map((n) => {
    const plats = where(n)
    const text = n.text.length > 120 ? `${n.text.slice(0, 117).trimEnd()}...` : n.text
    return {
      key: `n:${n.id}`,
      rubrik: `Uppföljning ${n.follow_up_date}${plats ? `, ${plats}` : ''}`,
      text,
      noteId: n.id,
      contractId: n.contract_id,
    }
  })
}

export interface NoteGroups {
  viktigt: CustomerNote[]
  uppfoljning: CustomerNote[]
  ovrigt: CustomerNote[]
  klara: CustomerNote[]
}

/**
 * Fliken Anteckningar: öppna anteckningar per sort och de klara för sig.
 * Viktigt och Övrigt nyast först (uppföljningsdatum först om det finns),
 * Uppföljning på datum, närmast först. Klara senast klar först.
 */
export function groupNotes(notes: CustomerNote[]): NoteGroups {
  const sorted = sortNotes(notes)
  const open = sorted.filter((n) => !n.done_at)
  return {
    viktigt: open.filter((n) => n.kind === 'viktigt'),
    uppfoljning: open.filter((n) => n.kind === 'uppfoljning'),
    ovrigt: open.filter((n) => n.kind === 'ovrigt'),
    klara: sorted.filter((n) => !!n.done_at),
  }
}

/** Antal öppna anteckningar (fliknamnet "Anteckningar (N)"). */
export function openNoteCount(notes: CustomerNote[] | null): number {
  return (notes ?? []).filter((n) => !n.done_at).length
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** ÅÅÅÅ-MM-DD plus dagar eller månader, räknat i lokal tid (aldrig UTC). */
export function plusDate(day: string, n: number, unit: 'dagar' | 'manader'): string {
  const [y, m, d] = day.split('-').map(Number)
  if (unit === 'dagar') return dateKey(new Date(y, m - 1, d + n))
  // Månad: sista dagen i målmånaden om dagen saknas där (01-31 plus 1 = 02-28)
  const last = new Date(y, m - 1 + n + 1, 0).getDate()
  return dateKey(new Date(y, m - 1 + n, Math.min(d, last)))
}

/** ÅÅÅÅ-MM-DD → Date klockan 12 lokal tid (säkert mot sommartid), null om tomt. */
export function dateFromKey(day: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '')
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null
}

/** Date → ÅÅÅÅ-MM-DD i lokal tid, tom sträng om null. */
export function keyFromDate(d: Date | null): string {
  return d ? dateKey(d) : ''
}
