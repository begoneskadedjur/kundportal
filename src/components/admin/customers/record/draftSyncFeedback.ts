// src/components/admin/customers/record/draftSyncFeedback.ts
// Beskedet efter en ändring i avtalskartan (2026-12-02): utkasten räknas om av
// sig själva (ContractDraftSync), så toasten säger hur många som räknades om
// och vilka som lämnades för att de är ändrade för hand. Fel blir egna
// felrutor. nonAtomicWrites är en intern detalj och visas inte.

import toast from 'react-hot-toast'
import type { DraftSyncItem, DraftSyncResult } from '../../../../services/contractDraftSync'

/** Det som visas, ur ett eller flera DraftSyncResult. */
export interface DraftSyncSummary {
  updatedIds: string[]
  handEdited: DraftSyncItem[]
  errors: string[]
}

/** Slår ihop flera omräkningar (till exempel en per tilläggsbeslut). */
export function mergeDraftSyncs(results: ReadonlyArray<DraftSyncResult | null | undefined>): DraftSyncSummary {
  const updated = new Set<string>()
  const hand = new Map<string, DraftSyncItem>()
  const errors: string[] = []
  for (const r of results) {
    if (!r) continue
    for (const id of r.updatedIds) updated.add(id)
    for (const h of r.handEdited) hand.set(h.invoiceId, h)
    for (const e of r.errors) if (!errors.includes(e)) errors.push(e)
  }
  // Räknades ett utkast om i ett senare anrop är det inte längre lämnat
  for (const id of updated) hand.delete(id)
  return { updatedIds: [...updated], handEdited: [...hand.values()], errors }
}

/** "2 utkast räknades om. 1 utkast är ändrat för hand och räknades inte om (INV-1234)." */
export function draftSyncText(summary: DraftSyncSummary): string {
  const parts: string[] = []
  const n = summary.updatedIds.length
  if (n > 0) parts.push(`${n} utkast räknades om.`)
  const h = summary.handEdited
  if (h.length === 1) {
    const num = h[0].invoiceNumber
    parts.push(`1 utkast är ändrat för hand och räknades inte om${num ? ` (${num})` : ''}.`)
  } else if (h.length > 1) {
    const nums = h.map((x) => x.invoiceNumber).filter((x): x is string => !!x)
    parts.push(`${h.length} utkast är ändrade för hand och räknades inte om${nums.length ? ` (${nums.join(', ')})` : ''}.`)
  }
  return parts.join(' ')
}

/**
 * En toast med anroparens text och omräkningen, felen som egna felrutor.
 * Med lämnade utkast blir toasten en vanlig (inte grön) ruta som står längre.
 */
export function toastWithDraftSync(message: string, sync: DraftSyncResult | DraftSyncSummary | null | undefined) {
  const summary: DraftSyncSummary | null = !sync
    ? null
    : 'reason' in sync
      ? mergeDraftSyncs([sync])
      : sync
  const extra = summary ? draftSyncText(summary) : ''
  const text = [message, extra].filter(Boolean).join(' ')
  if (summary && summary.handEdited.length > 0) toast(text, { duration: 9000 })
  else toast.success(text, { duration: extra ? 7000 : 4000 })
  for (const e of summary?.errors ?? []) toast.error(e)
}
