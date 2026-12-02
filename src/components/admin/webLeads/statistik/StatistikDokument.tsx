// Offerter och avtal i tratten för webbförfrågningar (3.138.0): sidospåret efter Bokad och raden under
// Vunnen. Används av fliken Förfrågningar i Försäljning och marknad. Resten av den gamla statistiken för
// offerter och avtal har flyttat till fliken Offerter och avtal (components/admin/forsaljning/dokument).
// Talen kommer från RPC:n web_inquiry_dokumentstatistik.

import type { DokumentStatistik, StatMatt } from '../../../../services/webLeadStatistikService'
import { tal } from '../../marknad/marknadFormat'
import { andelText } from './statistikData'

const FARG_SIG = '#7cc4f8'
const FARG_VAN = '#f2c14e'

function Smalstapel({ andel, farg }: { andel: number; farg: string }) {
  return (
    <div className="mt-1 h-2.5 w-full bg-slate-700/25 rounded-[4px] overflow-hidden" aria-hidden="true">
      <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(0, Math.min(1, andel)) * 100}%`, background: farg }} />
    </div>
  )
}

/** Sidospåret efter Bokad: förfrågningar som fick ett förslag och som signerade. */
export function TrattSidospar({ dok, m }: { dok: DokumentStatistik; m: StatMatt }) {
  return (
    <div className="mt-3 ml-3 pl-3 border-l-2 border-[#20c58f]/60 space-y-2 text-sm">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-slate-200">Fick offert eller avtalsförslag</span>
          <span className="flex items-baseline gap-2">
            <span className="font-semibold text-white">{tal(dok.med_dokument)}</span>
            <span className="text-xs text-slate-400 tabular-nums">{m.bokade ? `${andelText(dok.med_dokument, m.bokade)} av bokade` : '–'}</span>
          </span>
        </div>
        <Smalstapel andel={m.n ? dok.med_dokument / m.n : 0} farg={FARG_VAN} />
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-slate-200">Signerade</span>
          <span className="flex items-baseline gap-2">
            <span className="font-semibold text-white">{tal(dok.med_signerat)}</span>
            <span className="text-xs text-slate-400 tabular-nums">{dok.med_dokument ? `${andelText(dok.med_signerat, dok.med_dokument)} av dem` : '–'}</span>
          </span>
        </div>
        <Smalstapel andel={m.n ? dok.med_signerat / m.n : 0} farg={FARG_SIG} />
      </div>
    </div>
  )
}

/** Raden under Vunnen. */
export function TrattUnderVunnen({ dok, m }: { dok: DokumentStatistik; m: StatMatt }) {
  if (!m.vunna) return null
  const via = Math.min(dok.vunna_via_dokument, m.vunna)
  return (
    <p className="mt-1 text-xs text-slate-400">
      {tal(m.vunna - via)} direkt utan offert, {tal(via)} via offert eller avtal
    </p>
  )
}
