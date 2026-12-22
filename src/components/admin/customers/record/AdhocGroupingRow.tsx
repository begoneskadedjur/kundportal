// src/components/admin/customers/record/AdhocGroupingRow.tsx
// "Ärenden faktureras: per ärende / samlat per månad"
// (customers.adhoc_invoice_grouping), steg 12 i
// docs/planer/avtalsar-exakt-arsdag-teknik.md. Samma värde som
// BillingSettingsModal skriver.
//
// Kundkort 3, etapp 11: valet finns på ett ställe. Så faktureras kunden
// (Fakturering och intäkter) visar det som regeln Ärenden utöver avtalet
// (bara valet, utanEtikett). Avtalets faktureringsregler
// (kundkort2/FaktureringsRegler.tsx) visar raden bara när avtalets kundrad
// är en annan än kunden. ContractBillingModePanel visar inte längre ett eget val.

import { useState } from 'react'
import toast from 'react-hot-toast'
import {
  ADHOC_GROUPING_LABEL,
  CustomerBillingService,
  adhocGroupingOf,
  type AdhocInvoiceGrouping,
} from '../../../../services/customerBillingService'
import { MedTips } from './kundkort2/ui'
import { AVTAL_HJALP } from './kundkort2/installningarHjalp'

interface Props {
  customerId: string
  value: string | null | undefined
  canEdit: boolean
  className?: string
  /** Bara valet, utan etikett och utan <dt>/<dd> (en regel i Så faktureras kunden) */
  utanEtikett?: boolean
  onSaved?: () => void | Promise<void>
}

export default function AdhocGroupingRow({ customerId, value, canEdit, className = '', utanEtikett = false, onSaved }: Props) {
  const current = adhocGroupingOf(value)
  const [saving, setSaving] = useState(false)

  const change = async (next: AdhocInvoiceGrouping) => {
    if (next === current) return
    setSaving(true)
    try {
      await CustomerBillingService.setAdhocGrouping(customerId, next)
      toast.success(`Ärenden faktureras nu ${ADHOC_GROUPING_LABEL[next]}.`)
      await onSaved?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara ärendefaktureringen')
    } finally {
      setSaving(false)
    }
  }

  const val = canEdit ? (
    <select
      value={current}
      disabled={saving}
      onChange={(e) => void change(e.target.value as AdhocInvoiceGrouping)}
      className={
        utanEtikett
          ? 'h-11 sm:h-9 max-w-full px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-[#20c58f] disabled:opacity-50'
          : 'max-w-full bg-transparent border-0 border-b border-dotted border-slate-600 rounded-none px-0 py-0.5 text-sm text-slate-100 focus:ring-0 focus:border-[#20c58f] disabled:opacity-50'
      }
      aria-label="Ärenden faktureras"
    >
      <option value="per_case">{ADHOC_GROUPING_LABEL.per_case}</option>
      <option value="monthly_batch">{ADHOC_GROUPING_LABEL.monthly_batch}</option>
    </select>
  ) : (
    <span className="text-slate-100">{ADHOC_GROUPING_LABEL[current]}</span>
  )

  if (utanEtikett) return <span className={`inline-flex min-w-0 text-sm ${className}`}>{val}</span>

  return (
    // En faktarad (samma uttryck som Fakta i kundkortet, står i en <dl>)
    <div className={`flex items-center gap-3 py-1.5 min-w-0 text-sm ${className}`}>
      <dt className="w-36 shrink-0 text-slate-500">
        <MedTips hjalp={AVTAL_HJALP.arendenFaktureras} etikett="Ärenden faktureras">
          <span>Ärenden faktureras</span>
        </MedTips>
      </dt>
      <dd className="min-w-0">{val}</dd>
    </div>
  )
}
