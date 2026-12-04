// src/components/coordinator/manadens-kontroller/TeknikerLista.tsx
// Teknikerlistan: en rad per tekniker med namn, stapel och punkter, månadsremsan
// och läget. Raden fälls ut till kundlistan, grupperad efter läge:
//   innevarande  Försenade, Påbörjade | Kvar i månaden, Utförda i månaden
//   avslutad     Inte utförda, Påbörjade | Utförda i månaden, Utförda senare,
//                Utförda från tidigare månader
//   kommande     Bokade i månaden, Påbörjade
// Sökträff på en kund fäller ut raden och visar bara de träffade kontrollerna.

import { useState } from 'react'
import { Icon, type IconName } from '../../icons/Icon'
import type { ManadsLage, Matt, Post, Synlig, TeknikerRad, Typ } from '../../../services/manadensKontrollerLogik'
import { KORT, antalText } from '../../technician/ny/utrustning/utrustningUi'
import { KontrollRad, type RadAtgarder, type RadSort } from './KontrollRad'
import { Punkt, Stapel } from './delar'
import { talText } from './hjalp'
import { Remsa } from './Remsa'

const FORSENADE_SYNLIGA = 4
const KVAR_SYNLIGA = 6

interface Props extends RadAtgarder {
  rader: Synlig[]
  lage: ManadsLage
  matt: Matt
  dagar: string[]
  idag: string
  manadNamn: string
  onRensaSok: () => void
}

