// Fliken Offerter och avtal i Försäljning och marknad. Offerter (engångsjobb) och avtalsförslag (löpande
// avtal) hålls isär överallt: två delar överst, diagram per månad, Utfall och värde, Per ansvarig med
// avstämning mot teknikernas Dokumentsignering, Att agera på, ursprunget och vad som hände efter signering.
//
// Data: dokument_statistik (alla offerter och avtal, dokumentStatistikService) och för växeln Bara från
// webbförfrågningar web_inquiry_dokumentstatistik (webLeadStatistikService.hamtaDokument). Omräkningen
// till det som visas står i dokument/dokumentVisning.ts. Utan behörigheten Marknadsansvarig syns alla
// antal men inga belopp: kolumnerna för värde visas inte alls.

import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import type { FlikProps } from './typer'
import { Fel, Sektion, Statusrad, Vaxlar } from './Sektion'
import { kr, tal } from '../marknad/marknadFormat'
import { dokumentStatistikService, type DokumentStatistikAlla } from '../../../services/dokumentStatistikService'
import { webLeadStatistikService, type DokumentStatistik } from '../../../services/webLeadStatistikService'
import {
  BOKNING_PALITLIG_FRAN,
  ageraRader,
  faktureringsdelar,
  manadsserie,
  oversiktAlla,
  oversiktWebb,
  perAnsvarigVisning,
  perAnsvarigWebb,
  utfallRaderAlla,
  utfallRaderWebb,
  type ManadMatt,
} from './dokument/dokumentVisning'
import {
  AgeraTabell,
  AnsvarigTabell,
  AnsvarigTabellWebb,
  EfterSigneringVy,
  FaktureradeVy,
  ManadsDiagram,
  Slagdel,
  UrsprungTabell,
  UtfallTabell,
} from './dokument/DokumentDelar'

type Underlag = 'alla' | 'webb'

const UNDERLAG_VAL: Array<[Underlag, string]> = [
  ['alla', 'Alla offerter och avtal'],
  ['webb', 'Bara från webbförfrågningar'],
]

const MATT_VAL: Array<[ManadMatt, string]> = [
  ['antal', 'Antal'],
  ['varde', 'Värde'],
]

/** Länken till ett dokument: kontorets Dokumentsignering (admin och koordinator) eller säljarens. */
function useDokLank(): (id: string) => string | null {
  const { pathname } = useLocation()
  const bas = pathname.startsWith('/saljare') ? '/saljare/dokumentsignering' : '/koordinator/dokumentsignering'
  return (id: string) => `${bas}?id=${encodeURIComponent(id)}`
}

function Laddar() {
  return <div className="h-[420px] bg-slate-700/30 rounded-xl animate-pulse" aria-busy="true" />
}

