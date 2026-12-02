// Fliken Översikt i Försäljning och marknad, enligt skissen Main.dc.html. Åtta sektioner uppifrån:
// perioden i en rad, intäkter och annonskostnad (med kryssrutorna som styr Ny försäljning), intäkt per
// annonskrona, portalen och Fortnox, månadssammanställningen, försäljningens ursprung, från annonsklick
// till faktura och senaste mot Google Ads. Allt med kronor kräver Marknadsansvarig; sidan visar inte
// fliken utan den och databasfunktionerna kontrollerar samma flagga.
//
// Data: forsaljning_oversikt, forsaljning_manader och fm_offertintakter_aterkommande
// (services/forsaljningOversiktService), web_inquiry_statistik, dokument_statistik, marknad_oversikt,
// marknad_utfall och ads_atgarder. Hämtningen ligger i oversikt/useOversiktData.ts och räkningen bakom
// kryssrutorna i oversikt/oversiktData.ts (testad).
//
// Brytpunkten (1 delat med täckningsgraden för engångsuppdrag) ritas inte: marginalmotorn
// (src/shared/marginEngine.ts) har kostnadsrader bara för portalens ärenden där tekniker lagt in
// arbetstid och artiklar, i perioden 2026-10-05 till 2026-12-01 16 av 133 engångsfakturor (61 489 kr av
// 770 068 kr), och inga alls för fakturor som skapats för hand i Fortnox. Det räcker inte för ett
// pålitligt tal.

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../../icons/Icon'
import { useAuth } from '../../../contexts/AuthContext'
import { datumNyckel, kr, tal } from '../marknad/marknadFormat'
import { Fel, Sektion, Statusrad, Vaxlar } from './Sektion'
import { skrivUrval } from './urval'
import type { FlikProps } from './typer'
import { useOversiktData } from './oversikt/useOversiktData'
import { GRUPPER, ingarText, lasKryss, nyForsaljning, perAnnonskrona, sparaKryss, type Kryss } from './oversikt/oversiktData'
import { manadsHinkar, veckoHinkar, SPARAT_FRAN, type Hink } from './oversikt/serier'
import { IntakterDiagram, Kryssrutor, UpplosningVaxel, type Upplosning } from './oversikt/IntakterDiagram'
import { KvotDiagram } from './oversikt/KvotDiagram'
import { PortalFortnoxDiagram, PortalFortnoxTabell, type KanalVal } from './oversikt/PortalFortnox'
import { Manadstabell } from './oversikt/Manadstabell'
import { Ursprung } from './oversikt/Ursprung'
import { Kedja } from './oversikt/Kedja'
import { SenasteAds } from './oversikt/SenasteAds'
import { DOKUMENT_FRAN, andelText as pct, exporteraCsv, kedjeSteg, periodUnderlag, tabellrader, uppladdningStillaSedan } from './oversikt/berakning'

const MATGLAPP = { fran: '2026-09-25', till: '2026-10-04' }
const Prick = () => (
  <span className="text-slate-500 px-2" aria-hidden="true">
    ·
  </span>
)

function Skelett({ hojd = 'h-40' }: { hojd?: string }) {
  return <div className={`${hojd} bg-slate-700/30 rounded-lg animate-pulse`} aria-busy="true" />
}

/** Notisen under intäktsdiagrammet: ofärdig månad eller avklippta veckor. */
function ofardigNotis(hinkar: Hink[], upplosning: Upplosning, senasteFaktura: string | null): string | null {
  if (upplosning === 'manad') {
    const p = hinkar.find((h) => h.pagar)
    return p ? `${p.nyckel} pågår${senasteFaktura ? `: fakturor till och med ${senasteFaktura}` : ''}, ritas svagare.` : null
  }
  const delar = hinkar.filter((h) => h.ofardig).map((h) => `${h.etikett} är bara ${h.fran} till ${h.till}`)
  return delar.length ? `${delar.join(', ')}.` : null
}

