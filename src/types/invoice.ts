// src/types/invoice.ts
// Typer för fakturor (privat/företag direktfakturering)

import type { BillableCaseType, RotRutType } from './caseBilling'

/**
 * Fakturastatus — Fortnox-linjerat flöde
 * pending_approval → ready → draft (utkast i Fortnox) → booked (bokförd i Fortnox) → sent (skickad till kund) → paid
 * cancelled är terminal
 */
export type InvoiceStatus = 'draft' | 'pending_approval' | 'ready' | 'booked' | 'sent' | 'paid' | 'cancelled' | 'overdue'

/**
 * Faktura från databasen
 */
export interface Invoice {
  id: string
  invoice_number: string | null
  case_id: string | null
  case_type: 'private' | 'business' | null
  invoice_type: 'private' | 'business' | 'contract' | 'adhoc'
  customer_id: string | null
  /**
   * Besöket fakturan avser. Sätts BARA när samtliga fakturarader hör till ett och
   * samma besök (delfaktura). En faktura som täcker flera besök, eller vars rader
   * saknar besök, är ärendetäckande och har visit_id = null.
   *
   * Styr DB-triggern handle_invoice_paid: provisionen för ett besök frigörs först
   * när just det besökets faktura betalas.
   */
  visit_id: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  is_historical: boolean

  // Kundinformation
  customer_name: string
  customer_email: string | null
  customer_phone: string | null
  customer_address: string | null
  organization_number: string | null

  // Belopp
  subtotal: number
  vat_amount: number
  total_amount: number

  // Status
  status: InvoiceStatus
  requires_approval: boolean

  // Godkännande (faktureringsansvarig)
  approved_by: string | null
  approved_by_name: string | null

  // Datum
  created_at: string
  approved_at: string | null
  booked_at: string | null
  sent_at: string | null
  paid_at: string | null
  overdue_at: string | null
  due_date: string | null

  notes: string | null
  invoice_marking: string | null

  // ROT/RUT (aggregerat från items)
  rot_rut_type: RotRutType | null
  fastighetsbeteckning: string | null
  /** ROT/RUT i bostadsrätt (3.127.0) */
  brf_org_number?: string | null
  apartment_number?: string | null
  /** Begärt avdrag i hela kronor (portalens uträkning, src/shared/rotRutOffert.ts) */
  rot_rut_asked_amount?: number | null
  /** Avdraget Fortnox räknade fram */
  rot_rut_fortnox_amount?: number | null
  /** Fel vid registreringen av avdraget i Fortnox */
  rot_rut_error?: string | null
  /** Begäran hos Skatteverket, manuell markering */
  rot_rut_claim_status?: 'requested' | 'paid_out' | 'rejected' | null
  rot_rut_claim_date?: string | null

  fortnox_document_number: string | null
  /** Kvar att betala enligt Fortnox (Balance), inklusive Skatteverkets del vid ROT/RUT */
  balance_due?: number | null
  /** Undantagen från betalningsspärren (3.128.0) */
  payment_block_exempt?: boolean | null
  /** Leveransadressen som skickades till Fortnox (ärendets adress), null = ingen */
  delivery_address?: string | null
  /** Märkningen en tilläggsfaktura avser, en faktura per avtal, period, typ och märkning (steg 5, läses inte ännu) */
  marking_key?: string | null
  /** Faktureringsgruppen tilläggsfakturan hör till (contract_addon_billing_groups), null = ingen */
  addon_billing_group_id?: string | null
}

/**
 * Faktura med rader
 */
export interface InvoiceWithItems extends Invoice {
  items: InvoiceItem[]
}

/**
 * Faktura med ärendeinfo
 */
export interface InvoiceWithCase extends Invoice {
  case?: {
    id: string
    title?: string
    case_number?: string
    status?: string
  }
}

/**
 * Fakturarad från databasen
 */
export interface InvoiceItem {
  id: string
  invoice_id: string
  case_billing_item_id: string | null
  article_id: string | null
  article_code: string | null
  article_name: string
  quantity: number
  unit_price: number
  discount_percent: number
  total_price: number
  vat_rate: number
  rot_rut_type: RotRutType | null
  fastighetsbeteckning: string | null
  /** ROT/RUT: timmar till Fortnox. Saknas = radens antal (äldre rader). */
  house_work_hours?: number | null
  /** Enhet: 'timme' = timrad (Per timme i kundens prislista), null/'st' = styck */
  unit?: 'st' | 'timme' | null
  created_at: string
}

/**
 * Input för att skapa faktura
 */
export interface CreateInvoiceInput {
  case_id: string
  case_type: 'private' | 'business'
  customer_name: string
  customer_email?: string
  customer_phone?: string
  customer_address?: string
  organization_number?: string
  due_date?: string
  notes?: string
}

/**
 * Input för att skapa fakturarad
 */
export interface CreateInvoiceItemInput {
  invoice_id: string
  case_billing_item_id?: string
  article_id?: string
  article_code?: string
  article_name: string
  quantity: number
  unit_price: number
  discount_percent?: number
  vat_rate?: number
  rot_rut_type?: RotRutType | null
  fastighetsbeteckning?: string | null
}

/**
 * Filter för att hämta fakturor
 */
export type InvoiceType = 'private' | 'business' | 'contract' | 'adhoc'

