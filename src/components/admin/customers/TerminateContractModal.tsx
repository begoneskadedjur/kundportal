// src/components/admin/customers/TerminateContractModal.tsx - Modal för avtalsuppsägning
//
// Säger upp hela organisationen (alla enheter och huvudkontoret) från
// kundlistan. Uppsägningen görs på servern (api/avetablering.ts,
// docs/avetablering/PLAN.md): sista dagen räknas per avtal ur avtalets egen
// start, bindningstid och uppsägningstid (tidigare alltid två månader och
// utan avtalets start) och kan inte ändras. Besök efter sista dagen tas bort
// och avetableringar bokas. Här i webben tas sedan planerade fakturor bort.

import { useMemo, useState } from 'react'
import { X, AlertTriangle } from 'lucide-react'
import toast from 'react-hot-toast'
import { ConsolidatedCustomer } from '../../../hooks/useConsolidatedCustomers'
import { ContractInvoiceGenerator } from '../../../services/contractInvoiceGenerator'
import { AvetableringService } from '../../../services/avetableringService'
import AvetableringKonsekvens from './AvetableringKonsekvens'
import { useAvetableringPlan } from '../../../hooks/useAvetableringPlan'

interface TerminateContractModalProps {
  organization: ConsolidatedCustomer | null
  isOpen: boolean
  onClose: () => void
  onTerminated: () => void
}

const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat('sv-SE', {
    style: 'currency',
    currency: 'SEK',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(amount)
}

export default function TerminateContractModal({ organization, isOpen, onClose, onTerminated }: TerminateContractModalProps) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmed, setConfirmed] = useState(false)

  // Huvudkontoret först: ångra slår upp uppsägningen på den första kunden
  const customerIds = useMemo(() => {
    if (!organization) return [] as string[]
    const hkId = (organization.headquarterCustomer as { id?: string } | null | undefined)?.id
    return [...new Set([...(hkId ? [hkId] : []), ...organization.sites.map((s: { id: string }) => s.id)])]
  }, [organization])

  const scope = useMemo(
    () => (isOpen && customerIds.length > 0 ? { kind: 'organization' as const, customerIds } : null),
    [isOpen, customerIds]
  )
  const { plan, error, loading } = useAvetableringPlan(scope)

  if (!isOpen || !organization) return null

  const handleTerminate = async () => {
    if (!confirmed || !scope) return
    setSaving(true)
    try {
      const result = await AvetableringService.terminate(scope, reason || null)

      // Radera framtida icke-låsta avtalsfakturor efter uppsägningstidens slut
      let totalFutureDeleted = 0
      for (const sid of customerIds) {
        try {
          totalFutureDeleted += await ContractInvoiceGenerator.cancelFutureAfterTermination(sid)
        } catch (err) {
          console.error('Error cancelling future invoices:', err)
        }
      }
      if (totalFutureDeleted > 0) toast.success(`${totalFutureDeleted} framtida avtalsfakturor raderade`)
      if (result.removedCases > 0) toast.success(`${result.removedCases} besök efter slutdatumet borttagna ur schemat`)
      if (result.createdDecommissions.length > 0) {
        toast.success(`${result.createdDecommissions.length === 1 ? 'Avetablering bokad' : `${result.createdDecommissions.length} avetableringar bokade`}, första ${result.createdDecommissions.map((d) => d.date).sort()[0]}`)
      }
      for (const w of result.warnings) toast(w, { duration: 8000 })

      toast.success(`Avtal uppsagt för ${organization.company_name}, sista dag ${result.plan.lastDay}`)
      onTerminated()
      onClose()
    } catch (err) {
      console.error('Error terminating contract:', err)
      toast.error(err instanceof Error ? err.message : 'Kunde inte säga upp avtalet')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-700 shrink-0">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-white truncate flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              Säg upp avtal
            </h2>
            <p className="text-xs text-slate-400 truncate mt-0.5">{organization.company_name}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition-colors shrink-0"
            aria-label="Stäng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <h3 className="text-xs uppercase tracking-wide text-slate-500 mb-2">Nuvarande avtal</h3>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-slate-400">Avtalsvärde</span>
              <span className="text-slate-200 tabular-nums">
                {formatCurrency(organization.totalContractValue)}
                <span className="text-slate-500"> · {formatCurrency(organization.totalAnnualValue || 0)}/år</span>
              </span>
            </div>
          </div>

          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <AvetableringKonsekvens plan={plan} loading={loading} error={error} />
          </div>

          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Anledning (valfritt)</label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="Anledning till uppsägningen..."
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f] resize-none"
              />
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 rounded bg-slate-700 border-slate-600 text-[#20c58f] focus:ring-[#20c58f]"
              />
              <span className="text-xs text-slate-300">
                Jag bekräftar att avtalet med <strong>{organization.company_name}</strong> ska sägas upp
                {plan ? <> med sista dag <strong className="tabular-nums">{plan.lastDay}</strong></> : null}.
              </span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-slate-700/50 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium border border-slate-700 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            Avbryt
          </button>
          <button
            onClick={handleTerminate}
            disabled={!confirmed || saving || loading || !plan || !!plan.blocked}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-red-500 text-[#fff] rounded-lg hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <AlertTriangle className="w-4 h-4" />
            {saving ? 'Säger upp...' : 'Säg upp avtal'}
          </button>
        </div>
      </div>
    </div>
  )
}
