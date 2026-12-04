// src/components/coordinator/manadens-kontroller/AttRedaUt.tsx
// Sidokolumnen: Att reda ut och Så räknas det.
// Raderna visas bara när de har träffar, utom Saknar schema som alltid står med.
// Ett tryck fäller ut listan under raden. Saknar schema länkar till Rondering & Schema.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../icons/Icon'
import type { AttRedaUt as AttRedaUtData, Post } from '../../../services/manadensKontrollerLogik'
import type { SaknarSchemaKund } from '../../../services/manadensKontrollerService'
import { KORT, antalText } from '../../technician/ny/utrustning/utrustningUi'
import { KontrollRad, type RadAtgarder } from './KontrollRad'

interface Props extends RadAtgarder {
  attRedaUt: AttRedaUtData
  saknarSchema: SaknarSchemaKund[] | null
  teknikerNamn: Map<string, string>
  idag: string
  manadNamn: string
  schemaSida: string
}

type Nyckel = 'schema' | 'utanTekniker' | 'avslutat' | 'foljerInte' | 'utanArende'

function LankRad({ ikon, ikonFarg, rubrik, antal, antalFarg, text, oppen, onClick, id }: {
  ikon: IconName; ikonFarg: string; rubrik: string; antal: number | null; antalFarg: string; text: string; oppen: boolean; onClick: () => void; id: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={oppen}
      aria-controls={id}
      className="w-full min-h-[56px] flex items-center gap-3 py-2 pl-3.5 pr-2.5 text-left hover:bg-slate-800/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
    >
      <Icon name={ikon} size={20} className={`flex-shrink-0 ${ikonFarg}`} />
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="flex items-center gap-2 text-[15px] font-semibold text-white">
          {rubrik}
          {antal !== null && <span className={`font-medium tabular-nums ${antalFarg}`}>{antal}</span>}
        </span>
        <span className="text-[13px] text-slate-400">{text}</span>
      </span>
      <Icon name="allman.chevron" size={16} className={`flex-shrink-0 text-slate-500 transition-transform ${oppen ? '-rotate-90' : 'rotate-90'}`} />
    </button>
  )
}

