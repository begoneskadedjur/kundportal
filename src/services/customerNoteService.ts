// src/services/customerNoteService.ts
// Anteckningar på kundkortet (customer_notes). RLS släpper bara in admin och
// koordinator; anteckningar raderas aldrig, de markeras klara.

import { supabase } from '../lib/supabase'
import { toLocalISOStringWithOffset } from '../utils/dateHelpers'
import type { CustomerNote, CustomerNoteInput, CustomerNoteTarget } from '../types/customerNotes'

const COLUMNS =
  'id, customer_id, contract_id, part_id, kind, text, follow_up_date, done_at, done_by, done_by_name, created_by, created_by_name, created_at, updated_at'

export class CustomerNoteService {
  /** Alla anteckningar för kundraderna (kunden och enheterna). */
  static async listFor(customerIds: string[]): Promise<CustomerNote[]> {
    if (customerIds.length === 0) return []
    const { data, error } = await supabase
      .from('customer_notes')
      .select(COLUMNS)
      .in('customer_id', customerIds)
      .order('created_at', { ascending: false })
      .range(0, 999)
    if (error) throw new Error(`Kunde inte hämta anteckningarna: ${error.message}`)
    return (data ?? []) as unknown as CustomerNote[]
  }

  static async create(target: CustomerNoteTarget, input: CustomerNoteInput, actorName: string): Promise<CustomerNote> {
    const { data, error } = await supabase
      .from('customer_notes')
      .insert({
        ...target,
        kind: input.kind,
        text: input.text.trim(),
        follow_up_date: input.follow_up_date || null,
        created_by_name: actorName,
      } as never)
      .select(COLUMNS)
      .single()
    if (error) throw new Error(`Kunde inte spara anteckningen: ${error.message}`)
    return data as unknown as CustomerNote
  }

  static async update(id: string, input: CustomerNoteInput): Promise<void> {
    const { error } = await supabase
      .from('customer_notes')
      .update({ kind: input.kind, text: input.text.trim(), follow_up_date: input.follow_up_date || null } as never)
      .eq('id', id)
    if (error) throw new Error(`Kunde inte spara anteckningen: ${error.message}`)
  }

  /** Klar (done = true) eller öppen igen. */
  static async setDone(id: string, done: boolean, userId: string | null, actorName: string): Promise<void> {
    const patch = done
      ? { done_at: toLocalISOStringWithOffset(), done_by: userId, done_by_name: actorName }
      : { done_at: null, done_by: null, done_by_name: null }
    const { error } = await supabase
      .from('customer_notes')
      .update(patch as never)
      .eq('id', id)
    if (error) throw new Error(`Kunde inte ändra anteckningen: ${error.message}`)
  }
}