export default function FlikOversikt({ urval, behorighet, omladdning }: FlikProps) {
  const { fran, till, giltig } = urval
  const { user } = useAuth()
  const anvandare = user?.id ?? null
  const [, setParams] = useSearchParams()
  const { data, laddar } = useOversiktData(fran, till, giltig && behorighet.belopp, omladdning)

  const [kryss, setKryss] = useState<Kryss>(() => lasKryss(anvandare))
  useEffect(() => setKryss(lasKryss(anvandare)), [anvandare])
  const andraKryss = (k: Kryss) => {
    setKryss(k)
    sparaKryss(anvandare, k)
  }
  const [upplosning, setUpplosning] = useState<Upplosning>('manad')
  const [kanalVal, setKanalVal] = useState<KanalVal>('engang')

  const o = data?.oversikt ?? null
  const adsFran = o?.datakallor.google_ads.forsta_dag ?? null
  const andringar = useMemo(() => data?.atgarder?.genomforda ?? [], [data])
  const manadHinkar = useMemo(
    () => (data?.manader ? manadsHinkar(data.manader, data.offertSerie, andringar, { fran, till }, adsFran) : []),
    [data, andringar, fran, till, adsFran],
  )
  const veckHinkar = useMemo(() => (o ? veckoHinkar(o, data?.offert ?? null, andringar, adsFran) : []), [o, data, andringar, adsFran])
  const hinkar = upplosning === 'manad' ? manadHinkar : veckHinkar

  if (!giltig) return null
  if (!behorighet.belopp) return <Fel>Översikten kräver behörigheten Marknadsansvarig.</Fel>
  if (!data) return <div className="h-[420px] bg-slate-700/30 rounded-xl animate-pulse" aria-busy="true" aria-label="Laddar översikten" />
  if (!o) return <Fel>Försäljningen kunde inte hämtas: {data.fel.oversikt ?? 'okänt fel'}</Fel>

  // ---------- Perioden ----------
  const periodGrupper = Object.fromEntries(GRUPPER.map((g) => [g.id, o.grupper[g.id].belopp])) as Record<(typeof GRUPPER)[number]['id'], number>
  const offertPeriod = data.offert?.perioden ?? null
  const ny = nyForsaljning(periodGrupper, offertPeriod, kryss)
  const kvotNy = perAnnonskrona(ny, o.annonskostnad)
  const kvotSpar = perAnnonskrona(o.sparat.webb.belopp, o.annonskostnad)
  const offertAterPeriod = Object.values(offertPeriod ?? {}).reduce((a, b) => a + (b ?? 0), 0)
  const kvotText = kvotNy == null ? (o.annonskostnad > 0 ? 'ej meningsfull' : '–') : tal(kvotNy, 2)
  const adsSaknasFore = !!adsFran && fran < adsFran
  const overlapparGlapp = fran <= MATGLAPP.till && till >= MATGLAPP.fran
  const foreSparning = fran < SPARAT_FRAN

  // ---------- Portalen och Fortnox ----------
  const kanalRad = (() => {
    const i = manadHinkar.filter((h) => h.iPerioden).slice(-3)
    if (!i.length) return 'Vad som faktureras från portalen och vad som fortfarande skapas för hand i Fortnox.'
    const delar = i.map((h) => {
      const p = kanalVal === 'allt' ? h.kanal.portal : (h.kanal.portalEngang ?? 0)
      const f = kanalVal === 'allt' ? h.kanal.fortnox : (h.kanal.fortnoxEngang ?? 0)
      return `${h.etikett} ${pct(Math.max(0, p), Math.max(0, p) + Math.max(0, f))}`
    })
    return `${kanalVal === 'allt' ? 'Allt fakturerat' : 'Engångsförsäljningen'} från portalen: ${delar.join(', ')}.`
  })()

  // ---------- Månadstabellen ----------
  const { rader: tRader, summor: tSummor } = tabellrader(
    manadHinkar,
    kryss,
    data.forfragningarPerManad,
    data.dokumentSerie?.perManad ?? null,
    periodUnderlag(o, offertPeriod, data.forfragningar?.n ?? null, data.dokument, fran, till),
  )

  const stillaSedan = data.utfall ? uppladdningStillaSedan(data.utfall, datumNyckel(new Date())) : null
  const gaTillAtgarder = () => setParams((p) => skrivUrval(p, { flik: 'atgarder' }, urval), { replace: false })

  return (
    <div className={`space-y-5 transition-opacity ${laddar ? 'opacity-60' : ''}`}>
      {/* 1. Perioden i en rad */}
      <Sektion
        titel="Perioden i en rad"
        info={
          <>
            <p>
              Allt fakturerat i perioden: {kr(o.belopp)} på {tal(o.antal_fakturor)} fakturor till {tal(o.unika_kunder)} kunder, varav löpande avtal{' '}
              {kr(o.grupper.avtal_lopande.belopp)}. Från portalen {kr(o.kanal.portal.belopp)}, för hand i Fortnox {kr(o.kanal.fortnox.belopp)}.
            </p>
            <p>Ny försäljning är de intäktsgrupper som är ikryssade under Intäkter och annonskostnad. Kvoten är ny försäljning delat med annonskostnaden.</p>
            <p>
              Spårat till webbförfrågan är fakturerat i perioden på kunder som kom via formulären på begone.se; Google Ads-delen är förfrågningar med
              klick-id. Förfrågningar räknas utan skräp, befintliga kunder och arkiverade; vunnen betyder minst en faktura.
            </p>
            {adsSaknasFore && <p>Google Ads-data finns från {adsFran}; annonskostnaden före det saknas.</p>}
          </>
        }
      >
        <p className="text-[15px] leading-[1.9] text-slate-200">
          Annonskostnad <strong className="text-white">{kr(o.annonskostnad)}</strong>
          <Prick />
          Ny försäljning <strong className="text-white">{kr(ny)}</strong> <span className="text-slate-400">({ingarText(kryss)})</span>
          <Prick />
          <strong className="text-white">{kvotText}</strong> kronor per annonskrona
          <Prick />
          spårat <strong className="text-white">{kr(o.sparat.webb.belopp)}</strong>, varav Google Ads{' '}
          <strong className="text-white">{kr(o.sparat.google_ads.belopp)}</strong>
          {data.forfragningar && (
            <>
              <Prick />
              {tal(data.forfragningar.n)} förfrågningar, {tal(data.forfragningar.vunna)} vunna
            </>
          )}
          {data.dokument && (
            <>
              <Prick />
              {tal(data.dokument.offerter)} offerter och {tal(data.dokument.avtal)} avtalsförslag skickade
            </>
          )}
        </p>
      </Sektion>

      {/* 2. Intäkter och annonskostnad */}
      <Sektion
        titel="Intäkter och annonskostnad"
        ikon="lead.varde"
        under="Staplar: fakturerat per intäktsgrupp. Linje: annonskostnad."
        hoger={<UpplosningVaxel varde={upplosning} onVal={setUpplosning} />}
        info={
          <>
            <p>
              Staplar och linje delar samma axel i kronor. Kryssa i vilka intäktsgrupper som räknas mot annonskostnaden; valet sparas för dig och styr
              Ny försäljning, kvoten, staplarna och månadstabellen.
            </p>
            <p>
              {kryss.offertAterkommande
                ? 'Offertintäkter från återkommande kunder är fakturerat efter signerad offert till kund som inte är ny. Fakturorna ligger redan i någon intäktsgrupp (i dag engång återkommande); är den gruppen ikryssad räknas de bara en gång.'
                : 'Offertintäkter från återkommande kunder är fakturerat efter signerad offert till kund som inte är ny.'}
            </p>
            {upplosning === 'manad' ? (
              <p>
                Tolv månader bakåt från periodens sista månad, men inte före 2026-02 (Fortnox-historiken börjar 2026-02-02). Perioden är markerad med
                ljusare bakgrund och fet etikett, en pågående månad ritas svagare. Talet under månaden är ny försäljning enligt kryssen. Ändringar i Google
                Ads står med sitt nummer under månaden, samma nummer som i fliken Åtgärder.
              </p>
            ) : (
              <p>
                ISO-veckor i perioden, måndag först; veckor som klipps av perioden ritas svagare. Veckorna svänger kraftigt eftersom företagsfakturor går
                i klump vid månadsskiften.
              </p>
            )}
            {adsFran && <p>Google Ads-data finns från {adsFran}. Före det står annonskostnaden som ej mätt; 2026-09-25 till 2026-10-04 saknas.</p>}
          </>
        }
      >
        <Kryssrutor kryss={kryss} onKryss={andraKryss} period={periodGrupper} offertAterPeriod={offertAterPeriod} annonskostnad={o.annonskostnad} />
        {data.fel.offert && <Statusrad ton="varning">Offertintäkterna kunde inte hämtas: {data.fel.offert}</Statusrad>}
        {upplosning === 'manad' && !data.manader ? (
          <Fel>Månaderna kunde inte hämtas: {data.fel.manader ?? 'okänt fel'}</Fel>
        ) : (
          <IntakterDiagram hinkar={hinkar} kryss={kryss} notis={ofardigNotis(hinkar, upplosning, o.datakallor.spegel.senaste_fakturadatum)} />
        )}
      </Sektion>

      {/* 3. Kronor per annonskrona */}
      <Sektion
        titel="Kronor per annonskrona"
        ikon="allman.statistik"
        under="Spårat är golvet, all ny försäljning enligt kryssen är taket."
        info={
          <>
            <p>
              Ny försäljning följer kryssen ovanför. Spårat är fakturerat på kunder som kom via en webbförfrågan; Google Ads ensamt ger{' '}
              {o.annonskostnad > 0 ? tal(o.sparat.google_ads.belopp / o.annonskostnad, 2) : '–'} för perioden. Effekten av annonserna ligger någonstans
              mellan linjerna.
            </p>
            <p>
              Ingen brytpunktslinje: den är 1 delat med täckningsgraden för engångsuppdrag, och täckningsgraden går inte att räkna fram pålitligt ur
              portalen. Kostnadsrader (arbetstid och material) finns bara för en liten del av engångsfakturorna och inte alls för dem som skapas för
              hand i Fortnox.
            </p>
            <p>
              Ihålig punkt: februari till april går ny och återkommande kund inte att skilja säkert, så kvoten är osäker. Pågående månad och månader
              med bara delvis annonsdata ritas inte. Spårningen till webbförfrågan finns från {SPARAT_FRAN}.
            </p>
            {foreSparning && <p>Perioden börjar före {SPARAT_FRAN}; spårat är därför lägre än det skulle vara med hel mätning.</p>}
          </>
        }
      >
        <KvotDiagram hinkar={hinkar} kryss={kryss} periodNy={kvotNy} periodSpar={kvotSpar} />
      </Sektion>

      {/* 4. Portalen och Fortnox */}
      <Sektion
        titel="Portalen och Fortnox"
        ikon="kund.fortnox"
        under={kanalRad}
        hoger={
          <div className="flex items-center gap-3 text-[13px]">
            <span className="text-slate-400">Visa</span>
            <Vaxlar
              etikett="Visa"
              varde={kanalVal}
              onVal={setKanalVal}
              val={[
                ['engang', 'Engångsförsäljning'],
                ['allt', 'Allt fakturerat'],
              ]}
            />
          </div>
        }
        info={
          <>
            <p>
              Från portalen: fakturan finns i portalen med samma fakturanummer som i Fortnox. För hand i Fortnox: fakturan finns bara i Fortnox och
              saknar ärende, tekniker och källa i portalen. De två hålls isär så att övergången till portalen går att följa.
            </p>
            <p>
              Engångsförsäljning är de tre engångsgrupperna (ny kund, återkommande kund och ramkund). Kreditfakturor dras i den kanal där de skapats.
              Tabellen gäller perioden, staplarna hela månader.
            </p>
          </>
        }
      >
        {data.manader ? <PortalFortnoxDiagram hinkar={manadHinkar} val={kanalVal} /> : <Fel>Månaderna kunde inte hämtas: {data.fel.manader ?? 'okänt fel'}</Fel>}
        <PortalFortnoxTabell period={o} />
      </Sektion>

      {/* 5. Månadssammanställning */}
      <Sektion
        titel="Månadssammanställning"
        ikon="falt.manad"
        under="Fakturerat per fakturamånad, stämmer mot Fortnox."
        hoger={
          <button
            type="button"
            onClick={() => exporteraCsv(tRader, tSummor, `forsaljning-manader-${fran}-${till}.csv`)}
            disabled={!tRader.length}
            className="inline-flex items-center gap-1.5 text-[13px] text-slate-400 hover:text-white disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
          >
            <Icon name="allman.ladda-ner" size={16} />
            Exportera CSV
          </button>
        }
        info={
          <>
            <p>Ny försäljning och kvoten följer kryssen under Intäkter och annonskostnad. Status visar hur långt klassningen håller; håll muspekaren över för hela förklaringen.</p>
            <p>
              Ej mätt: annonskostnaden före {adsFran ?? 'Google Ads-datat'}, förfrågningar och spårat före {SPARAT_FRAN} (formulären startade 2026-10-06),
              offerter och avtalsförslag före {DOKUMENT_FRAN} (Oneflow-dokumenten är pålitliga därifrån).
            </p>
            <p>
              Månaderna är hela kalendermånader, så summan av månaderna skiljer sig från perioden när perioden börjar eller slutar mitt i en månad.
              Kvoten för månaderna räknar bara månader med hel annonskostnad. Krediter dras på kreditens fakturadatum och kan göra en grupp negativ.
            </p>
          </>
        }
      >
        {data.manader ? <Manadstabell rader={tRader} summor={tSummor} /> : <Fel>Månaderna kunde inte hämtas: {data.fel.manader ?? 'okänt fel'}</Fel>}
        {data.fel.forfragningar && <Statusrad ton="varning">Förfrågningarna kunde inte hämtas: {data.fel.forfragningar}</Statusrad>}
        {data.fel.dokument && <Statusrad ton="varning">Offerter och avtalsförslag kunde inte hämtas: {data.fel.dokument}</Statusrad>}
      </Sektion>

      {/* 6. Försäljningens ursprung */}
      <Sektion
        titel="Försäljningens ursprung"
        ikon="allman.filter"
        under="Hur stor del av varje intäktsgrupp som går att koppla till en webbförfrågan."
        info={
          <>
            <p>
              Spårat: fakturan hör till en webbförfrågan (förfrågans kund och ärenden). Via Google Ads: förfrågan har klick-id (gclid, gbraid eller
              wbraid). Ospårat är kunder som ringt, mejlat eller kommit tillbaka, och allt som fakturerats före spårningen.
            </p>
            <p>Spårat är {pct(o.sparat.webb.belopp, o.belopp)} av allt fakturerat i perioden.</p>
          </>
        }
      >
        <Ursprung period={o} />
        <p className="text-[13px] text-slate-300">
          <strong className="text-white">Spårat totalt {kr(o.sparat.webb.belopp)}</strong>, {pct(o.sparat.webb.belopp, ny)} av ny försäljning enligt
          kryssen, varav Google Ads {kr(o.sparat.google_ads.belopp)}. Resten saknar känd källa.
        </p>
      </Sektion>

      {/* 7. Från annonsklick till faktura */}
      <Sektion
        titel="Från annonsklick till faktura"
        ikon="kalla.google-ads"
        under="Förfrågningarna i perioden och vad de har blivit hittills, Google Ads mot alla källor."
        info={
          <>
            <p>
              Google Ads: förfrågan med klick-id (gclid, gbraid, wbraid). Googles konverteringar är kontots primära (formulär, samtal från annons och
              samtal från webbplatsen), räknade på klickdagen. Förfrågningar räknas utan skräp, befintliga kunder och arkiverade. Bokad: ärende skapat
              eller kopplat. Vunnen: minst en faktura.
            </p>
            <p>
              Fakturerat hittills räknar alla fakturor på förfrågningarna, även efter periodens slut, därför skiljer det från spårat fakturerat i
              perioden ({kr(o.sparat.webb.belopp)}).
            </p>
            {data.utfall && (
              <p>
                Uppladdat till Google: {data.utfall.uppladdning.map((u) => `${tal(u.antal)} ${u.typ === 'bokat' ? 'Bokat uppdrag' : 'Genomfört uppdrag'}`).join(' och ') || 'inget'}.
              </p>
            )}
            {overlapparGlapp && <p>Perioden innehåller mätglappet {MATGLAPP.fran} till {MATGLAPP.till}: sajten byttes och annonserna var i stort sett avstängda.</p>}
          </>
        }
      >
        {data.ads && data.utfall ? (
          <>
            <Kedja steg={kedjeSteg(o.annonskostnad, data.ads, data.utfall)} />
            {stillaSedan && <Statusrad ton="varning">Uppladdningen av Bokat och Genomfört uppdrag till Google står still sedan {stillaSedan}.</Statusrad>}
            {data.utfall.uppladdning_totalt === 0 && <Statusrad ton="varning">Inga uppdrag är uppladdade till Google Ads.</Statusrad>}
          </>
        ) : data.fel.ads ? (
          <Fel>Google Ads kunde inte hämtas: {data.fel.ads}</Fel>
        ) : (
          <Skelett />
        )}
      </Sektion>

      {/* 8. Senaste mot Google Ads */}
      <Sektion titel="Senaste mot Google Ads" ikon="rapport.atgarder">
        {data.atgarder ? (
          <SenasteAds a={data.atgarder} onAllaAtgarder={gaTillAtgarder} />
        ) : (
          <Fel>Åtgärderna kunde inte hämtas: {data.fel.atgarder ?? 'okänt fel'}</Fel>
        )}
      </Sektion>
    </div>
  )
}
