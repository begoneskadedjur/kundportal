// src/hooks/useCaseInvoicePriceEdit.ts
// Tillståndet för prisredigeringen av en ärendefaktura i InvoiceDetailModal.
// Räkningen ligger i src/shared/caseInvoicePriceEdit.ts, sparningen i
// src/services/caseInvoicePriceService.ts, utseendet i
// src/components/admin/invoicing/CaseInvoicePriceEditor.tsx.

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import type { InvoiceItem, InvoiceWithItems } from '../types/invoice'
import { formatInvoiceAmount } from '../types/invoice'
import {
  CUSTOM_PRICE_ROW_NAME,
  commissionPlanFromPosts,
  draftInvoiceTotals,
  enteredToUnitExVat,
  formatPriceInput,
  parsePriceInput,
  priceEditBlock,
  rowAmounts,
  unitExVatToDisplay,
  type CommissionPlan,
} from '../shared/caseInvoicePriceEdit'
import { CaseInvoicePriceService, type PriceSaveResult } from '../services/caseInvoicePriceService'
import { ProvisionService } from '../services/provisionService'
import { supabase } from '../lib/supabase'
import { COMMISSION_STATUS_CONFIG, type CommissionStatus } from '../types/provision'

export interface CommissionPreview {
  plan: CommissionPlan['kind']
  lockedStatus?: string
  /** Provisionsgränsen när nya beloppet hamnar under den, annars null */
  belowThreshold: number | null
}

export interface CaseInvoicePriceEdit {
  /** null = redigerbar, 'hidden' = visas inte, text = förklaring varför inte */
  block: null | 'hidden' | string
  /** Raden kan redigeras: true, eller en kort förklaring varför inte */
  rowEditable: (item: InvoiceItem) => true | string
  inputValue: (item: InvoiceItem) => string
  setInput: (item: InvoiceItem, raw: string) => void
  /** Ursprungligt pris i rutans enhet (det som stryks över) */
  originalDisplay: (item: InvoiceItem) => number
  isChanged: (item: InvoiceItem) => boolean
  isInvalid: (item: InvoiceItem) => boolean
  /** Radens summa exkl. moms med osparat pris */
  rowTotal: (item: InvoiceItem) => number
  dirty: boolean
  hasInvalid: boolean
  draftTotals: { subtotal: number; vat_amount: number; total_amount: number } | null
  changedRows: Array<{ item: InvoiceItem; oldTotal: number; newTotal: number }>
  /** Rutan visar pris inkl. moms (privatfaktura) */
  inclVat: boolean
  commission: CommissionPreview | null
  /**
   * Ärendets prisfält (private_cases/business_cases.pris) ändras vid sparningen:
   * bara när det står på ärendets gamla summa och summan ändras. null = inte läst än.
   * Teknikerstatistiken läser det fältet och följer bara med när det ändras.
   */
  casePrisChanges: boolean | null
  saving: boolean
  cancel: () => void
  save: () => Promise<void>
}

const isCustomRow = (item: InvoiceItem) => !item.case_billing_item_id && item.article_name === CUSTOM_PRICE_ROW_NAME

