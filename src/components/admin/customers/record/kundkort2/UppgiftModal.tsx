// src/components/admin/customers/record/kundkort2/UppgiftModal.tsx
// En uppgift ur arbetslistan (contract_work_items) i nya kundkortet:
// Makulerad faktura (fakturera igen eller efterskänk), Dubbel täckning
// (öppna fakturan, markera hanterad) och Station utan ärende (välj ärende).
// Samma knappar och samma skrivningar som gamla avtalskartans arbetslista
// (workItemActions.ts, WorkItemActionModals.tsx). Faktura att skapa och
// Avtalsdag att kontrollera öppnar ingen ruta här: de leder till
// Kontrollera fakturorna och till Fakturering i avtalets inställningar.

import { Suspense, lazy, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../../../ui/Modal'
import Button from '../../../../ui/Button'
import { Icon } from '../../../../icons/Icon'
import { WORK_ITEM_TITLE, type ContractWorkItem } from '../../../../../shared/contractWorkItems'
import { chooseStationCase, rebillCoverage, resolveCoverageConflict, waiveCoverage } from '../workItemActions'
import { ChooseCaseModal, CoverageDecisionModal } from '../WorkItemActionModals'
import { isoDate } from './agreement'

const InvoiceDetailModal = lazy(() => import('../../../invoicing/InvoiceDetailModal'))

interface Props {
  item: ContractWorkItem
  /** Avtalets namn för metaraden */
  contractLabel: string | null
  /** profiles.can_approve_invoices: får efterskänka */
  canApprove: boolean
  onClose: () => void
  /** Uppgiften är åtgärdad: läs om arbetslistan och kundkortet */
  onDone: () => void | Promise<void>
}

type Steg = 'val' | 'waive' | 'rebill' | 'case' | 'invoice'

export default function UppgiftModal({ item, contractLabel, canApprove, onClose, onDone }: Props) {
  const [steg, setSteg] = useState<Steg>('val')
  const [busy, setBusy] = useState(false)

  const kor = async (fn: () => Promise<string>, fail: string) => {
    setBusy(true)
    try {
      toast.success(await fn())
      await onDone()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fail)
    } finally {
      setBusy(false)
    }
  }

  if (steg === 'waive') {
    return (
      <CoverageDecisionModal
        title="Efterskänk"
        item={item}
        intro={`Stationerna får ingen ny faktura för ${isoDate(item.period_from)} t.o.m. ${isoDate(item.period_to)}. Dagarna räknas som betalda.`}
        noteLabel="Varför efterskänks debiteringen?"
        confirmLabel="Efterskänk"
        busy={busy}
        onClose={() => setSteg('val')}
        onConfirm={(note) => kor(() => waiveCoverage(item, note), 'Kunde inte efterskänka')}
      />
    )
  }
  if (steg === 'rebill') {
    return (
      <CoverageDecisionModal
        title="Fakturera igen"
        item={item}
        intro={`Dagarna ${isoDate(item.period_from)} t.o.m. ${isoDate(item.period_to)} blir obetalda igen. Kontrollera fakturorna så kommer de med på nästa faktura.`}
        noteLabel="Kommentar (valfri)"
        noteOptional
        confirmLabel="Fakturera igen"
        busy={busy}
        onClose={() => setSteg('val')}
        onConfirm={(note) => kor(() => rebillCoverage(item, note), 'Kunde inte släppa täckningen')}
      />
    )
  }
  if (steg === 'case') {
    return (
      <ChooseCaseModal
        item={item}
        busy={busy}
        onClose={() => setSteg('val')}
        onConfirm={(caseId) => kor(() => chooseStationCase(item, caseId), 'Kunde inte välja ärende')}
      />
    )
  }
  if (steg === 'invoice' && item.invoice_id) {
    return (
      <Suspense fallback={null}>
        <InvoiceDetailModal isOpen invoiceId={item.invoice_id} onClose={() => setSteg('val')} />
      </Suspense>
    )
  }

  const period = item.period_from ? `${isoDate(item.period_from)}${item.period_to ? ` t.o.m. ${isoDate(item.period_to)}` : ''}` : null
  const meta = [
    contractLabel,
    item.kind === 'coverage_cancelled' || item.kind === 'coverage_conflict' ? period : null,
    item.station_count > 0 && item.kind !== 'addon_no_case' ? `${item.station_count} st` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Modal
      isOpen
      onClose={onClose}
      usePortal
      size="sm"
      preventClose={busy}
      title={WORK_ITEM_TITLE[item.kind]}
      subtitle={item.unit_name ?? item.root_name}
      footer={
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            Stäng
          </Button>
          {item.kind === 'addon_no_case' && (
            <Button variant="primary" size="sm" onClick={() => setSteg('case')} disabled={busy}>
              Välj ärende
            </Button>
          )}
          {item.kind === 'coverage_cancelled' && (
            <>
              {canApprove && (
                <Button variant="outline" size="sm" onClick={() => setSteg('waive')} disabled={busy}>
                  Efterskänk
                </Button>
              )}
              <Button variant="primary" size="sm" onClick={() => setSteg('rebill')} disabled={busy}>
                Fakturera igen
              </Button>
            </>
          )}
          {item.kind === 'coverage_conflict' && (
            <>
              <Button variant="outline" size="sm" onClick={() => void kor(() => resolveCoverageConflict(item), 'Kunde inte markera konflikten')} disabled={busy}>
                Hanterad
              </Button>
              {item.invoice_id && (
                <Button variant="primary" size="sm" onClick={() => setSteg('invoice')} disabled={busy}>
                  Öppna fakturan
                </Button>
              )}
            </>
          )}
        </div>
      }
    >
      <div className="p-4 space-y-2">
        <p className="flex items-start gap-1.5 text-sm text-slate-200">
          <Icon name="kund.info" size={16} className="mt-0.5 shrink-0 text-amber-300" />
          <span>{item.instruction}</span>
        </p>
        {meta && <p className="text-xs text-slate-400 tabular-nums">{meta}</p>}
      </div>
    </Modal>
  )
}
