// src/shared/caseInvoicePriceEdit.ts
// Ren räknedel för "Redigera priset på ett engångsärende" i fakturamodalen.
//
// Inga anrop mot databasen här. Tjänsten (caseInvoicePriceService) och
// redigeraren (CaseInvoicePriceEditor) använder samma funktioner så att det
// som visas innan sparning är exakt det som sparas.
//
// Radpriset räknas som i prisrutan (CaseServiceSelector): à-pris exkl. moms,
// rabatten och antalet står kvar, total = à-pris × (1 − rabatt) × antal.

import { calculateDiscountedPrice, calculateTotalPrice } from '../types/caseBilling'

/** Statusar där fakturan ännu inte gått till Fortnox (samma som EDITABLE_STATUSES i generatorn). */
export const PRICE_EDITABLE_STATUSES = ['draft', 'pending_approval', 'ready'] as const

/** Namnet på fakturaraden som bär ett anpassat pris (får aldrig bytas, se isInvoiceStale). */
export const CUSTOM_PRICE_ROW_NAME = 'Anpassat pris'

export interface PriceEditInvoice {
  status: string
  invoice_type: string | null
  case_type: string | null
  case_id: string | null
  fortnox_document_number: string | null
  rot_rut_type?: string | null
  items: Array<{ rot_rut_type?: string | null }>
}

/**
 * Får fakturan prisredigeras? null = ja. 'hidden' = redigeringen visas inte
 * alls (fel sorts faktura eller redan i Fortnox). Annars en kort förklaring som
 * visas ovanför raderna.
 */
export function priceEditBlock(
  invoice: PriceEditInvoice,
  ctx: { canEdit: boolean; stale: boolean }
): null | 'hidden' | string {
  const type = invoice.invoice_type ?? 'case'
  if (type !== 'case' && type !== 'partial') return 'hidden'
  if (invoice.case_type !== 'private' && invoice.case_type !== 'business') return 'hidden'
  if (!invoice.case_id) return 'hidden'
  if (!(PRICE_EDITABLE_STATUSES as readonly string[]).includes(invoice.status)) return 'hidden'
  if (invoice.fortnox_document_number) return 'hidden'
  if (!ctx.canEdit) return 'hidden'
  if (invoice.rot_rut_type || invoice.items.some(i => !!i.rot_rut_type)) {
    return 'Fakturan har ROT/RUT-avdrag och priset kan inte ändras här, avdraget räknas på arbetskostnaden. Ändra priset i ärendet under Pris och fakturering och spara ärendet.'
  }
  if (ctx.stale) {
    return 'Fakturan är inaktuell. Uppdatera den först, sedan kan priset ändras.'
  }
  return null
}

/** Avrundning till ören. */
export function roundOre(n: number): number {
  return Math.round(n * 100) / 100
}

/** Hårt mellanslag och smalt hårt mellanslag (tusentalsavgränsare i sv-SE). */
const NBSP_LIKE = new RegExp(`[${String.fromCharCode(0xa0, 0x202f)}]`, 'g')

/**
 * Läser ett belopp som det skrivs i rutan: "1 590", "1590,50", "1 590 kr".
 * null = inte ett giltigt belopp (tomt, text, negativt).
 */
export function parsePriceInput(raw: string): number | null {
  const cleaned = raw
    .replace(/kr/gi, '')
    .replace(NBSP_LIKE, ' ')
    .replace(/\s/g, '')
    .replace(',', '.')
  if (cleaned === '' || !/^\d+(\.\d+)?$/.test(cleaned)) return null
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n < 0) return null
  return roundOre(n)
}

