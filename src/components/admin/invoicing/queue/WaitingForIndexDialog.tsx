// src/components/admin/invoicing/queue/WaitingForIndexDialog.tsx
// Frågan innan en avtalsfaktura som väntar på index skickas till Fortnox
// (fakturamodalens Skapa utkast i Fortnox). Sändningen svarar med status
// waiting_for_index (src/services/invoiceFortnoxSendService.ts). Vänta stänger,
// Skicka ändå skickar igen med allowWaitingForIndex. Samma mönster som
// EarlySendDialog; Modal lägger sig i Portal med klick påslagna.

import Modal from '../../../ui/Modal'
import { Icon } from '../../../icons/Icon'

export default function WaitingForIndexDialog({
  open,
  contractDay,
  onWait,
  onSendAnyway,
}: {
  open: boolean
  /** Avtalsdagen som väntar, ÅÅÅÅ-MM-DD */
  contractDay: string | null
  onWait: () => void
  onSendAnyway: () => void
}) {
  if (!open) return null
  return (
    <Modal
      isOpen
      onClose={onWait}
      size="md"
      zIndex={120}
      title={
        <span className="flex items-center gap-2">
          <Icon name="rapport.avvikelse" size={24} className="text-orange-400 flex-shrink-0" />
          <span className="truncate">Fakturan väntar på index</span>
        </span>
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-2.5">
          <button
            type="button"
            onClick={onWait}
            autoFocus
            className="min-h-[44px] px-4 rounded-lg border border-slate-700 bg-slate-800 text-sm text-white hover:bg-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
          >
            Vänta
          </button>
          <button
            type="button"
            onClick={onSendAnyway}
            className="min-h-[44px] px-4 rounded-lg border border-orange-500/50 bg-orange-500/15 text-sm font-semibold text-orange-300 hover:bg-orange-500/25 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
          >
            Skicka ändå
          </button>
        </div>
      }
    >
      <div className="p-4">
        <p className="text-sm text-slate-300">
          Skickas den nu blir det ingen indexering för avtalsåret som börjar{' '}
          <span className="font-mono text-white">{contractDay ?? 'nu'}</span>. Priset räknas om automatiskt när SCB har publicerat värdet.
        </p>
      </div>
    </Modal>
  )
}
