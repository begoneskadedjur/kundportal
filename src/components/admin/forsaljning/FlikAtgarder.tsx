// Fliken Åtgärder i Försäljning och marknad: dialogen med Google Ads. Förslagen väntar på beslut,
// svaren sparas med vem och när, genomförda ändringar följs upp efter 14 och 28 dagar.
// Kräver behörigheten Marknadsansvarig (databasen spärrar också, ads_atgarder ger 42501).
//
// Knapparna ändrar ingenting i Google Ads: ett godkännande låser förslaget, ändringen görs sedan för hand
// av Ads-specialisten och loggas (ads_andringar). Ett svar går inte att ångra i portalen: ads_forslag_svara
// besvarar bara förslag som väntar, så Godkänn och Avslå är slutliga. Ett Vänta kan däremot ändras till
// Godkänn, Avslå eller ett nytt Vänta så länge förslaget väntar.
//
// Antalet väntande förslag till fliketiketten: useVantandeForslag i atgarder/useVantandeForslag.ts.

import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { FlikProps } from './typer'
import { Fel, Forklaring, InfoKnapp, Sektion, Statusrad, Tomt, Vaxlar } from './Sektion'
import { Icon } from '../../icons/Icon'
import { datumNyckel, tal } from '../marknad/marknadFormat'
import { adsAtgarderService, type AdsAtgarder } from '../../../services/adsAtgarderService'
import { forsaljningMarknadService, type Datakallor, type ForfragningarTillagg } from '../../../services/forsaljningMarknadService'
import { ForslagRad } from './atgarder/ForslagRad'
import { svarText, svTidpunkt, uppfoljningText, utlatandeFor, utlatandeTon } from './atgarder/atgarderVisning'

type Logg = 'period' | 'alla'

const LOGG_VAL: Array<[Logg, string]> = [
  ['period', 'I perioden'],
  ['alla', 'Hela loggen'],
]

/** Loggen och förslagen började hösten 2026; hela loggen hämtas härifrån. */
const LOGGENS_START = '2026-01-01'
const VISA_FORST = 10

