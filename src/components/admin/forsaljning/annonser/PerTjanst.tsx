// Per tjänst: annonskostnad mot spårat fakturerat (fm_annonser_per_tjanst). Två tunna staplar per
// tjänst på samma skala, förfrågningar, bokade, vunna och kronor fakturerat per annonskrona.

import type { AnnonsTjanst } from '../../../../services/forsaljningMarknadService'
import { kr, tal } from '../../marknad/marknadFormat'
import { useSerieFarger } from '../farger'
import { Teckenforklaring } from '../DeladStapel'
import { Tomt } from '../Sektion'

const TALCELL = 'px-2 py-2.5 text-right tabular-nums whitespace-nowrap'

export function PerTjanst({ rader }: { rader: AnnonsTjanst[] }) {
  const f = useSerieFarger()
  const synliga = rader.filter((r) => r.kostnad > 0 || r.forfragningar > 0)
  if (!synliga.length) return <Tomt>Ingen annonskostnad och inga förfrågningar från Google Ads under perioden.</Tomt>
  const max = Math.max(1, ...synliga.map((r) => Math.max(r.kostnad, r.fakturerat)))
  const summa = synliga.reduce(
    (s, r) => ({
      kostnad: s.kostnad + r.kostnad,
      fakturerat: s.fakturerat + r.fakturerat,
      forfragningar: s.forfragningar + r.forfragningar,
      bokade: s.bokade + r.bokade,
      vunna: s.vunna + r.vunna,
    }),
    { kostnad: 0, fakturerat: 0, forfragningar: 0, bokade: 0, vunna: 0 },
  )
  const stapel = (v: number, farg: string) => (
    <span className="block h-2.5 rounded-r-[3px]" style={{ width: `${Math.max(v > 0 ? 1 : 0, (v / max) * 100)}%`, background: farg }} />
  )

  return (
    <div className="space-y-3">
      <Teckenforklaring
        poster={[
          { id: 'kostnad', namn: 'Annonskostnad', farg: f.annonskostnad },
          { id: 'fakturerat', namn: 'Spårat fakturerat, Google Ads', farg: f.googleAds },
        ]}
      />
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-[13px] min-w-[980px]">
          <thead>
            <tr className="text-slate-400 border-b border-slate-700">
              <th scope="col" className="px-2 py-2 text-left font-medium">Tjänst</th>
              <th scope="col" className="px-2 py-2 text-left font-medium w-[32%]">Annonskostnad och fakturerat</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Annonskostnad</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Fakturerat</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Förfrågningar</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Bokade</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Vunna</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Kronor per annonskrona</th>
            </tr>
          </thead>
          <tbody>
            {synliga.map((r) => (
              <tr key={r.tjanst} className="border-b border-slate-700/50">
                <th scope="row" className="px-2 py-2.5 text-left font-medium text-slate-200">{r.tjanst}</th>
                <td className="px-2 py-2.5">
                  <span className="flex flex-col gap-[3px]" role="img" aria-label={`${r.tjanst}: annonskostnad ${kr(r.kostnad)}, fakturerat ${kr(r.fakturerat)}`}>
                    {stapel(r.kostnad, f.annonskostnad)}
                    {stapel(r.fakturerat, f.googleAds)}
                  </span>
                </td>
                <td className={`${TALCELL} text-slate-200`}>{kr(r.kostnad)}</td>
                <td className={`${TALCELL} ${r.fakturerat ? 'text-slate-200' : 'text-slate-600'}`}>{kr(r.fakturerat)}</td>
                <td className={`${TALCELL} text-slate-200`}>{tal(r.forfragningar)}</td>
                <td className={`${TALCELL} text-slate-200`}>{tal(r.bokade)}</td>
                <td className={`${TALCELL} text-slate-200`}>{tal(r.vunna)}</td>
                <td className={`${TALCELL} font-semibold text-white`}>{r.kostnad ? tal(r.fakturerat / r.kostnad, 2) : '–'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-600">
              <th scope="row" className="px-2 py-2.5 text-left font-semibold text-white">Totalt</th>
              <td />
              <td className={`${TALCELL} font-semibold text-white`}>{kr(summa.kostnad)}</td>
              <td className={`${TALCELL} font-semibold text-white`}>{kr(summa.fakturerat)}</td>
              <td className={`${TALCELL} font-semibold text-white`}>{tal(summa.forfragningar)}</td>
              <td className={`${TALCELL} font-semibold text-white`}>{tal(summa.bokade)}</td>
              <td className={`${TALCELL} font-semibold text-white`}>{tal(summa.vunna)}</td>
              <td className={`${TALCELL} font-semibold text-white`}>{summa.kostnad ? tal(summa.fakturerat / summa.kostnad, 2) : '–'}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
