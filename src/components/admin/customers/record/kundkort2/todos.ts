// src/components/admin/customers/record/kundkort2/todos.ts
// "Att göra" för kundkortet: arbetslistans uppgifter (contract_work_items) och
// det trädet ser (enhet utan schema, ej etablerad). Ren funktion, testbar.

import { WORK_ITEM_TITLE, sortWorkItems, type ContractWorkItem } from '../../../../../shared/contractWorkItems'
import type { TreeContract } from './selection'

export interface TodoItem {
  key: string
  rubrik: string
  text: string
  /** Arbetslistans uppgift (öppnas i kundkortet: beslutsrutan, uppgiftsrutan, fakturakontrollen eller Fakturering i inställningarna) eller en enhet i trädet */
  workItem?: ContractWorkItem
  unitId?: string
  /** Förfallen uppföljning i Anteckningar (notes.ts) */
  noteId?: string
  contractId: string | null
}

/**
 * Uppgifterna för ett avtal, begränsade till enheterna i urvalet (null = alla
 * i avtalet). Arbetslistans rader först i dess ordning, sedan trädets.
 */
export function buildTodos(
  tc: TreeContract,
  workItems: ContractWorkItem[],
  unitIds: Set<string> | null
): TodoItem[] {
  const inUnits = (id: string | null | undefined) => !unitIds || (!!id && unitIds.has(id))
  const contractUnitIds = new Set(tc.units.map((u) => u.unitId))
  if (tc.contract.customer_id) contractUnitIds.add(tc.contract.customer_id)

  const out: TodoItem[] = []
  for (const w of sortWorkItems(workItems)) {
    const belongs = w.contract_id ? w.contract_id === tc.contract.id : contractUnitIds.has(w.unit_id ?? '')
    if (!belongs) continue
    if (unitIds && !inUnits(w.unit_id)) continue
    out.push({
      key: `w:${w.kind}:${w.contract_id ?? ''}:${w.unit_id ?? ''}:${w.invoice_id ?? ''}:${w.case_id ?? ''}:${(w.station_ids ?? []).join(',')}`,
      rubrik: w.unit_name ? `${WORK_ITEM_TITLE[w.kind]}, ${w.unit_name}` : WORK_ITEM_TITLE[w.kind],
      text: w.instruction,
      workItem: w,
      unitId: w.unit_id ?? undefined,
      contractId: w.contract_id,
    })
  }
  for (const u of tc.units) {
    if (!inUnits(u.unitId)) continue
    if (u.todos.includes('etablering')) {
      out.push({
        key: `e:${u.unitId}`,
        rubrik: `${u.name} är inte etablerad`,
        text: 'Ingår i avtalet men saknar stationer.',
        unitId: u.unitId,
        contractId: tc.contract.id,
      })
    } else if (u.todos.includes('schema')) {
      out.push({
        key: `s:${u.unitId}`,
        rubrik: `${u.name} saknar schema`,
        text: 'Enheten har kontroller enligt takt men inget aktivt schema.',
        unitId: u.unitId,
        contractId: tc.contract.id,
      })
    }
  }
  if (!unitIds || inUnits(tc.contract.customer_id)) {
    if (tc.ownTodos.includes('schema')) {
      out.push({ key: `s:own:${tc.contract.id}`, rubrik: 'Avtalet saknar schema', text: 'Inget aktivt schema för kontrollerna.', contractId: tc.contract.id })
    }
    if (tc.ownTodos.includes('etablering')) {
      out.push({ key: `e:own:${tc.contract.id}`, rubrik: 'Inte etablerad', text: 'Kunden saknar stationer.', contractId: tc.contract.id })
    }
  }
  return out
}
