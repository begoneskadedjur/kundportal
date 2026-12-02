// src/shared/draftSignature.ts
// Signaturen på ett genererat avtalsutkast (2026-12-02). Ren modul utan
// supabase, delas av webben (ContractInvoiceGenerator, ContractDraftSync),
// nattjobbet, aviseringsjobbet och signeringen.
//
// Varje gång generatorn, nattjobbet eller signeringen skriver raderna på ett
// avtalsutkast sparas signaturen av det som skrevs i invoices.generated_signature.
// Stämmer fakturans nuvarande rader inte med signaturen har någon ändrat
// utkastet för hand, och all automatisk omräkning lämnar det. Märkning och
// anteckning ingår inte: de får ändras i fakturamodalen utan att utkastet
// räknas som ändrat. Vägar som redigerar för hand (fakturamodalen,
// InvoiceService.regenerateInvoiceItems, borttagning av ett avtals rader på en
// samlad faktura) skriver aldrig signaturen, så att ändringen syns.
//
// Signaturen är oberoende av radernas ordning (PostgREST lämnar ordningen
// öppen) och räknar belopp på hela ören.

/** Fälten på en fakturarad som signaturen läser (invoice_items eller InvoiceRowSpec). */
export interface SignatureRow {
  contract_id?: string | null
  line_kind?: string | null
  article_code?: string | null
  article_name?: string | null
  quantity?: number | string | null
  unit_price?: number | string | null
  total_price?: number | string | null
  vat_rate?: number | string | null
  discount_percent?: number | string | null
}

/** Märkning och anteckning som generatorn skriver på fakturan. */
export interface SignatureMeta {
  invoice_marking?: string | null
  notes?: string | null
}

export const DRAFT_SIGNATURE_VERSION = 'v1'

const cents = (v: unknown): string => {
  const n = Number(v ?? 0)
  return String(Math.round((Number.isFinite(n) ? n : 0) * 100))
}

const text = (v: unknown): string => (v == null ? '' : String(v).trim())

/** En rad som text: radtyp, avtal, artikel, text, antal, à-pris, summa, moms, rabatt. */
export function signatureRowKey(r: SignatureRow): string {
  return [
    text(r.contract_id),
    text(r.line_kind),
    text(r.article_code),
    text(r.article_name),
    cents(r.quantity),
    cents(r.unit_price),
    cents(r.total_price),
    cents(r.vat_rate ?? 25),
    cents(r.discount_percent ?? 0),
  ].join('|')
}

/**
 * Den kanoniska texten bakom signaturen: bara de sorterade raderna. Märkning
 * och anteckning ingår inte (sedan 2026-12-02): den som ändrar dem i
 * fakturamodalen gör inte utkastet ändrat för hand. meta tas emot men läses inte.
 */
export function signatureText(rows: ReadonlyArray<SignatureRow>, meta: SignatureMeta = {}): string {
  void meta
  return [...rows.map(signatureRowKey).sort()].join('\n')
}

/** cyrb53, en snabb icke-kryptografisk hash (53 bitar). Två frön ger 106 bitar. */
function cyrb53(str: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

/** Signaturen som sparas i invoices.generated_signature: 'v1:' + 28 hextecken. */
export function draftSignature(rows: ReadonlyArray<SignatureRow>, meta: SignatureMeta = {}): string {
  const s = signatureText(rows, meta)
  return `${DRAFT_SIGNATURE_VERSION}:${cyrb53(s, 1)}${cyrb53(s, 2)}`
}

/** Stämmer fakturans rader, märkning och anteckning med den sparade signaturen? */
export function matchesSignature(stored: string | null | undefined, rows: ReadonlyArray<SignatureRow>, meta: SignatureMeta = {}): boolean {
  return !!stored && stored === draftSignature(rows, meta)
}

// ---------------------------------------------------------------------------
// Beloppsjämförelse (vad omräkningen bryr sig om)

const isEquipmentKind = (k: string | null | undefined) => k === 'equipment_annual' || k === 'equipment_monthly'

/**
 * Radernas belopp som text, oberoende av ordning: radtyp, summa på ören och
 * antal (samma jämförelse som nattjobbets tilläggsomräkning sedan steg 11).
 * withContract tar med avtalet (samlade fakturor, där raderna hör till olika avtal).
 */
export function amountSignature(rows: ReadonlyArray<SignatureRow>, opts: { withContract?: boolean } = {}): string {
  return rows
    .map((r) => `${opts.withContract ? `${text(r.contract_id)}|` : ''}${text(r.line_kind)}|${cents(r.total_price)}|${Number(r.quantity ?? 0)}`)
    .sort()
    .join(';')
}

/** Skiljer sig raderna bara i tilläggsrader (equipment_annual, equipment_monthly)? */
export function differsOnlyInEquipment(
  current: ReadonlyArray<SignatureRow>,
  target: ReadonlyArray<SignatureRow>,
  opts: { withContract?: boolean } = {}
): boolean {
  const fixed = (rows: ReadonlyArray<SignatureRow>) => rows.filter((r) => !isEquipmentKind(r.line_kind))
  return amountSignature(fixed(current), opts) === amountSignature(fixed(target), opts)
}