export function useCaseInvoicePriceEdit(args: {
  invoice: InvoiceWithItems | null
  canEdit: boolean
  stale: boolean
  actor: { userId: string; name: string } | null
  onSaved: () => Promise<void> | void
}): CaseInvoicePriceEdit {
  const { invoice, canEdit, stale, actor, onSaved } = args
  const [raw, setRaw] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [fixed, setFixed] = useState<Record<string, number>>({})
  const [serviceIdByCbi, setServiceIdByCbi] = useState<Record<string, string | null>>({})
  const [commissionBase, setCommissionBase] = useState<{
    plan: CommissionPlan
    caseSum: number
    minBase: number
    /** Ärendets prisfält (pris), 0 när det är tomt */
    casePris: number
  } | null>(null)

  const block = invoice ? priceEditBlock(invoice, { canEdit, stale }) : 'hidden'
  const inclVat = invoice?.case_type === 'private'
  const invoiceId = invoice?.id ?? null
  const itemsKey = invoice?.items.map(i => `${i.id}:${i.total_price}`).join(',') ?? ''

  // Ny faktura eller nya rader: släpp osparade värden
  useEffect(() => {
    setRaw({})
    setCommissionBase(null)
  }, [invoiceId, itemsKey])

  // Fasta tjänstepriser i kundens prislista (låsta som i prisrutan) och
  // radernas tjänst, bara när redigeringen kan visas
  useEffect(() => {
    if (!invoice || block !== null) return
    let cancelled = false
    const cbiIds = invoice.items.map(i => i.case_billing_item_id).filter(Boolean) as string[]
    ;(async () => {
      const prices = await CaseInvoicePriceService.fixedServicePrices(invoice.customer_id ?? null)
      if (cancelled) return
      setFixed(prices)
      if (cbiIds.length === 0 || Object.keys(prices).length === 0) { setServiceIdByCbi({}); return }
      const { data } = await supabase.from('case_billing_items').select('id, service_id').in('id', cbiIds)
      if (cancelled) return
      setServiceIdByCbi(Object.fromEntries((data ?? []).map(r => [r.id as string, (r.service_id as string | null) ?? null])))
    })().catch(err => console.warn('[useCaseInvoicePriceEdit] Prislistan kunde inte läsas:', err))
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId, itemsKey, block])

  const hasCustomRow = !!invoice?.items.some(isCustomRow)

  const rowEditable = useCallback((item: InvoiceItem): true | string => {
    if (hasCustomRow) {
      return isCustomRow(item) ? true : 'Ärendet har ett anpassat pris, ändra raden Anpassat pris'
    }
    if (!item.case_billing_item_id) return 'Raden kommer inte från ärendets prisrader'
    if ((item as InvoiceItem & { line_kind?: string | null }).line_kind === 'index_note') return 'Textrad utan pris'
    const serviceId = serviceIdByCbi[item.case_billing_item_id]
    if (serviceId && fixed[serviceId] !== undefined) return 'Fast pris i kundens prislista'
    return true
  }, [hasCustomRow, serviceIdByCbi, fixed])

  const display = useCallback((unitExVat: number, vatRate: number) =>
    unitExVatToDisplay(unitExVat, { inclVat, vatRate }), [inclVat])

  const originalDisplay = useCallback((item: InvoiceItem) => display(Number(item.unit_price), Number(item.vat_rate)), [display])

  // Osparade à-priser exkl. moms per fakturarad (bara giltiga och ändrade)
  const drafts = useMemo(() => {
    const out: Record<string, number> = {}
    if (!invoice) return out
    for (const item of invoice.items) {
      const r = raw[item.id]
      if (r == null) continue
      const parsed = parsePriceInput(r)
      if (parsed == null) continue
      if (Math.abs(parsed - originalDisplay(item)) < 0.005) continue
      out[item.id] = enteredToUnitExVat(parsed, { inclVat, vatRate: Number(item.vat_rate) })
    }
    return out
  }, [invoice, raw, inclVat, originalDisplay])

  const isChanged = useCallback((item: InvoiceItem) => drafts[item.id] != null, [drafts])
  const isInvalid = useCallback((item: InvoiceItem) => raw[item.id] != null && parsePriceInput(raw[item.id]) == null, [raw])
  const hasInvalid = !!invoice?.items.some(isInvalid)
  const dirty = Object.keys(drafts).length > 0 || hasInvalid

  const rowTotal = useCallback((item: InvoiceItem) => {
    const d = drafts[item.id]
    return d != null ? rowAmounts(d, Number(item.quantity), Number(item.discount_percent)).total_price : Number(item.total_price)
  }, [drafts])

  const draftTotals = useMemo(() => {
    if (!invoice || Object.keys(drafts).length === 0) return null
    return draftInvoiceTotals(invoice.items, drafts)
  }, [invoice, drafts])

  const changedRows = useMemo(() => (invoice?.items ?? [])
    .filter(i => drafts[i.id] != null)
    .map(item => ({ item, oldTotal: Number(item.total_price), newTotal: rowTotal(item) })), [invoice, drafts, rowTotal])

  // Provisionens läge läses första gången något ändras
  useEffect(() => {
    if (!dirty || commissionBase || !invoice?.case_id || (invoice.case_type !== 'private' && invoice.case_type !== 'business')) return
    let cancelled = false
    const caseId = invoice.case_id
    const caseType = invoice.case_type
    Promise.all([
      ProvisionService.getPostsByCase(caseId),
      CaseInvoicePriceService.caseServiceSum(caseId, caseType),
      ProvisionService.getSettings(),
      CaseInvoicePriceService.casePrisValue(caseId, caseType),
    ])
      .then(([posts, caseSum, settings, casePris]) => {
        if (cancelled) return
        setCommissionBase({
          plan: commissionPlanFromPosts(posts as unknown as Parameters<typeof commissionPlanFromPosts>[0]),
          caseSum,
          minBase: settings.min_commission_base,
          casePris,
        })
      })
      .catch(err => console.warn('[useCaseInvoicePriceEdit] Provisionen kunde inte läsas:', err))
    return () => { cancelled = true }
  }, [dirty, commissionBase, invoice?.case_id, invoice?.case_type])

  const commission = useMemo((): CommissionPreview | null => {
    if (!commissionBase) return null
    const { plan } = commissionBase
    if (plan.kind === 'locked') return { plan: 'locked', lockedStatus: plan.status, belowThreshold: null }
    if (plan.kind === 'none') return { plan: 'none', belowThreshold: null }
    // Anpassat pris ändrar inte radernas summa, som provisionen räknas på
    const delta = changedRows
      .filter(r => !isCustomRow(r.item))
      .reduce((s, r) => s + (r.newTotal - r.oldTotal), 0)
    const newSum = commissionBase.caseSum + delta
    return { plan: 'recalc', belowThreshold: newSum < commissionBase.minBase ? commissionBase.minBase : null }
  }, [commissionBase, changedRows])

  // Samma regel som CaseInvoicePriceService.updateCasePrisIfOld: fältet ändras
  // bara när det står på ärendets gamla summa. Anpassat pris ändrar inte summan.
  const casePrisChanges = useMemo((): boolean | null => {
    if (!commissionBase) return null
    const { casePris, caseSum } = commissionBase
    if (!(casePris > 0) || Math.abs(casePris - caseSum) > 0.005) return false
    const delta = changedRows
      .filter(r => !isCustomRow(r.item))
      .reduce((s, r) => s + (r.newTotal - r.oldTotal), 0)
    return Math.abs(delta) >= 0.005
  }, [commissionBase, changedRows])

  const inputValue = useCallback((item: InvoiceItem) =>
    raw[item.id] ?? formatPriceInput(originalDisplay(item)), [raw, originalDisplay])

  const setInput = useCallback((item: InvoiceItem, value: string) => {
    setRaw(prev => ({ ...prev, [item.id]: value }))
  }, [])

  const cancel = useCallback(() => setRaw({}), [])

  const save = useCallback(async () => {
    if (!invoice || !actor || saving) return
    if (hasInvalid) {
      toast.error('Skriv ett giltigt belopp i kronor, eller avbryt.')
      return
    }
    const changes = Object.entries(drafts).map(([invoiceItemId, newUnitPrice]) => ({ invoiceItemId, newUnitPrice }))
    if (changes.length === 0) { setRaw({}); return }
    setSaving(true)
    let result: PriceSaveResult
    try {
      result = await CaseInvoicePriceService.saveNewPrices(invoice.id, changes, actor)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Priset kunde inte sparas. Ingenting ändrades.', { duration: 12000 })
      setSaving(false)
      return
    }
    setRaw({})
    setCommissionBase(null)
    reportResult(result)
    try {
      await onSaved()
    } finally {
      setSaving(false)
    }
  }, [invoice, actor, saving, hasInvalid, drafts, onSaved])

  return {
    block,
    rowEditable,
    inputValue,
    setInput,
    originalDisplay,
    isChanged,
    isInvalid,
    rowTotal,
    dirty,
    hasInvalid,
    draftTotals,
    changedRows,
    inclVat,
    commission,
    casePrisChanges,
    saving,
    cancel,
    save,
  }
}