export function AttRedaUt({ attRedaUt, saknarSchema, teknikerNamn, idag, manadNamn, schemaSida, onOppna, onSchema }: Props) {
  const [oppen, setOppen] = useState<Nyckel | null>(null)
  const vaxla = (n: Nyckel) => setOppen(v => (v === n ? null : n))

  const kontrollRader: { nyckel: Nyckel; ikon: IconName; ikonFarg: string; rubrik: string; text: string; poster: Post[]; antalFarg: string }[] = [
    { nyckel: 'utanTekniker', ikon: 'sok.tekniker', ikonFarg: 'text-amber-400', rubrik: 'Utan tekniker', text: 'Ärendet saknar tekniker', poster: attRedaUt.utanTekniker, antalFarg: 'text-amber-400' },
    { nyckel: 'avslutat', ikon: 'allman.bock', ikonFarg: 'text-slate-400', rubrik: 'Ärendet är avslutat', text: 'Kontrollen står kvar som öppen fast ärendet är avslutat', poster: attRedaUt.arendetAvslutat, antalFarg: 'text-amber-400' },
    { nyckel: 'foljerInte', ikon: 'allman.kalender', ikonFarg: 'text-violet-400', rubrik: 'Kontrollen följer inte ärendet', text: 'Kontrollens tekniker eller tid skiljer sig från ärendets', poster: attRedaUt.foljerInte, antalFarg: 'text-slate-400' },
    { nyckel: 'utanArende', ikon: 'utrustning.kontroller', ikonFarg: 'text-slate-400', rubrik: 'Kontroller utan ärende', text: 'Kontrollen saknar kopplat ärende', poster: attRedaUt.utanArende, antalFarg: 'text-slate-400' },
  ]

  return (
    <aside aria-label="Att reda ut" className="flex flex-col gap-4 min-w-0">
      <h2 className="flex items-center gap-2 text-[17px] font-bold text-white">
        <Icon name="arendelista.att-gora" size={20} className="text-[#20c58f]" />
        Att reda ut
      </h2>
      <ul className={`${KORT} divide-y divide-slate-700/60 overflow-hidden`}>
        <li>
          <LankRad
            id="mk-redaut-schema"
            ikon="arendelista.boka" ikonFarg="text-amber-400"
            rubrik="Saknar schema" antal={saknarSchema ? saknarSchema.length : null} antalFarg="text-amber-400"
            text={saknarSchema ? 'Kunder med stationer men utan återkommande kontroller' : 'Hämtar kunderna...'}
            oppen={oppen === 'schema'} onClick={() => vaxla('schema')}
          />
          <div id="mk-redaut-schema" hidden={oppen !== 'schema'} className="border-t border-slate-700/60 bg-slate-950/30">
            {oppen === 'schema' && (
              <>
                {saknarSchema && saknarSchema.length > 0 ? (
                  <ul className="divide-y divide-slate-700/60">
                    {saknarSchema.map(k => (
                      <li key={k.customerId} className="py-2.5 pl-3.5 pr-2.5">
                        <p className="text-[15px] font-semibold text-white leading-snug break-words">{k.kund}</p>
                        <p className="text-[13px] text-slate-400">{[k.ort, antalText(k.stationer, 'station', 'stationer')].filter(Boolean).join(', ')}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-2.5 px-3.5 text-[13px] text-slate-400">{saknarSchema ? 'Alla kunder med stationer har ett schema.' : 'Hämtar kunderna...'}</p>
                )}
                <div className="px-2.5 pb-2 pt-1">
                  <Link
                    to={schemaSida}
                    className="min-h-[44px] px-1 inline-flex items-center gap-1 text-sm font-semibold text-[#20c58f] hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                  >
                    Schemalägg i Rondering & Schema
                    <Icon name="allman.chevron" size={16} />
                  </Link>
                </div>
              </>
            )}
          </div>
        </li>
        {kontrollRader.filter(r => r.poster.length > 0).map(r => {
          const id = `mk-redaut-${r.nyckel}`
          return (
            <li key={r.nyckel}>
              <LankRad
                id={id} ikon={r.ikon} ikonFarg={r.ikonFarg} rubrik={r.rubrik} antal={r.poster.length} antalFarg={r.antalFarg}
                text={r.text} oppen={oppen === r.nyckel} onClick={() => vaxla(r.nyckel)}
              />
              <div id={id} hidden={oppen !== r.nyckel} className="border-t border-slate-700/60 bg-slate-950/30">
                {oppen === r.nyckel && (
                  <ul className="divide-y divide-slate-700/60">
                    {[...r.poster].sort((a, b) => (a.k.start || '').localeCompare(b.k.start || '')).map(p => (
                      <KontrollRad
                        key={p.k.id}
                        p={p}
                        sort="dag"
                        idag={idag}
                        tekniker={p.k.teknikerId ? teknikerNamn.get(p.k.teknikerId) || 'Okänd tekniker' : 'Utan tekniker'}
                        onOppna={onOppna}
                        onSchema={onSchema}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <div className="pt-4 border-t border-slate-700/60 flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-white">Så räknas det</h3>
        <dl className="flex flex-col gap-1.5 text-[13px] leading-relaxed text-slate-400">
          <div className="flex gap-1.5"><dt className="font-semibold text-slate-300 whitespace-nowrap">Utförd</dt><dd className="min-w-0">kontrollen avslutades under månaden, oavsett vilken dag den var planerad.</dd></div>
          <div className="flex gap-1.5"><dt className="font-semibold text-slate-300 whitespace-nowrap">Kvar</dt><dd className="min-w-0">bokad senare i månaden.</dd></div>
          <div className="flex gap-1.5"><dt className="font-semibold text-slate-300 whitespace-nowrap">Försenad</dt><dd className="min-w-0">bokad tid har passerat utan att kontrollen avslutats, även från tidigare månader.</dd></div>
          <div className="flex gap-1.5"><dt className="font-semibold text-slate-300 whitespace-nowrap">Tekniker och dag</dt><dd className="min-w-0">hämtas från ärendet, den som har ärendet gör kontrollen.</dd></div>
        </dl>
        <p className="text-[13px] text-slate-400">Testkunder räknas inte.</p>
        <p className="text-[13px] text-slate-400">Samma räkning som teknikern ser på sin sida Stationer. Att reda ut gäller de öppna kontrollerna som räknas i {manadNamn}, utom Saknar schema som gäller alla kunder.</p>
      </div>
    </aside>
  )
}
