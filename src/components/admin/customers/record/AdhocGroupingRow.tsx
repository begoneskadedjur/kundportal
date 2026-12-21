// src/components/admin/customers/record/AdhocGroupingRow.tsx
// Kundkortets flik Inställningar: "Ärenden faktureras: per ärende / samlat per
// månad" (customers.adhoc_invoice_grouping), steg 12 i
// docs/planer/avtalsar-exakt-arsdag-teknik.md. Samma värde som avtalskartan
// visar för avrop och som BillingSettingsModal skriver.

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
  onSaved?: () => void | Promise<void>
}

export default function AdhocGroupingRow({ customerId, value, canEdit, className = '', onSaved }: Props) {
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

  return (
    // En faktarad i Inställningar (samma uttryck som Fakta i kundkortet, står i en <dl>)
    <div className={`flex items-center gap-3 py-1.5 min-w-0 text-sm ${className}`}>
      <dt className="w-36 shrink-0 text-slate-500">
        <MedTips hjalp={AVTAL_HJALP.arendenFaktureras} etikett="Ärenden faktureras">
          <span>Ärenden faktureras</span>
        </MedTips>
      </dt>
      <dd className="min-w-0">
        {canEdit ? (
          <select
            value={current}
            disabled={saving}
            onChange={(e) => void change(e.target.value as AdhocInvoiceGrouping)}
            className="max-w-full bg-transparent border-0 border-b border-dotted border-slate-600 rounded-none px-0 py-0.5 text-sm text-slate-100 focus:ring-0 focus:border-[#20c58f] disabled:opacity-50"
            aria-label="Ärenden faktureras"
          >
            <option value="per_case">{ADHOC_GROUPING_LABEL.per_case}</option>
            <option value="monthly_batch">{ADHOC_GROUPING_LABEL.monthly_batch}</option>
          </select>
        ) : (
          <span className="text-slate-100">{ADHOC_GROUPING_LABEL[current]}</span>
        )}
      </dd>
    </div>
  )
}