export default function FlikDokument({ urval, behorighet, omladdning }: FlikProps) {
  const { fran, till, avtal: lage } = urval
  const [underlag, setUnderlag] = useState<Underlag>('alla')
  const [matt, setMatt] = useState<ManadMatt>('antal')
  const dokLank = useDokLank()

  const [alla, setAlla] = useState<DokumentStatistikAlla | null>(null)
  const [webb, setWebb] = useState<DokumentStatistik | null>(null)
  const [fel, setFel] = useState<string | null>(null)
  const [laddar, setLaddar] = useState(true)

  useEffect(() => {
    let aktiv = true
    setLaddar(true)
    const t = window.setTimeout(() => {
      const hamtning = underlag === 'alla' ? dokumentStatistikService.hamta(fran, till).then((d) => aktiv && setAlla(d)) : webLeadStatistikService.hamtaDokument(fran, till).then((d) => aktiv && setWebb(d))
      hamtning
        .then(() => aktiv && setFel(null))
        .catch((e: Error) => aktiv && setFel(e.message || 'Offerter och avtal kunde inte hämtas'))
        .finally(() => aktiv && setLaddar(false))
    }, 250)
    return () => {
      aktiv = false
      window.clearTimeout(t)
    }
  }, [fran, till, underlag, omladdning])

  // Belopp bara med behörigheten; dokument_statistik döljer också själv (kronor_synliga)
  const belopp = behorighet.belopp && (underlag === 'webb' || alla?.kronor_synliga !== false)

  const visning = useMemo(() => {
    if (underlag === 'alla' && alla) {
      return {
        oversikt: oversiktAlla(alla.summor, lage, belopp),
        utfall: utfallRaderAlla(alla.summor, lage, belopp),
        per: perAnsvarigVisning(alla.per_ansvarig, alla.avstamning_dokumentsignering, lage, belopp),
        agera: ageraRader(alla.atgardslistor, belopp),
        offerSerie: manadsserie(alla.serie_per_manad, 'offert', belopp ? matt : 'antal'),
        avtalSerie: manadsserie(alla.serie_per_manad, 'avtal', belopp ? matt : 'antal'),
      }
    }
    return null
  }, [underlag, alla, lage, belopp, matt])

  const webbVisning = useMemo(() => {
    if (underlag !== 'webb' || !webb) return null
    return {
      oversikt: oversiktWebb(webb, lage, belopp),
      utfall: utfallRaderWebb(webb, lage, belopp),
      per: perAnsvarigWebb(webb, lage, belopp),
      fakturerat: faktureringsdelar(webb.fakturerat),
    }
  }, [underlag, webb, lage, belopp])

  const underlagRad = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
      <span className="text-slate-400">Underlag</span>
      <Vaxlar etikett="Underlag" val={UNDERLAG_VAL} varde={underlag} onVal={setUnderlag} />
    </div>
  )

  const oversikt = visning?.oversikt ?? webbVisning?.oversikt
  const utfall = visning?.utfall ?? webbVisning?.utfall
  if (fel) {
    return (
      <div className="space-y-5">
        {underlagRad}
        <Fel>{fel}</Fel>
      </div>
    )
  }
  if (laddar && !oversikt) {
    return (
      <div className="space-y-5">
        {underlagRad}
        <Laddar />
      </div>
    )
  }
  if (!oversikt || !utfall) return null

  const avtalSumma = alla?.summor.avtal
  const vantAlder = avtalSumma?.vantande_alder_dagar
  const avtalNot =
    lage === 'hela'
      ? 'Avtal räknas med hela avtalstidens värde; saknas det räknas första året gånger avtalstiden.'
      : `Avtal räknas med första årets värde (årsvärdet i Oneflow, annars totalvärdet).${avtalSumma?.utan_belopp ? ` ${tal(avtalSumma.utan_belopp)} av ${tal(avtalSumma.skickade.antal)} avtalsförslag saknar värde.` : ''}`
  const osak = alla?.osakerheter

  return (
    <div className={`space-y-5 ${laddar ? 'opacity-70 transition-opacity' : ''}`} aria-busy={laddar}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {underlagRad}
        {underlag === 'webb' && <span className="text-[13px] text-slate-400">Dokument kopplade till en förfrågan från begone.se</span>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Slagdel o={oversikt.offert} belopp={belopp} lage={lage} />
        <Slagdel o={oversikt.avtal} belopp={belopp} lage={lage} />
      </div>

      {visning && (
        <Sektion
          titel="Skickat per månad och utfall"
          ikon="allman.kalender"
          under="Offerter och avtalsförslag var för sig, med samma axel."
          hoger={belopp ? <Vaxlar etikett="Mått" val={MATT_VAL} varde={matt} onVal={setMatt} /> : undefined}
          info={
            <>
              <p>
                Efter skickat datum i svensk tid, med dokumentens status i dag. Serien börjar {alla?.serie_fran ?? '2026-05'}, när statusar och
                ansvarig blev pålitliga; perioden {fran} till {till} kan börja och sluta mitt i en månad, men diagrammet visar hela månader.
              </p>
              {belopp && matt === 'varde' && (
                <p>
                  I Värde räknas avtal alltid med första årets värde. Värdet för väntande räknas som skickat minus signerat och förfallet; en
                  månad med avböjda visar resten som Väntar svar eller avböjd.
                </p>
              )}
            </>
          }
        >
          <ManadsDiagram offerter={visning.offerSerie} avtal={visning.avtalSerie} matt={belopp ? matt : 'antal'} />
        </Sektion>
      )}

      <Sektion
        titel="Utfall och värde"
        ikon="allman.statistik"
        under={
          underlag === 'webb'
            ? 'Webbunderlaget skiljer inte avböjda från förfallna.'
            : (avtalSumma?.avbojda.antal ?? 0) + (alla?.summor.offert.avbojda.antal ?? 0) === 0
              ? 'Ingen kund har avböjt i Oneflow i perioden; de låter fristen gå ut.'
              : 'Avböjda är kunder som tackat nej i Oneflow.'
        }
        info={
          <>
            <p>
              Förlorade affärer syns oftast som förfallna: kunden låter signeringsfristen gå ut i stället för att avböja. Kolumnen Avböjda står
              kvar så att avvisade syns den dag någon avböjer. Vinstandel av avgjorda är signerade delat med signerade, förfallna och avböjda.
            </p>
            {belopp && <p>{avtalNot} Belopp exklusive moms; ROT- och RUT-offerter sparas inklusive moms och räknas om.</p>}
            {vantAlder && (
              <p>
                Väntande avtalsförslag är i median {tal(vantAlder.median, 1)} dagar gamla, det äldsta {tal(vantAlder.aldsta, 1)} dagar.
              </p>
            )}
            {underlag === 'webb' && (
              <p>
                I webbunderlaget delas offerterna på engångsjobb och offerter till befintliga avtalskunder (kunden har ett signerat eller aktivt
                avtal). Medianen till signering finns bara för alla offerter och avtal.
              </p>
            )}
            {osak && belopp && osak.rot_rut_varde_fran_faktura > 0 && (
              <p>{tal(osak.rot_rut_varde_fran_faktura)} äldre ROT- eller RUT-offerter i perioden har fakturans belopp som värde.</p>
            )}
          </>
        }
      >
        <UtfallTabell rader={utfall} belopp={belopp} />
      </Sektion>

      {visning && alla && (
        <Sektion
          titel="Per ansvarig"
          ikon="rapport.person"
          under={
            visning.per.totalt.avstamning.lage === 'stammer' ? (
              <Statusrad ton="ok">
                Alla {tal(visning.per.rader.length)} stämmer med teknikernas Dokumentsignering: samma dokument och samma utfall.
              </Statusrad>
            ) : (
              <Statusrad ton="varning">
                {tal(visning.per.totalt.avstamning.skiljer)} dokument syns i en annan lista än statistikens; varje dokument räknas ändå på sin ansvarige.
              </Statusrad>
            )
          }
          info={
            <>
              <p>
                Ansvarig är personalen vars e-post står som ansvarig från BeGone på dokumentet. Kolumnen Dokumentsignering jämför antalet här med
                antalet i personens egen lista i Dokumentsignering, räknat med listans urval för samma period.
              </p>
              <p>
                Stämmer betyder samma dokument och samma utfall. Skiljer betyder att ett dokument syns i den ena listan men inte i den andra,
                till exempel ett avslutat avtal eller ett dokument inlagt i efterhand; skälet står per dokument när raden fälls ut. Det handlar om
                vilken lista dokumentet syns i, inte om vem det räknas på.
              </p>
              {visning.per.skapadeAtAndra > 0 && (
                <p>
                  {tal(visning.per.skapadeAtAndra)} dokument är skapade av någon åt en annan ansvarig. De räknas på den ansvarige och syns också i
                  skaparens lista när skaparen ser alla dokument; de gör inte att raden skiljer.
                </p>
              )}
              {belopp && <p>Förfallet värde räknar avtal med första årets värde, oavsett växeln i sidhuvudet.</p>}
              <p>Dokumentsignering går inte att öppna filtrerad på en person med en länk, så raderna länkar inte dit. Dokumenten i en utfälld rad gör det.</p>
            </>
          }
        >
          <AnsvarigTabell per={visning.per} belopp={belopp} lage={lage} dokLank={dokLank} />
        </Sektion>
      )}

      {webbVisning && (
        <Sektion
          titel="Per ansvarig"
          ikon="rapport.person"
          under="Förslag till kunder som kom in via webben."
          info={
            <p>
              Webbunderlaget delar inte upp personens dokument på offerter och avtal och stäms inte av mot Dokumentsignering; byt till Alla
              offerter och avtal för det. Utan ansvarig eller med flera namn hamnar förslaget under Övriga.
            </p>
          }
        >
          <AnsvarigTabellWebb rader={webbVisning.per} belopp={belopp} />
        </Sektion>
      )}

      {visning && (
        <Sektion
          titel="Att agera på"
          ikon="arendelista.att-gora"
          under="Dokument som väntar på någon av oss, läget i dag. Klicka på en rad för dokumenten."
          info={
            <>
              <p>
                Listorna gäller alla förslag sedan 2026-05-01, oberoende av perioden. Väntar svar äldre än 7 dagar, fristen inom 3 dagar (även
                passerad), förfallna senaste 30 dagarna, utkast äldre än 3 dagar och aldrig öppnade (väntar, inte öppnad av kunden på minst 5 dagar).
              </p>
              {(() => {
                const sej = visning.agera.find((r) => r.nyckel === 'signerat_ej_bokat')
                if (!sej?.aldre?.antal) return null
                return (
                  <p>
                    Signerat men inte bokat visar bara offerter sedan {BOKNING_PALITLIG_FRAN}: bokning och fakturering i portalen är pålitliga från
                    oktober 2026. {tal(sej.aldre.antal)} äldre {belopp && sej.aldre.varde != null ? `(${kr(sej.aldre.varde)}) ` : ''}bokades troligen
                    utanför portalens koppling och visas inte.
                  </p>
                )
              })()}
              <p>Öppna leder till dokumentet i Dokumentsignering.</p>
            </>
          }
        >
          <AgeraTabell rader={visning.agera} belopp={belopp} dokLank={dokLank} />
        </Sektion>
      )}

      {visning && alla && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <Sektion
            titel="Var förslagen kommer ifrån"
            ikon="lead.tips"
            under="Ursprunget som står på dokumentet."
            info={
              <p>
                Webbförfrågan: dokumentet är kopplat till en förfrågan från begone.se. Ärende: skapat från ett ärende. B2B-lead: från ett lead i
                Leads. Manuellt skapat: inget av dem.
              </p>
            }
          >
            <UrsprungTabell ursprung={alla.ursprung} belopp={belopp} />
          </Sektion>
          {alla.efter_signering && (
            <Sektion
              titel="Efter signering"
              ikon="sok.faktura"
              under="Vad som hänt med de signerade i perioden."
              info={
                <p>
                  Bokad: offerten har ett bokat ärende. Fakturerad: det finns en faktura på ärendet eller avtalet. Fakturerat mot offertens belopp
                  jämför bara offerter vars värde inte självt kommer från fakturan.
                </p>
              }
            >
              <EfterSigneringVy e={alla.efter_signering} belopp={belopp} />
            </Sektion>
          )}
        </div>
      )}

      {webbVisning && belopp && (
        <Sektion
          titel="Hur de vunna förfrågningarna fakturerades"
          ikon="sok.faktura"
          under={`Samma ${kr(webbVisning.fakturerat.total)} som Värde, vunna i fliken Förfrågningar.`}
          info={
            <p>
              En offert räknas till avtalskunder när den är ställd till en kund som har ett signerat eller aktivt avtal. Alla andra offerter
              räknas som engångsjobb. Direkt på ärendet är fakturor utan signerad offert före.
            </p>
          }
        >
          <FaktureradeVy f={webbVisning.fakturerat} />
        </Sektion>
      )}
    </div>
  )
}