function forstaStor(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function Grupp({ id, ikon, ikonFarg, rubrik, poster, antalFarg = 'text-slate-400', text, tomText, sort, synliga, primar, idag, visaAlla, atg }: {
  id: string; ikon: IconName; ikonFarg: string; rubrik: string; poster: Post[]; antalFarg?: string; text?: string; tomText?: string
  sort: RadSort; synliga?: number; primar?: boolean; idag: string; visaAlla: boolean; atg: RadAtgarder
}) {
  const [alla, setAlla] = useState(false)
  if (poster.length === 0 && !tomText) return null
  const begransa = synliga !== undefined && poster.length > synliga && !visaAlla
  const visade = alla || !begransa ? poster : poster.slice(0, synliga)
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 min-w-0">
      <h3 id={id} className="flex items-center gap-2 text-[15px] font-semibold text-white">
        <Icon name={ikon} size={20} className={`flex-shrink-0 ${ikonFarg}`} />
        {rubrik}
        <span className={`font-medium tabular-nums ${antalFarg}`}>{poster.length}</span>
      </h3>
      {poster.length > 0 ? (
        <>
          {text && <p className="-mt-1 text-[13px] text-slate-400">{text}</p>}
          <ul className={`${KORT} divide-y divide-slate-700/60 overflow-hidden`}>
            {visade.map(p => (
              <KontrollRad key={p.k.id} p={p} sort={sort} idag={idag} primar={primar} onOppna={atg.onOppna} onSchema={atg.onSchema} />
            ))}
          </ul>
          {begransa && (
            <div>
              <button
                type="button"
                onClick={() => setAlla(v => !v)}
                aria-expanded={alla}
                className="min-h-[44px] px-1 inline-flex items-center gap-1 text-sm font-semibold text-[#20c58f] hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
              >
                {alla ? 'Visa färre' : `Visa alla ${poster.length}`}
                <Icon name="allman.chevron" size={16} className={alla ? '-rotate-90' : 'rotate-90'} />
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="text-[13px] text-slate-400">{tomText}</p>
      )}
    </section>
  )
}

function avTyp(r: TeknikerRad, ...typer: Typ[]): Post[] {
  return r.poster.filter(p => typer.includes(p.typ))
}
const efterDag = (a: Post, b: Post) => (a.k.start || '').localeCompare(b.k.start || '')
const efterUtford = (a: Post, b: Post) => (a.k.completedAt || '').localeCompare(b.k.completedAt || '')

function Detalj({ s, lage, idag, manadNamn, atg, nyckel }: { s: Synlig; lage: ManadsLage; idag: string; manadNamn: string; atg: RadAtgarder; nyckel: string }) {
  const r = s.rad
  const visaAlla = s.kundTraff
  const g = { idag, visaAlla, atg }
  const pagaende = avTyp(r, 'pagaende').sort(efterDag)

  if (lage === 'kommande') {
    return (
      <div className="flex flex-col gap-5">
        <Grupp id={`${nyckel}-bokade`} ikon="falt.manad" ikonFarg="text-violet-400" rubrik={`Bokade i ${manadNamn}`} poster={avTyp(r, 'kvar').sort(efterDag)} tomText={`Inga kontroller bokade i ${manadNamn}.`} sort="dag" synliga={KVAR_SYNLIGA} {...g} />
        <Grupp id={`${nyckel}-pag`} ikon="station.runda" ikonFarg="text-sky-400" rubrik="Påbörjade" antalFarg="text-sky-400" poster={pagaende} sort="pagaende" primar {...g} />
        <Grupp id={`${nyckel}-utf`} ikon="station.klar" ikonFarg="text-[#20c58f]" rubrik={`Utförda i ${manadNamn}`} antalFarg="text-[#20c58f]" poster={avTyp(r, 'utford').sort(efterUtford)} sort="utford" {...g} />
      </div>
    )
  }

  if (lage === 'avslutad') {
    const inte = avTyp(r, 'inteUtford').sort(efterDag)
    return (
      <div className="grid grid-cols-1 gap-5 @[820px]:grid-cols-2 @[820px]:items-start">
        <div className="flex flex-col gap-5 min-w-0">
          <Grupp id={`${nyckel}-inte`} ikon="arendelista.passerad" ikonFarg="text-orange-400" rubrik="Inte utförda" antalFarg="text-orange-400" text="Planerade i månaden och står fortfarande som bokade." poster={inte} sort="forsenad" synliga={FORSENADE_SYNLIGA} primar {...g} />
          <Grupp id={`${nyckel}-pag`} ikon="station.runda" ikonFarg="text-sky-400" rubrik="Påbörjade" antalFarg="text-sky-400" text="Kontrollen är startad men inte avslutad." poster={pagaende} sort="pagaende" primar {...g} />
          {inte.length + pagaende.length === 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-white"><Icon name="station.klar" size={20} className="text-[#20c58f]" />Inget kvar</h3>
              <p className="text-[13px] text-slate-400">Allt som var planerat i {manadNamn} är utfört.</p>
            </section>
          )}
        </div>
        <div className="flex flex-col gap-5 min-w-0">
          <Grupp id={`${nyckel}-utf`} ikon="station.klar" ikonFarg="text-[#20c58f]" rubrik={`Utförda i ${manadNamn}`} antalFarg="text-[#20c58f]" poster={avTyp(r, 'utford').sort(efterUtford)} tomText={`Inga kontroller utförda i ${manadNamn}.`} sort="utford" synliga={KVAR_SYNLIGA} {...g} />
          <Grupp id={`${nyckel}-senare`} ikon="station.klar" ikonFarg="text-[#20c58f]" rubrik="Utförda senare" text="Planerade i månaden, utförda efter månadens slut." poster={avTyp(r, 'utfordSenare').sort(efterDag)} sort="dag" {...g} />
          <Grupp id={`${nyckel}-tidigare`} ikon="station.klar" ikonFarg="text-[#20c58f]" rubrik="Utförda från tidigare månader" poster={avTyp(r, 'utfordTidigare').sort(efterUtford)} sort="utford" {...g} />
        </div>
      </div>
    )
  }

  const forsenade = avTyp(r, 'forsenad').sort(efterDag)
  return (
    <div className="grid grid-cols-1 gap-5 @[820px]:grid-cols-2 @[820px]:items-start">
      <div className="flex flex-col gap-5 min-w-0">
        <Grupp id={`${nyckel}-fors`} ikon="arendelista.passerad" ikonFarg="text-orange-400" rubrik="Försenade" antalFarg="text-orange-400" text="Bokade men inte utförda. Äldst först." poster={forsenade} sort="forsenad" synliga={FORSENADE_SYNLIGA} primar {...g} />
        <Grupp id={`${nyckel}-pag`} ikon="station.runda" ikonFarg="text-sky-400" rubrik="Påbörjade" antalFarg="text-sky-400" text="Kontrollen är startad men inte avslutad." poster={pagaende} sort="pagaende" primar {...g} />
        {forsenade.length + pagaende.length === 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-white"><Icon name="station.klar" size={20} className="text-[#20c58f]" />Inga försenade</h3>
            <p className="text-[13px] text-slate-400">Allt som var bokat före idag är utfört.</p>
          </section>
        )}
      </div>
      <div className="flex flex-col gap-5 min-w-0">
        <Grupp id={`${nyckel}-kvar`} ikon="falt.manad" ikonFarg="text-violet-400" rubrik={`Kvar i ${manadNamn}`} text="Bokade senare i månaden." poster={avTyp(r, 'kvar').sort(efterDag)} tomText={`Inga kontroller kvar i ${manadNamn}.`} sort="dag" synliga={KVAR_SYNLIGA} {...g} />
        <Grupp id={`${nyckel}-utf`} ikon="station.klar" ikonFarg="text-[#20c58f]" rubrik={`Utförda i ${manadNamn}`} antalFarg="text-[#20c58f]" poster={avTyp(r, 'utford').sort(efterUtford)} tomText={`Inga utförda kontroller i ${manadNamn} än.`} sort="utford" {...g} />
      </div>
    </div>
  )
}

function Punkter({ r, lage, matt }: { r: TeknikerRad; lage: ManadsLage; matt: Matt }) {
  const v = matt === 'stationer' ? r.summa.stationer : r.summa.antal
  const t = (n: number, k: [string, string], st: [string, string]) => talText(n, matt, k, st)
  return (
    <div className="flex flex-wrap gap-x-3.5 gap-y-1 min-w-0 tabular-nums">
      {lage === 'avslutad' ? (
        <>
          {v.utford > 0 && <Punkt ton="gron">{t(v.utford, ['utförd i månaden', 'utförda i månaden'], ['station utförd i månaden', 'stationer utförda i månaden'])}</Punkt>}
          {v.utfordSenare > 0 && <Punkt ton="gronsvag">{t(v.utfordSenare, ['utförd senare', 'utförda senare'], ['station utförd senare', 'stationer utförda senare'])}</Punkt>}
          {v.pagaende > 0 && <Punkt ton="bla">{t(v.pagaende, ['påbörjad', 'påbörjade'], ['station påbörjad', 'stationer påbörjade'])}</Punkt>}
          {v.inteUtford > 0 && <Punkt ton="orange">{t(v.inteUtford, ['inte utförd', 'inte utförda'], ['station inte utförd', 'stationer inte utförda'])}</Punkt>}
        </>
      ) : lage === 'kommande' ? (
        <>
          <Punkt ton="gra">{t(v.kvar, ['bokad', 'bokade'], ['station bokad', 'stationer bokade'])}</Punkt>
          {v.pagaende > 0 && <Punkt ton="bla">{t(v.pagaende, ['påbörjad', 'påbörjade'], ['station påbörjad', 'stationer påbörjade'])}</Punkt>}
        </>
      ) : (
        <>
          <Punkt ton="gron">{t(v.utford, ['utförd', 'utförda'], ['station utförd', 'stationer utförda'])}</Punkt>
          <Punkt ton="gra">{matt === 'stationer' ? t(v.kvar, ['', ''], ['station kvar', 'stationer kvar']) : `${v.kvar} kvar`}</Punkt>
          <Punkt ton="orange">{t(v.forsenad, ['försenad', 'försenade'], ['station försenad', 'stationer försenade'])}</Punkt>
          {v.pagaende > 0 && <Punkt ton="bla">{t(v.pagaende, ['påbörjad', 'påbörjade'], ['station påbörjad', 'stationer påbörjade'])}</Punkt>}
        </>
      )}
    </div>
  )
}

function stapelDelar(r: TeknikerRad, lage: ManadsLage, matt: Matt): [Typ, number][] {
  const v = matt === 'stationer' ? r.summa.stationer : r.summa.antal
  if (lage === 'avslutad') return [['utford', v.utford], ['utfordSenare', v.utfordSenare], ['pagaende', v.pagaende], ['inteUtford', v.inteUtford]]
  if (lage === 'kommande') return [['utford', v.utford], ['pagaende', v.pagaende], ['kvar', v.kvar]]
  return [['utford', v.utford], ['kvar', v.kvar], ['forsenad', v.forsenad]]
}

const KOLUMNER = '@[900px]:grid-cols-[minmax(230px,290px)_minmax(0,1fr)_116px_44px]'

export function TeknikerLista({ rader, lage, matt, dagar, idag, manadNamn, onRensaSok, onOppna, onSchema }: Props) {
  const [oppna, setOppna] = useState<Set<string>>(new Set())
  const atg = { onOppna, onSchema }

  if (rader.length === 0) {
    return (
      <div className={`${KORT} p-6 text-center`}>
        <Icon name="sok.tekniker" size={32} className="mx-auto text-slate-500" />
        <p className="mt-2 text-[15px] text-slate-300">Ingen tekniker eller kund matchar sökningen.</p>
        <button type="button" onClick={onRensaSok} className="mt-1 min-h-[44px] px-1 text-sm font-semibold text-[#20c58f] hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]">
          Rensa sökningen
        </button>
      </div>
    )
  }

  const vaxla = (nyckel: string) => setOppna(prev => {
    const ny = new Set(prev)
    if (ny.has(nyckel)) ny.delete(nyckel); else ny.add(nyckel)
    return ny
  })

  return (
    <div className="@container min-w-0">
      <div className={`${KORT} overflow-hidden`}>
        <div aria-hidden="true" className={`hidden @[900px]:grid ${KOLUMNER} gap-3 py-2.5 pl-3.5 pr-2.5 border-b border-slate-700/60 bg-slate-800/40 text-[12px] font-semibold text-slate-400`}>
          <span>Tekniker och läge</span>
          <span>{lage === 'avslutad' ? `Utfall i ${manadNamn}` : `${forstaStor(manadNamn)} dag för dag`}</span>
          <span>Läge</span>
          <span />
        </div>
        <ul aria-label="Tekniker" className="divide-y divide-slate-700/60">
          {rader.map(s => {
            const r = s.rad
            const nyckel = `mk-${r.id ?? 'utan'}`
            const oppen = oppna.has(nyckel) || s.kundTraff
            const metaText = r.summa.planerade > 0
              ? `${antalText(r.summa.planerade, 'planerad', 'planerade')} i ${manadNamn}, ${antalText(r.summa.planeradeStationer, 'station', 'stationer')}`
              : `Inga planerade i ${manadNamn}`
            const fran = lage === 'avslutad' && r.summa.antal.utfordTidigare > 0
              ? talText(matt === 'stationer' ? r.summa.stationer.utfordTidigare : r.summa.antal.utfordTidigare, matt, ['utförd från tidigare månader', 'utförda från tidigare månader'], ['station utförd från tidigare månader', 'stationer utförda från tidigare månader'])
              : null
            return (
              <li key={nyckel}>
                <div className={`grid grid-cols-[minmax(0,1fr)_auto_44px] ${KOLUMNER} gap-x-3 gap-y-2.5 py-3 pl-3.5 pr-2.5 items-start @[900px]:items-center`}>
                  <div className="col-start-1 row-start-1 min-w-0 flex flex-col gap-1.5">
                    <div>
                      <button
                        type="button"
                        onClick={() => vaxla(nyckel)}
                        aria-controls={`${nyckel}-detalj`}
                        className={`block text-left text-[15px] font-semibold leading-snug break-words rounded hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${r.id ? 'text-white' : 'text-amber-400'}`}
                      >
                        {r.namn}
                      </button>
                      <p className="text-[13px] text-slate-400 tabular-nums">{metaText}{s.kundTraff ? ', träff på kund' : ''}</p>
                    </div>
                    <Stapel delar={stapelDelar(r, lage, matt)} />
                    <Punkter r={r} lage={lage} matt={matt} />
                    {fran && <p className="text-[13px] text-slate-500 tabular-nums">{fran}</p>}
                  </div>
                  <div className="col-span-3 row-start-2 @[900px]:col-span-1 @[900px]:col-start-2 @[900px]:row-start-1 min-w-0">
                    <Remsa rad={r} dagar={dagar} idag={idag} lage={lage} manadNamn={manadNamn} />
                  </div>
                  <div className="col-start-2 row-start-1 @[900px]:col-start-3 pt-0.5 @[900px]:pt-0 min-w-0">
                    <Punkt ton={r.lage.ton}>{r.lage.text}</Punkt>
                  </div>
                  <div className="col-start-3 row-start-1 @[900px]:col-start-4 flex justify-end -mt-2.5 @[900px]:mt-0">
                    <button
                      type="button"
                      onClick={() => vaxla(nyckel)}
                      aria-expanded={oppen}
                      aria-controls={`${nyckel}-detalj`}
                      aria-label={`Visa kontrollerna för ${r.namn}`}
                      className="w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                    >
                      <Icon name="allman.chevron" size={20} className={`transition-transform ${oppen ? 'rotate-90' : ''}`} />
                    </button>
                  </div>
                </div>
                <div id={`${nyckel}-detalj`} hidden={!oppen} className="@container bg-slate-950/30 border-t border-slate-700/60 px-3.5 pt-4 pb-[18px]">
                  {oppen && <Detalj s={s} lage={lage} idag={idag} manadNamn={manadNamn} atg={atg} nyckel={nyckel} />}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
