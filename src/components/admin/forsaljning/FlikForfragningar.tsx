// Fliken Förfrågningar i Försäljning och marknad: hela den tidigare fliken Statistik i Leads (Webb),
// flyttad hit och presenterad enligt skissen (Forfragningar.dc.html). Nyckeltalen som tabell med
// föregående period, förändring och trend, plus Skräp och Med samtycke till marknadsföring (förut på
// Marknad). Tratten, trenden per kundgrupp eller källa, fördelningarna, värmekartan, geografi,
// tabellen Från förfrågan till affär (med Samtycke och Varav Google Ads), matrisen, ingången, Vad har
// förfrågningarna blivit? och befintliga avtalskunder.
//
// Siffrorna räknas i databasen (web_inquiry_statistik, web_inquiry_dokumentstatistik och
// fm_forfragningar_tillagg). Fliken syns för admin och koordinator; kronor bara med
// behörigheten Marknadsansvarig. Realtid: en ändrad förfrågan hämtar om talen (efter en kort paus).

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import {
  webLeadStatistikService,
  type DokumentStatistik,
  type StatGran,
  type WebLeadStatistik,
} from '../../../services/webLeadStatistikService'
import { forsaljningMarknadService, type ForfragningarTillagg } from '../../../services/forsaljningMarknadService'
import type { WebInquiry } from '../../../types/webInquiry'
import { kr, tal } from '../marknad/marknadFormat'
import { KallaIcon, TjanstIcon } from '../webLeads/WebLeadIcons'
import { KANAL_FARG, arUnderdelad } from '../webLeads/leadKlassning'
import WebLeadsKedja from '../webLeads/WebLeadsKedja'
import WebLeadsBefintliga from '../webLeads/WebLeadsBefintliga'
import {
  andelText,
  grupp,
  hinkar,
  hinkTitel,
  kanalFranNyckel,
  svarstidText,
  tidserie,
  tillFordelning,
  tjanstIkon,
  totalt,
  underGrupp,
} from '../webLeads/statistik/statistikData'
import StatistikTratt from '../webLeads/statistik/StatistikTratt'
import StatistikTrend from '../webLeads/statistik/StatistikTrend'
import StatistikFordelning from '../webLeads/statistik/StatistikFordelning'
import StatistikHeatmap from '../webLeads/statistik/StatistikHeatmap'
import StatistikMatris from '../webLeads/statistik/StatistikMatris'
import { TrattSidospar, TrattUnderVunnen } from '../webLeads/statistik/StatistikDokument'
import { medDokument, type DokUrval } from '../webLeads/statistik/dokumentData'
import { useRaknaMedIVardet } from './dokument/useRaknaMedIVardet'
import { RaknaMedIVardet } from './dokument/RaknaMedIVardet'
import { Fel, Sektion, Statusrad } from './Sektion'
import { Nyckeltalstabell, type Nyckeltalsrad } from './Nyckeltalstabell'
import { GRAN_ORD } from './urval'
import { medTillagg } from './forfragningar/forfragningarData'
import VadHarDeBlivit from './forfragningar/VadHarDeBlivit'
import FormularMatning from './forfragningar/FormularMatning'
import type { FlikProps } from './typer'

const kvot = (a: number, b: number) => (b ? a / b : null)
const HINK_RUBRIK: Record<StatGran, string> = { dag: 'Per dag', vecka: 'Per vecka', manad: 'Per månad' }

function useRealtidsnyckel(): number {
  // Hämta om när en förfrågan ändras, men samla ihop täta ändringar
  const [n, setN] = useState(0)
  useEffect(() => {
    let t: number | undefined
    const kanal = supabase
      .channel('forsaljning-marknad-forfragningar')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'web_inquiries' }, () => {
        window.clearTimeout(t)
        t = window.setTimeout(() => setN((x) => x + 1), 2000)
      })
      .subscribe()
    return () => {
      window.clearTimeout(t)
      supabase.removeChannel(kanal)
    }
  }, [])
  return n
}