/** Belopp som visas i rutan: "1 590" eller "1 590,50". */
export function formatPriceInput(n: number): string {
  return new Intl.NumberFormat('sv-SE', {
    minimumFractionDigits: Number.isInteger(roundOre(n)) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n)
}

/**
 * Rutans belopp till à-pris exkl. moms. Privatfakturor visar priset inkl. moms
 * i modalen, då skrivs det också in inkl. moms och räknas tillbaka här.
 */
export function enteredToUnitExVat(entered: number, opts: { inclVat: boolean; vatRate: number }): number {
  if (!opts.inclVat) return roundOre(entered)
  return roundOre(entered / (1 + opts.vatRate / 100))
}

/** à-pris exkl. moms till det som visas i rutan. */
export function unitExVatToDisplay(unitExVat: number, opts: { inclVat: boolean; vatRate: number }): number {
  return opts.inclVat ? roundOre(unitExVat * (1 + opts.vatRate / 100)) : roundOre(unitExVat)
}

/** Radens nya belopp, samma räkning som prisrutan i ärendet. */
export function rowAmounts(unitPrice: number, quantity: number, discountPercent: number) {
  const discounted = calculateDiscountedPrice(unitPrice, Number(discountPercent || 0))
  const total = calculateTotalPrice(discounted, Number(quantity || 0))
  return { unit_price: roundOre(unitPrice), discounted_price: roundOre(discounted), total_price: roundOre(total) }
}

export interface DraftableInvoiceItem {
  id: string
  quantity: number
  unit_price: number
  discount_percent: number
  total_price: number
  vat_rate: number
}

/**
 * Fakturans summor med osparade radpriser. drafts: fakturaradens id → nytt
 * à-pris exkl. moms. Samma summering som calculateInvoiceTotals.
 */
export function draftInvoiceTotals(items: DraftableInvoiceItem[], drafts: Record<string, number>) {
  let subtotal = 0
  let vat = 0
  for (const item of items) {
    const draft = drafts[item.id]
    const total = draft != null
      ? rowAmounts(draft, item.quantity, item.discount_percent).total_price
      : Number(item.total_price || 0)
    subtotal += total
    vat += total * (Number(item.vat_rate || 0) / 100)
  }
  return { subtotal: roundOre(subtotal), vat_amount: roundOre(vat), total_amount: roundOre(subtotal + vat) }
}

export interface PostLike {
  technician_id: string
  technician_name: string
  technician_email: string | null
  share_percentage: number
  deductions: number
  notes: string | null
  status: string
  case_title: string | null
  case_number: string | null
}

export type CommissionPlan =
  | { kind: 'none' }
  | { kind: 'locked'; status: string }
  | {
      kind: 'recalc'
      shares: Array<{ technician_id: string; technician_name: string; technician_email?: string; share_percentage: number }>
      deductions: number
      notes: string | undefined
      caseTitle: string | undefined
      caseNumber: string | undefined
    }

/**
 * Hur ärendets provision ska räknas om, ur de poster som finns.
 *
 * - Inga poster: ingen provision att räkna om.
 * - Någon post har lämnat pending_invoice: rörs inte (på väg till eller redan
 *   utbetald). Hela omräkningen hoppas över, som upsertPostsForVisits gör.
 * - Annars samma underlag som ärendemodalen förifyller: teknikerna och deras
 *   andelar. Med provision per besök finns en post per besök och tekniker, så
 *   andelarna tas en gång per tekniker. Avdraget ligger bara på första
 *   besökets poster, därför det största värdet.
 */
export function commissionPlanFromPosts(posts: PostLike[]): CommissionPlan {
  const live = posts.filter(p => p.status !== 'cancelled')
  if (live.length === 0) return { kind: 'none' }
  const locked = live.find(p => p.status !== 'pending_invoice')
  if (locked) return { kind: 'locked', status: locked.status }

  const byTech = new Map<string, PostLike>()
  for (const p of live) if (!byTech.has(p.technician_id)) byTech.set(p.technician_id, p)
  const shares = Array.from(byTech.values()).map(p => ({
    technician_id: p.technician_id,
    technician_name: p.technician_name,
    ...(p.technician_email ? { technician_email: p.technician_email } : {}),
    share_percentage: Number(p.share_percentage),
  }))
  const deductions = live.reduce((m, p) => Math.max(m, Number(p.deductions || 0)), 0)
  const first = live[0]
  return {
    kind: 'recalc',
    shares,
    deductions,
    notes: live.find(p => p.notes)?.notes ?? undefined,
    caseTitle: first.case_title ?? undefined,
    caseNumber: first.case_number ?? undefined,
  }
}
