// src/components/admin/customers/record/kundkort3/Felruta.tsx
// Felrutan i kundkortet: en datamängd gick inte att hämta. Ersätter de tomma
// listor som tidigare visades när en fråga felade (BYGGPLAN 3.4 punkt 1).
// Texten säger vad som saknas och knappen läser om just den mängden.
// Laddar är raden som visas medan en mängd hämtas.

import { useState } from 'react'
import { Icon } from '../../../../icons/Icon'

export function Felruta({
  mangd,
  detalj,
  onForsokIgen,
}: {
  /** Vad som inte gick att hämta, i obestämd form plural: "fakturor", "ärenden" */
  mangd: string
  /** Felmeddelandet, visas litet under texten */
  detalj?: string | null
  onForsokIgen?: () => void | Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <span aria-hidden className="mt-1.5 h-2 w-2 rounded-full bg-red-400 flex-shrink-0" />
        <div className="min-w-0">
          <p className="text-sm text-slate-200">Kunde inte hämta {mangd}. Försök igen.</p>
          {detalj && <p className="text-xs text-slate-500 mt-0.5 break-words">{detalj}</p>}
        </div>
      </div>
      {onForsokIgen && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onForsokIgen()
            } finally {
              setBusy(false)
            }
          }}
          className="min-h-[44px] inline-flex items-center gap-2 px-3 rounded-lg border border-slate-600 text-sm font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <Icon name={busy ? 'allman.laddar' : 'allman.aterstall'} size={16} className={busy ? 'animate-spin' : undefined} />
          Försök igen
        </button>
      )}
    </div>
  )
}

export function Laddar({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-slate-400">
      <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
      {text}
    </p>
  )
}
