// src/pages/admin/ForsaljningMarknad.tsx
// Försäljning och marknad: en sida med fem flikar (Översikt, Förfrågningar, Offerter och avtal,
// Annonser, Åtgärder) som ersätter fliken Statistik i Leads (Webb) och sidan Marknad.
// Nås på /admin/forsaljning-marknad och /koordinator/forsaljning-marknad. Säljare har inte sidan
// (Christians beslut 2026-12-03).
//
// Sidhuvudet gäller alla flikar: periodval, Jämför med föregående period, Avtal räknas med första året
// eller hela avtalstiden, datakällornas läge och (i) med periodens förklaringar. Allt urval står i
// adressen (flik, period, fran, till, jamfor, avtal) så att en länk visar samma sak. Flikarna laddas
// först när de öppnas (lazy) och hämtar sina data själva utifrån urvalet (FlikProps). Ladda ned rapport
// (PDF) bygger rapporten för perioden i webbläsaren (forsaljning/rapport/), med samma tal som flikarna.
//
// Behörighet (behorighet.ts): utan Marknadsansvarig syns bara Förfrågningar och Offerter och avtal,
// utan belopp. Byggstenarna och fliksnittet beskrivs i docs/forsaljning-marknad/sidan.md.

import { Component, Suspense, lazy, useEffect, useMemo, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import DateField from '../../components/ui/DateField'
import { Icon } from '../../components/icons/Icon'
import { useAuth } from '../../contexts/AuthContext'
import { forsaljningMarknadService, type Datakallor } from '../../services/forsaljningMarknadService'
import { datumNyckel, datumTid, plusDagar, tal } from '../../components/admin/marknad/marknadFormat'
import { tillatenFlik, useForsaljningBehorighet } from '../../components/admin/forsaljning/behorighet'
import { Fel, Forklaring, InfoKnapp, Statusrad, type StatusTon } from '../../components/admin/forsaljning/Sektion'
import { useInfo } from '../../components/admin/forsaljning/useInfo'
import { useVantandeForslag } from '../../components/admin/forsaljning/atgarder/useVantandeForslag'
import { lasKryss } from '../../components/admin/forsaljning/oversikt/oversiktData'
import toast from 'react-hot-toast'
import {
  FLIKAR,
  GRAN_ORD,
  PERIODER,
  SEDAN_DATUM,
  lasUrval,
  skrivUrval,
  type AvtalsLage,
  type FlikId,
  type PeriodVal,
} from '../../components/admin/forsaljning/urval'
import type { FlikProps } from '../../components/admin/forsaljning/typer'

const OMLADDAD_NYCKEL = 'forsaljning-marknad-omladdad'

/**
 * Laddar en flik. Efter en ny version av portalen finns inte de gamla filerna kvar, och en sida som
 * stått öppen kan då inte hämta fliken. Då laddas sidan om en gång (urvalet står i adressen, så
 * ingenting går förlorat). Hjälper inte det inom en minut visas felet i fliken som vanligt.
 */
function lazyFlik(hamta: () => Promise<{ default: ComponentType<FlikProps> }>): LazyExoticComponent<ComponentType<FlikProps>> {
  return lazy(async () => {
    try {
      return await hamta()
    } catch (e) {
      let nyss = false
      try {
        nyss = Date.now() - Number(sessionStorage.getItem(OMLADDAD_NYCKEL) ?? 0) < 60_000
        if (!nyss) sessionStorage.setItem(OMLADDAD_NYCKEL, String(Date.now()))
      } catch {
        nyss = true
      }
      if (nyss) throw e
      window.location.reload()
      return new Promise<never>(() => undefined)
    }
  })
}

const FLIK_KOMPONENT: Record<FlikId, LazyExoticComponent<ComponentType<FlikProps>>> = {
  oversikt: lazyFlik(() => import('../../components/admin/forsaljning/FlikOversikt')),
  forfragningar: lazyFlik(() => import('../../components/admin/forsaljning/FlikForfragningar')),
  dokument: lazyFlik(() => import('../../components/admin/forsaljning/FlikDokument')),
  annonser: lazyFlik(() => import('../../components/admin/forsaljning/FlikAnnonser')),
  atgarder: lazyFlik(() => import('../../components/admin/forsaljning/FlikAtgarder')),
}

const UNDERRUBRIK: Record<FlikId, string> = {
  oversikt: 'Försäljning, förfrågningar och Google Ads för begone.se.',
  forfragningar: 'Förfrågningarna från formulären på begone.se.',
  dokument: 'Offerter och avtalsförslag och vad de har blivit.',
  annonser: 'Google Ads, söktermer, retargeting och cookiesamtycke.',
  atgarder: 'Förslag och ändringar i Google Ads.',
}

/**
 * Fångar ett fel när en flik ritas (eller inte går att ladda) så att sidhuvudet och de andra flikarna
 * fungerar. Nollställs när fliken byts (key) och när någon trycker Uppdatera.
 */
class FlikFelgrans extends Component<{ children: ReactNode; omladdning: number }, { fel: string | null }> {
  state = { fel: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { fel: e instanceof Error ? e.message : String(e) }
  }
  componentDidUpdate(fore: { omladdning: number }) {
    if (this.state.fel && fore.omladdning !== this.props.omladdning) this.setState({ fel: null })
  }
  render() {
    if (this.state.fel) return <Fel>Fliken kunde inte visas: {this.state.fel}. Ladda om sidan (F5).</Fel>
    return this.props.children
  }
}

/** Uppladdningen till Google räknas som stillastående efter så här många dagar utan uppladdning. */
const UPPLADDNING_STILLA_DAGAR = 7

interface Kallrad {
  ton: StatusTon
  text: string
}

/** Datakällornas läge som statusrader: allt i ordning på en rad, avvikelser på egna rader. */
function kallrader(d: Datakallor | null, marknad: boolean, idag: string): Kallrad[] {
  if (!marknad || !d) return [{ ton: 'ok', text: 'Formulär och Oneflow i realtid' }]
  const delar: string[] = []
  const avvik: Kallrad[] = []
  const igar = plusDagar(idag, -1)
  if (d.google_ads.sista_dag) {
    delar.push(`Google Ads till ${d.google_ads.sista_dag}`)
    if (d.google_ads.sista_dag < plusDagar(igar, -1)) avvik.push({ ton: 'varning', text: `Google Ads har inte hämtats sedan ${d.google_ads.sista_dag}` })
  }
  if (d.fortnox.senaste_fakturadatum) delar.push(`Fortnox till ${d.fortnox.senaste_fakturadatum}`)
  if (d.fortnox.senaste_fel) avvik.push({ ton: 'fel', text: `Fortnox-spegeln: ${d.fortnox.senaste_fel}` })
  delar.push('formulär och Oneflow i realtid')
  const senast = d.uppladdning.senaste ? datumNyckel(new Date(d.uppladdning.senaste)) : null
  if (senast && senast < plusDagar(idag, -UPPLADDNING_STILLA_DAGAR)) {
    avvik.push({ ton: 'varning', text: `Uppladdningen av Bokat och Genomfört uppdrag till Google står still sedan ${senast}` })
  }
  if (d.uppladdning.ej_uppladdade > 0) avvik.push({ ton: 'varning', text: `${tal(d.uppladdning.ej_uppladdade)} uppdrag väntar på uppladdning till Google` })
  return [{ ton: 'ok', text: delar.join(', ').replace(/^./, (c) => c.toUpperCase()) }, ...avvik]
}

export default function ForsaljningMarknad() {
  const { profile, user } = useAuth()
  const [params, setParams] = useSearchParams()
  const behorighet = useForsaljningBehorighet()
  const urval = useMemo(() => lasUrval(params), [params])
  const flik = tillatenFlik(urval.flik, behorighet)
  const [omladdning, setOmladdning] = useState(0)
  const periodInfo = useInfo()
  const vantande = useVantandeForslag(behorighet.atgarder, omladdning)

  // Rapporten för perioden (PDF): samma tal som sidan, Ny försäljning enligt användarens egna kryss
  const [rapportLaddar, setRapportLaddar] = useState(false)
  const laddaRapport = async () => {
    if (!urval.giltig || rapportLaddar) return
    setRapportLaddar(true)
    try {
      const [{ hamtaRapportData }, { byggRapport }, { laddaNerRapport }] = await Promise.all([
        import('../../components/admin/forsaljning/rapport/rapportData'),
        import('../../components/admin/forsaljning/rapport/rapportInnehall'),
        import('../../components/admin/forsaljning/rapport/rapportPdf'),
      ])
      const data = await hamtaRapportData(urval.fran, urval.till)
      const rapport = byggRapport(data, {
        fran: urval.fran,
        till: urval.till,
        avtal: urval.avtal,
        kryss: lasKryss(user?.id ?? null),
        idag: datumNyckel(new Date()),
      })
      await laddaNerRapport(rapport)
      const saknas = Object.keys(data.fel).length + Object.keys(data.oversikt.fel).length
      if (saknas) toast(`Rapporten är nedladdad, men ${saknas} delar kunde inte hämtas och står som saknade i den.`)
      else toast.success('Rapporten är nedladdad')
    } catch (e) {
      toast.error(e instanceof Error ? `Rapporten kunde inte byggas: ${e.message}` : 'Rapporten kunde inte byggas')
    } finally {
      setRapportLaddar(false)
    }
  }

  // Begärd flik som inte är tillåten (eller ingen flik alls): skriv den visade fliken i adressen
  useEffect(() => {
    if (!profile) return
    if (params.get('flik') !== flik) setParams((p) => skrivUrval(p, { flik }, urval), { replace: true })
  }, [profile, params, flik, setParams, urval])

  const [kallor, setKallor] = useState<Datakallor | null>(null)
  useEffect(() => {
    if (!behorighet.marknadsansvarig) return
    let aktiv = true
    forsaljningMarknadService
      .datakallor()
      .then((d) => {
        if (aktiv) setKallor(d)
      })
      .catch(() => {
        if (aktiv) setKallor(null)
      })
    return () => {
      aktiv = false
    }
  }, [behorighet.marknadsansvarig, omladdning])

  const andra = (a: Parameters<typeof skrivUrval>[1], ersatt = true) => setParams((p) => skrivUrval(p, a, urval), { replace: ersatt })

  if (!profile) return null

  const Flik = FLIK_KOMPONENT[flik]
  const flikProps: FlikProps = { urval: { ...urval, flik }, behorighet, omladdning }
  const idag = datumNyckel(new Date())
  const rader = kallrader(kallor, behorighet.marknadsansvarig, idag)

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Icon name="allman.statistik" size={24} className="text-slate-400" />
            Försäljning och marknad
          </h1>
          <p className="text-sm text-slate-400 mt-1">{UNDERRUBRIK[flik]}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOmladdning((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] text-slate-400 hover:text-white rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
            title="Hämta om talen"
          >
            <Icon name="allman.aterstall" size={16} />
            Uppdatera
          </button>
          {behorighet.belopp && (
            <button
              type="button"
              onClick={laddaRapport}
              disabled={!urval.giltig || rapportLaddar}
              aria-busy={rapportLaddar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] text-slate-200 border border-slate-600 rounded-lg hover:text-white hover:border-slate-500 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
              title={`Rapport för ${urval.fran} till ${urval.till} att visa på en genomgång`}
            >
              <Icon name="rapport.ladda-pdf" size={16} />
              {rapportLaddar ? 'Bygger rapporten…' : 'Ladda ned rapport (PDF)'}
            </button>
          )}
        </div>
      </header>

      <nav aria-label="Flikar" className="flex flex-wrap gap-x-7 border-b border-slate-700" role="tablist">
        {FLIKAR.filter((f) => behorighet.flikar.includes(f.id)).map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={flik === f.id}
            onClick={() => andra({ flik: f.id }, false)}
            className={`py-2.5 -mb-px border-b-2 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-t ${
              flik === f.id ? 'border-[#20c58f] text-white font-semibold' : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {f.id === 'atgarder' && vantande ? (
              <>
                {f.namn} <span className="tabular-nums">{vantande}</span>
                <span className="sr-only"> förslag väntar på beslut</span>
              </>
            ) : (
              f.namn
            )}
          </button>
        ))}
      </nav>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <div role="radiogroup" aria-label="Period" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {PERIODER.map(([v, text]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={urval.period === v}
                onClick={() => andra({ period: v as PeriodVal })}
                className={`pb-0.5 border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-t ${
                  urval.period === v ? 'border-[#20c58f] text-white font-semibold' : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {text}
              </button>
            ))}
          </div>
          {urval.period === 'egen' && (
            <div className="flex items-center gap-2">
              <DateField value={urval.fran} onChange={(v) => v && andra({ fran: v })} className="pl-9 w-36" aria-label="Från" />
              <span className="text-slate-500">till</span>
              <DateField value={urval.till} onChange={(v) => v && andra({ till: v })} className="pl-9 w-36" aria-label="Till" />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
            <input type="checkbox" className="accent-[#20c58f]" checked={urval.jamfor} onChange={(e) => andra({ jamfor: e.target.checked })} />
            Jämför med föregående period
          </label>
          {behorighet.belopp && (
            <span className="inline-flex flex-wrap items-center gap-x-2 text-slate-400" role="radiogroup" aria-label="Avtal räknas med">
              Avtal räknas med
              {(
                [
                  ['ar1', 'första året'],
                  ['hela', 'hela avtalstiden'],
                ] as Array<[AvtalsLage, string]>
              ).map(([v, text], i) => (
                <span key={v} className="inline-flex items-center gap-x-2">
                  {i > 0 && <span>eller</span>}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={urval.avtal === v}
                    onClick={() => andra({ avtal: v })}
                    className={`border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-t ${
                      urval.avtal === v ? 'border-[#20c58f] text-white font-semibold' : 'border-transparent hover:text-white'
                    }`}
                  >
                    {text}
                  </button>
                </span>
              ))}
            </span>
          )}
          {urval.giltig ? (
            <span className="inline-flex items-center gap-2 text-slate-300">
              {urval.fran} till {urval.till}, {tal(urval.dagar)} {urval.dagar === 1 ? 'dag' : 'dagar'}, {GRAN_ORD[urval.gran]}
              {behorighet.belopp ? ', exkl. moms' : ''}
              <InfoKnapp oppen={periodInfo.oppen} onVaxla={periodInfo.vaxla} kontrollerar={periodInfo.id} etikett="Om perioden" />
            </span>
          ) : (
            <span className="text-amber-400">Välj ett giltigt datumintervall: från-datumet ska vara före till-datumet.</span>
          )}
        </div>

        <div className="flex flex-col gap-1">
          {rader.map((r) => (
            <Statusrad key={r.text} ton={r.ton}>
              {r.text}
            </Statusrad>
          ))}
        </div>

        {periodInfo.oppen && (
          <Forklaring id={periodInfo.id} className="max-w-[920px]">
            <p>
              Snabbvalen slutar i går, den sista hela dagen: Google Ads hämtas på natten. 12 månader är hela månader. Sedan {SEDAN_DATUM}{' '}
              är veckan då formulären på nya begone.se och den nya konverteringsmätningen startade (formulären 2026-10-06).
            </p>
            <p>
              {urval.jamfor && urval.fore
                ? `Jämförs med ${urval.fore.fran} till ${urval.fore.till}, lika lång period direkt före.`
                : 'Jämförelse med föregående period är avstängd.'}{' '}
              {urval.period === 'sedan' && 'Före 2026-10-05 finns inga förfrågningar och ingen jämförbar mätning, så jämförelsen är av från början.'}
            </p>
            {behorighet.belopp && (
              <p>
                Intäkter räknas på fakturadatum och alla belopp är exkl. moms. Avtal räknas med{' '}
                {urval.avtal === 'hela' ? 'hela avtalstidens värde' : 'första årets värde'}; saknas värdet för hela tiden räknas första året
                gånger avtalstiden. Fortnox-historiken börjar 2026-02-02.
              </p>
            )}
            <p>Mätglapp 2026-09-23 till 2026-10-05: sajten byttes och annonserna var i stort sett avstängda.</p>
            {kallor?.google_ads.senaste_hamtning && <p>Google Ads hämtades senast {datumTid(kallor.google_ads.senaste_hamtning)}.</p>}
            {!behorighet.marknadsansvarig && (
              <p>Översikt, Annonser, Åtgärder och alla belopp kräver behörigheten Marknadsansvarig, som en administratör ger under Användarkonton.</p>
            )}
          </Forklaring>
        )}
      </div>

      {urval.giltig && (
        <FlikFelgrans key={flik} omladdning={omladdning}>
          <Suspense fallback={<div className="h-[420px] bg-slate-700/30 rounded-xl animate-pulse" aria-busy="true" />}>
            <Flik {...flikProps} />
          </Suspense>
        </FlikFelgrans>
      )}
    </div>
  )
}
