// src/components/admin/customers/record/AddonDecisionModal.tsx
// "Besluta tillägg" i nya kundkortet: samma kärna som gamla avtalskartans
// popover (AddonDecisionCore) och samma beslutskod (addonDecisionActions),
// men som centrerad modal. Efter beslutet visas ett kvitto i modalen: vad som
// faktureras från utsättningen, vad det blir per år, fakturanumret med väg
// till utkastet, eller premiehöjningen när tilläggen lagts i avtalet.

import { Suspense, lazy, useMemo, useState } from 'react'
import Modal from '../../../ui/Modal'
import Button from '../../../ui/Button'
import { Icon } from '../../../icons/Icon'
import { formatKr } from '../../../../shared/addonEconomics'
import AddonDecisionCore, { type AddonDecisionPrompt, type AddonDecisionSummary } from './AddonDecisionCore'
import { createAddonDecisionActions } from './addonDecisionActions'
import { draftSyncText, type DraftSyncSummary } from './draftSyncFeedback'

const InvoiceDetailModal = lazy(() => import('../../invoicing/InvoiceDetailModal'))

interface Props {
  prompt: AddonDecisionPrompt
  onClose: () => void
  /** Beslutet är sparat: läs om kundkortet (modalen ligger kvar med kvittot) */
  onDecided: () => void | Promise<void>
}

export default function AddonDecisionModal({ prompt, onClose, onDecided }: Props) {
  const actions = useMemo(
    () => createAddonDecisionActions({ id: prompt.contractId, name: prompt.contractLabel }),
    [prompt.contractId, prompt.contractLabel]
  )
  const [done, setDone] = useState<{ summary: AddonDecisionSummary; sync: DraftSyncSummary } | null>(null)
  const [openInvoiceId, setOpenInvoiceId] = useState<string | null>(null)

  const handleDone = (summary: AddonDecisionSummary) => {
    const sync = actions.finish(summary)
    setDone({ summary, sync })
    void onDecided()
  }

  if (openInvoiceId) {
    // Utkastet ovanpå kvittot: kvittot göms medan fakturan är öppen
    return (
      <Suspense fallback={null}>
        <InvoiceDetailModal isOpen invoiceId={openInvoiceId} onClose={() => setOpenInvoiceId(null)} />
      </Suspense>
    )
  }

  if (done) {
    return (
      <Modal
        isOpen
        onClose={onClose}
        title="Tillägget är beslutat"
        subtitle={prompt.contractLabel}
        size="md"
        usePortal
        footer={
          <div className="px-4 py-2.5 flex items-center justify-end gap-2">
            <Button variant="primary" size="sm" onClick={onClose}>
              Stäng
            </Button>
          </div>
        }
      >
        <div className="p-4">
          <AddonDecisionReceiptView summary={done.summary} sync={done.sync} onOpenInvoice={setOpenInvoiceId} />
        </div>
      </Modal>
    )
  }

  return (
    <AddonDecisionCore
      prompt={prompt}
      onClose={onClose}
      onConfirmBrick={actions.confirmBrick}
      onConfirmLabour={actions.confirmLabour}
      onAllDone={handleDone}
      closeOnDone={false}
    >
      {({ title, subtitle, body, footer, saving }) => (
        <Modal
          isOpen
          onClose={onClose}
          title={title}
          subtitle={subtitle}
          size="md"
          usePortal
          preventClose={saving}
          footer={<div className="px-4 py-2.5 flex items-center justify-end gap-2">{footer}</div>}
        >
          <div className="p-4">{body}</div>
        </Modal>
      )}
    </AddonDecisionCore>
  )
}

