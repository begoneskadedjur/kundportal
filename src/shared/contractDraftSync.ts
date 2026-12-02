// src/shared/contractDraftSync.ts
// "Håll avtalets utkast i fas" (2026-12-02): beslutet per utkast. Ren modul
// utan supabase. Den läsande och skrivande delen ligger i
// src/shared/contractDraftSyncRunner.ts och tar klienten som argument, så att
// webben (ContractDraftSync), nattjobbet och aviseringsjobbet kör samma kod.
//
// Reglerna (beslut 2026-12-02):
// - Bara redigerbara utkast (draft, pending_approval, ready) utan
//   Fortnox-nummer och som inte är F-importer räknas om. Inget skapas, inget
//   tas bort, ingen koppling mot Fortnox.
// - Ett utkast vars belopp redan stämmer med planen rörs inte.
// - Utkast med signatur (invoices.generated_signature): orört om nuvarande
//   rader stämmer med signaturen (märkning och anteckning ingår inte), annars ändrat för
//   hand och lämnas.
// - Utkast utan signatur (skrivna före 3.134): orört bara om beloppen exakt
//   motsvarar vad generatorn hade gett före ändringen (baseline), eller om
//   skillnaden mot planen bara ligger i tilläggsraderna (nattjobbets regel för
//   antalet tilläggsstationer sedan steg 11). Annars lämnas det och märks.
// - Hellre ett utkast som väntar på ett val än ett som skrivs över fel.

import { EDITABLE_STATUSES } from './contractInvoiceMatch'
import { amountSignature, differsOnlyInEquipment, matchesSignature, type SignatureMeta, type SignatureRow } from './draftSignature'

export type DraftSyncAction =
  /** Beloppen stämmer redan med planen */
  | 'unchanged'
  /** Orört och skiljer sig från planen: räknas om */
  | 'update'
  /** Ändrat för hand: lämnas och märks */
  | 'hand_edited'
  /** Skickat, Fortnox-nummer, F-import eller annan status: rörs aldrig */
  | 'locked'
  /** Ingen motsvarande period i planen (strukturbyte, Planera fakturor avgör) */
  | 'no_plan'

/** Hur ett utkast bedömdes som orört. */
export type UntouchedBy = 'signature' | 'baseline' | 'equipment_only' | 'unsigned_send'

export interface DraftSyncInvoice {
  status: string | null
  fortnox_document_number?: string | null
  invoice_number?: string | null
  is_consolidated?: boolean | null
  generated_signature?: string | null
  invoice_marking?: string | null
  notes?: string | null
}

export interface DraftSyncInput {
  invoice: DraftSyncInvoice
  /** Fakturans rader som de ligger nu */
  currentRows: ReadonlyArray<SignatureRow>
  /** Planens rader för perioden, null när planen saknar perioden */
  targetRows: ReadonlyArray<SignatureRow> | null
  /** Planens rader före ändringen (utkast utan signatur), null = okänd */
  baselineRows?: ReadonlyArray<SignatureRow> | null
  /**
   * Sändningen (refreshContractInvoiceBeforeSend): ett utkast per avtal UTAN
   * signatur räknas om som före 3.134, så att inget går till Fortnox på gammalt
   * pris. Bara utkast med signatur som inte stämmer räknas som ändrade för hand.
   */
  unsignedIsUntouched?: boolean
}

export interface DraftSyncDecision {
  action: DraftSyncAction
  /** Förklaring på svenska */
  reason: string
  untouchedBy?: UntouchedBy
  /** Utkastet var godkänt (ready) och går tillbaka till kräver godkännande */
  resetsApproval?: boolean
}

/** Är fakturan låst för automatisk omräkning (samma regel som isLockedInvoice)? */
export function isDraftLocked(inv: Pick<DraftSyncInvoice, 'status' | 'fortnox_document_number' | 'invoice_number'>): boolean {
  return !!inv.fortnox_document_number || (inv.invoice_number ?? '').startsWith('F-') || !EDITABLE_STATUSES.has(inv.status ?? 'draft')
}

/** Är utkastet ändrat för hand? null = går inte att avgöra (ingen signatur). */
export function handEditedBySignature(
  inv: Pick<DraftSyncInvoice, 'generated_signature' | 'invoice_marking' | 'notes'>,
  rows: ReadonlyArray<SignatureRow>
): boolean | null {
  if (!inv.generated_signature) return null
  const meta: SignatureMeta = { invoice_marking: inv.invoice_marking ?? null, notes: inv.notes ?? null }
  return !matchesSignature(inv.generated_signature, rows, meta)
}

/** Beslutet för ett utkast. */
export function decideDraftSync(input: DraftSyncInput): DraftSyncDecision {
  const inv = input.invoice
  if (isDraftLocked(inv)) {
    return {
      action: 'locked',
      reason: inv.fortnox_document_number || (inv.invoice_number ?? '').startsWith('F-') ? 'Fakturan finns i Fortnox' : 'Fakturan är inte ett redigerbart utkast',
    }
  }
  const target = input.targetRows
  if (!target || target.length === 0) return { action: 'no_plan', reason: 'Planen har ingen motsvarande period, välj i Planera fakturor' }
  const opts = { withContract: inv.is_consolidated === true }
  if (amountSignature(input.currentRows, opts) === amountSignature(target, opts)) return { action: 'unchanged', reason: 'Stämmer med planen' }
  const resetsApproval = inv.status === 'ready'

  const bySignature = handEditedBySignature(inv, input.currentRows)
  if (bySignature === false) return { action: 'update', reason: 'Orört utkast, räknas om', untouchedBy: 'signature', resetsApproval }
  if (bySignature === true) return { action: 'hand_edited', reason: 'Utkastet är ändrat för hand' }

  // Sändningen: utkast utan signatur räknas om som förut (inte samlade fakturor)
  if (input.unsignedIsUntouched && !opts.withContract) {
    return { action: 'update', reason: 'Utkast utan signatur räknas om före sändning, som förut', untouchedBy: 'unsigned_send', resetsApproval }
  }
  // Utan signatur: bara säkra fall räknas om
  if (input.baselineRows && input.baselineRows.length > 0 && amountSignature(input.currentRows, opts) === amountSignature(input.baselineRows, opts)) {
    return { action: 'update', reason: 'Utkastet motsvarar planen före ändringen, räknas om', untouchedBy: 'baseline', resetsApproval }
  }
  if (!opts.withContract && differsOnlyInEquipment(input.currentRows, target)) {
    return { action: 'update', reason: 'Bara tilläggsraderna skiljer, räknas om', untouchedBy: 'equipment_only', resetsApproval }
  }
  return { action: 'hand_edited', reason: 'Utkastet skiljer sig från planen och har ingen signatur, kontrollera i Planera fakturor' }
}

/** Svenska etiketter för gränssnittet. */
export const DRAFT_SYNC_ACTION_LABEL: Record<DraftSyncAction, string> = {
  unchanged: 'Stämmer med avtalet',
  update: 'Räknas om',
  hand_edited: 'Ändrat för hand',
  locked: 'Låst',
  no_plan: 'Väntar på val i Planera fakturor',
}
