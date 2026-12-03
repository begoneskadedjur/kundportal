// Sektionen "Formulären på begone.se" i fliken Förfrågningar (Christian godkände 2026-12-03): per landningssida
// hur många som såg formuläret, började, nådde varje steg och skickade, för alla, mobil eller dator. Under
// tabellen, för den valda sidan, var det tar stopp: stegen med tappet, felmeddelanden per fält, misslyckade
// sändningar, avbrotten, var formuläret påbörjades och telefonklick per plats.
//
// Talen summeras i databasen (fm_formular_matning, 20261203_fm_formular_matning.sql) ur den anonyma räkningen
// formular_matning: antal per dag utan någon besökare bakom. Hämtas själv utifrån sidans period.

import { useEffect, useMemo, useState } from 'react'
import { forsaljningMarknadService, type FormularMatning as Matning } from '../../../../services/forsaljningMarknadService'
import { procent, tal } from '../../marknad/marknadFormat'
import { andelText } from '../../webLeads/statistik/statistikData'
import { useSerieFarger } from '../farger'
import { Fel, Sektion, Statusrad, Tomt, Vaxlar } from '../Sektion'
import {
  ENHET_VAL,
  MATNING_START,
  FALT_NAMN,
  FEL_NAMN,
  FORM_PLATS_NAMN,
  STEG_NAMN,
  TEL_PLATS_NAMN,
  detaljFor,
  namnFor,
  perSida,
  summa,
  trappa,
  type EnhetVal,
  type Sidsumma,
} from './formularMatningData'

const TALCELL = 'px-2 py-2 text-right tabular-nums'

export default function FormularMatning({ fran, till, omladdning }: { fran: string; till: string; omladdning: number }) {
  const [data, setData] = useState<Matning | null>(null)
  const [laddar, setLaddar] = useState(true)
  const [fel, setFel] = useState<string | null>(null)
  const [enhet, setEnhet] = useState<EnhetVal>('alla')
  const [vald, setVald] = useState<string | null>(null)

  useEffect(() => {
    let aktiv = true
    const t = window.setTimeout(() => {
      setLaddar(true)
      setFel(null)
      forsaljningMarknadService
        .formularMatning(fran, till)
        .then((d) => {
          if (aktiv) setData(d)
        })
        .catch((e: Error) => {
          if (aktiv) setFel(e.message || 'Räkningen kunde inte hämtas')
        })
        .finally(() => {
          if (aktiv) setLaddar(false)
        })
    }, 300)
    return () => {
      aktiv = false
      window.clearTimeout(t)
    }
  }, [fran, till, omladdning])

  const sidor = useMemo(() => perSida(data?.sidor ?? [], enhet), [data, enhet])
  const alla = useMemo(() => summa(sidor), [sidor])
  const valdSida = sidor.find((s) => s.sida === vald) ?? sidor[0] ?? null

  const info = (
    <>
      <p>
        Talen är antal per dag och sida, utan någon besökare bakom: det finns inget id och ingen cookie, så ett antal kan inte
        kopplas till en förfrågan eller till en person. Alla besökare räknas, även de som inte godkänt cookies.
      </p>
      <p>
        Såg formuläret: en sida med formuläret laddades. Påbörjade: första klick eller ändring i formuläret. Steg 2 och steg 3:
        steget nåddes första gången under sidvisningen. Skickade: förfrågan sparades i portalen. Påbörjade av visningar och
        Skickade av påbörjade räknas ur antalen.
      </p>
      <p>
        Tappet mellan stegen är en uppskattning ur antalen, inte följda besökare. Talen behöver inte gå jämnt ut: den som kommer
        tillbaka och fortsätter där hen var kan nå ett senare steg utan att ha räknats i steget före.
      </p>
      <p>
        Avbrott räknas när sidan lämnas eller döljs efter start utan sparad förfrågan. Ett flikbyte räknas alltså som avbrott, även
        om besökaren sedan kommer tillbaka och skickar. En omladdning av sidan ger en ny visning och en ny start.
      </p>
      <p>
        Räkningen startade {MATNING_START}; före dess finns inga tal. Snabbvalen i sidhuvudet slutar i går, så dagens tal syns bara
        med Egen period.
      </p>
      <p>
        Den som jämför med annonsklicken i Google Ads gör det per landningssida: klicken till sidan mot Såg formuläret och
        Påbörjade för samma sida. Talen här gäller alla besökare på sidan, inte bara de som kom från en annons.
      </p>
      <p>Mobil är skärmar smalare än 1 024 px, dator bredare. Alla tar också med de få händelser där enheten saknas.</p>
    </>
  )

  return (
    <Sektion
      titel="Formulären på begone.se"
      under="Per landningssida: hur många som såg formuläret, började, nådde varje steg och skickade."
      info={info}
      hoger={<Vaxlar val={ENHET_VAL} varde={enhet} onVal={setEnhet} etikett="Enhet" />}
      className={laddar && data ? 'opacity-60 transition-opacity' : ''}
    >
      {fel && <Fel>Räkningen kunde inte hämtas: {fel}</Fel>}
      {!data && !fel ? (
        <div className="h-40 bg-slate-700/30 rounded-lg animate-pulse" aria-busy="true" aria-label="Laddar räkningen" />
      ) : data && sidor.length === 0 ? (
        <Tomt>
          {till < MATNING_START
            ? `Räkningen startade ${MATNING_START}, så det finns inga tal för perioden. Välj en period från ${MATNING_START}.`
            : `Inget räknat ${enhet === 'alla' ? '' : `på ${enhet === 'mobil' ? 'mobil' : 'dator'} `}under perioden än. Räkningen startade ${MATNING_START} och talen fylls på allt eftersom besökare använder formulären.`}
        </Tomt>
      ) : data ? (
        <>
          {fran < MATNING_START && (
            <Statusrad ton="neutral">Räkningen startade {MATNING_START}: dagarna före räknas inte, och talen fylls på.</Statusrad>
          )}
          <SidTabell sidor={sidor} alla={alla} vald={valdSida?.sida ?? null} onVal={setVald} />
          {valdSida && <Detalj s={valdSida} data={data} enhet={enhet} />}
        </>
      ) : null}
    </Sektion>
  )
}

