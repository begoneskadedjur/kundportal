// Fliken Annonser i Försäljning och marknad: hela den tidigare sidan Marknad, flyttad hit och
// presenterad enligt skissen (Annonser.dc.html). Kontot i siffror som tabell med föregående period,
// förändring och trend, kostnad och konverteringar per dag, per tjänst (kostnad mot spårat fakturerat),
// per kampanj med portalens utfall, söktermer, retargeting och cookiesamtycke.
//
// Kräver behörigheten Marknadsansvarig (sidan visar inte fliken utan den, och RPC:erna marknad_* och
// fm_annonser_* kontrollerar samma flagga). Google Ads mot alla källor står i Översikt (Från annonsklick
// till faktura). Söktermerna kan föreslås som uteslutande sökord (annonser/MarknadSoktermer.tsx).

import { useEffect, useMemo, useState } from 'react'
import {
  marknadService,
  SaknarBehorighetError,
  type MarknadDag,
  type MarknadOversikt,
  type MarknadSoktermer,
  type MarknadUtfall,
} from '../../../services/marknadService'
import { forsaljningMarknadService, type AnnonsKampanjUtfall, type AnnonsTjanst } from '../../../services/forsaljningMarknadService'
import type { StatGran } from '../../../services/webLeadStatistikService'
import { kortDatum, kr, kvot, procent, tal } from '../marknad/marknadFormat'
import { hinkar } from '../webLeads/statistik/statistikData'
import { Fel, Sektion, Statusrad } from './Sektion'
import { Nyckeltalstabell, type Nyckeltalsrad } from './Nyckeltalstabell'
import { TrendDiagram } from './annonser/MarknadDiagram'
import { KampanjTabell } from './annonser/MarknadKampanjer'
import { SoktermTabell } from './annonser/MarknadSoktermer'
import { RetargetingSektion } from './annonser/MarknadRetargeting'
import { SamtyckeSektion } from './annonser/MarknadSamtycke'
import { PerTjanst } from './annonser/PerTjanst'
import { perTjanstRad } from './annonser/perTjanstRad'
import { GRAN_ORD } from './urval'
import type { FlikProps } from './typer'

// Kända glapp i mätningen (docs/begone-se/ads/LAGE.md)
const MATGLAPP = { fran: '2026-09-23', till: '2026-10-05' }
const FORMULAR_LIVE = '2026-10-06'
const HINK_RUBRIK: Record<StatGran, string> = { dag: 'Per dag', vecka: 'Per vecka', manad: 'Per månad' }

interface Data {
  oversikt: MarknadOversikt
  fore: MarknadOversikt | null
  utfall: MarknadUtfall
  utfallFore: MarknadUtfall | null
  sok: MarknadSoktermer
}

/** Ads-dagarna summerade per hink (dag, vecka eller månad) i perioden. */
function perHink(dagar: MarknadDag[], alla: string[]): Array<MarknadDag & { b: string }> {
  const ut = alla.map((b) => ({ b, datum: b, kostnad: 0, klick: 0, visningar: 0, konverteringar: 0, formular: 0, samtal: 0 }))
  for (const d of dagar) {
    // Hinken är den sista som börjar på eller före dagen
    let i = ut.length - 1
    while (i > 0 && ut[i]!.b > d.datum) i--
    const h = ut[i]
    if (!h) continue
    h.kostnad += Number(d.kostnad) || 0
    h.klick += Number(d.klick) || 0
    h.visningar += Number(d.visningar) || 0
    h.konverteringar += Number(d.konverteringar) || 0
    h.formular += Number(d.formular) || 0
    h.samtal += Number(d.samtal) || 0
  }
  return ut
}

