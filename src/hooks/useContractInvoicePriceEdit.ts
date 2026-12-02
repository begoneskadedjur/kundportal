// src/hooks/useContractInvoicePriceEdit.ts
// Prisjusteringen och prisändringen på en AVTALSFAKTURA i InvoiceDetailModal
// (skisserna Avtalsfaktura med indexering och Redigera priset på
// avtalsfakturan, godkända 2026-12).
//   - useInvoicePriceAdjustment: rutan Prisjustering, en post per avtal
//     (ContractIndexService.getInvoicePriceAdjustment).
//   - useContractInvoicePriceEdit: fältet på premieraden, förhandsbeskedet,
//     motiveringen, bekräftelsen och sparningen (previewInvoicePriceChange och
//     changeInvoicePrice). Bara admin, bara fakturor som inte gått till Fortnox.
//   - carriesAdjustment, indexPulseCell, contractIndexModeText, isPriceNoteRow:
//     rena hjälpare för pulsraden, avtalsrutan och fakturaraderna.
// Utseendet ligger i src/components/admin/invoicing/ContractInvoicePriceEditor.tsx.
// Engångsärendenas redigering är en egen hook (useCaseInvoicePriceEdit).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import type { InvoiceItem, InvoiceWithItems } from '../types/invoice'
import { formatPriceInput, parsePriceInput, roundOre } from '../shared/caseInvoicePriceEdit'
import { EDITABLE_STATUSES } from '../shared/contractInvoiceMatch'
import { formatIndexPercent, formatKr, monthText } from '../shared/contractIndexation'
import { ContractDraftSync } from '../services/contractDraftSync'
import {
  ContractIndexService,
  type InvoicePriceAdjustmentInfo,
  type InvoicePriceChangeContext,
} from '../services/contractIndexService'

type ContractInvoiceFields = InvoiceWithItems & { contract_invoice_kind?: string | null }

/** Fakturaradens line_kind (finns i databasen men inte i InvoiceItem-typen). */
export const itemLineKind = (item: InvoiceItem): string | null =>
  (item as InvoiceItem & { line_kind?: string | null }).line_kind ?? null

const isPremiumContractInvoice = (invoice: InvoiceWithItems | null): invoice is ContractInvoiceFields =>
  !!invoice &&
  invoice.invoice_type === 'contract' &&
  ((invoice as ContractInvoiceFields).contract_invoice_kind ?? 'premium') === 'premium'

// ---------------------------------------------------------------------------
// Hjälpare för pulsraden, avtalsrutan och fakturaraderna

const signedPercent = (n: number) => `${n > 0 ? '+' : ''}${formatIndexPercent(n)} %`

/** Fakturan bär en prisjustering för avtalet (steg på avtalsdagen eller ett som läggs in). */
export function carriesAdjustment(info: InvoicePriceAdjustmentInfo): boolean {
  const r = info.result
  if (!info.applies || !r) return false
  if (r.state !== 'already_done' && r.state !== 'manual_done' && r.state !== 'apply') return false
  return info.percent != null && info.percent !== 0 && info.newPrice.annual != null
}

/** Hur priset justerades: "enligt AKI", "manuellt" eller "manuellt pris". */
function adjustmentHow(info: InvoicePriceAdjustmentInfo): string {
  const step = info.result?.existingStep ?? null
  if (step?.event_type === 'adjustment') return 'manuellt pris'
  if (step?.source === 'auto_index' || (!step && info.settings.index_mode === 'aki')) return 'enligt AKI'
  return 'manuellt'
}

/**
 * Raden när utkastet väntar på index: "Väntar på index: AKI för juli 2026 är
 * inte publicerat än. Fakturan räknas om när värdet kommer." null annars.
 */
