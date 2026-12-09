// src/types/customerNotes.ts
// Anteckningar på kundkortet (tabellen customer_notes, 2026-12-09). En
// anteckning hör till kunden eller en enhet och valfritt till ett avtal och
// en del, så att den följer trädets urval. Bara admin och koordinator.

export type CustomerNoteKind = 'viktigt' | 'uppfoljning' | 'ovrigt'

export const NOTE_KIND_TEXT: Record<CustomerNoteKind, string> = {
  viktigt: 'Viktigt',
  uppfoljning: 'Uppföljning',
  ovrigt: 'Övrigt',
}

export interface CustomerNote {
  id: string
  customer_id: string
  contract_id: string | null
  part_id: string | null
  kind: CustomerNoteKind
  text: string
  /** ÅÅÅÅ-MM-DD */
  follow_up_date: string | null
  done_at: string | null
  done_by: string | null
  done_by_name: string | null
  created_by: string | null
  created_by_name: string | null
  created_at: string
  updated_at: string
}

/** Var en ny anteckning hamnar: kundraden och valfritt avtal och del. */
export interface CustomerNoteTarget {
  customer_id: string
  contract_id: string | null
  part_id: string | null
}

export interface CustomerNoteInput {
  kind: CustomerNoteKind
  text: string
  follow_up_date: string | null
}
