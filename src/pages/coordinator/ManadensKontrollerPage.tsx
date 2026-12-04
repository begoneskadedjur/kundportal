// src/pages/coordinator/ManadensKontrollerPage.tsx
// Månadens kontroller: hur det går med stationskontrollerna i en månad, per
// tekniker. Samma sida för admin (/admin/manadens-kontroller) och koordinator
// (/koordinator/manadens-kontroller). Vald månad i URL:en (?manad=2026-12).
//
// Räkningen står i services/manadensKontrollerLogik.ts, hämtningen i
// services/manadensKontrollerService.ts. Ärendet är facit för tekniker och tid.
// Öppna öppnar ärendet i koordinatorns modal (OppnaKontrollArende), Schema
// öppnar kundens återkommande schema i EditScheduleModal som Rondering & Schema.
// Designen följer nya arbetsvyn (utrustningUi, Vaxel, ikoner ur Icon.tsx).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Icon } from '../../components/icons/Icon'
import { Vaxel } from '../../components/technician/ny/utrustning/Vaxel'
import { IKONKNAPP, KORT, RADKNAPP } from '../../components/technician/ny/utrustning/utrustningUi'
import { HjalpText } from '../../components/technician/ny/hjalp/HjalpText'
import { EditScheduleModal } from '../../components/technician/EditScheduleModal'
import { AttRedaUt } from '../../components/coordinator/manadens-kontroller/AttRedaUt'
import { TeknikerLista } from '../../components/coordinator/manadens-kontroller/TeknikerLista'
import { OppnaKontrollArende } from '../../components/coordinator/manadens-kontroller/OppnaKontrollArende'
import { Forklaring, Punkt, Stapel } from '../../components/coordinator/manadens-kontroller/delar'
import {
  arGiltigManad, byggManadsbild, flyttaManad, manadsNamn, sorteringsVal, synligaRader,
  type Kontroll, type Matt, type Post, type Sortering, type TeknikerIn,
} from '../../services/manadensKontrollerLogik'
import { ManadensKontrollerService, type SaknarSchemaKund } from '../../services/manadensKontrollerService'
import { klockslag, svenskDag } from '../../services/teknikerDagService'

