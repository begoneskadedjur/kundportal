// src/pages/admin/AvstamningPage.tsx
// Avstämning av avtalsfaktureringen: allt där avtalen, portalens fakturor,
// Fortnox eller nattjobben inte stämmer överens. Samma underlag som morgonmejlet.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Icon } from '../../components/icons/Icon'
import { FALT, KNAPP_PRIMAR, KNAPP_SEKUNDAR, KNAPP_TEXT, kr } from '../../components/admin/nyaAvtal/delar'
import { useAuth } from '../../contexts/AuthContext'
import { useRoleBasePath } from '../../hooks/useRoleBasePath'
import { AvstamningService, type AvstamningSvar } from '../../services/avstamningService'
import { AVVIKELSE_ORDNING, AVVIKELSE_RUBRIK, FORTNOX_FRAN, type Avvikelse } from '../../shared/avtalsavstamning'

const KORT = 'rounded-2xl bg-slate-900 border border-slate-700/60 divide-y divide-slate-700/60 overflow-hidden'
const LANK = 'min-h-[44px] inline-flex items-center gap-1 text-sm font-semibold text-[#20c58f] hover:underline'

function Rad({ a, bas, onKlar }: { a: Avvikelse; bas: string; onKlar: ((a: Avvikelse, kommentar: string) => Promise<void>) | null }) {
  const [oppen, setOppen] = useState(false)
  const [kommentar, setKommentar] = useState('')
  const [sparar, setSparar] = useState(false)
  const lank = a.typ === 'nytt_avtal' && a.avtalId
    ? { till: `${bas}/nya-avtal?avtal=${a.avtalId}`, text: 'Öppna avtalet' }
    : a.fakturaId
      ? { till: `${bas}/fakturering?invoiceId=${a.fakturaId}`, text: 'Öppna fakturan' }
      : a.kundId ? { till: `${bas}/befintliga-kunder/${a.kundId}`, text: 'Öppna kundkortet' } : null

  const spara = async () => {
    setSparar(true)
    try {
      await onKlar?.(a, kommentar.trim())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Kunde inte spara')
      setSparar(false)
    }
  }

  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-[15px] font-semibold text-white min-w-0">{a.namn}</span>
        {a.belopp != null && a.belopp !== 0 && (
          <span className="text-sm text-slate-200 tabular-nums whitespace-nowrap">{a.typ === 'fortnox' && a.belopp > 0 ? '+' : ''}{kr(a.belopp)}</span>
        )}
      </div>
      <p className="mt-0.5 text-sm text-slate-300 max-w-[80ch]">{a.text}</p>
      {oppen ? (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void spara() }}>
          <label className="flex-1 min-w-[220px]">
            <span className="block text-[13px] text-slate-400 mb-1">Vad kom du fram till?</span>
            <input className={FALT} value={kommentar} onChange={(e) => setKommentar(e.target.value)} maxLength={300} autoFocus autoComplete="off" />
          </label>
          <button type="button" className={KNAPP_TEXT} onClick={() => setOppen(false)} disabled={sparar}>Avbryt</button>
          <button type="submit" className={KNAPP_PRIMAR} disabled={sparar || !kommentar.trim()}>{sparar ? 'Sparar...' : 'Spara som klart'}</button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-5">
          {lank && <Link to={lank.till} className={LANK}>{lank.text}<Icon name="allman.chevron" size={16} /></Link>}
          {onKlar && a.avtalId && a.typ !== 'nytt_avtal' && <button type="button" className={KNAPP_TEXT} onClick={() => setOppen(true)}>Markera som klart</button>}
        </div>
      )}
    </li>
  )
}

