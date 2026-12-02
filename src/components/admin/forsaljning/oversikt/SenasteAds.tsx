// Sektion 8 i Översikt: senaste mot Google Ads. Förslag som väntar på beslut (de tre översta), de tre
// senaste genomförda ändringarna med uppföljningens utlåtande, och länk till fliken Åtgärder.

import type { AdsAtgarder } from '../../../../services/forsaljningOversiktService'
import { tal } from '../../marknad/marknadFormat'
import { Statusrad } from '../Sektion'
import { uppfoljningText } from './berakning'

const KORT = 120

const kort = (s: string) => (s.length > KORT ? `${s.slice(0, KORT).replace(/\s+\S*$/, '')} …` : s)

export function SenasteAds({ a, onAllaAtgarder }: { a: AdsAtgarder; onAllaAtgarder: () => void }) {
  const tre = a.vantande.slice(0, 3)
  const senaste = a.genomforda.slice(0, 3)
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="flex flex-col gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-white">{a.vantar ? `Väntar på beslut: ${tal(a.vantar)} förslag` : 'Inga förslag väntar på beslut'}</h3>
          {tre.map((f) => (
            <Statusrad key={f.id} ton="varning">
              <span className="text-slate-400">{f.nummer}.</span> {f.rubrik}
            </Statusrad>
          ))}
          {a.vantar > tre.length && <span className="text-[13px] text-slate-400">och {tal(a.vantar - tre.length)} till</span>}
        </div>
        <div className="flex flex-col gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-white">Senast genomfört</h3>
          {senaste.length === 0 && <span className="text-[13px] text-slate-400">Inga ändringar i Google Ads under månadsserien.</span>}
          {senaste.map((x) => {
            const u = uppfoljningText(x)
            return (
              <Statusrad key={x.id} ton={u.ton}>
                <span className="tabular-nums">{x.datum}</span> <span className="text-slate-400">nr {x.nummer}</span> {kort(x.beskrivning)}{' '}
                <span className="text-slate-400">· {u.text}</span>
              </Statusrad>
            )
          })}
        </div>
      </div>
      <div>
        <button
          type="button"
          onClick={onAllaAtgarder}
          className="text-[13px] text-slate-300 hover:text-white underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
        >
          Alla förslag och ändringar under Åtgärder
        </button>
      </div>
    </div>
  )
}
