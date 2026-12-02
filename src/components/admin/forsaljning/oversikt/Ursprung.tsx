// Sektion 6 i Översikt: hur stor del av varje intäktsgrupp som är spårad till en webbförfrågan, med
// Google Ads-delen för sig. En liggande stapel per grupp med belopp och andel bredvid.

import type { ForsaljningSummor } from '../../../../services/forsaljningOversiktService'
import { kr } from '../../marknad/marknadFormat'
import { andelText as pct } from './berakning'
import { Tecken } from './diagramDelar'
import { useOversiktFarger } from './gruppFarger'
import { GRUPPER } from './oversiktData'

export function Ursprung({ period }: { period: ForsaljningSummor }) {
  const f = useOversiktFarger()
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-slate-300">
        <span className="flex items-center gap-2">
          <Tecken farg={f.sparat} />
          Spårat, via Google Ads
        </span>
        <span className="flex items-center gap-2">
          <Tecken farg={f.sparatOvrigt} />
          Spårat, övriga källor
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm border border-slate-500 flex-none" />
          Ospårat
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {GRUPPER.map((g) => {
          const s = period.grupper[g.id]
          const hel = Math.max(0, s.belopp)
          const ads = Math.max(0, s.sparat_google_ads.belopp)
          const ovr = Math.max(0, s.sparat_webb.belopp - s.sparat_google_ads.belopp)
          const bredd = (v: number) => (hel > 0 ? `${Math.min(100, (v / hel) * 100).toFixed(1)}%` : '0%')
          return (
            <li key={g.id} className="grid grid-cols-1 sm:grid-cols-[minmax(170px,1.2fr)_minmax(0,3fr)_minmax(220px,1.5fr)] gap-x-4 gap-y-1 items-center">
              <span className="flex items-center gap-2 text-sm text-slate-200">
                <Tecken farg={f.grupp[g.id]} />
                {g.namn}
              </span>
              <span
                className="h-3.5 rounded border border-slate-600 flex overflow-hidden"
                role="img"
                aria-label={`${g.namn}: spårat ${kr(s.sparat_webb.belopp)} av ${kr(s.belopp)}, varav Google Ads ${kr(s.sparat_google_ads.belopp)}`}
              >
                <span className="block h-full" style={{ width: bredd(ads), background: f.sparat }} />
                <span className="block h-full" style={{ width: bredd(ovr), background: f.sparatOvrigt }} />
              </span>
              <span className="text-[13px] sm:text-right tabular-nums">
                <span className="font-semibold text-white">{kr(s.belopp)}</span>{' '}
                <span className="text-slate-400">
                  {s.sparat_webb.belopp
                    ? `spårat ${kr(s.sparat_webb.belopp)}, ${pct(s.sparat_webb.belopp, hel)}${s.sparat_google_ads.belopp ? `, varav Google Ads ${kr(s.sparat_google_ads.belopp)}` : ''}`
                    : 'spårat 0 kr'}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