export default function AvstamningPage() {
  const bas = useRoleBasePath()
  const { profile } = useAuth()
  const [svar, setSvar] = useState<AvstamningSvar | null>(null)
  const [fel, setFel] = useState<string | null>(null)
  const [laddar, setLaddar] = useState(true)
  const [visaKlara, setVisaKlara] = useState(false)
  const av = profile?.display_name || profile?.email || null
  const farMarkera = !!profile?.can_approve_invoices

  const hamta = useCallback(async () => {
    setLaddar(true)
    try {
      setSvar(await AvstamningService.hamta())
      setFel(null)
    } catch (e) {
      setFel(e instanceof Error ? e.message : 'Avstämningen kunde inte hämtas')
    } finally {
      setLaddar(false)
    }
  }, [])
  useEffect(() => { void hamta() }, [hamta])

  const klar = async (a: Avvikelse, kommentar: string) => {
    await AvstamningService.markeraKlar(a, kommentar, av)
    toast.success('Markerat som klart.')
    await hamta()
  }
  const oppna = async (a: Avvikelse) => {
    try {
      await AvstamningService.oppnaIgen(a, av)
      await hamta()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Kunde inte öppna')
    }
  }

  return (
    <div className="max-w-[1500px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col gap-5 min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-white leading-tight">
            <Icon name="dok.avtal" size={24} className="text-[#20c58f] flex-shrink-0" />
            Avstämning
          </h1>
          <p className="mt-1 text-[13px] text-slate-400">Här syns allt där avtalen, portalens fakturor och Fortnox inte stämmer överens. Det nya kommer också i ett mejl varje morgon.</p>
        </div>
        <button type="button" className={KNAPP_SEKUNDAR} onClick={() => void hamta()} disabled={laddar}>{laddar ? 'Räknar...' : 'Räkna om'}</button>
      </header>

      {fel && <p role="alert" className="text-sm text-orange-400">{fel}</p>}
      {!svar && !fel && <p className="text-sm text-slate-400">Jämför avtalen med fakturorna...</p>}

      {svar && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="flex flex-col gap-6 min-w-0">
            {svar.avvikelser.length === 0 && (
              <div className={`${KORT} px-4 py-6 text-sm text-slate-300`}>Allt stämmer. {svar.avtal} avtal är jämförda.</div>
            )}
            {AVVIKELSE_ORDNING.map((typ) => {
              const rader = svar.avvikelser.filter((a) => a.typ === typ)
              if (rader.length === 0) return null
              return (
                <section key={typ}>
                  <h2 className="flex items-baseline gap-2 text-[17px] font-semibold text-white mb-2">
                    {AVVIKELSE_RUBRIK[typ]} <span className="text-amber-400 tabular-nums">{rader.length}</span>
                  </h2>
                  <ul className={KORT}>{rader.map((a) => <Rad key={a.nyckel} a={a} bas={bas} onKlar={farMarkera ? klar : null} />)}</ul>
                </section>
              )
            })}
            {svar.hanterade.length > 0 && (
              <section>
                <button type="button" aria-expanded={visaKlara} onClick={() => setVisaKlara((v) => !v)} className="min-h-[44px] text-[15px] font-semibold text-slate-300 hover:text-white">
                  {visaKlara ? 'Dölj' : 'Visa'} {svar.hanterade.length} {svar.hanterade.length === 1 ? 'markerad' : 'markerade'} som klart
                </button>
                {visaKlara && (
                  <ul className={KORT}>
                    {svar.hanterade.map((a) => (
                      <li key={a.nyckel} className="px-4 py-3">
                        <span className="text-[15px] font-semibold text-white">{a.namn}</span>
                        <p className="mt-0.5 text-sm text-slate-400">{a.text}</p>
                        <p className="mt-0.5 text-sm text-slate-300">{a.kommentar} <span className="text-slate-500">{a.nar}{a.av ? `, ${a.av}` : ''}</span></p>
                        {farMarkera && <button type="button" className={KNAPP_TEXT} onClick={() => void oppna(a)}>Öppna igen</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
          <aside className="flex flex-col gap-3 text-[13px] leading-relaxed text-slate-400">
            <h2 className="text-[15px] font-semibold text-white">Vad som jämförs</h2>
            <p><b className="font-semibold text-slate-200">{svar.avtal} avtal.</b> Portalen räknar fram vilka perioder varje avtal ska ha och letar efter fakturan till var och en.</p>
            <p><b className="font-semibold text-slate-200">Fortnox</b> lästes senast {svar.fortnoxLast ? new Date(svar.fortnoxLast).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : 'okänt'}. En faktura som ändras där syns här dagen efter.</p>
            {svar.aldrePerioder > 0 && (
              <p>{svar.aldrePerioder} perioder från före {FORTNOX_FRAN} saknar faktura i portalen men går inte att kontrollera, eftersom Fortnox inte lämnar ut äldre fakturor.</p>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