/** Kvittot: en rad per sak som hände, belopp exklusive moms */
function AddonDecisionReceiptView({
  summary,
  sync,
  onOpenInvoice,
}: {
  summary: AddonDecisionSummary
  sync: DraftSyncSummary
  onOpenInvoice: (id: string) => void
}) {
  const r = summary.receipt
  const st = summary.stations === 1 ? 'tilläggsstation' : 'tilläggsstationer'
  const syncText = draftSyncText(sync)
  const invoiceIds = summary.gapInvoices?.invoiceIds ?? []

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-1.5 text-sm text-slate-200">
        <Icon name="allman.bock" size={16} className="mt-0.5 shrink-0 text-[#20c58f]" />
        <span>
          {summary.stations} {st}{' '}
          {summary.mode === 'included' ? 'är tillagda i avtalet.' : 'ligger som tillägg utöver avtalet.'}
        </span>
      </p>

      {summary.mode === 'included' ? (
        <section className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
          <div className="text-xs font-medium text-slate-400 mb-1">Årspremien</div>
          {r?.premium ? (
            <p className="text-sm text-slate-100 tabular-nums">
              Höjs med {formatKr(r.premium.add)}
              {r.premium.annualKnown ? `, från ${formatKr(r.premium.from)} till ${formatKr(r.premium.to)} per år` : ' per år'}, från{' '}
              {r.premium.effectiveFrom}.
            </p>
          ) : (
            <p className="text-sm text-slate-100 tabular-nums">Höjs med {formatKr(summary.annualKr)} per år.</p>
          )}
          <p className="mt-1 text-[11px] text-slate-500">Belopp exklusive moms. Faktureras med avtalet.</p>
        </section>
      ) : (
        <section className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-2">
          <div className="text-xs font-medium text-slate-400">Så faktureras det</div>
          {r?.period && (
            <p className="text-sm text-slate-100 tabular-nums">
              Från {r.period.from} t.o.m. {r.period.to}: {formatKr(r.period.total)} exkl. moms, därefter {formatKr(r.perYear)} per år.
            </p>
          )}
          {!r?.period && r?.group && (
            <p className="text-sm text-slate-100 tabular-nums">
              Faktureringsgrupp {r.group.name}: {r.group.cadenceText.toLowerCase()}
              {r.group.firstInvoice ? `, första ${r.group.firstInvoice}` : ''}. {formatKr(r.perYear)} per år exkl. moms.
            </p>
          )}
          {!r?.period && !r?.group && (
            <p className="text-sm text-slate-100 tabular-nums">
              {formatKr(r?.perYear ?? summary.annualKr)} per år exkl. moms
              {r?.nextStart ? `, från ${r.nextStart} med avtalets tilläggsfaktura` : ''}.
            </p>
          )}
          {r?.monthly.map((m) => (
            <p key={m.name} className="text-sm text-slate-100 tabular-nums">
              {m.name}, {m.count} st: {formatKr(m.perMonth * m.count)} per månad exkl. moms.
            </p>
          ))}

          {summary.gapInvoices ? (
            <div className="pt-2 border-t border-slate-700/50">
              <p className="text-sm text-slate-200">
                Faktura <span className="font-mono">{summary.gapInvoices.invoiceNumbers.join(', ') || 'utan nummer'}</span> är skapad,{' '}
                <span className="tabular-nums">{formatKr(summary.gapInvoices.subtotal)}</span> exkl. moms, och väntar på attest.
              </p>
              {invoiceIds.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-x-4">
                  {invoiceIds.map((id, i) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onOpenInvoice(id)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 text-sm text-[#20c58f] hover:text-[#5eead4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
                    >
                      <Icon name="kund.fakturavag" size={16} />
                      {invoiceIds.length > 1 ? `Öppna utkast ${summary.gapInvoices!.invoiceNumbers[i] ?? i + 1}` : 'Öppna utkastet'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : summary.openCaseNumbers?.length ? (
            <p className="pt-2 border-t border-slate-700/50 text-sm text-slate-200">
              Beloppet fram till avtalsåret läggs på ärende {summary.openCaseNumbers.join(', ')} och faktureras när det stängs.
            </p>
          ) : summary.gapError ? (
            <p className="pt-2 border-t border-slate-700/50 text-sm text-amber-400">
              Fakturan kunde inte skapas direkt ({summary.gapError}). Nattens planering skapar den.
            </p>
          ) : null}
        </section>
      )}

      {syncText && <p className="text-xs text-slate-400">{syncText}</p>}
    </div>
  )
}