export default function FlikAtgarder({ urval, behorighet, omladdning }: FlikProps) {
  const idag = datumNyckel(new Date())
  const [logg, setLogg] = useState<Logg>('period')
  // Svar som ges i dag ska synas direkt: hämtningen går till i dag även när perioden slutar i går
  const fran = logg === 'alla' ? LOGGENS_START : urval.fran
  const till = urval.till > idag ? urval.till : idag

  const [data, setData] = useState<AdsAtgarder | null>(null)
  const [fel, setFel] = useState<string | null>(null)
  const [laddar, setLaddar] = useState(true)
  const [hamtaIgen, setHamtaIgen] = useState(0)
  const [visaAlla, setVisaAlla] = useState(false)
  const [bannerOppen, setBannerOppen] = useState(false)
  const bannerId = useId()
  const banner = { oppen: bannerOppen, vaxla: () => setBannerOppen((o) => !o), id: bannerId }

  useEffect(() => {
    if (!behorighet.atgarder) return
    let aktiv = true
    setLaddar(true)
    adsAtgarderService
      .hamta(fran, till)
      .then((d) => {
        if (!aktiv) return
        setData(d)
        setFel(null)
      })
      .catch((e: Error) => aktiv && setFel(e.message || 'Åtgärderna kunde inte hämtas'))
      .finally(() => aktiv && setLaddar(false))
    return () => {
      aktiv = false
    }
  }, [fran, till, omladdning, hamtaIgen, behorighet.atgarder])

  // Mätningens hälsa: uppladdningen till Google och andelen med samtycke
  const [kallor, setKallor] = useState<Datakallor | null>(null)
  const [samtycke, setSamtycke] = useState<ForfragningarTillagg | null>(null)
  useEffect(() => {
    if (!behorighet.atgarder) return
    let aktiv = true
    forsaljningMarknadService
      .datakallor()
      .then((d) => aktiv && setKallor(d))
      .catch(() => aktiv && setKallor(null))
    forsaljningMarknadService
      .forfragningarTillagg(urval.fran, urval.till, urval.gran)
      .then((d) => aktiv && setSamtycke(d))
      .catch(() => aktiv && setSamtycke(null))
    return () => {
      aktiv = false
    }
  }, [urval.fran, urval.till, urval.gran, omladdning, behorighet.atgarder])

  const onSvarat = useCallback(() => setHamtaIgen((n) => n + 1), [])

  const godkanda = useMemo(() => (data?.besvarade ?? []).filter((f) => f.status === 'godkand'), [data])
  const avslagna = useMemo(() => (data?.besvarade ?? []).filter((f) => f.status === 'avslagen'), [data])
  const genomforda = data?.genomforda ?? []
  const visade = visaAlla ? genomforda : genomforda.slice(0, VISA_FORST)

  if (!behorighet.atgarder) {
    return <Tomt>Åtgärder kräver behörigheten Marknadsansvarig, som en administratör ger under Användarkonton.</Tomt>
  }
  if (fel) return <Fel>{fel}</Fel>
  if (!data) return <div className="h-[420px] bg-slate-700/30 rounded-xl animate-pulse" aria-busy="true" />

  const upp = kallor?.uppladdning
  const senast = upp?.senaste ? datumNyckel(new Date(upp.senaste)) : null
  const uppStilla = !!senast && senast < datumNyckel(new Date(Date.now() - 7 * 86400000))
  const samtyckePct = samtycke && samtycke.samtycke_underlag ? Math.round((100 * samtycke.samtycke) / samtycke.samtycke_underlag) : null

  return (
    <div className={`space-y-5 ${laddar ? 'opacity-70 transition-opacity' : ''}`} aria-busy={laddar}>
      <div className="rounded-xl border border-slate-700 bg-slate-800/40 px-4 py-3 space-y-2">
        <div className="flex items-start gap-3">
          <Icon name="allman.las" size={20} className="text-slate-400 flex-none mt-0.5" />
          <p className="text-sm font-medium text-white flex-1">
            Knapparna ändrar ingenting i Google Ads. Ett godkännande låser förslaget; ändringen görs sedan för hand och loggas.
          </p>
          <InfoKnapp oppen={banner.oppen} onVaxla={banner.vaxla} kontrollerar={banner.id} etikett="Så går det till" />
        </div>
        {banner.oppen && (
          <Forklaring id={banner.id}>
            <p>
              Godkänn låser förslaget med ditt namn och tid. Därefter bygger Ads-specialisten en ändringsfil, provkör den utan att spara och
              genomför den med ditt godkännande antecknat. Ändringen loggas med nummer och följs upp efter 14 och 28 dagar.
            </p>
            <p>
              Avslå arkiverar förslaget med ditt skäl. Vänta tar ett datum eller ett villkor, och förslaget kommer tillbaka med nya tal natten
              efter datumet. Godkänn och Avslå går inte att ångra i portalen; ett Vänta kan ändras så länge förslaget väntar.
            </p>
          </Forklaring>
        )}
      </div>

      <Sektion
        titel="Väntar på ditt beslut"
        ikon="falt.vantar"
        under={
          data.vantande.length
            ? `${tal(data.vantande.length)} förslag ur kontot och portalen. Underlaget bakom (i) på varje förslag.`
            : 'Inga förslag väntar på svar.'
        }
      >
        {data.vantande.length > 0 && (
          <div>
            {data.vantande.map((f) => (
              <ForslagRad key={f.id} f={f} onSvarat={onSvarat} />
            ))}
          </div>
        )}
      </Sektion>

      {godkanda.length > 0 && (
        <Sektion titel="Godkända, väntar på genomförande" ikon="kund.beslut" under="Inget av detta är ändrat i Google Ads än.">
          <ul className="space-y-2">
            {godkanda.map((f) => {
              const s = svarText(f)
              return (
                <li key={f.id} className="text-[13px]">
                  <span className="text-slate-400">Förslag {f.nummer} · </span>
                  <span className="text-white font-medium">{f.rubrik}</span>
                  {s && (
                    <span className="block">
                      <Statusrad ton={s.ton}>{s.text}</Statusrad>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </Sektion>
      )}

      <Sektion
        titel="Genomförda ändringar"
        ikon="allman.historik"
        under={logg === 'alla' ? `Hela ändringsloggen, ${tal(genomforda.length)} ändringar.` : `Uppföljning efter 14 och 28 dagar, ${tal(genomforda.length)} ändringar i perioden.`}
        hoger={<Vaxlar etikett="Vilka ändringar" val={LOGG_VAL} varde={logg} onVal={(v) => { setLogg(v); setVisaAlla(false) }} />}
        info={
          <>
            <p>
              Ur ändringsloggen (docs/begone-se/ads/andringslogg.jsonl). Numren är desamma som i loggen. Dag 14 är en tidig läsning, dag 28
              utvärderingen; utlåtandet är dag 28 när det finns.
            </p>
            <p>
              För lite data: under 30 klick eller under 3 förfrågningar på någon sida, eller kostnadsdata saknas. Annars jämförs förfrågningar per
              annonskrona före och efter: Bättre eller Sämre när skillnaden är säker, annars Ingen säker skillnad. Ändringar samma dag i samma
              kampanjer utvärderas tillsammans.
            </p>
          </>
        }
      >
        {genomforda.length === 0 ? (
          <Tomt>Inga ändringar i perioden. Välj Hela loggen för tidigare ändringar.</Tomt>
        ) : (
          <>
            <div className="overflow-x-auto -mx-1">
              <table className="w-full text-[13px] min-w-[980px]">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-700">
                    {['Nr', 'Datum', 'Ändring', 'Dag 14', 'Dag 28', 'Utlåtande'].map((k) => (
                      <th key={k} scope="col" className="px-2 py-2 text-left font-medium">
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visade.map((g) => {
                    const u = utlatandeFor(g)
                    return (
                      <tr key={g.id} className="border-b border-slate-700/40 align-top">
                        <td className="px-2 py-2.5 font-semibold text-white tabular-nums">{g.nummer}</td>
                        <td className="px-2 py-2.5 whitespace-nowrap tabular-nums text-slate-300">{g.datum}</td>
                        <td className="px-2 py-2.5 text-slate-200 max-w-[440px]">
                          <span className="line-clamp-2" title={g.beskrivning}>
                            {g.beskrivning}
                          </span>
                          {g.godkand_av && <span className="block text-xs text-slate-400 mt-0.5">Godkänd av {g.godkand_av}</span>}
                        </td>
                        <td className="px-2 py-2.5 text-slate-300 w-[200px]">{uppfoljningText(g.dag14)}</td>
                        <td className="px-2 py-2.5 text-slate-300 w-[260px]">{uppfoljningText(g.dag28)}</td>
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          <Statusrad ton={utlatandeTon(u)}>{u}</Statusrad>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {genomforda.length > VISA_FORST && (
              <div>
                <button
                  type="button"
                  onClick={() => setVisaAlla((v) => !v)}
                  className="min-h-[44px] px-3 text-sm text-slate-300 hover:text-white underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
                >
                  {visaAlla ? `Visa de ${VISA_FORST} senaste` : `Visa alla ${tal(genomforda.length)}`}
                </button>
              </div>
            )}
          </>
        )}
      </Sektion>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <Sektion
          titel="Avslagna och väntande"
          ikon="allman.arkiv"
          under={
            avslagna.length || data.vanta.length
              ? `${tal(avslagna.length)} avslagna i perioden och ${tal(data.vanta.length)} som väntar på datum eller villkor.`
              : 'Inga avslagna förslag. Inga förslag väntar på datum eller villkor.'
          }
          info={
            <p>
              Ett avslag arkiveras med skälet. Ett förslag från en regel kommer inte tillbaka på 60 dagar om inte måttet ändrats mer än hälften.
              Vänta tar ett datum eller ett villkor, som minst 30 klick, och förslaget går tillbaka till Väntar på ditt beslut natten efter datumet.
              Ett Vänta kan ändras här så länge förslaget väntar.
            </p>
          }
        >
          {avslagna.length > 0 && (
            <ul className="space-y-2">
              {avslagna.map((f) => {
                const s = svarText(f)
                return (
                  <li key={f.id} className="text-[13px]">
                    <span className="text-slate-400">Förslag {f.nummer} · </span>
                    <span className="text-slate-200">{f.rubrik}</span>
                    {s && (
                      <span className="block">
                        <Statusrad ton={s.ton}>{s.text}</Statusrad>
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {data.vanta.length > 0 && (
            <div>
              {data.vanta.map((f) => (
                <ForslagRad key={f.id} f={f} onSvarat={onSvarat} />
              ))}
            </div>
          )}
        </Sektion>

        <Sektion
          titel="Mätningens hälsa"
          ikon="allman.statistik"
          under="Det Google får veta om förfrågningarna."
          info={
            <>
              <p>
                Bokat uppdrag och Genomfört uppdrag laddas upp till Google varje natt för förfrågningar med klick-id och samtycke till
                marknadsföring. Uppladdningen räknas som stillastående efter 7 dagar utan uppladdning.
              </p>
              <p>Samtycke är andelen av periodens förfrågningar (utom skräp) som har samtycke till marknadsföring och därför kan laddas upp.</p>
            </>
          }
        >
          <div className="flex flex-col gap-1.5">
            {upp ? (
              <Statusrad ton={uppStilla || upp.ej_uppladdade > 0 ? 'varning' : 'ok'}>
                {senast
                  ? uppStilla
                    ? `Uppladdningen till Google står still sedan ${senast}`
                    : `Senaste uppladdningen till Google ${svTidpunkt(upp.senaste)}`
                  : 'Ingen uppladdning till Google än'}
                {`, ${tal(upp.uppladdade)} uppladdade`}
                {upp.ej_uppladdade > 0 ? `, ${tal(upp.ej_uppladdade)} väntar.` : '.'}
              </Statusrad>
            ) : (
              <Statusrad ton="neutral">Uppladdningens läge kunde inte hämtas.</Statusrad>
            )}
            {samtyckePct != null && samtycke ? (
              <Statusrad ton="neutral">
                {tal(samtyckePct)} % av periodens förfrågningar har samtycke till marknadsföring ({tal(samtycke.samtycke)} av{' '}
                {tal(samtycke.samtycke_underlag)}).
              </Statusrad>
            ) : (
              <Statusrad ton="neutral">Andelen med samtycke kunde inte räknas för perioden.</Statusrad>
            )}
          </div>
        </Sektion>
      </div>
    </div>
  )
}
