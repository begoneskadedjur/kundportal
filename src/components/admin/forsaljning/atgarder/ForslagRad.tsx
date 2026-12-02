// Ett förslag mot Google Ads med tre svar: Godkänn ändringen, Avslå (valfri motivering) och Vänta (datum
// eller villkor). Godkänn och Avslå bekräftas med ConfirmModal. Svaret sparas med ads_forslag_svara och
// ändrar ingenting i Google Ads. Underlaget, före och efter, risk och vad som krävs ligger bakom (i).

import { useId, useState } from 'react'
import toast from 'react-hot-toast'
import ConfirmModal from '../../../ui/ConfirmModal'
import Button from '../../../ui/Button'
import DateField from '../../../ui/DateField'
import { Forklaring, InfoKnapp, Statusrad } from '../Sektion'
import { adsAtgarderService, type AdsForslag, type Svar } from '../../../../services/adsAtgarderService'
import { datumNyckel, plusDagar } from '../../marknad/marknadFormat'
import { forslagLage, kanBesvaras, kortKampanj, svarText, typText } from './atgarderVisning'
import { meddelaForslagAndrat } from './useVantandeForslag'

type Oppet = null | 'avsla' | 'vanta'

const KNAPP_SEK =
  'min-h-[44px] px-4 rounded-lg border text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] disabled:opacity-50'

function Falt({ rubrik, text }: { rubrik: string; text: string | null }) {
  if (!text) return null
  return (
    <div className="min-w-0">
      <p className="text-slate-400">{rubrik}</p>
      <p className="text-slate-300 whitespace-pre-line">{text}</p>
    </div>
  )
}