function SidTabell({ sidor, alla, vald, onVal }: { sidor: Sidsumma[]; alla: Sidsumma; vald: string | null; onVal: (s: string) => void }) {
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] min-w-[860px]">
        <caption className="sr-only">Formulären per landningssida. Välj en sida för att se var det tar stopp.</caption>
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">Sida</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Såg formuläret</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Påbörjade</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Steg 2</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Steg 3</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Skickade</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Påbörjade av visningar</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Skickade av påbörjade</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Telefonklick</th>
          </tr>
        </thead>
        <tbody>
          {sidor.map((s) => {
            const ar = s.sida === vald
            return (
              <tr
                key={s.sida}
                onClick={() => onVal(s.sida)}
                className={`border-b border-slate-700/50 cursor-pointer ${ar ? 'bg-slate-700/40' : 'hover:bg-slate-700/20'}`}
              >
                <th scope="row" className={`px-2 py-2 text-left font-medium border-l-2 ${ar ? 'border-[#20c58f]' : 'border-transparent'}`}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onVal(s.sida)
                    }}
                    aria-pressed={ar}
                    title="Visa var det tar stopp på sidan"
                    className={`text-left break-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded ${ar ? 'text-white' : 'text-slate-200 hover:text-white'}`}
                  >
                    {s.sida}
                  </button>
                </th>
                <Rad s={s} />
              </tr>
            )
          })}
        </tbody>
        {sidor.length > 1 && (
          <tfoot>
            <tr className="text-slate-300">
              <th scope="row" className="px-2 py-2 text-left font-semibold border-l-2 border-transparent">Alla sidor</th>
              <Rad s={alla} fet />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

function Rad({ s, fet = false }: { s: Sidsumma; fet?: boolean }) {
  const ton = (v: number) => (v ? (fet ? 'text-white font-semibold' : 'text-slate-200') : 'text-slate-600')
  return (
    <>
      <td className={`${TALCELL} ${ton(s.visningar)}`}>{tal(s.visningar)}</td>
      <td className={`${TALCELL} ${ton(s.starter)}`}>{tal(s.starter)}</td>
      <td className={`${TALCELL} ${ton(s.steg_2)}`}>{tal(s.steg_2)}</td>
      <td className={`${TALCELL} ${ton(s.steg_3)}`}>{tal(s.steg_3)}</td>
      <td className={`${TALCELL} ${ton(s.sparade)}`}>{tal(s.sparade)}</td>
      <td className={`${TALCELL} ${s.visningar ? 'text-slate-200' : 'text-slate-600'}`}>{andelText(s.starter, s.visningar)}</td>
      <td className={`${TALCELL} ${s.starter ? 'text-white font-semibold' : 'text-slate-600'}`}>{andelText(s.sparade, s.starter)}</td>
      <td className={`${TALCELL} ${ton(s.telefonklick)}`}>{tal(s.telefonklick)}</td>
    </>
  )
}

function Detalj({ s, data, enhet }: { s: Sidsumma; data: Matning; enhet: EnhetVal }) {
  const f = useSerieFarger()
  const stapel = f.kategori[0]!
  const steg = trappa(s)
  const storst = Math.max(1, ...steg.map((t) => t.antal))
  const lista = (h: Parameters<typeof detaljFor>[3]) => detaljFor(data.detalj, s.sida, enhet, h)
  const falt = lista('form_error')
  const misslyckade = lista('form_submit_fail')
  const avbrott = lista('form_abandon')
  const starter = lista('form_start')
  const tel = lista('tel_click')

  return (
    <div className="border-t border-slate-700 pt-4 space-y-4">
      <h3 className="text-sm font-semibold text-white break-all">
        Var det tar stopp på {s.sida}
        {enhet !== 'alla' && <span className="font-normal text-slate-400">, {enhet === 'mobil' ? 'mobil' : 'dator'}</span>}
      </h3>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5">
        <div className="space-y-3 min-w-0">
          <h4 className="text-[13px] font-medium text-slate-300">Stegen</h4>
          <ol className="space-y-2">
            {steg.map((t) => (
              <li key={t.id} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-center text-[13px]">
                <span className="text-slate-300">{t.namn}</span>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="flex-1 h-4 rounded bg-slate-700/30 overflow-hidden" aria-hidden="true">
                    <span className="block h-full rounded" style={{ width: `${(t.antal / storst) * 100}%`, background: stapel }} />
                  </span>
                  <span className="w-12 text-right tabular-nums text-slate-200">{tal(t.antal)}</span>
                </span>
                {t.tapp != null && (
                  <span className="col-start-2 text-slate-400 tabular-nums">
                    {t.tapp > 0
                      ? `${tal(t.tapp)} färre än steget före${t.tappAndel != null ? `, ${procent(t.tappAndel, 0)}` : ''}`
                      : t.tapp < 0
                        ? `${tal(-t.tapp)} fler än steget före`
                        : 'inget tapp'}
                  </span>
                )}
              </li>
            ))}
          </ol>
          <p className="text-[13px] text-slate-400">
            Följdfrågan i steg 1 nåddes {tal(s.steg_1b)} {s.steg_1b === 1 ? 'gång' : 'gånger'}; den visas bara efter vissa svar.
            Tryck på Skicka: {tal(s.skickade)}.
          </p>
          <Lista
            rubrik={`Registrerade avbrott, ${tal(s.avbrott)}`}
            rader={avbrott.map((r) => ({ namn: namnFor(STEG_NAMN, r.nyckel), antal: r.antal }))}
            tomText="Inga avbrott registrerade."
            farg={stapel}
          />
        </div>
        <div className="space-y-4 min-w-0">
          <Lista
            rubrik="Fält med flest felmeddelanden"
            rader={falt.map((r) => ({ namn: namnFor(FALT_NAMN, r.nyckel), antal: r.antal }))}
            tomText="Inga felmeddelanden."
            farg={stapel}
          />
          <Lista
            rubrik={`Misslyckade sändningar, ${tal(s.misslyckade)} av ${tal(s.skickade)} tryck på Skicka`}
            rader={misslyckade.map((r) => ({ namn: namnFor(FEL_NAMN, r.nyckel), antal: r.antal }))}
            tomText="Inga misslyckade sändningar."
            farg={stapel}
          />
          <Lista
            rubrik="Telefonklick per plats på sidan"
            rader={tel.map((r) => ({ namn: namnFor(TEL_PLATS_NAMN, r.nyckel), antal: r.antal }))}
            tomText="Inga telefonklick."
            farg={stapel}
          />
          <Lista
            rubrik="Var formuläret påbörjades"
            rader={starter.map((r) => ({ namn: namnFor(FORM_PLATS_NAMN, r.nyckel), antal: r.antal }))}
            tomText="Inga påbörjade."
            farg={stapel}
          />
        </div>
      </div>
    </div>
  )
}

/** En kort lista med enkla staplar, störst först. */
function Lista({ rubrik, rader, tomText, farg }: { rubrik: string; rader: Array<{ namn: string; antal: number }>; tomText: string; farg: string }) {
  const storst = Math.max(1, ...rader.map((r) => r.antal))
  return (
    <div className="space-y-1.5">
      <h4 className="text-[13px] font-medium text-slate-300">{rubrik}</h4>
      {rader.length === 0 ? (
        <p className="text-[13px] text-slate-500">{tomText}</p>
      ) : (
        <ul className="space-y-1">
          {rader.map((r) => (
            <li key={r.namn} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_3rem] gap-x-3 items-center text-[13px]">
              <span className="text-slate-300 truncate" title={r.namn}>
                {r.namn}
              </span>
              <span className="h-2.5 rounded bg-slate-700/30 overflow-hidden" aria-hidden="true">
                <span className="block h-full rounded" style={{ width: `${(r.antal / storst) * 100}%`, background: farg }} />
              </span>
              <span className="text-right tabular-nums text-slate-200">{tal(r.antal)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
