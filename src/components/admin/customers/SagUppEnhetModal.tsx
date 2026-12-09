// src/components/admin/customers/SagUppEnhetModal.tsx
// Uppsägning av en enskild enhet (docs/avetablering/PLAN.md, "Uppsägning av en
// enskild enhet"). Samma serverfunktion som uppsägning av hela avtalet,
// begränsad till enheten: sista dagen räknas fram och kan inte ändras, bokade
// besök efter den tas bort och avetableringen bokas. Avtalet och övriga
// enheter löper vidare. Premieregeln:
//  - premie per enhet: delens premie minskar med enhetens pris från dagen efter sista dagen
//  - fast premie, enheten ensam i delen: delen avslutas och dess premie försvinner
//  - fast premie med flera enheter: går inte (knappen är gråad)
//  - avrop: ingen premie påverkas
// Premiesteget skrivs här i webben (ContractIndexService.correctPrice, bara admin)
// eftersom premietrappan räknas i TypeScript.

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../ui/Modal'
import AvetableringKonsekvens from './AvetableringKonsekvens'
import { useAvetableringPlan } from '../../../hooks/useAvetableringPlan'
import { AvetableringService } from '../../../services/avetableringService'
import { ContractIndexService } from '../../../services/contractIndexService'

interface Props {
  isOpen: boolean
  contractId: string
  contractName: string
  siteCustomerId: string
  unitName: string
  onClose: () => void
  onDone: () => void | Promise<void>
}

export default function SagUppEnhetModal({ isOpen, contractId, contractName, siteCustomerId, unitName, onClose, onDone }: Props) {
  const scope = useMemo(
    () => (isOpen ? { kind: 'site' as const, contractId, siteCustomerId } : null),
    [isOpen, contractId, siteCustomerId]
  )
  const { plan, error, loading } = useAvetableringPlan(scope)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const confirm = async () => {
    if (!plan || plan.blocked) return
    setBusy(true)
    try {
      const result = await AvetableringService.terminate({ kind: 'site', contractId, siteCustomerId }, reason.trim() || null)
      const site = result.plan.site
      if (site && site.premiumChangePerYear !== 0 && site.premiumAfter != null) {
        try {
          if (site.premiumAfter > 0) {
            await ContractIndexService.correctPrice({
              contractId,
              annualValue: site.premiumAfter,
              effectiveFrom: site.effectiveFrom,
              note: `${unitName} uppsagd`,
            })
          } else {
            toast('Premien blir 0 kr. Säg upp hela avtalet i stället om inget ska faktureras.', { duration: 8000 })
          }
        } catch (err) {
          toast.error(`Enheten är uppsagd men premien kunde inte ändras (${err instanceof Error ? err.message : 'okänt fel'}). Korrigera priset i avtalskartan.`, { duration: 10000 })
        }
      }
      const dag = result.plan.lastDay
      const avet = result.createdDecommissions.length > 0
        ? ` Avetablering bokad ${result.createdDecommissions.map((d) => d.date).join(', ')}.`
        : ''
      toast.success(`${unitName} uppsagd, ingår i avtalet till och med ${dag}.${avet}`)
      for (const w of result.warnings) toast(w, { duration: 8000 })
      await onDone()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte säga upp enheten')
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <div className="flex justify-end gap-2 px-4 py-3">
      <button type="button" onClick={onClose} className="text-xs font-semibold text-slate-300 px-3 py-2 rounded-lg hover:bg-slate-800">
        Avbryt
      </button>
      <button
        type="button"
        onClick={confirm}
        disabled={busy || loading || !plan || !!plan.blocked}
        title={plan?.blocked ?? undefined}
        className="text-xs font-semibold text-[#fff] bg-amber-600 px-3 py-2 rounded-lg hover:bg-amber-500 disabled:opacity-40"
      >
        Säg upp enheten
      </button>
    </div>
  )

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Säg upp ${unitName}`} subtitle={contractName} size="md" footer={footer} zIndex={140}>
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">
          Enheten tas ur avtalet efter sista dagen. Avtalet och övriga enheter löper vidare. Bara avtalets del
          stryks, tilläggsstationerna på enheten löper tills deras betalda period är slut.
        </p>
        <AvetableringKonsekvens plan={plan} loading={loading} error={error} />
        <div>
          <label className="block text-xs font-medium text-slate-400 mb-1">Anledning (valfritt)</label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
          />
        </div>
      </div>
    </Modal>
  )
}