function forstaStor(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export default function ManadensKontrollerPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const rollBas = pathname.startsWith('/admin') ? '/admin' : '/koordinator'

  const denna = svenskDag().slice(0, 7)
  const manadParam = params.get('manad')
  const manad = arGiltigManad(manadParam) ? manadParam : denna

  const [kontroller, setKontroller] = useState<Kontroll[]>([])
  const [tekniker, setTekniker] = useState<TeknikerIn[]>([])
  const [saknarSchema, setSaknarSchema] = useState<SaknarSchemaKund[] | null>(null)
  const [laddar, setLaddar] = useState(true)
  const [uppdaterad, setUppdaterad] = useState<Date | null>(null)
  const [sok, setSok] = useState('')
  const [sortering, setSortering] = useState<Sortering>('fors')
  const [matt, setMatt] = useState<Matt>('kontroller')
  const [oppetArende, setOppetArende] = useState<string | null>(null)
  const [schemaId, setSchemaId] = useState<string | null>(null)

  const laddaManad = useCallback(async (m: string) => {
    setLaddar(true)
    try {
      const [k, t] = await Promise.all([
        ManadensKontrollerService.hamtaKontroller(m),
        ManadensKontrollerService.hamtaTekniker(),
      ])
      setKontroller(k)
      setTekniker(t)
      setUppdaterad(new Date())
    } catch (e) {
      console.error('[ManadensKontroller]', e)
      toast.error('Kunde inte hämta kontrollerna')
    } finally {
      setLaddar(false)
    }
  }, [])

  const laddaSchema = useCallback(async () => {
    try {
      setSaknarSchema(await ManadensKontrollerService.hamtaSaknarSchema())
    } catch (e) {
      console.error('[ManadensKontroller] saknar schema', e)
      toast.error('Kunde inte hämta kunderna som saknar schema')
      setSaknarSchema([])
    }
  }, [])

  useEffect(() => { void laddaManad(manad) }, [laddaManad, manad])
  useEffect(() => { void laddaSchema() }, [laddaSchema])

  const uppdatera = useCallback(() => {
    void laddaManad(manad)
    void laddaSchema()
  }, [laddaManad, laddaSchema, manad])

  const bild = useMemo(() => byggManadsbild(kontroller, tekniker, manad, new Date()), [kontroller, tekniker, manad])
  const lage = bild.lage
  const namn = manadsNamn(manad)
  const ar = manad.slice(0, 4)
  const valSortering = sorteringsVal(lage)
  const aktivSortering: Sortering = valSortering.some(v => v.varde === sortering) ? sortering : valSortering[0].varde
  const rader = useMemo(() => synligaRader(bild, sok, aktivSortering, matt), [bild, sok, aktivSortering, matt])
  const teknikerNamn = useMemo(() => new Map(tekniker.map(t => [t.id, t.namn])), [tekniker])

  const valjManad = (m: string) => {
    const ny = new URLSearchParams(params)
    if (m === denna) ny.delete('manad'); else ny.set('manad', m)
    setParams(ny)
  }

  const oppnaSchema = useCallback(async (p: Post) => {
    try {
      const id = p.k.schemaId || await ManadensKontrollerService.aktivtSchemaFor(p.k.kundId)
      if (id) { setSchemaId(id); return }
      toast('Kunden saknar aktivt schema. Schemalägg i Rondering & Schema.')
      navigate(`${rollBas}/rondering-schema`)
    } catch (e) {
      console.error('[ManadensKontroller] schema', e)
      toast.error('Kunde inte öppna kundens schema')
    }
  }, [navigate, rollBas])

  const s = bild.summa
  const v = matt === 'stationer' ? s.stationer : s.antal
  const ord = matt === 'stationer' ? ' stationer' : ''
  const antalTekniker = bild.tekniker.length
  const underrubrik = `${antalTekniker} tekniker,${s.planerade} ${s.planerade === 1 ? 'kontroll' : 'kontroller'} ${lage === 'kommande' ? 'bokade' : 'planerade'} i ${namn}`

  return (
    <div className="max-w-[1500px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col gap-5 min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-white leading-tight">
            <Icon name="utrustning.kontroller" size={24} className="text-[#20c58f] flex-shrink-0" />
            Månadens kontroller
          </h1>
          <p className="mt-1 text-[13px] text-slate-400">{laddar ? 'Hämtar kontrollerna...' : underrubrik}</p>
        </div>
        <div className="flex items-center gap-3">
          {uppdaterad && <span className="text-[13px] text-slate-400">Uppdaterad <span className="tabular-nums">{klockslag(uppdaterad)}</span></span>}
          <button type="button" onClick={uppdatera} disabled={laddar} className={RADKNAPP}>
            <Icon name={laddar ? 'allman.laddar' : 'utrustning.uppdatera'} size={20} className={laddar ? 'animate-spin' : ''} />
            Uppdatera
          </button>
        </div>
      </header>

      <HjalpText id="manadens-kontroller" rubrik="Månadens kontroller" utanRubrik>
        Ärendet bestämmer vem som gör kontrollen och när. Öppna ärendet för att flytta tiden eller byta tekniker.
      </HjalpText>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start min-w-0">
        <div className="flex flex-col gap-4 min-w-0">
          <section aria-label="Månad" className={`${KORT} px-4 pt-3 pb-4 flex flex-col gap-2.5`}>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 -ml-2">
              <button type="button" onClick={() => valjManad(flyttaManad(manad, -1))} className={IKONKNAPP} aria-label="Föregående månad">
                <Icon name="allman.chevron-vanster" size={20} />
              </button>
              <h2 aria-live="polite" className="min-w-[9.5em] text-center text-[22px] font-bold text-white">{namn} {ar}</h2>
              <button type="button" onClick={() => valjManad(flyttaManad(manad, 1))} className={IKONKNAPP} aria-label="Nästa månad">
                <Icon name="allman.chevron" size={20} />
              </button>
              {manad !== denna && (
                <button type="button" onClick={() => valjManad(denna)} className="min-h-[44px] px-1 inline-flex items-center text-sm font-semibold text-[#20c58f] hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]">
                  Denna månad
                </button>
              )}
            </div>

            {!laddar && (
              <div className="flex flex-col gap-2.5">
                {lage === 'avslutad' ? (
                  <>
                    <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-slate-400">
                      <b className="text-[15px] font-semibold text-white">{forstaStor(namn)}</b>
                      <span className="tabular-nums">{matt === 'stationer' ? `${s.planeradeStationer} stationer planerade` : `${s.planerade} planerade`}</span>
                      <Punkt ton="gron"><span className="tabular-nums">{v.utford}</span>{ord} utförda i månaden</Punkt>
                      <Punkt ton="gronsvag"><span className="tabular-nums">{v.utfordSenare}</span>{ord} utförda senare</Punkt>
                      <Punkt ton="bla"><span className="tabular-nums">{v.pagaende}</span>{ord} påbörjade</Punkt>
                      <Punkt ton="orange"><span className="tabular-nums">{v.inteUtford}</span>{ord} inte utförda</Punkt>
                    </p>
                    <Stapel stor delar={[['utford', v.utford], ['utfordSenare', v.utfordSenare], ['pagaende', v.pagaende], ['inteUtford', v.inteUtford]]} />
                    <p className="text-[13px] text-slate-400">
                      Månaden är avslutad. Dessutom utfördes <span className="tabular-nums">{s.antal.utfordTidigare}</span> {s.antal.utfordTidigare === 1 ? 'kontroll' : 'kontroller'} från tidigare månader under {namn}.
                    </p>
                  </>
                ) : lage === 'kommande' ? (
                  <>
                    <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-slate-400">
                      <b className="text-[15px] font-semibold text-white">{forstaStor(namn)}</b>
                      <Punkt ton="gra"><span className="tabular-nums">{v.kvar}</span>{ord} bokade</Punkt>
                      {v.pagaende > 0 && <Punkt ton="bla"><span className="tabular-nums">{v.pagaende}</span>{ord} påbörjade</Punkt>}
                    </p>
                    <Stapel stor delar={[['utford', v.utford], ['pagaende', v.pagaende], ['kvar', v.kvar]]} />
                    <p className="text-[13px] text-slate-400">Försenade kontroller räknas i innevarande månad.</p>
                  </>
                ) : (
                  <>
                    <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-slate-400">
                      <b className="text-[15px] font-semibold text-white">{forstaStor(namn)}</b>
                      <Punkt ton="gron"><span className="tabular-nums">{v.utford}</span>{ord} utförda</Punkt>
                      <Punkt ton="gra"><span className="tabular-nums">{v.kvar}</span>{ord} kvar</Punkt>
                      <Punkt ton="orange"><span className="tabular-nums">{v.forsenad}</span>{ord} försenade</Punkt>
                      <Punkt ton="bla"><span className="tabular-nums">{v.pagaende}</span>{ord} påbörjade</Punkt>
                    </p>
                    <Stapel stor delar={[['utford', v.utford], ['kvar', v.kvar], ['forsenad', v.forsenad]]} />
                    <p className="text-[13px] text-slate-400">
                      Av de försenade är <span className="tabular-nums">{s.forsenadeTidigare}</span> från tidigare månader och <span className="tabular-nums">{s.forsenadeIManaden}</span> från {namn}.
                    </p>
                  </>
                )}
              </div>
            )}
          </section>

          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <label className="relative flex-1 sm:basis-60 min-w-0">
              <span className="sr-only">Sök tekniker eller kund</span>
              <Icon name="allman.sok" size={20} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input
                type="search"
                value={sok}
                onChange={e => setSok(e.target.value)}
                placeholder="Sök tekniker eller kund"
                autoComplete="off"
                className="w-full h-11 pl-11 pr-11 rounded-xl bg-slate-900 border border-slate-700 text-[15px] text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f] [&::-webkit-search-cancel-button]:hidden"
              />
              {sok && (
                <button type="button" onClick={() => setSok('')} aria-label="Rensa sökningen" className={`absolute right-0 top-1/2 -translate-y-1/2 ${IKONKNAPP}`}>
                  <Icon name="allman.stang" size={16} />
                </button>
              )}
            </label>
            <label className="relative sm:w-56 sm:flex-none min-w-0">
              <span className="sr-only">Sortera</span>
              <Icon name="utrustning.sortera" size={20} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <select
                value={aktivSortering}
                onChange={e => setSortering(e.target.value as Sortering)}
                className="w-full h-11 pl-11 pr-3 rounded-xl bg-slate-900 border border-slate-700 text-[15px] text-white appearance-none focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              >
                {valSortering.map(o => <option key={o.varde} value={o.varde}>{o.text}</option>)}
              </select>
            </label>
            <Vaxel<Matt>
              etikett="Räkna i"
              valt={matt}
              onVal={setMatt}
              className="min-w-0 sm:flex-[0_1_360px]"
              val={[
                { varde: 'kontroller', text: 'Antal kontroller', ikon: 'utrustning.kontroller' },
                { varde: 'stationer', text: 'Antal stationer', ikon: 'arende.station' },
              ]}
            />
          </div>

          <Forklaring avslutad={lage === 'avslutad'} stationer={matt === 'stationer'} manadNamn={namn} tidigare={lage === 'innevarande'} />

          {laddar ? (
            <div className="py-16 flex justify-center items-center gap-2 text-slate-400 text-[15px]">
              <Icon name="allman.laddar" size={20} className="animate-spin" />Hämtar kontrollerna...
            </div>
          ) : bild.tekniker.length === 0 && !bild.utanTekniker ? (
            <div className={`${KORT} p-6 text-center`}>
              <Icon name="station.klar" size={32} className="mx-auto text-slate-500" />
              <p className="mt-2 text-[15px] text-slate-300">Inga kontroller i {namn} {ar}.</p>
            </div>
          ) : (
            <TeknikerLista
              rader={rader}
              lage={lage}
              matt={matt}
              dagar={bild.dagar}
              idag={bild.idag}
              manadNamn={namn}
              onRensaSok={() => setSok('')}
              onOppna={setOppetArende}
              onSchema={p => { void oppnaSchema(p) }}
            />
          )}

          {!laddar && bild.utanKontroller.length > 0 && (
            <p className="text-[13px] text-slate-400">Utan kontroller i {namn}: {bild.utanKontroller.join(', ')}.</p>
          )}
        </div>

        <AttRedaUt
          attRedaUt={bild.attRedaUt}
          saknarSchema={saknarSchema}
          teknikerNamn={teknikerNamn}
          idag={bild.idag}
          manadNamn={namn}
          schemaSida={`${rollBas}/rondering-schema`}
          onOppna={setOppetArende}
          onSchema={p => { void oppnaSchema(p) }}
        />
      </div>

      <OppnaKontrollArende caseId={oppetArende} onClose={() => { setOppetArende(null); void laddaManad(manad) }} />

      {schemaId && (
        <EditScheduleModal
          isOpen
          onClose={() => setSchemaId(null)}
          onUpdated={() => { setSchemaId(null); void laddaManad(manad) }}
          scheduleId={schemaId}
        />
      )}
    </div>
  )
}