const statusLabel = (s: string) =>
  COMMISSION_STATUS_CONFIG[s as CommissionStatus]?.label.toLowerCase() ?? s

/** Ett meddelande om vad som sparats och, separat, varje del som inte gick. */
function reportResult(r: PriceSaveResult) {
  const parts = [`Fakturan ${formatInvoiceAmount(r.oldSubtotal)} till ${formatInvoiceAmount(r.newSubtotal)} exkl. moms`]
  parts.push(r.customPriceUpdated ? 'ärendets anpassade pris ändrat' : 'ärendets prisrader ändrade')
  if (r.casePris === true) parts.push('ärendets pris ändrat')
  if (r.commission.status === 'updated') parts.push('provisionen omräknad')
  toast.success(`Nytt pris sparat. ${parts.join(', ')}.`, { duration: 8000 })

  if (typeof r.casePris === 'string') {
    toast.error(`Ärendets prisfält kunde inte ändras: ${r.casePris}. Fakturan och prisraderna är sparade.`, { duration: 12000 })
  }
  if (r.commission.status === 'locked') {
    toast(`Provisionen räknades inte om. En del av den är redan på väg till utbetalning (${statusLabel(r.commission.postStatus)}).`, { duration: 12000 })
  } else if (r.commission.status === 'failed') {
    toast.error(`Provisionen räknades inte om: ${r.commission.message}. Fakturan och prisraderna är sparade, provisionen har kvar sitt gamla belopp.`, { duration: 15000 })
  }
  if (!r.commentLogged) {
    toast('Prisändringen sparades men kunde inte skrivas i ärendets kommunikation.', { duration: 8000 })
  }
}