interface Data {
  nu: WebLeadStatistik
  fore: WebLeadStatistik | null
  tillagg: ForfragningarTillagg | null
  tillaggFore: ForfragningarTillagg | null
  /** Statistiken per vecka (eller månad) för Vad har förfrågningarna blivit?, när perioden visas per dag. */
  kohort: WebLeadStatistik | null
}

export default function FlikForfragningar({ urval, behorighet, omladdning }: FlikProps) {
  const { fran, till, giltig, gran, fore, jamfor, avtal } = urval
  const visaBelopp = behorighet.belopp
  const realtid = useRealtidsnyckel()
  const kohortGran: StatGran = gran === 'manad' ? 'manad' : 'vecka'

  const [data, setData] = useState<Data | null>(null)
  const [laddar, setLaddar] = useState(true)
  const [fel, setFel] = useState<string | null>(null)
  const [tillaggFel, setTillaggFel] = useState<string | null>(null)

  useEffect(() => {
    if (!giltig) return
    let aktiv = true
    const t = window.setTimeout(() => {
      setLaddar(true)
      setFel(null)
      setTillaggFel(null)
      // Tillägget (samtycke, Google Ads) får fallera utan att resten av fliken gör det
      const tillagg = (f: string, t2: string) =>
        forsaljningMarknadService.forfragningarTillagg(f, t2, gran).catch((e: Error) => {
          if (aktiv) setTillaggFel(e.message)
          return null
        })
      Promise.all([
        webLeadStatistikService.hamta(fran, till, gran),
        fore ? webLeadStatistikService.hamta(fore.fran, fore.till, gran) : Promise.resolve(null),
        tillagg(fran, till),
        fore ? tillagg(fore.fran, fore.till) : Promise.resolve(null),
        kohortGran !== gran ? webLeadStatistikService.hamta(fran, till, kohortGran) : Promise.resolve(null),
      ])
        .then(([nu, f, ti, tiFore, kohort]) => {
          if (aktiv) setData({ nu, fore: f, tillagg: ti, tillaggFore: tiFore, kohort })
        })
        .catch((e: Error) => {
          if (aktiv) setFel(e.message || 'Statistiken kunde inte hämtas')
        })
        .finally(() => {
          if (aktiv) setLaddar(false)
        })
    }, 250)
    return () => {
      aktiv = false
      window.clearTimeout(t)
    }
  }, [fran, till, gran, giltig, fore, kohortGran, omladdning, realtid])

  // Offerter och avtal: antalen i trattens sidospår för alla, kolumnerna i kronor bara med behörighet
  const [dok, setDok] = useState<DokumentStatistik | null>(null)
  useEffect(() => {
    if (!giltig) return
    let aktiv = true
    const t = window.setTimeout(() => {
      webLeadStatistikService
        .hamtaDokument(fran, till)
        .then((d) => {
          if (aktiv) setDok(d)
        })
        .catch(() => {
          if (aktiv) setDok(null)
        })
    }, 300)
    return () => {
      aktiv = false
      window.clearTimeout(t)
    }
  }, [fran, till, giltig, omladdning, realtid])

  // Kolumnerna för offerter och avtal i tabellen: användarens kryss under Räkna med i värdet,
  // avtalsläget från sidhuvudet
  const [dokVal, andraDokVal] = useRaknaMedIVardet()
  const dokUrval = useMemo<DokUrval | null>(
    () => (visaBelopp && dok ? { ...dokVal, visa: true, avtal } : null),
    [visaBelopp, dok, dokVal, avtal],
  )

  const [befintliga, setBefintliga] = useState<WebInquiry[]>([])
  useEffect(() => {
    if (!giltig) return
    let aktiv = true
    forsaljningMarknadService
      .befintliga(fran, till)
      .then((r) => {
        if (aktiv) setBefintliga(r)
      })
      .catch(() => {
        if (aktiv) setBefintliga([])
      })
    return () => {
      aktiv = false
    }
  }, [fran, till, giltig, omladdning, realtid])

  const rader = useMemo(() => data?.nu.rader ?? [], [data])
  const alla = useMemo(() => (giltig ? hinkar(fran, till, gran) : []), [fran, till, gran, giltig])
  const m = totalt(rader)
  const fm = data?.fore ? totalt(data.fore.rader) : null
  const serie = useMemo(() => tidserie(rader, alla), [rader, alla])
  const kedjeRader = useMemo(() => {
    const medDok = dokUrval && dok ? medDokument(rader, dok.rader) : rader
    return medTillagg(medDok, data?.tillagg?.rader)
  }, [rader, dok, dokUrval, data?.tillagg])
  const mKedja = useMemo(() => totalt(kedjeRader), [kedjeRader])
  const kohortRader = data?.kohort?.rader ?? rader
  const kohortAlla = useMemo(() => (giltig ? hinkar(fran, till, kohortGran) : []), [fran, till, kohortGran, giltig])

  const tjanster = useMemo(() => tillFordelning(grupp(rader, 'tjanst'), (r) => <TjanstIcon name={tjanstIkon(r.nyckel)} className="w-4 h-4" />), [rader])
  const kanaler = useMemo(() => {
    const ikon = (r: { nyckel: string }) => {
      const k = kanalFranNyckel(r.nyckel)
      return <KallaIcon name={k} className={`w-4 h-4 ${KANAL_FARG[k]}`} />
    }
    // AI-assistent och Hänvisning som en rad med summa som fälls ut till en rad per källa
    return grupp(rader, 'kanal').map((g) => {
      const [f] = tillFordelning([g], ikon)
      const k = kanalFranNyckel(g.nyckel)
      const under = arUnderdelad(k) ? tillFordelning(underGrupp(rader, k)) : []
      return under.length ? { ...f!, under } : f!
    })
  }, [rader])
  const kundgrupper = useMemo(() => tillFordelning(grupp(rader, 'kundgrupp')), [rader])
  const orter = useMemo(() => tillFordelning(grupp(rader, 'ort')), [rader])
  const ingangar = useMemo(() => tillFordelning(grupp(rader, 'kalla')), [rader])

  if (!giltig) return null
  if (!data) {
    return fel ? <Fel>{fel}</Fel> : <Laddar />
  }

  const ti = data.tillagg
  const tf = data.tillaggFore
  const tidTillagg = new Map((ti?.tid ?? []).map((t) => [t.b, t]))
  const forlorade = m.forl_efter + m.forl_utan
  const foreForlorade = fm ? fm.forl_efter + fm.forl_utan : null
  const tom = m.n === 0
  const vis = jamfor && !!fm
  const hr = HINK_RUBRIK[gran]

  const nyckeltal: Nyckeltalsrad[] = [
    {
      namn: 'Förfrågningar',
      varde: tal(m.n),
      underlag: 'nyförsäljning',
      fore: fm ? tal(fm.n) : undefined,
      forandring: { nu: m.n, fore: fm?.n },
      trend: serie.map((s) => s.n),
    },
    {
      namn: 'Akuta',
      varde: tal(m.akuta),
      underlag: m.n ? `${andelText(m.akuta, m.n)} av alla` : undefined,
      fore: fm ? tal(fm.akuta) : undefined,
      forandring: { nu: m.akuta, fore: fm?.akuta },
      trend: serie.map((s) => s.akuta),
    },
    {
      namn: 'Kontakt samma dag',
      varde: m.n ? andelText(m.samma_dag, m.n) : '–',
      dampad: !m.n,
      underlag: m.n ? `${tal(m.samma_dag)} av ${tal(m.n)}` : undefined,
      fore: fm?.n ? andelText(fm.samma_dag, fm.n) : undefined,
      forandring: { nu: kvot(m.samma_dag, m.n), fore: fm ? kvot(fm.samma_dag, fm.n) : null, satt: 'pe' },
      trend: serie.map((s) => kvot(s.samma_dag, s.n)),
    },
    {
      namn: 'Svarstid, median',
      varde: svarstidText(m.svarstid_median),
      dampad: m.svarstid_median == null,
      underlag: 'till första kontakt',
      fore: fm ? svarstidText(fm.svarstid_median) : undefined,
      forandring: { nu: m.svarstid_median, fore: fm?.svarstid_median, omvand: true },
      trend: serie.map((s) => s.svarstid_median),
    },
    {
      namn: 'Bokade',
      varde: tal(m.bokade),
      underlag: m.n ? `${andelText(m.bokade, m.n)} av förfrågningarna` : undefined,
      fore: fm ? tal(fm.bokade) : undefined,
      forandring: { nu: m.bokade, fore: fm?.bokade },
      trend: serie.map((s) => s.bokade),
    },
    {
      namn: 'Vunna',
      varde: tal(m.vunna),
      underlag: m.bokade ? `${andelText(m.vunna, m.bokade)} av bokade` : 'inga bokade än',
      fore: fm ? tal(fm.vunna) : undefined,
      forandring: { nu: m.vunna, fore: fm?.vunna },
      trend: serie.map((s) => s.vunna),
    },
    {
      namn: 'Förlorade',
      varde: tal(forlorade),
      underlag: m.forl_utan ? `${tal(m.forl_efter)} efter bokning` : forlorade ? 'alla efter bokning' : undefined,
      fore: foreForlorade != null ? tal(foreForlorade) : undefined,
      forandring: { nu: forlorade, fore: foreForlorade, omvand: true },
      trend: serie.map((s) => s.forl_efter + s.forl_utan),
    },
    ...(visaBelopp
      ? [
          {
            namn: 'Värde, vunna',
            varde: m.varde ? kr(m.varde) : '–',
            dampad: !m.varde,
            underlag: m.varde ? `${tal(m.med_varde)} affärer, exkl. moms` : 'inga vunna med belopp än',
            fore: fm ? kr(fm.varde) : undefined,
            forandring: { nu: m.varde, fore: fm?.varde },
            trend: serie.map((s) => s.varde),
          } satisfies Nyckeltalsrad,
        ]
      : []),
    {
      namn: 'Skräp',
      varde: tal(ti?.skrap ?? data.nu.skrap),
      underlag: 'räknas inte ovanför',
      fore: data.fore ? tal(tf?.skrap ?? data.fore.skrap) : undefined,
      forandring: { nu: ti?.skrap ?? data.nu.skrap, fore: data.fore ? (tf?.skrap ?? data.fore.skrap) : null, omvand: true },
      trend: ti ? alla.map((b) => tidTillagg.get(b)?.skrap ?? 0) : undefined,
    },
    {
      namn: 'Med samtycke till marknadsföring',
      varde: ti?.samtycke_underlag ? andelText(ti.samtycke, ti.samtycke_underlag) : '–',
      dampad: !ti?.samtycke_underlag,
      underlag: ti ? `${tal(ti.samtycke)} av ${tal(ti.samtycke_underlag)} utom skräp` : 'kunde inte hämtas',
      fore: tf?.samtycke_underlag ? andelText(tf.samtycke, tf.samtycke_underlag) : undefined,
      forandring: {
        nu: ti ? kvot(ti.samtycke, ti.samtycke_underlag) : null,
        fore: tf ? kvot(tf.samtycke, tf.samtycke_underlag) : null,
        satt: 'pe',
      },
      trend: ti
        ? alla.map((b) => {
            const t = tidTillagg.get(b)
            return t?.underlag ? t.samtycke / t.underlag : null
          })
        : undefined,
    },
  ]

  // Första eller sista hinken är bara en del av en vecka eller månad
  const delvis = gran === 'dag' ? [] : alla.filter((b, i) => (i === 0 && b < fran) || (i === alla.length - 1 && hinkSlut(b, gran) > till))
  const delHink = delvis.length ? `Bara en del i perioden: ${delvis.map((b) => hinkTitel(b, gran, fran, till)).join('; ')}.` : null

  return (
    <div className={`space-y-5 transition-opacity ${laddar ? 'opacity-60' : ''}`}>
      {fel && <Fel>{fel}</Fel>}

      <Sektion
        titel="Förfrågningar i siffror"
        under={`Nyckeltalen med trend ${GRAN_ORD[gran]}.`}
        info={
          <>
            <p>
              Förfrågningar markerade som skräp räknas inte, och förfrågningar från befintliga avtalskunder visas för sig längst ned.
              Nyckeltalen gäller nyförsäljning. I perioden: {tal(data.nu.skrap)} skräp och {tal(data.nu.befintliga)} från befintliga
              avtalskunder.
            </p>
            <p>
              Kontaktad betyder att statusen ändrats från Ny eller att förfrågan bokats. Svarstiden är klocktid från förfrågan till
              första kontakt, även kvällar och helger. Bokad betyder att ett ärende skapats från förfrågan. Vunnen när något av kundens
              ärenden eller avtal har fakturerats: det första ärendet, kundens övriga ärenden och avtal inom 90 dagar från förfrågan,
              återbesök och ärenden bokade från en offert.{' '}
              {visaBelopp && 'Värdet är summan av fakturorna exklusive moms. '}Vad som räknas till en förfrågan syns och kan rättas under
              Ärenden och intäkter i förfrågans fönster.
            </p>
            <p>
              Med samtycke till marknadsföring är andelen av alla förfrågningar utom skräp, befintliga avtalskunder medräknade. Bara de
              med samtycke kan laddas upp till Google som Bokat och Genomfört uppdrag.
            </p>
            <p>
              Förändringen jämförs med lika lång period direkt före; andelar jämförs i procentenheter (p.e.).
              {!jamfor && ' Jämförelsen är avstängd i sidhuvudet.'}
              {jamfor && fm && fm.n === 0 && ' Föregående period har inga förfrågningar, så jämförelsen säger inget än.'}
            </p>
            {tillaggFel && <p className="text-amber-400">Samtycke och Google Ads kunde inte hämtas: {tillaggFel}</p>}
          </>
        }
      >
        <Nyckeltalstabell rader={nyckeltal} jamfor={vis} trendRubrik={hr} />
      </Sektion>

      {tom ? (
        <Sektion titel="Inga förfrågningar under perioden">
          <p className="text-sm text-slate-400">
            Det finns inga förfrågningar för nyförsäljning mellan {fran} och {till}. Välj en längre period; diagrammen fylls så fort
            förfrågningar kommer in från formulären på begone.se.
          </p>
        </Sektion>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Sektion
              titel="Från förfrågan till vunnen"
              info={
                <>
                  {dok && (
                    <p>
                      Sidospåret efter Bokad: {tal(dok.med_dokument)} förfrågningar fick offert eller avtalsförslag, {tal(dok.med_signerat)}{' '}
                      signerade. Under Vunnen syns hur många som vanns direkt och hur många via offert eller avtal.
                    </p>
                  )}
                  <p>
                    Andel av alla förfrågningar och tappet mellan stegen. Utan faktura blir en bokad förfrågan förlorad 30 dagar efter
                    bokningen, 90 dagar om offert skickats. Förlorade prövas om varje natt.
                  </p>
                </>
              }
            >
              <StatistikTratt
                m={m}
                fore={vis ? fm : null}
                sidospar={dok ? <TrattSidospar dok={dok} m={m} /> : undefined}
                underVunnen={dok ? <TrattUnderVunnen dok={dok} m={m} /> : undefined}
              />
            </Sektion>
            <div className="lg:col-span-2 min-w-0">
              <Sektion titel={`Förfrågningar ${GRAN_ORD[gran]}`} info={<p>Staplat per kundgrupp eller källa. Håll över en stapel för detaljer.</p>}>
                <StatistikTrend rader={rader} alla={alla} gran={gran} fran={fran} till={till} />
                {delHink && <Statusrad ton="varning">{delHink}</Statusrad>}
              </Sektion>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            <Sektion titel="Tjänst" under="Vad kunden valde i formuläret">
              <StatistikFordelning rader={tjanster} />
            </Sektion>
            <Sektion
              titel="Källa"
              under="Kanal enligt klick-id och hänvisning"
              info={<p>Kanal enligt klick-id, utm-fält och hänvisning. Fäll ut AI-assistent och Hänvisning för att se varje källa.</p>}
            >
              <StatistikFordelning rader={kanaler} />
            </Sektion>
            <Sektion titel="Kundgrupp" under="Enligt formuläret">
              <StatistikFordelning rader={kundgrupper} />
            </Sektion>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="xl:col-span-2 min-w-0">
              <Sektion
                titel="När kommer förfrågningarna"
                ikon="allman.klocka"
                under="Veckodag och timme i svensk tid"
                info={<p>Mörkare ruta betyder fler förfrågningar den timmen. Håll över en ruta för att läsa av.</p>}
              >
                <StatistikHeatmap rader={rader} />
              </Sektion>
            </div>
            <Sektion titel="Geografi" ikon="rapport.adress" under="Ort enligt adressen, topp 8">
              <StatistikFordelning rader={orter} topp={8} />
            </Sektion>
          </div>

          <Sektion
            titel="Från förfrågan till affär"
            ikon="lead.vunnen"
            under="Hela kedjan per grupp, med samtycke till marknadsföring."
            info={
              <>
                <p>
                  Andelen under Kontaktade och Bokade räknas på förfrågningarna, under Vunna på de bokade. Klicka på en kolumnrubrik för
                  att sortera; Exportera CSV ger hela tabellen.
                </p>
                <p>
                  Samtycke är andelen av gruppens förfrågningar med samtycke till marknadsföring. Under Tjänst visar Varav Google Ads hur
                  många av förfrågningarna som kom från en annons.
                </p>
                {dokUrval && (
                  <p>
                    Kolumnerna för offerter och avtal räknar avtal med {avtal === 'hela' ? 'hela avtalstiden' : 'första årets värde'} enligt
                    valet i sidhuvudet.
                  </p>
                )}
                <p>
                  Google Ads: klick-id (gclid, gbraid, wbraid) eller utm_source google med utm_medium cpc. Organisk: hänvisning från en
                  sökmotor. Direkt: ingen hänvisning.
                </p>
              </>
            }
          >
            {dokUrval && (
              <div className="mb-3">
                <RaknaMedIVardet urval={dokVal} onAndra={andraDokVal} />
              </div>
            )}
            <WebLeadsKedja rader={kedjeRader} summa={mKedja} fran={fran} till={till} urval={dokUrval} visaBelopp={visaBelopp} tillagg={!!data.tillagg} />
          </Sektion>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="xl:col-span-2 min-w-0">
              <Sektion titel="Kundens val mot bokad tjänst" under="Tjänsten kunden valde på sajten mot tjänsten som bokades i ärendet">
                <StatistikMatris rader={rader} />
              </Sektion>
            </div>
            <Sektion titel="Ingång på sajten" under="Formuläret förfrågan skickades från">
              <StatistikFordelning rader={ingangar} />
            </Sektion>
          </div>

          <VadHarDeBlivit rader={kohortRader} alla={kohortAlla} gran={kohortGran} fran={fran} till={till} />
        </>
      )}

      <FormularMatning fran={fran} till={till} omladdning={omladdning} />

      <WebLeadsBefintliga befintliga={befintliga} />
    </div>
  )
}

/** Sista dagen i en vecka eller månad som börjar på b. */
function hinkSlut(b: string, gran: StatGran): string {
  const [y, m, d] = b.split('-').map(Number)
  const t = gran === 'manad' ? new Date(y!, m!, 0) : new Date(y!, m! - 1, d! + 6)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

function Laddar() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Laddar förfrågningarna">
      <div className="h-[420px] bg-slate-700/30 rounded-xl animate-pulse" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="h-72 bg-slate-700/30 rounded-xl animate-pulse" />
        <div className="h-72 lg:col-span-2 bg-slate-700/30 rounded-xl animate-pulse" />
      </div>
    </div>
  )
}
