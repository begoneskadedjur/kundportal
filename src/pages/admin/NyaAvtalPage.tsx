// src/pages/admin/NyaAvtalPage.tsx
// Nya avtal att godkänna: signerade avtal där fakturorna inte är skapade än.
// Samma sida för admin (/admin/nya-avtal) och koordinator (/koordinator/nya-avtal).
// ?avtal=<contracts.id> eller ?kund=<customers.id> öppnar avtalet direkt (notisen).
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Icon } from '../../components/icons/Icon'
import NyttAvtalModal from '../../components/admin/nyaAvtal/NyttAvtalModal'
import { KNAPP_TEXT, kr, Status } from '../../components/admin/nyaAvtal/delar'
import { useAuth } from '../../contexts/AuthContext'
import { uppdateraNyaAvtal, useNyaAvtal } from '../../hooks/useNyaAvtal'
import { useRoleBasePath } from '../../hooks/useRoleBasePath'
import { idagIso, NyaAvtalService, rakna, type NyttAvtal } from '../../services/nyaAvtalService'
import { annanSummaIAvtalet, normaltForstaDatum } from '../../shared/nyaAvtal'

const KORT = 'rounded-2xl bg-slate-900 border border-slate-700/60 divide-y divide-slate-700/60 overflow-hidden'
const ANTAL_KLARA = 10

function Cell({ etikett, children }: { etikett: string; children: React.ReactNode }) {
  return (
    <span className="flex flex-col min-w-0">
      <span className="text-xs text-slate-500">{etikett}</span>
      <span className="text-sm text-slate-200 tabular-nums">{children}</span>
    </span>
  )
}

function klarText(r: NyttAvtal): string {
  if (r.beslut?.typ === 'ej') return `${r.beslut.skal === 'per_jobb' ? 'Jobben faktureras från ärendena, godkänt' : 'Faktureras inte, valt'} ${r.beslut.nar}${r.beslut.av ? ` av ${r.beslut.av}` : ''}`
  if (r.beslut?.typ === 'godkant') {
    const n = r.beslut.antal ?? 0
    return `Godkänt ${r.beslut.nar}${r.beslut.av ? ` av ${r.beslut.av}` : ''}${n > 0 ? `, ${n} ${n === 1 ? 'faktura' : 'fakturor'}` : ''}`
  }
  if (r.antalFakturor === 0) return 'Faktureringen är pausad i kundkortet'
  return r.franSkapaAvtal ? 'Från Skapa avtal, planerat automatiskt' : 'Fakturorna är skapade'
}

