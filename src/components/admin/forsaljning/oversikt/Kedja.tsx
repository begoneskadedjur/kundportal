// Sektion 7 i Översikt: från annonsklick till faktura. Stegen klick, Googles konverteringar,
// förfrågningar, bokade, vunna och fakturerat, Google Ads mot alla källor, kostnad per steg och Google
// Ads andel som liten stapel. Stegen räknas i berakning.ts (kedjeSteg) ur marknad_oversikt och
// marknad_utfall.

import { tal } from '../../marknad/marknadFormat'
import { EJ_MATT, NB, type KedjeSteg } from './berakning'
import { useOversiktFarger } from './gruppFarger'

export function Kedja({ steg }: { steg: KedjeSteg[] }) {
  const f = useOversiktFarger()
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full min-w-[760px] text-[13px] tabular-nums">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">Steg</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Google Ads</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Kostnad per steg</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Alla källor</th>
            <th scope="col" className="px-2 py-2 text-left font-medium w-[240px]">Google Ads andel</th>
          </tr>
        </thead>
        <tbody>
          {steg.map((s) => (
            <tr key={s.steg} className="border-b border-slate-700/50 last:border-b-0 text-slate-200">
              <th scope="row" className="px-2 py-2.5 text-left font-medium">
                {s.steg}
              </th>
              <td className="px-2 py-2.5 text-right font-semibold text-white whitespace-nowrap">{s.ads}</td>
              <td className="px-2 py-2.5 text-right whitespace-nowrap">{s.kostnad}</td>
              <td className={`px-2 py-2.5 text-right whitespace-nowrap ${s.alla === EJ_MATT ? 'text-slate-500' : ''}`}>{s.alla}</td>
              <td className="px-2 py-2.5">
                {s.andel != null && (
                  <span className="flex items-center gap-2">
                    <span className="flex-1 h-2.5 rounded flex overflow-hidden" style={{ background: f.tomt }} aria-hidden="true">
                      <span className="block h-full rounded" style={{ width: `${Math.min(100, s.andel * 100).toFixed(1)}%`, background: f.googleAds }} />
                    </span>
                    <span className="w-11 text-right text-slate-400">
                      {tal(s.andel * 100)}
                      {NB}%
                    </span>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