export default function FlikAnnonser({ urval, behorighet, omladdning }: FlikProps) {
  const { fran, till, giltig, fore, jamfor, gran } = urval
  const [data, setData] = useState<Data | null>(null)
  const [kampanjUtfall, setKampanjUtfall] = useState<AnnonsKampanjUtfall[] | null>(null)
  const [tjanster, setTjanster] = useState<AnnonsTjanst[] | null>(null)
  const [portalFel, setPortalFel] = useState<string | null>(null)
  const [laddar, setLaddar] = useState(false)
  const [fel, setFel] = useState<string | null>(null)

  useEffect(() => {
    if (!giltig) return
    let aktiv = true
    setLaddar(true)
    setFel(null)
    Promise.all([
      marknadService.oversikt(fran, till),
      fore ? marknadService.oversikt(fore.fran, fore.till) : Promise.resolve(null),
      marknadService.utfall(fran, till),
      fore ? marknadService.utfall(fore.fran, fore.till) : Promise.resolve(null),
      marknadService.soktermer(fran, till, 50),
    ])
      .then(([oversikt, foreOversikt, utfall, utfallFore, sok]) => {
        if (aktiv) setData({ oversikt, fore: foreOversikt, utfall, utfallFore, sok })
      })
      .catch((e: Error) => {
        if (!aktiv) return
        setFel(e instanceof SaknarBehorighetError ? 'Kräver behörigheten Marknadsansvarig.' : e.message)
      })
      .finally(() => {
        if (aktiv) setLaddar(false)
      })
    return () => {
      aktiv = false
    }
  }, [fran, till, giltig, fore, omladdning])

  // Portalens utfall per kampanj och tjänst får fallera utan att resten av fliken gör det
  useEffect(() => {
    if (!giltig) return
    let aktiv = true
    setPortalFel(null)
    Promise.all([forsaljningMarknadService.annonserPerKampanj(fran, till), forsaljningMarknadService.annonserPerTjanst(fran, till)])
      .then(([k, t]) => {
        if (!aktiv) return
        setKampanjUtfall(k)
        setTjanster(t)
      })
      .catch((e: Error) => {
        if (!aktiv) return
        setKampanjUtfall(null)
        setTjanster(null)
        setPortalFel(e.message)
      })
    return () => {
      aktiv = false
    }
  }, [fran, till, giltig, omladdning])

  const alla = useMemo(() => (giltig ? hinkar(fran, till, gran) : []), [fran, till, gran, giltig])
  const serie = useMemo(() => (data ? perHink(data.oversikt.per_dag, alla) : []), [data, alla])

  if (!giltig) return null
  if (!data) return fel ? <Fel>{fel}</Fel> : <div className="h-[420px] bg-slate-700/30 rounded-xl animate-pulse" aria-busy="true" aria-label="Laddar annonserna" />

  const o = data.oversikt
  const t = o.totalt
  const ft = data.fore?.totalt ?? null
  const vis = jamfor && !!ft
  const typ = (x: MarknadOversikt | null, k: 'formular' | 'samtal_annons' | 'samtal_webb') => x?.konv_typer[k]?.antal ?? 0

  const ctr = kvot(t.klick, t.visningar)
  const cpc = kvot(t.kostnad, t.klick)
  const kpk = kvot(t.kostnad, t.konverteringar)
  const fctr = ft ? kvot(ft.klick, ft.visningar) : null
  const fcpc = ft ? kvot(ft.kostnad, ft.klick) : null
  const fkpk = ft ? kvot(ft.kostnad, ft.konverteringar) : null

  const ads = data.utfall.google_ads
  const adsFore = data.utfallFore?.google_ads ?? null
  const avkVarde = ads.genomfort_varde || ads.bokat_varde
  const avk = avkVarde ? kvot(avkVarde, t.kostnad) : null
  const avkFore = adsFore && ft ? kvot(adsFore.genomfort_varde || adsFore.bokat_varde, ft.kostnad) : null
  const sparat = tjanster ? tjanster.reduce((s, r) => s + r.fakturerat, 0) : null
  const konvDec = (n: number) => tal(n, n % 1 ? 1 : 0)

  const rader: Nyckeltalsrad[] = [
    { namn: 'Annonskostnad', varde: kr(t.kostnad), fore: ft ? kr(ft.kostnad) : undefined, forandring: { nu: t.kostnad, fore: ft?.kostnad, neutral: true }, trend: serie.map((s) => s.kostnad) },
    { namn: 'Visningar', varde: tal(t.visningar), fore: ft ? tal(ft.visningar) : undefined, forandring: { nu: t.visningar, fore: ft?.visningar }, trend: serie.map((s) => s.visningar) },
    { namn: 'Klick', varde: tal(t.klick), fore: ft ? tal(ft.klick) : undefined, forandring: { nu: t.klick, fore: ft?.klick }, trend: serie.map((s) => s.klick) },
    { namn: 'CTR', varde: procent(ctr, 2), fore: ft ? procent(fctr, 2) : undefined, forandring: { nu: ctr, fore: fctr }, trend: serie.map((s) => kvot(s.klick, s.visningar)) },
    { namn: 'Snitt-CPC', varde: kr(cpc, 2), fore: ft ? kr(fcpc, 2) : undefined, forandring: { nu: cpc, fore: fcpc, omvand: true }, trend: serie.map((s) => kvot(s.kostnad, s.klick)) },
    {
      namn: 'Konverteringar',
      varde: konvDec(t.konverteringar),
      fore: ft ? konvDec(ft.konverteringar) : undefined,
      forandring: { nu: t.konverteringar, fore: ft?.konverteringar },
      trend: serie.map((s) => s.konverteringar),
    },
    { namn: 'Formulär ifyllt', under: true, varde: tal(typ(o, 'formular')), fore: data.fore ? tal(typ(data.fore, 'formular')) : undefined, forandring: { nu: typ(o, 'formular'), fore: data.fore ? typ(data.fore, 'formular') : null }, trend: serie.map((s) => s.formular) },
    { namn: 'Samtal från annons', under: true, varde: tal(typ(o, 'samtal_annons')), fore: data.fore ? tal(typ(data.fore, 'samtal_annons')) : undefined, forandring: { nu: typ(o, 'samtal_annons'), fore: data.fore ? typ(data.fore, 'samtal_annons') : null } },
    { namn: 'Samtal från webbplatsen', under: true, varde: tal(typ(o, 'samtal_webb')), fore: data.fore ? tal(typ(data.fore, 'samtal_webb')) : undefined, forandring: { nu: typ(o, 'samtal_webb'), fore: data.fore ? typ(data.fore, 'samtal_webb') : null } },
    {
      namn: 'Kostnad per konvertering',
      varde: kr(kpk),
      dampad: kpk == null,
      fore: ft ? kr(fkpk) : undefined,
      forandring: { nu: kpk, fore: fkpk, omvand: true },
      trend: serie.map((s) => kvot(s.kostnad, s.konverteringar)),
    },
    {
      namn: 'Bokat uppdrag',
      varde: `${tal(ads.bokat)} st`,
      underlag: ads.bokat_varde ? kr(ads.bokat_varde) : 'inget värde än',
      fore: adsFore ? `${tal(adsFore.bokat)} st` : undefined,
      forandring: { nu: ads.bokat, fore: adsFore?.bokat },
    },
    {
      namn: 'Genomfört uppdrag',
      varde: `${tal(ads.genomfort)} st`,
      underlag: ads.genomfort_varde ? kr(ads.genomfort_varde) : 'inget värde än',
      fore: adsFore ? `${tal(adsFore.genomfort)} st` : undefined,
      forandring: { nu: ads.genomfort, fore: adsFore?.genomfort },
    },
    {
      namn: 'Avkastning (värde delat med kostnad)',
      varde: avk != null ? tal(avk, 2) : '–',
      dampad: avk == null,
      underlag: avk != null ? `på ${ads.genomfort_varde ? 'genomförda' : 'bokade'} uppdrag` : 'inga bokade uppdrag från Google Ads',
      fore: avkFore != null ? tal(avkFore, 2) : undefined,
      forandring: { nu: avk, fore: avkFore },
    },
    ...(sparat != null
      ? [
          {
            namn: 'Spårat, kronor per annonskrona',
            varde: t.kostnad ? tal(sparat / t.kostnad, 2) : '–',
            underlag: `${kr(sparat)} på förfrågningar från annonserna`,
          } satisfies Nyckeltalsrad,
        ]
      : []),
  ]

  const overlapparGlapp = fran <= MATGLAPP.till && till >= MATGLAPP.fran
  const foreFormular = fran < FORMULAR_LIVE
  const adsSaknasFore = !!o.data.forsta_datum && fran < o.data.forsta_datum
  const ingenUppladdning = data.utfall.uppladdning_totalt === 0
  const kampanjRad = (() => {
    if (!kampanjUtfall) return 'Klicka på en kolumnrubrik för att sortera.'
    const googleMer = o.per_kampanj
      .map((k) => ({ k, p: kampanjUtfall.find((u) => u.campaign_id === k.campaign_id) }))
      .filter(({ k, p }) => k.konverteringar >= 5 && (p?.bokade ?? 0) * 3 < k.konverteringar)
      .map(({ k }) => k.namn.split('|').pop()?.trim() ?? k.namn)
    return googleMer.length
      ? `Google räknar betydligt fler konverteringar än portalen ser bokade i ${googleMer.slice(0, 3).join(' och ')}.`
      : 'Klicka på en kolumnrubrik för att sortera.'
  })()

  return (
    <div className={`space-y-5 transition-opacity ${laddar ? 'opacity-60' : ''}`}>
      {fel && <Fel>{fel}</Fel>}

      <Sektion
        titel="Kontot i siffror"
        ikon="kalla.google-ads"
        under={`Perioden${vis ? ' mot föregående period' : ''} och trend ${GRAN_ORD[gran]}.`}
        info={
          <>
            <p>Google Ads för hela kontot. Annonskostnad exkl. moms enligt Google. Konverteringar räknas på klickdagen, som i Google Ads.</p>
            <p>
              Konverteringar är kontots primära: formulär, samtal från annons och samtal från webbplatsen. Bokat och Genomfört uppdrag
              räknas ur kundportalen för förfrågningar från Google Ads. Avkastning är värdet på genomförda uppdrag (bokade om inga är
              genomförda) delat med annonskostnaden. Spårat, kronor per annonskrona, räknar alla fakturor som hör till förfrågningarna med
              klick-id, ett golv.
            </p>
            {o.data.hamtad_at && <p>Ads-data hämtas varje natt.</p>}
            {adsSaknasFore && <p>Ads-data finns från {o.data.forsta_datum}. Dagar före det räknas som noll.</p>}
            {overlapparGlapp && (
              <p>
                Perioden innehåller {MATGLAPP.fran} till {MATGLAPP.till}: ingen konverteringsmätning på begone.se och annonserna var i stort
                sett avstängda när sajten byttes. Siffrorna från de dagarna säger inget om konvertering.
              </p>
            )}
            {foreFormular && <p>Formulär ifyllt mäts med den nya taggen sedan {FORMULAR_LIVE}; äldre konverteringar kommer från BrightBid-tiden.</p>}
          </>
        }
      >
        <Nyckeltalstabell rader={rader} jamfor={vis} forsteRubrik="Mått" trendRubrik={HINK_RUBRIK[gran]} />
        {(overlapparGlapp || ingenUppladdning) && (
          <div className="flex flex-col gap-1">
            {overlapparGlapp && <Statusrad ton="varning">Perioden innehåller mätglappet {MATGLAPP.fran} till {MATGLAPP.till}.</Statusrad>}
            {ingenUppladdning && <Statusrad ton="varning">Inga uppdrag är uppladdade till Google Ads; Bokat och Genomfört räknas bara ur kundportalen.</Statusrad>}
          </div>
        )}
      </Sektion>

      <Sektion
        titel="Annonskostnad och konverteringar per dag"
        info={<p>Konverteringar räknas på klickdagen, som i Google Ads. Formulär och samtal inklusive sekundära.</p>}
      >
        <TrendDiagram dagar={o.per_dag} />
      </Sektion>

      <Sektion
        titel="Per tjänst: kostnad mot fakturerat"
        ikon="lead.varde"
        under={tjanster ? perTjanstRad(tjanster) : undefined}
        info={
          <>
            <p>
              Annonskostnad och spårat fakturerat på samma skala. Kampanjerna räknas till tjänsten i namnet; borttagna kampanjer, Företag
              och avtal och förfrågningar utan känd kampanj hamnar i Övrigt.
            </p>
            <p>
              Spårat fakturerat är alla fakturor som räknas till förfrågningarna från annonserna (inte bara det första ärendet), exkl. moms.
              Det är ett golv: fakturor som inte kan knytas till en förfrågan räknas inte. Förfrågningarna räknas till kampanjen via
              kampanj-id i adressen (utm_campaign), och de räknas på den dag de kom in: en förfrågan som kom in efter periodens sista dag räknas inte, även om den syns i Leads (Webb).
            </p>
            <p>Varumärke är inte ny efterfrågan: den som söker på Begone har redan hittat oss.</p>
          </>
        }
      >
        {tjanster ? <PerTjanst rader={tjanster} /> : portalFel ? <Fel>{portalFel}</Fel> : <div className="h-40 bg-slate-700/30 rounded-lg animate-pulse" />}
      </Sektion>

      <Sektion
        titel="Per kampanj"
        under={kampanjRad}
        info={
          <>
            <p>
              Google-konverteringar är kontots primära (formulär, samtal från annons, samtal från webbplatsen). Förfrågningar, skräp,
              bokade, vunna och fakturerat kommer ur kundportalen för förfrågningar med kampanjens id; fakturerat är spårat och exkl. moms.
            </p>
            <p>
              Bokat och Värde i Google är uppdragen som laddats upp till Google Ads (Bokat uppdrag och Genomfört uppdrag); värdet är
              genomfört om det finns, annars bokat. ROAS är det värdet delat med kostnaden.
            </p>
          </>
        }
      >
        <KampanjTabell kampanjer={o.per_kampanj} utfall={kampanjUtfall} />
        {portalFel && <Statusrad ton="varning">Portalens utfall per kampanj kunde inte hämtas: {portalFel}</Statusrad>}
      </Sektion>

      <Sektion
        titel="Topp söktermer"
        ikon="allman.sok"
        under={
          data.sok.rader.length
            ? `De ${tal(data.sok.rader.length)} dyraste av ${tal(data.sok.antal_termer)} söktermer med klick.`
            : undefined
        }
        info={
          <p>
            Vad folk faktiskt sökte på när annonserna visades, sorterat på annonskostnad. Med knappen på raden blir söktermen ett förslag om uteslutande sökord under Åtgärder; ingenting ändras i Google Ads. Veckodata: perioden rundas ned till måndagen
            {data.sok.fran_vecka ? `, alltså från veckan ${kortDatum(data.sok.fran_vecka)}` : ''}.
          </p>
        }
      >
        <SoktermTabell data={data.sok} fran={fran} till={till} kanForesla={behorighet.atgarder} />
      </Sektion>

      <Sektion
        titel="Retargeting"
        info={
          <p>
            Besökslistorna för remarketing och om återkommande besökare ger billigare konverteringar än nya, per kampanj och tjänst. En
            lista behöver cirka 1 000 aktiva användare för att kunna användas i sök, och listorna fylls bara med besökare som godkänt
            marknadsföring.
          </p>
        }
      >
        <RetargetingSektion fran={fran} till={till} />
      </Sektion>

      <Sektion
        titel="Cookiesamtycke"
        info={<p>Val i cookiebannern på begone.se. Ingen IP-adress sparas; samtyckes-id är ett anonymt slumpat id per webbläsare.</p>}
      >
        <SamtyckeSektion fran={fran} till={till} />
      </Sektion>
    </div>
  )
}