export default function NyaAvtalPage() {
  const bas = useRoleBasePath()
  const { profile } = useAuth()
  const { rader, fel } = useNyaAvtal()
  const [params, setParams] = useSearchParams()
  const [villkor, setVillkor] = useState(30)
  const [allaKlara, setAllaKlara] = useState(false)
  const [oppnar, setOppnar] = useState<string | null>(null)
  const idag = idagIso()
  const av = profile?.display_name || profile?.email || null

  useEffect(() => {
    void uppdateraNyaAvtal()
    NyaAvtalService.betalningsvillkor().then(setVillkor).catch(() => {})
  }, [])

  const vantar = useMemo(() => {
    const dag = (r: NyttAvtal) => r.avtal.contract_start_date ?? r.avtal.start_date ?? '9999'
    return (rader ?? []).filter((r) => r.vantar).sort((a, b) => dag(a).localeCompare(dag(b)))
  }, [rader])
  const klara = useMemo(() => {
    const nar = (r: NyttAvtal) => r.beslut?.nar ?? r.avtal.signed_at?.slice(0, 10) ?? r.avtal.created_at.slice(0, 10)
    return (rader ?? []).filter((r) => !r.vantar).sort((a, b) => nar(b).localeCompare(nar(a)))
  }, [rader])

  const avtalId = params.get('avtal')
  const kundId = params.get('kund')
  const oppet = vantar.find((r) => (avtalId ? r.avtal.id === avtalId : !!kundId && (r.avtal.customer_id === kundId || r.kundkortId === kundId))) ?? null

  const oppna = (id: string | null) => {
    const ny = new URLSearchParams(params)
    ny.delete('kund')
    if (id) ny.set('avtal', id)
    else ny.delete('avtal')
    setParams(ny, { replace: !id })
  }

  const oppnaIgen = async (r: NyttAvtal) => {
    setOppnar(r.avtal.id)
    try {
      await NyaAvtalService.oppnaIgen(r, av)
      await uppdateraNyaAvtal()
      toast.success(`${r.namn} väntar på godkännande igen.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Avtalet kunde inte öppnas')
    } finally {
      setOppnar(null)
    }
  }

  const statusFor = (r: NyttAvtal) => {
    if (!r.kund) return <Status ton="orange">Kunden är inte upplagd</Status>
    const u = NyaAvtalService.uppgifter(r)
    if (!u.start) return <Status ton="gul">Startdatum saknas</Status>
    if (u.form === 'avrop') return u.prislista ? <Status ton="gra">Avrop, jobben faktureras från ärendena</Status> : <Status ton="gul">Prislista saknas</Status>
    if (!u.pris) return <Status ton="gul">Årspremie saknas, välj årspremie eller avrop</Status>
    const normalt = normaltForstaDatum(u.start, u.intervall)
    if (normalt < idag) return <Status ton="orange">Fakturan skulle ha gått {normalt}</Status>
    const forsta = rakna(r, u, villkor).find((f) => f.med)
    return forsta ? <Status ton="gra">Första fakturan {forsta.fakturadatum}</Status> : null
  }

  return (
    <div className="max-w-[1500px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col gap-5 min-w-0">
      <header>
        <h1 className="flex items-center gap-2.5 text-2xl font-bold text-white leading-tight">
          <Icon name="dok.avtal" size={24} className="text-[#20c58f] flex-shrink-0" />
          Nya avtal att godkänna
        </h1>
        <p className="mt-1 text-[13px] text-slate-400">Signerade avtal där fakturorna inte är skapade än. Öppna ett avtal, stäm av mot det signerade dokumentet och godkänn.</p>
      </header>

      {fel && (
        <p role="alert" className="flex flex-wrap items-center gap-x-3 text-sm text-orange-400">
          Avtalen kunde inte hämtas: {fel}
          <button type="button" onClick={() => void uppdateraNyaAvtal()} className="min-h-[44px] font-semibold text-[#20c58f] hover:underline">Försök igen</button>
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="flex flex-col gap-6 min-w-0">
          <section>
            <h2 className="flex items-baseline gap-2 text-[17px] font-semibold text-white mb-2">
              Att godkänna {rader && vantar.length > 0 && <span className="text-amber-400 tabular-nums">{vantar.length}</span>}
            </h2>
            <div className={KORT}>
              {!rader && !fel && <p className="px-4 py-6 text-sm text-slate-400">Hämtar avtalen...</p>}
              {rader && vantar.length === 0 && <p className="px-4 py-6 text-sm text-slate-400">Alla signerade avtal är hanterade.</p>}
              {vantar.map((r) => {
                const avrop = NyaAvtalService.uppgifter(r).form === 'avrop'
                const pris = r.sparade?.pris ?? r.startpris ?? (Number(r.avtal.annual_value) || Number(r.avtal.total_value) || null)
                return (
                  <button
                    key={r.avtal.id}
                    type="button"
                    onClick={() => oppna(r.avtal.id)}
                    className="w-full text-left px-4 py-3.5 flex items-center gap-4 hover:bg-slate-800/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
                  >
                    <span className="flex-1 min-w-0 grid gap-x-4 gap-y-2 lg:grid-cols-[minmax(0,1.5fr)_1fr_1fr] items-center">
                      <span className="min-w-0">
                        <span className="block text-[15px] font-semibold text-white">{r.namn}</span>
                        <span className="block text-[13px] text-slate-400">
                          {r.typ}, {r.avtal.signed_at ? `signerat ${r.avtal.signed_at.slice(0, 10)}` : `upplagt ${r.avtal.created_at.slice(0, 10)}`}
                        </span>
                      </span>
                      <span className="grid grid-cols-2 lg:contents gap-4">
                        <Cell etikett="Börjar gälla">{r.sparade?.start || r.avtal.contract_start_date || r.avtal.start_date || 'Saknas'}</Cell>
                        <Cell etikett="Årspremie exkl. moms">{avrop ? 'Ingen, avrop' : pris ? kr(pris) : 'Saknas'}</Cell>
                      </span>
                      <span className="lg:col-span-3 flex flex-wrap items-center gap-x-4 gap-y-1">
                        {statusFor(r)}
                        {!avrop && annanSummaIAvtalet(r.avtal.selected_products, pris) && <Status ton="gul">Avtalet har två olika summor</Status>}
                        {r.franSkapaAvtal && <Status ton="gul">Kunde inte planeras automatiskt</Status>}
                        {r.kund && !r.kund.customer_number && <span className="text-[13px] text-slate-400">Ny kund, kundnumret skapas med första fakturan</span>}
                        {r.sparade && <span className="text-[13px] text-slate-400">Sparat {r.beslut?.nar}, inte godkänt</span>}
                      </span>
                    </span>
                    <Icon name="allman.chevron" size={20} className="text-slate-500 flex-shrink-0" />
                  </button>
                )
              })}
            </div>
          </section>

          {klara.length > 0 && (
            <section>
              <h2 className="text-[17px] font-semibold text-white mb-2">Klara</h2>
              <div className={KORT}>
                {(allaKlara ? klara : klara.slice(0, ANTAL_KLARA)).map((r) => {
                  const pris = r.startpris ?? (Number(r.avtal.annual_value) || null)
                  const ej = r.beslut?.typ === 'ej'
                  return (
                    <div key={r.avtal.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <span className="min-w-0">
                        {r.kundkortId ? (
                          <Link to={`${bas}/befintliga-kunder/${r.kundkortId}`} className="block text-[15px] font-semibold text-white hover:underline">{r.namn}</Link>
                        ) : (
                          <span className="block text-[15px] font-semibold text-white">{r.namn}</span>
                        )}
                        <span className="block text-[13px] text-slate-400">{r.typ}. {klarText(r)}</span>
                      </span>
                      <span className="flex items-center gap-4">
                        {pris && !ej && <span className="text-sm text-slate-200 tabular-nums">{kr(pris)} per år</span>}
                        {ej && profile?.can_approve_invoices && (
                          <button type="button" className={KNAPP_TEXT} disabled={oppnar === r.avtal.id} onClick={() => void oppnaIgen(r)}>Öppna igen</button>
                        )}
                        <Status ton={ej || r.antalFakturor === 0 ? 'gra' : 'gron'}>Klart</Status>
                      </span>
                    </div>
                  )
                })}
              </div>
              {klara.length > ANTAL_KLARA && !allaKlara && (
                <button type="button" onClick={() => setAllaKlara(true)} className="mt-1 min-h-[44px] text-sm font-semibold text-[#20c58f] hover:underline">Visa alla {klara.length}</button>
              )}
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-3 text-[13px] leading-relaxed text-slate-400">
          <h2 className="text-[15px] font-semibold text-white">Vad som hamnar här</h2>
          <p><b className="font-semibold text-slate-200">Avtal gjorda direkt i Oneflow</b> när de har signerats.</p>
          <p><b className="font-semibold text-slate-200">Upphandlingsavtal</b> och andra avtal som läggs upp för hand.</p>
          <p><b className="font-semibold text-slate-200">Avtal från Skapa avtal</b> planeras direkt och visas under Klara.</p>
          <div className="h-px bg-slate-700/60 my-1" />
          <h2 className="text-[15px] font-semibold text-white">Efter godkännandet</h2>
          <p>Fakturorna för hela bindningstiden skapas och godkänns en och en under Fakturering. Sedan förnyas avtalet ett år i taget tills det sägs upp.</p>
          <p><b className="font-semibold text-slate-200">Avropsavtal</b> får inga avtalsfakturor. Varje jobb faktureras från ärendet efter avtalets prislista.</p>
          <p>En ny kund får sitt kundnummer från Fortnox när första fakturan skickas.</p>
        </aside>
      </div>

      {oppet && (
        <NyttAvtalModal
          key={`${oppet.avtal.id}-${oppet.avtal.customer_id ?? ''}`}
          rad={oppet}
          betalningsvillkor={villkor}
          bas={bas}
          onClose={() => oppna(null)}
          onAndrad={uppdateraNyaAvtal}
        />
      )}
    </div>
  )
}