export function waitingForIndexText(info: InvoicePriceAdjustmentInfo): string | null {
  if (!info.waitingForIndex) return null
  const idx = info.index
  const r = info.result
  const from = idx?.fromMonth ?? r?.fromMonth ?? null
  const to = idx?.toMonth ?? r?.toMonth ?? null
  const fromMissing = (idx?.fromValue ?? r?.fromValue ?? null) == null
  const toMissing = (idx?.toValue ?? r?.toValue ?? null) == null
  const months = [fromMissing ? from : null, toMissing ? to : null].filter((m): m is string => !!m)
  const list = months.length > 0 ? months : to ? [to] : []
  const what = list.length > 0 ? `AKI för ${list.map(monthText).join(' och ')} är inte ${list.length > 1 ? 'publicerade' : 'publicerat'} än` : 'AKI är inte publicerat än'
  return `Väntar på index: ${what}. Fakturan räknas om när värdet kommer.`
}

/** Pulsradens cell Indexering, null när fakturan inte bär någon prisjustering eller väntar på index. */
export function indexPulseCell(infos: InvoicePriceAdjustmentInfo[]): { value: string; sub: string; warn?: boolean } | null {
  if (infos.some(i => i.waitingForIndex)) {
    return { value: 'väntar på index', sub: 'räknas om när värdet kommer', warn: true }
  }
  const carrying = infos.filter(carriesAdjustment)
  if (carrying.length === 0) return null
  if (carrying.length > 1) return { value: `${carrying.length} avtal justeras`, sub: 'se Prisjustering' }
  const info = carrying[0]
  const before = info.previousYear?.annual ?? info.result?.priceBefore ?? null
  const after = info.newPrice.annual as number
  return {
    value: `${signedPercent(info.percent as number)} ${adjustmentHow(info)}`,
    sub: before != null ? `${formatKr(before)} till ${formatKr(after)}` : `nytt pris ${formatKr(after)}`,
  }
}

/** Läget för avtalsrutan i högerkolumnen: "Följer AKI", flera avtal med olika lägen kommaseparerade. */
export function contractIndexModeText(infos: InvoicePriceAdjustmentInfo[]): { text: string; aki: boolean } | null {
  if (infos.length === 0) return null
  const labels = [...new Set(infos.map(i => i.modeLabel))]
  return { text: labels.join(', '), aki: infos.some(i => i.settings.index_mode === 'aki') }
}

/** Textraden om prisjusteringen (line_kind index_note) som ska visas som text under premieraden. */
export function isPriceNoteRow(item: InvoiceItem, infos: InvoicePriceAdjustmentInfo[]): boolean {
  if (itemLineKind(item) !== 'index_note') return false
  const text = (item.article_name ?? '').trim()
  if (infos.some(i => i.invoiceText && i.invoiceText.trim() === text)) return true
  return /^(Indexuppräkning|Prisjustering) /.test(text)
}

// ---------------------------------------------------------------------------
// Rutan Prisjustering

