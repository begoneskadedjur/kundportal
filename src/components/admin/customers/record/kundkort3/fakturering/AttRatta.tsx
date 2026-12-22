// src/components/admin/customers/record/kundkort3/fakturering/AttRatta.tsx
// Att rätta överst i Fakturering och intäkter (kundkort 3, etapp 11): Att
// göras rader för avsnittet (byggAttGora, samma rader som menyns siffra),
// till exempel faktura att skapa, makulerad faktura, dubbel täckning,
// station utan ärende och avtalsdag att kontrollera. Knappen gör samma sak
// som i Översiktens Att göra, utom avtalets faktureringsregler som öppnas
// här i Så faktureras kunden i stället för att byta avsnitt.

import type { AttGoraRad } from '../../../../../../shared/kundkortTal'
import { Icon } from '../../../../../icons/Icon'
import { useKundkort } from '../KundkortContext'
import { oppnaAttGoraRad, useAttGora } from '../useAttGora'

export default function AttRatta({ onReglerOppnade }: { onReglerOppnade: () => void }) {
  const k = useKundkort()
  const attGora = useAttGora()
  const rader = attGora.rader.filter((r) => r.avsnitt === 'fakturering')
  if (rader.length === 0) return null

  const oppna = (r: AttGoraRad) => {
    const h = r.handling
    if (h.typ === 'grupp' && (h.grupp === 'fakturering' || h.grupp === 'referenser') && k.onDataChanged) {
      k.setSettingsOpen({ contractId: h.contractId, group: h.grupp, focusAnchor: h.focusAnchor, jump: Date.now() })
      onReglerOppnade()
      return
    }
    oppnaAttGoraRad(k, r)
  }

  return (
    <section aria-label="Att rätta" className="flex flex-col gap-2 mb-6 min-w-0">
      {rader.map((r) => (
        <div
          key={r.nyckel}
          className="flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/5 px-4 py-3"
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span aria-hidden className="mt-1.5 h-2 w-2 rounded-full bg-amber-400 flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-100 break-words">{r.rubrik}</p>
              <p className="text-sm text-slate-400 break-words">{r.text}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => oppna(r)}
            disabled={r.handling.typ === 'fakturakontroll' && k.fakturaKontroll.laddar}
            className={`self-start sm:self-center ml-5 sm:ml-0 min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
              r.handling.typ === 'fakturakontroll'
                ? 'bg-[#20c58f] text-[#04281c] hover:bg-[#1bb07f]'
                : 'border border-slate-600 bg-slate-900 text-slate-100 hover:bg-slate-800'
            }`}
          >
            {r.knapp}
            {r.handling.typ !== 'fakturakontroll' && <Icon name="allman.chevron" size={16} className="text-slate-400" />}
          </button>
        </div>
      ))}
    </section>
  )
}
