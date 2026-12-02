// "Vad har förfrågningarna blivit?": en rad per vecka eller månad med var periodens förfrågningar
// står i dag, som liggande delad stapel med antal i fälten: vunna, bokade och pågår, förlorade efter
// bokning och aldrig bokade. Talen kommer ur statistikens tid_alla (web_inquiry_statistik).

import { useMemo } from 'react'
import type { StatGran, StatRad } from '../../../../services/webLeadStatistikService'
import { datumNyckel, tal } from '../../marknad/marknadFormat'
import { andelText, hinkEtikett, hinkTitel } from '../../webLeads/statistik/statistikData'
import { useSerieFarger } from '../farger'
import { DeladStapel, Teckenforklaring } from '../DeladStapel'
import { Sektion, Tomt } from '../Sektion'
import { MOGNAD_DAGAR, utfallsrader } from './forfragningarData'

export default function VadHarDeBlivit({
  rader,
  alla,
  gran,
  fran,
  till,
}: {
  rader: StatRad[]
  alla: string[]
  gran: StatGran
  fran: string
  till: string
}) {
  const f = useSerieFarger()
  const idag = datumNyckel(new Date())
  const lista = useMemo(() => utfallsrader(rader, alla, gran, idag), [rader, alla, gran, idag])
  const ord = gran === 'manad' ? 'månad' : 'vecka'
  const forstaOmogen = lista.find((r) => r.omogen)

  const delar = [
    { id: 'vunnen', namn: 'Vunnen', farg: f.utfall.vunnen, forklaring: 'Jobbet är fakturerat' },
    { id: 'pagar', namn: 'Bokad, pågår', farg: f.utfall.pagar, forklaring: 'Ärende finns, ingen faktura än' },
    { id: 'forlorad', namn: 'Förlorad', farg: f.utfall.forlorad, forklaring: 'Bokades, men blev aldrig faktura' },
    { id: 'aldrig', namn: 'Aldrig bokad', farg: f.utfall.aldrigBokad, forklaring: 'Inget ärende skapades' },
  ]

  return (
    <Sektion
      titel="Vad har förfrågningarna blivit?"
      ikon="allman.historik"
      under={`En rad per ${ord}: var förfrågningarna står i dag. Talet i fältet är antalet.`}
      info={
        <>
          <p>
            Förfrågningarna räknas till den {ord} de kom in, utom skräp och befintliga avtalskunder. Raden visar var de står i dag,
            så äldre {gran === 'manad' ? 'månader' : 'veckor'} har hunnit längre än nya.
          </p>
          <p>
            {forstaOmogen
              ? `${gran === 'manad' ? 'Månader' : 'Veckor'} som slutar senare än ${MOGNAD_DAGAR} dagar före i dag är omogna, från ${hinkEtikett(forstaOmogen.b, gran)}: talen kan fortfarande ändras. `
              : ''}
            Utan faktura blir en bokad förfrågan förlorad 30 dagar efter bokningen, 90 dagar om offert skickats. Förlorade prövas om
            varje natt.
          </p>
          <p>Aldrig bokad är förfrågningar utan ärende: förlorade utan bokning och de som fortfarande väntar på att bokas.</p>
        </>
      }
    >
      <Teckenforklaring poster={delar} />
      {lista.every((r) => r.n === 0) ? (
        <Tomt>Inga förfrågningar under perioden.</Tomt>
      ) : (
        <ol className="space-y-2">
          {lista.map((r) => (
            <li key={r.b} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] sm:grid-cols-[9.5rem_minmax(0,1fr)_12rem] gap-x-3 gap-y-1 items-center">
              <span className="text-[13px]" title={hinkTitel(r.b, gran, fran, till)}>
                <span className="font-semibold text-slate-200">{hinkEtikett(r.b, gran)}</span>{' '}
                <span className="text-slate-400 tabular-nums">{tal(r.n)} st</span>
              </span>
              {r.n ? (
                <DeladStapel
                  etikett={hinkTitel(r.b, gran, fran, till)}
                  delar={[
                    { id: 'vunnen', namn: 'Vunna', antal: r.vunna, farg: f.utfall.vunnen },
                    { id: 'pagar', namn: 'Bokade, pågår', antal: r.pagar, farg: f.utfall.pagar },
                    { id: 'forlorad', namn: 'Förlorade efter bokning', antal: r.forlorade, farg: f.utfall.forlorad },
                    { id: 'aldrig', namn: 'Aldrig bokade', antal: r.aldrigBokade, farg: f.utfall.aldrigBokad },
                  ]}
                />
              ) : (
                <span className="text-[13px] text-slate-500">inga förfrågningar</span>
              )}
              <span className="col-start-2 sm:col-start-auto text-[13px] text-slate-300 tabular-nums">
                {r.n ? `${tal(r.vunna)} vunna, ${andelText(r.vunna, r.n)}` : ''}
                {r.n > 0 && r.omogen ? <span className="text-slate-400">{r.pagar ? ` hittills, ${tal(r.pagar)} pågår` : ' hittills'}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Sektion>
  )
}