export function useInvoicePriceAdjustment(invoice: InvoiceWithItems | null): {
  infos: InvoicePriceAdjustmentInfo[]
  loading: boolean
  /** Utkastet är ändrat för hand och räknas inte om automatiskt (ContractDraftSync, 'hand_edited') */
  handEdited: boolean
} {
  const [infos, setInfos] = useState<InvoicePriceAdjustmentInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [handEdited, setHandEdited] = useState(false)
  const enabled = isPremiumContractInvoice(invoice)
  const invoiceId = invoice?.id ?? null
  // Nya rader eller nytt belopp (efter en sparning eller omräkning): läs om
  const itemsKey = invoice ? `${invoice.subtotal}|${invoice.items.map(i => `${i.id}:${i.total_price}`).join(',')}` : ''

  useEffect(() => {
    if (!enabled || !invoiceId) {
      setInfos([])
      return
    }
    let cancelled = false
    setLoading(true)
    ContractIndexService.getInvoicePriceAdjustment(invoiceId)
      .then(r => { if (!cancelled) setInfos(r) })
      .catch(err => {
        console.warn('[useInvoicePriceAdjustment] Prisjusteringen kunde inte läsas:', err)
        if (!cancelled) setInfos([])
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [enabled, invoiceId, itemsKey])

  // Ändrat för hand: bara avtalsfakturor som kan redigeras. 'unknown' (utan signatur) visas inte.
  const editable =
    !!invoice &&
    invoice.invoice_type === 'contract' &&
    EDITABLE_STATUSES.has(invoice.status) &&
    !invoice.fortnox_document_number
  useEffect(() => {
    setHandEdited(false)
    if (!editable || !invoiceId) return
    let cancelled = false
    ContractDraftSync.getHandEditedFlags([invoiceId])
      .then(m => { if (!cancelled) setHandEdited(m.get(invoiceId) === 'hand_edited') })
      .catch(err => console.warn('[useInvoicePriceAdjustment] Kunde inte läsa om utkastet är ändrat för hand:', err))
    return () => { cancelled = true }
  }, [editable, invoiceId, itemsKey])

  return { infos, loading, handEdited }
}

// ---------------------------------------------------------------------------
// Redigera priset

export interface ContractInvoicePriceEdit {
  /** null = admin får redigera, 'hidden' = ingen redigering visas */
  block: null | 'hidden'
  /** Premieraden kan redigeras: true, eller en kort förklaring varför inte. null = inte en premierad. */
  rowEditable: (item: InvoiceItem) => true | string | null
  /** Raden som är öppen för redigering */
  activeItemId: string | null
  open: (item: InvoiceItem) => void
  /** Stänger fältet om priset inte ändrats */
  closeIfUnchanged: () => void
  inputValue: (item: InvoiceItem) => string
  setInput: (item: InvoiceItem, raw: string) => void
  isChanged: (item: InvoiceItem) => boolean
  isInvalid: (item: InvoiceItem) => boolean
  /** Radens summa exkl. moms med osparat pris */
  rowTotal: (item: InvoiceItem) => number
  dirty: boolean
  hasInvalid: boolean
  draftTotals: { subtotal: number; vat_amount: number; total_amount: number } | null
  /** Förhandsbeskedet för det inmatade priset */
  preview: InvoicePriceChangeContext | null
  previewLoading: boolean
  previewError: string | null
  reason: string
  setReason: (v: string) => void
  /** Motiveringen saknas efter ett försök att spara */
  reasonMissing: boolean
  confirming: boolean
  requestConfirm: () => void
  closeConfirm: () => void
  saving: boolean
  cancel: () => void
  confirm: () => Promise<void>
}

const PREVIEW_DELAY_MS = 350

export function useContractInvoicePriceEdit(args: {
  invoice: InvoiceWithItems | null
  isAdmin: boolean
  onSaved: () => Promise<void> | void
}): ContractInvoicePriceEdit {
  const { invoice, isAdmin, onSaved } = args
  const [activeItemId, setActiveItemId] = useState<string | null>(null)
  const [raw, setRaw] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [reasonMissing, setReasonMissing] = useState(false)
  const [preview, setPreview] = useState<InvoicePriceChangeContext | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const previewSeq = useRef(0)

  const contractInvoice = isPremiumContractInvoice(invoice) ? invoice : null
  const block: null | 'hidden' =
    contractInvoice &&
    isAdmin &&
    EDITABLE_STATUSES.has(contractInvoice.status) &&
    !contractInvoice.fortnox_document_number &&
    !(contractInvoice.invoice_number ?? '').startsWith('F-')
      ? null
      : 'hidden'

  const invoiceId = invoice?.id ?? null
  const itemsKey = invoice?.items.map(i => `${i.id}:${i.total_price}`).join(',') ?? ''

  const reset = useCallback(() => {
    previewSeq.current++
    setActiveItemId(null)
    setRaw(null)
    setReason('')
    setReasonMissing(false)
    setPreview(null)
    setPreviewLoading(false)
    setPreviewError(null)
    setConfirming(false)
  }, [])

  // Ny faktura eller nya rader: släpp osparade värden
  useEffect(() => { reset() }, [invoiceId, itemsKey, reset])

  const activeItem = useMemo(
    () => (activeItemId ? invoice?.items.find(i => i.id === activeItemId) ?? null : null),
    [invoice, activeItemId]
  )

  const rowEditable = useCallback((item: InvoiceItem): true | string | null => {
    if (itemLineKind(item) !== 'premium') return null
    if (Number(item.quantity) !== 1 || Number(item.discount_percent) > 0) {
      return 'Raden har antal eller rabatt. Ändra årspremien i avtalskartan.'
    }
    return true
  }, [])

  const parsed = raw != null ? parsePriceInput(raw) : null
  const original = activeItem ? Number(activeItem.total_price) : null
  const changedValue =
    activeItem && parsed != null && parsed > 0 && original != null && Math.abs(parsed - original) >= 0.005 ? roundOre(parsed) : null
  const invalid = raw != null && (parsed == null || !(parsed > 0))
  const dirty = changedValue != null || invalid

  // Förhandsbeskedet, med kort fördröjning medan man skriver
  useEffect(() => {
    if (!invoiceId || !activeItemId || changedValue == null) {
      previewSeq.current++
      setPreview(null)
      setPreviewLoading(false)
      setPreviewError(null)
      return
    }
    const seq = ++previewSeq.current
    setPreviewLoading(true)
    setPreviewError(null)
    const timer = window.setTimeout(() => {
      ContractIndexService.previewInvoicePriceChange(invoiceId, changedValue, activeItemId)
        .then(ctx => {
          if (seq !== previewSeq.current) return
          setPreview(ctx)
          setPreviewLoading(false)
        })
        .catch(err => {
          if (seq !== previewSeq.current) return
          setPreview(null)
          setPreviewLoading(false)
          setPreviewError(err instanceof Error ? err.message : 'Förhandsbeskedet kunde inte räknas')
        })
    }, PREVIEW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [invoiceId, activeItemId, changedValue])

  const open = useCallback((item: InvoiceItem) => {
    if (block !== null || rowEditable(item) !== true) return
    if (activeItemId && activeItemId !== item.id && dirty) return
    previewSeq.current++
    setActiveItemId(item.id)
    setRaw(formatPriceInput(Number(item.total_price)))
    setPreview(null)
    setPreviewError(null)
    setReasonMissing(false)
  }, [block, rowEditable, activeItemId, dirty])

  const closeIfUnchanged = useCallback(() => {
    if (!dirty && !saving) reset()
  }, [dirty, saving, reset])

  const isChanged = useCallback((item: InvoiceItem) => item.id === activeItemId && changedValue != null, [activeItemId, changedValue])
  const isInvalid = useCallback((item: InvoiceItem) => item.id === activeItemId && invalid, [activeItemId, invalid])

  const inputValue = useCallback((item: InvoiceItem) =>
    item.id === activeItemId && raw != null ? raw : formatPriceInput(Number(item.total_price)), [activeItemId, raw])

  const setInput = useCallback((item: InvoiceItem, value: string) => {
    if (item.id !== activeItemId) return
    setRaw(value)
    setConfirming(false)
  }, [activeItemId])

  const rowTotal = useCallback((item: InvoiceItem) =>
    item.id === activeItemId && changedValue != null ? changedValue : Number(item.total_price), [activeItemId, changedValue])

  const draftTotals = useMemo(() => {
    if (!invoice || !activeItem || changedValue == null) return null
    const delta = changedValue - Number(activeItem.total_price)
    const subtotal = roundOre(Number(invoice.subtotal || 0) + delta)
    const vat_amount = roundOre(Number(invoice.vat_amount || 0) + delta * (Number(activeItem.vat_rate) / 100))
    return { subtotal, vat_amount, total_amount: roundOre(subtotal + vat_amount) }
  }, [invoice, activeItem, changedValue])

  const cancel = useCallback(() => { if (!saving) reset() }, [saving, reset])

  const requestConfirm = useCallback(() => {
    if (block !== null || saving) return
    if (invalid || changedValue == null) {
      toast.error('Skriv ett belopp i kronor, eller avbryt.')
      return
    }
    if (!reason.trim()) {
      setReasonMissing(true)
      return
    }
    if (!preview || previewLoading) {
      toast('Förhandsbeskedet räknas fortfarande. Försök igen om en stund.')
      return
    }
    setConfirming(true)
  }, [block, saving, invalid, changedValue, reason, preview, previewLoading])

  const closeConfirm = useCallback(() => { if (!saving) setConfirming(false) }, [saving])

  const confirm = useCallback(async () => {
    if (!invoice || !activeItemId || changedValue == null || !preview || saving) return
    setSaving(true)
    let result: Awaited<ReturnType<typeof ContractIndexService.changeInvoicePrice>>
    try {
      result = await ContractIndexService.changeInvoicePrice({
        invoiceId: invoice.id,
        newPrice: changedValue,
        reason: reason.trim(),
        itemId: activeItemId,
      })
    } catch (err) {
      const why = err instanceof Error ? err.message.trim().replace(/\.$/, '') : 'Priset kunde inte sparas'
      // Felet kan komma efter att steget skrivits (omräkningen), därför inget löfte om att inget sparades
      toast.error(`Priset kunde inte sparas: ${why}. Kontrollera årspremien i avtalskartan innan du försöker igen.`, { duration: 15000 })
      setSaving(false)
      setConfirming(false)
      return
    }
    reportResult(result, invoice.id)
    reset()
    try {
      await onSaved()
    } finally {
      setSaving(false)
    }
  }, [invoice, activeItemId, changedValue, preview, saving, reason, reset, onSaved])

  return {
    block,
    rowEditable,
    activeItemId,
    open,
    closeIfUnchanged,
    inputValue,
    setInput,
    isChanged,
    isInvalid,
    rowTotal,
    dirty,
    hasInvalid: invalid,
    draftTotals,
    preview,
    previewLoading,
    previewError,
    reason,
    setReason: (v: string) => { setReason(v); if (v.trim()) setReasonMissing(false) },
    reasonMissing,
    confirming,
    requestConfirm,
    closeConfirm,
    saving,
    cancel,
    confirm,
  }
}

/** Ett meddelande om vad som ändrades och, separat, det som inte gick. */
function reportResult(r: Awaited<ReturnType<typeof ContractIndexService.changeInvoicePrice>>, invoiceId: string) {
  const p = r.context.preview
  const from = p.oldAnnual != null ? `från ${formatKr(p.oldAnnual)} ` : ''
  const parts = [`Årspremien i avtalskartan ändrad ${from}till ${formatKr(p.newAnnual)} från ${p.effectiveFrom}`]
  if (r.replacedAutoIndex) parts.push('indexeringen samma dag ersattes')
  const others = r.recalculated.updatedIds.filter(id => id !== invoiceId).length
  if (r.recalculated.updatedIds.includes(invoiceId)) {
    parts.push(others > 0 ? `fakturan och ${others} utkast till räknades om` : 'fakturan räknades om')
  }
  toast.success(`Nytt pris sparat. ${parts.join(', ')}.`, { duration: 9000 })
  if (!r.recalculated.updatedIds.includes(invoiceId)) {
    toast('Priset är sparat i avtalskartan men fakturan räknades inte om. Tryck Uppdatera i fakturan eller planera om avtalet.', { duration: 15000 })
  }
  if (r.recalculated.indexErrors && r.recalculated.indexErrors.length > 0) {
    toast.error(r.recalculated.indexErrors.join(' '), { duration: 12000 })
  }
}
