// Sektion 5 i Översikt: månadssammanställningen, en rad per månad med nyast överst och summarader för
// månaderna och för perioden. Raderna räknas i berakning.ts (tabellrader), som också gör CSV-exporten.

import { kr, tal } from '../../marknad/marknadFormat'
import type { StatusTon } from '../Sektion'
import { EJ_MATT, TABELL_GRUPPER, type Tabellrad } from './berakning'

const TON_FARG: Record<StatusTon, string> = { ok: 'bg-[#20c58f]', varning: 'bg-amber-400', fel: 'bg-red-400', neutral: 'bg-slate-400' }

export function Manadstabell({ rader, summor }: { rader: Tabellrad[]; summor: Tabellrad[] }) {
  const b = (n: number | null) => (n == null ? <span className="text-slate-500">{EJ_MATT}</span> : kr(n))
  const t = (n: number | null) => (n == null ? <span className="text-slate-500">{EJ_MATT}</span> : tal(n))
  const celler = (r: Tabellrad) => (
    <>
      <td className="px-2 py-2 text-right whitespace-nowrap">
        {b(r.annons)}
        {r.annonsDelvis && <span className="block text-[11px] text-slate-500">delvis</span>}
      </td>
      {TABELL_GRUPPER.map((c) => (
        <td key={c.id} className="px-2 py-2 text-right whitespace-nowrap">
          {kr(r.grupper[c.id])}
        </td>
      ))}
      <td className="px-2 py-2 text-right whitespace-nowrap font-semibold text-white">{kr(r.ny)}</td>
      <td className={`px-2 py-2 text-right whitespace-nowrap font-semibold ${r.kvot == null ? 'text-slate-500' : 'text-white'}`}>{r.kvotText}</td>
      <td className="px-2 py-2 text-right whitespace-nowrap">{b(r.sparat)}</td>
      <td className="px-2 py-2 text-right">{t(r.forfragningar)}</td>
      <td className="px-2 py-2 text-right">{t(r.offerter)}</td>
      <td className="px-2 py-2 text-right">{t(r.avtal)}</td>
      <td className="px-2 py-2 text-right whitespace-nowrap text-slate-400">{kr(r.lopande)}</td>
      <td className="px-2 py-2 text-right whitespace-nowrap">{kr(r.totalt)}</td>
    </>
  )
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full min-w-[1320px] text-[13px] tabular-nums">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700 text-right">
            <th scope="col" className="px-2 py-2 text-left font-medium">Månad</th>
            <th scope="col" className="px-2 py-2 text-left font-medium min-w-[200px]">Status</th>
            <th scope="col" className="px-2 py-2 font-medium">Annonskostnad</th>
            {TABELL_GRUPPER.map((c) => (
              <th key={c.id} scope="col" className="px-2 py-2 font-medium">
                {c.rubrik}
              </th>
            ))}
            <th scope="col" className="px-2 py-2 font-semibold text-slate-200">Ny försäljning</th>
            <th scope="col" className="px-2 py-2 font-semibold text-slate-200">Kronor per annonskrona</th>
            <th scope="col" className="px-2 py-2 font-medium">Spårat webb</th>
            <th scope="col" className="px-2 py-2 font-medium">Förfrågningar</th>
            <th scope="col" className="px-2 py-2 font-medium">Offerter</th>
            <th scope="col" className="px-2 py-2 font-medium">Avtalsförslag</th>
            <th scope="col" className="px-2 py-2 font-medium">Löpande avtal</th>
            <th scope="col" className="px-2 py-2 font-medium">Totalt fakturerat</th>
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => (
            <tr key={r.nyckel} className={`border-b border-slate-700/50 text-slate-200 ${r.iPerioden ? 'bg-slate-700/20' : ''}`}>
              <th scope="row" className="px-2 py-2 text-left font-semibold whitespace-nowrap text-white">
                {r.manad}
              </th>
              <td className="px-2 py-2 text-left" title={r.statusTitel}>
                <span className="flex items-start gap-2">
                  <span aria-hidden="true" className={`mt-[6px] w-2 h-2 rounded-full flex-none ${TON_FARG[r.ton]}`} />
                  <span>{r.status}</span>
                </span>
              </td>
              {celler(r)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          {summor.map((r) => (
            <tr key={r.nyckel} className="border-t border-slate-600 font-semibold text-white">
              <th scope="row" colSpan={2} className="px-2 py-2.5 text-left whitespace-nowrap">
                {r.manad}
              </th>
              {celler(r)}
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  )
}
