// Räkna med i värdet: vilka offerter och avtal som läggs till fakturerat i tabellen Från förfrågan till
// affär (fliken Förfrågningar). Ersätter urvalsraden i den gamla statistiken (DokumentUrvalRad).
// Valet sparas per användare i webbläsaren (useRaknaMedIVardet, dokumentData.sparaUrval).
// Avtalsläget kommer från sidhuvudet och ingår inte här.
//
//   const [dokVal, andraDokVal] = useRaknaMedIVardet()
//   <RaknaMedIVardet urval={dokVal} onAndra={andraDokVal} />
//   ... { ...dokVal, visa: true, avtal } i stället för { ...lasDokUrval(user?.id ?? null), visa: true, avtal }

import type { DokUrval } from '../../webLeads/statistik/dokumentData'
import { useUtfallFarger } from './dokumentFarger'
import type { RaknaMedVal } from './useRaknaMedIVardet'

export function RaknaMedIVardet({ urval, onAndra }: { urval: DokUrval; onAndra: (a: RaknaMedVal) => void }) {
  const farg = useUtfallFarger()
  const val: Array<[keyof RaknaMedVal, string, string]> = [
    ['signerat', 'Signerat, inte fakturerat', farg.signerad],
    ['vantar', 'Väntar svar', farg.vantar],
    ['forfallet', 'Förfallet', farg.forfallen],
  ]
  return (
    <fieldset className="flex flex-wrap items-center gap-x-5 text-[13px]">
      <legend className="sr-only">Räkna med i värdet</legend>
      <span className="text-slate-400" aria-hidden="true">
        Räkna med i värdet
      </span>
      {val.map(([nyckel, text, f]) => (
        <label key={nyckel} className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer text-slate-200">
          <input type="checkbox" className="w-4 h-4" style={{ accentColor: f }} checked={urval[nyckel]} onChange={(e) => onAndra({ [nyckel]: e.target.checked })} />
          {text}
        </label>
      ))}
    </fieldset>
  )
}