export function ForslagRad({ f, onSvarat }: { f: AdsForslag; onSvarat: (ny: AdsForslag) => void }) {
  const [info, setInfo] = useState(false)
  const [oppet, setOppet] = useState<Oppet>(null)
  const [bekrafta, setBekrafta] = useState<null | 'godkand' | 'avslagen'>(null)
  const [motivering, setMotivering] = useState('')
  const [vantaTill, setVantaTill] = useState('')
  const [villkor, setVillkor] = useState('')
  const [sparar, setSparar] = useState(false)
  const infoId = useId()
  const lage = forslagLage(f)
  const svar = svarText(f)
  const kan = kanBesvaras(f)
  const imorgon = plusDagar(datumNyckel(new Date()), 1)

  const spara = async (s: Svar) => {
    setSparar(true)
    try {
      const text = s === 'avslagen' ? motivering : s === 'vanta' ? villkor : null
      const ny = await adsAtgarderService.svara(f.id, s, text, s === 'vanta' ? vantaTill || null : null)
      toast.success(s === 'godkand' ? `Förslag ${f.nummer} godkänt. Inget är ändrat i Google Ads.` : s === 'avslagen' ? `Förslag ${f.nummer} avslaget` : `Förslag ${f.nummer} väntar`)
      setOppet(null)
      setBekrafta(null)
      meddelaForslagAndrat()
      onSvarat(ny)
    } catch (e) {
      toast.error((e as Error).message || 'Svaret kunde inte sparas')
    } finally {
      setSparar(false)
    }
  }

  const vantaGiltig = (!!vantaTill && vantaTill >= imorgon) || !!villkor.trim()

  return (
    <article className="py-4 first:pt-1 border-t border-slate-700/60 first:border-t-0 flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="min-w-0 flex-1 basis-[420px]">
          <p className="text-[13px] text-slate-400">
            Förslag {f.nummer} · {typText(f.typ)} · {kortKampanj(f.kampanj)}
          </p>
          <div className="flex items-start gap-2.5">
            <h3 className="text-[15px] font-semibold text-white">{f.rubrik}</h3>
            <InfoKnapp oppen={info} onVaxla={() => setInfo((o) => !o)} kontrollerar={infoId} etikett="Underlag och risk" />
          </div>
        </div>
        {!svar && <Statusrad ton={lage.ton}>{lage.text}</Statusrad>}
      </div>
      {f.forvantad_effekt && (
        <p className="text-[13px] text-slate-300">
          <span className="text-slate-400">Förväntad effekt: </span>
          {f.forvantad_effekt}
        </p>
      )}
      {info && (
        <Forklaring id={infoId} className="grid grid-cols-1 md:grid-cols-2 gap-x-7 gap-y-3 space-y-0">
          <Falt rubrik="Underlag" text={f.underlag} />
          <Falt rubrik="Före och efter" text={[f.fore && `Före: ${f.fore}`, f.efter && `Efter: ${f.efter}`].filter(Boolean).join('\n') || null} />
          <Falt rubrik="Risk" text={f.risk} />
          <Falt rubrik="Krävs innan" text={f.kravs} />
        </Forklaring>
      )}

      {svar && <Statusrad ton={svar.ton}>{svar.text}</Statusrad>}

      {kan && (
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button variant="primary" className="min-h-[44px]" disabled={sparar} onClick={() => setBekrafta('godkand')}>
            Godkänn ändringen
          </Button>
          <button
            type="button"
            disabled={sparar}
            onClick={() => setOppet(oppet === 'avsla' ? null : 'avsla')}
            aria-expanded={oppet === 'avsla'}
            className={`${KNAPP_SEK} ${oppet === 'avsla' ? 'border-slate-400 bg-slate-700 text-white' : 'border-slate-600 text-slate-300 hover:text-white hover:border-slate-400'}`}
          >
            Avslå
          </button>
          <button
            type="button"
            disabled={sparar}
            onClick={() => setOppet(oppet === 'vanta' ? null : 'vanta')}
            aria-expanded={oppet === 'vanta'}
            className={`${KNAPP_SEK} ${oppet === 'vanta' ? 'border-slate-400 bg-slate-700 text-white' : 'border-slate-600 text-slate-300 hover:text-white hover:border-slate-400'}`}
          >
            {f.status === 'vanta' ? 'Vänta längre' : 'Vänta'}
          </button>
        </div>
      )}

      {kan && oppet === 'avsla' && (
        <div className="flex flex-col gap-2 max-w-[640px]">
          <label className="text-xs font-medium text-slate-400" htmlFor={`${infoId}-mot`}>
            Motivering (valfri)
          </label>
          <textarea
            id={`${infoId}-mot`}
            rows={2}
            value={motivering}
            onChange={(e) => setMotivering(e.target.value)}
            placeholder="Till exempel: flytta aldrig budget från Råttor"
            className="px-3 py-1.5 rounded-lg bg-slate-900/60 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
          />
          <div>
            <button type="button" disabled={sparar} onClick={() => setBekrafta('avslagen')} className={`${KNAPP_SEK} border-slate-500 text-white hover:border-slate-300`}>
              Avslå förslaget
            </button>
          </div>
        </div>
      )}

      {kan && oppet === 'vanta' && (
        <div className="flex flex-col gap-2 max-w-[640px]">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <p className="text-xs font-medium text-slate-400 mb-1">Vänta till</p>
              <DateField value={vantaTill} onChange={(v) => setVantaTill(v || '')} className="pl-9 w-40" aria-label="Vänta till" />
            </div>
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-medium text-slate-400 mb-1" htmlFor={`${infoId}-vil`}>
                eller tills
              </label>
              <input
                id={`${infoId}-vil`}
                value={villkor}
                onChange={(e) => setVillkor(e.target.value)}
                placeholder="Till exempel: minst 30 klick"
                className="w-full px-3 py-1.5 rounded-lg bg-slate-900/60 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              />
            </div>
          </div>
          {vantaTill && vantaTill < imorgon && <p className="text-xs text-amber-400">Datumet måste ligga framåt i tiden.</p>}
          <div>
            <button type="button" disabled={sparar || !vantaGiltig} onClick={() => spara('vanta')} className={`${KNAPP_SEK} border-slate-500 text-white hover:border-slate-300`}>
              Spara Vänta
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={bekrafta != null}
        onClose={() => !sparar && setBekrafta(null)}
        onConfirm={() => bekrafta && spara(bekrafta)}
        loading={sparar}
        title={bekrafta === 'godkand' ? `Godkänn förslag ${f.nummer}?` : `Avslå förslag ${f.nummer}?`}
        message={
          bekrafta === 'godkand'
            ? 'Godkännandet låser förslaget med ditt namn och tid. Inget ändras i Google Ads nu: ändringen görs sedan för hand, loggas och följs upp efter 14 och 28 dagar. Ett godkännande går inte att ångra här.'
            : `Förslaget arkiveras${motivering.trim() ? ' med din motivering' : ''} och kommer inte tillbaka på 60 dagar om inte talen ändras mer än hälften. Ett avslag går inte att ångra här.`
        }
        confirmLabel={bekrafta === 'godkand' ? 'Godkänn ändringen' : 'Avslå'}
      />
    </article>
  )
}