/**
 * Härled ärendetyp för en faktura.
 *
 * Avtals- och merförsäljningsfakturor (invoice_type 'contract'/'adhoc') lagras med
 * case_type = null, men deras case_id pekar på cases-tabellen — dvs. 'contract'.
 * Samma regel som DB-triggern handle_invoice_paid använder (coalesce -> 'contract').
 *
 * Returnerar null när typen inte går att härleda; anroparen ska då hoppa över
 * uppslag i stället för att gissa.
 */
export function deriveInvoiceCaseType(
  invoice: { case_type?: BillableCaseType | string | null; invoice_type?: string | null } | null | undefined
): BillableCaseType | null {
  if (!invoice) return null
  if (invoice.case_type) return invoice.case_type as BillableCaseType
  return invoice.invoice_type === 'adhoc' || invoice.invoice_type === 'contract' ? 'contract' : null
}

export interface InvoiceFilters {
  status?: InvoiceStatus | InvoiceStatus[]
  case_type?: 'private' | 'business'
  invoice_type?: InvoiceType | InvoiceType[]
  requires_approval?: boolean
  include_historical?: boolean  // default false — historiska paid-rader filtreras bort
  from_date?: string
  to_date?: string
  search?: string
}

/**
 * Statistik för fakturor
 */
export interface InvoiceStats {
  draft: { count: number; amount: number }
  pending_approval: { count: number; amount: number }
  ready: { count: number; amount: number }
  booked: { count: number; amount: number }
  sent: { count: number; amount: number }
  paid: { count: number; amount: number }
  cancelled: { count: number; amount: number }
  overdue: { count: number; amount: number }
  total: { count: number; amount: number }
}

/**
 * UI-konfiguration för fakturastatus
 */
export const INVOICE_STATUS_CONFIG: Record<InvoiceStatus, {
  label: string
  description: string
  color: string
  bgColor: string
  borderColor: string
  icon: string
}> = {
  draft: {
    label: 'Utkast i Fortnox',
    description: 'Utkast skapat i Fortnox — ej bokfört eller skickat',
    color: 'text-orange-400',
    bgColor: 'bg-orange-500/10',
    borderColor: 'border-orange-500/30',
    icon: 'FileEdit'
  },
  pending_approval: {
    label: 'Kräver godkännande',
    description: 'Väntar på godkännande av faktureringsansvarig',
    color: 'text-amber-400',
    bgColor: 'bg-amber-500/10',
    borderColor: 'border-amber-500/30',
    icon: 'AlertCircle'
  },
  ready: {
    label: 'Redo för Fortnox',
    description: 'Godkänd och redo att skapas som utkast i Fortnox',
    color: 'text-sky-400',
    bgColor: 'bg-sky-500/10',
    borderColor: 'border-sky-500/30',
    icon: 'CheckCircle'
  },
  booked: {
    label: 'Bokförd',
    description: 'Bokförd i Fortnox — redo att skickas till kund',
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
    borderColor: 'border-blue-500/30',
    icon: 'BookCheck'
  },
  sent: {
    label: 'Skickad',
    description: 'Skickad till kund',
    color: 'text-purple-400',
    bgColor: 'bg-purple-500/10',
    borderColor: 'border-purple-500/30',
    icon: 'Send'
  },
  paid: {
    label: 'Betald',
    description: 'Faktura är betald',
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-500/10',
    borderColor: 'border-emerald-500/30',
    icon: 'CheckCheck'
  },
  cancelled: {
    label: 'Makulerad',
    description: 'Faktura har makulerats',
    color: 'text-red-400',
    bgColor: 'bg-red-500/10',
    borderColor: 'border-red-500/30',
    icon: 'XCircle'
  },
  overdue: {
    label: 'Förfallen',
    description: 'Förfallodatum passerat utan betalning',
    color: 'text-red-400',
    bgColor: 'bg-red-500/15',
    borderColor: 'border-red-500/40',
    icon: 'AlertTriangle'
  }
}

/**
 * Generera fakturanummer
 * Format: INV-YYYYMM-XXXX
 */
export const generateInvoiceNumber = (sequenceNumber: number): string => {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const seq = String(sequenceNumber).padStart(4, '0')
  return `INV-${year}${month}-${seq}`
}

/**
 * Formatera fakturabelopp
 */
export const formatInvoiceAmount = (amount: number): string => {
  return new Intl.NumberFormat('sv-SE', {
    style: 'currency',
    currency: 'SEK',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount)
}

/**
 * Formatera fakturadatum
 */
export const formatInvoiceDate = (date: string | null): string => {
  if (!date) return '-'
  return new Date(date).toLocaleDateString('sv-SE')
}

/**
 * Beräkna förfallodatum (30 dagar från nu)
 */
export const calculateDueDate = (daysFromNow: number = 30): string => {
  const date = new Date()
  date.setDate(date.getDate() + daysFromNow)
  return date.toISOString().split('T')[0]
}

/**
 * Kontrollera om faktura är förfallen
 */
export const isInvoiceOverdue = (dueDate: string | null, status: InvoiceStatus): boolean => {
  if (!dueDate || status === 'paid' || status === 'cancelled') return false
  return new Date(dueDate) < new Date()
}

/**
 * Räkna ut summor från fakturarader
 */
export const calculateInvoiceTotals = (items: InvoiceItem[]): {
  subtotal: number
  vat_amount: number
  total_amount: number
} => {
  const subtotal = items.reduce((sum, item) => sum + item.total_price, 0)
  const vat_amount = items.reduce((sum, item) => {
    const itemVat = item.total_price * (item.vat_rate / 100)
    return sum + itemVat
  }, 0)

  return {
    subtotal,
    vat_amount,
    total_amount: subtotal + vat_amount
  }
}
