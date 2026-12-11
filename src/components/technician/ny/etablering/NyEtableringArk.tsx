// src/components/technician/ny/etablering/NyEtableringArk.tsx
// Etablering från teknikern (Skapa-arket, godkänd skiss 2026-12-11).
// Ark i telefonen, ruta på datorn, i samma stil som Boka återbesök: rubrik med
// ikonruta, innehåll och fotrad med knappar.
//
// Steg 1: kund (dagens besökta kunder överst), enhet för multisite och avtalet
// (enhetens enda levande avtal väljs automatiskt via contract_for_unit_unique,
// annars lämnas det tomt som i koordinatorns flöde).
// Steg 2: vad som ska göras, stationer ute och inne, när och tekniker.
// Teknikern är alltid primär (låst), kollegor kan läggas till som sekundär och
// tertiär. Ärendet skapas med samma kod som koordinatorns etablering
// (etableringService.skapaEtablering) och blir Bokad direkt. Databasen spärrar
// ärenden åt andra (trigger c_cases_tekniker_skapar_egna).

import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { supabase } from '../../../../lib/supabase'
import { useAuth } from '../../../../contexts/AuthContext'
import { Icon } from '../../../icons/Icon'
import { hamtaBesok, svenskDag, TYP_ETIKETT, type DagBesok } from '../../../../services/teknikerDagService'
import { CaseNumberService } from '../../../../services/caseNumberService'
import { ContractPartsService } from '../../../../services/contractPartsService'
import type { ContractPart } from '../../../../types/contractParts'
import { PaymentBlockService, isPaymentBlockError, paymentBlockErrorText } from '../../../../services/paymentBlockService'
import { resolveSiteContact } from '../../../../utils/multisiteHelpers'
import { toLocalISOStringWithOffset } from '../../../../utils/dateHelpers'
import {
  ETABLERINGSKOSTNAD_SERVICE_ID,
  hamtaPlatsansvarig,
  notifieraNyEtablering,
  skapaEtablering,
} from '../../../../services/etableringService'
import { meddelaArendenAndrade } from '../../../../hooks/useTeknikerBesok'
import {
  KUND_FALT,
  LANGDER,
  byggBeskrivning,
  datumVarde,
  enheterFor,
  franDatumOchTid,
  hhmm,
  initialer,
  kraverMarkning,
  langdText,
  nuStart,
  plusMinuter,
  sokKunder,
  type EtabKund,
} from './etableringLogik'

interface Props {
  oppen: boolean
  onClose: () => void
}

interface Tekniker { id: string; name: string }

interface Besokt {
  kundId: string
  enhetId: string | null
  namn: string
  rad: string
}

const FALT = 'w-full px-3 py-2.5 rounded-lg border border-slate-700 bg-slate-800/60 text-white text-[15px] placeholder:text-slate-500 focus:outline-none focus:border-[#20c58f] focus:ring-2 focus:ring-[#20c58f]/30'
const ETIKETT = 'block text-sm font-medium text-slate-300 mb-2'
const KNAPP_SEK = 'min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-600 text-white font-semibold hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
const KNAPP_PRIM = 'min-h-[44px] px-5 py-2.5 rounded-xl bg-[#20c58f] text-[#04281c] font-semibold hover:bg-[#1bb07f] disabled:opacity-50 flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:ring-[#20c58f]'
const VAL = (aktiv: boolean) =>
  `min-h-[44px] px-3 py-2 rounded-lg text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
    aktiv ? 'bg-teal-500 text-[#fff]' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
  }`

function Stegare({ etikett, varde, onChange }: { etikett: string; varde: number; onChange: (v: number) => void }) {
  const knapp = 'w-11 h-11 flex items-center justify-center rounded-lg disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
  return (
    <div className="flex-1 p-3 rounded-xl bg-slate-800/50 border border-slate-700">
      <div className="text-xs text-slate-400">{etikett}</div>
      <div className="flex items-center justify-between mt-1">
        <button type="button" onClick={() => onChange(Math.max(0, varde - 1))} disabled={varde <= 0} aria-label={`Färre, ${etikett.toLowerCase()}`} className={`${knapp} text-slate-400 hover:bg-slate-700`}>
          <Icon name="allman.minus" size={20} />
        </button>
        <span className="text-white font-semibold font-mono text-lg" aria-live="polite">{varde}</span>
        <button type="button" onClick={() => onChange(Math.min(999, varde + 1))} aria-label={`Fler, ${etikett.toLowerCase()}`} className={`${knapp} text-[#20c58f] hover:bg-slate-700`}>
          <Icon name="allman.plus" size={20} />
        </button>
      </div>
    </div>
  )
}

export default function NyEtableringArk({ oppen, onClose }: Props) {
  const { profile } = useAuth()
  const minTek = profile?.technician_id ?? null

  const [steg, setSteg] = useState<1 | 2>(1)
  const [kunder, setKunder] = useState<EtabKund[]>([])
  const [laddarKunder, setLaddarKunder] = useState(false)
  const [tekniker, setTekniker] = useState<Tekniker[]>([])
  const [besokta, setBesokta] = useState<Besokt[]>([])
  const [sok, setSok] = useState('')
  const [kundId, setKundId] = useState<string | null>(null)
  const [enhetId, setEnhetId] = useState<string | null>(null)

  // Avtal, del, betalningsspärr och platsansvarig för vald kund/enhet
  const [avtalId, setAvtalId] = useState<string | null>(null)
  const [avtalLaddar, setAvtalLaddar] = useState(false)
  const [del, setDel] = useState<ContractPart | null>(null)
  const [sparrad, setSparrad] = useState<string | null>(null)
  const [platsansvarig, setPlatsansvarig] = useState<{ namn: string | null; telefon: string | null; epost: string | null } | null>(null)

  const [vad, setVad] = useState('')
  const [ute, setUte] = useState(0)
  const [inne, setInne] = useState(0)
  const [nar, setNar] = useState<'nu' | 'manuellt'>('nu')
  const [datum, setDatum] = useState('')
  const [klockslag, setKlockslag] = useState('')
  const [langd, setLangd] = useState(60)
  const [sekundar, setSekundar] = useState('')
  const [tertiar, setTertiar] = useState('')
  const [arbetsorder, setArbetsorder] = useState('')
  const [objekt, setObjekt] = useState('')
  const [rum, setRum] = useState('')
  const [sparar, setSparar] = useState(false)
  const [tick, setTick] = useState(0)

  const stangKnappRef = useRef<HTMLButtonElement>(null)
  const stangRef = useRef(onClose)
  stangRef.current = onClose

  // Återställ och ladda när arket öppnas
  useEffect(() => {
    if (!oppen) return
    setSteg(1); setSok(''); setKundId(null); setEnhetId(null)
    setVad(''); setUte(0); setInne(0); setNar('nu'); setLangd(60)
    const imorgon = new Date(); imorgon.setDate(imorgon.getDate() + 1)
    setDatum(datumVarde(imorgon)); setKlockslag('08:00')
    setSekundar(''); setTertiar(''); setArbetsorder(''); setObjekt(''); setRum('')
    setSparar(false)
    setTimeout(() => stangKnappRef.current?.focus(), 50)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') stangRef.current() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [oppen])

  useEffect(() => {
    if (!oppen) return
    let avbruten = false
    setLaddarKunder(true)
    ;(async () => {
      const [kundRes, tekRes] = await Promise.all([
        supabase.from('customers').select(KUND_FALT).order('company_name'),
        supabase.from('technicians').select('id, name').eq('is_active', true).order('name'),
      ])
      if (avbruten) return
      setKunder(((kundRes.data ?? []) as unknown) as EtabKund[])
      setTekniker(((tekRes.data ?? []) as Tekniker[]))
      setLaddarKunder(false)
    })()
    return () => { avbruten = true }
  }, [oppen])

  // Besökta i dag: kunderna i teknikerns ärenden och kontroller i dag
  useEffect(() => {
    if (!oppen || !minTek || kunder.length === 0) { setBesokta([]); return }
    let avbruten = false
    const idag = svenskDag()
    hamtaBesok(minTek, idag, idag)
      .then((lista: DagBesok[]) => {
        if (avbruten) return
        const ut: Besokt[] = []
        for (const b of lista) {
          if (b.kalla !== 'cases' || !b.customerId) continue
          const c = kunder.find(k => k.id === b.customerId)
          if (!c) continue
          const foralder = c.parent_customer_id ? kunder.find(k => k.id === c.parent_customer_id) : null
          const viaHuvudkontor = !!(foralder && foralder.is_multisite)
          const kund = viaHuvudkontor ? foralder! : c
          const enhet = viaHuvudkontor ? c : null
          if (ut.some(x => x.kundId === kund.id && x.enhetId === (enhet?.id ?? null))) continue
          const tid = b.start ? `${hhmm(b.start)}${b.slut ? `–${hhmm(b.slut)}` : ''}` : ''
          ut.push({
            kundId: kund.id,
            enhetId: enhet?.id ?? null,
            namn: enhet ? `${enhet.site_name || enhet.company_name} · ${kund.company_name}` : (kund.company_name || b.kund),
            rad: [TYP_ETIKETT[b.typ], tid, b.adress].filter(Boolean).join(' · '),
          })
        }
        setBesokta(ut)
      })
      .catch(() => { if (!avbruten) setBesokta([]) })
    return () => { avbruten = true }
  }, [oppen, minTek, kunder])

  const kund = useMemo(() => kunder.find(k => k.id === kundId) ?? null, [kunder, kundId])
  const enheter = useMemo(() => enheterFor(kunder, kund), [kunder, kund])
  const enhet = useMemo(() => (enhetId ? kunder.find(k => k.id === enhetId) ?? null : null), [kunder, enhetId])
  const kraverEnhet = !!kund?.is_multisite
  // Kundraden ärendet skrivs på: enheten för multisite, annars kunden
  const radKund = kraverEnhet ? enhet : kund
  const traffar = useMemo(() => sokKunder(kunder, sok), [kunder, sok])

  // Avtal, avtalsdel, spärr och platsansvarig när kundraden är vald
  useEffect(() => {
    setAvtalId(null); setDel(null); setSparrad(null); setPlatsansvarig(null)
    if (!radKund) return
    let avbruten = false
    setAvtalLaddar(true)
    ;(async () => {
      let kontrakt: string | null = null
      try {
        // Tekniker får inte läsa contracts direkt, därför RPC:n
        const { data } = await supabase.rpc('contract_for_unit_unique', { p_unit_id: radKund.id })
        kontrakt = (data as string | null) ?? null
      } catch { kontrakt = null }
      const [delen, sparr, ansvarig] = await Promise.all([
        kontrakt ? ContractPartsService.partForUnit(radKund.id, kontrakt) : Promise.resolve(null),
        PaymentBlockService.getStatusSafe(radKund.id),
        kraverEnhet ? hamtaPlatsansvarig(radKund.id) : Promise.resolve(null),
      ])
      if (avbruten) return
      setAvtalId(kontrakt)
      setDel(delen && delen.contract_id === kontrakt ? delen : null)
      setSparrad(sparr.blocked ? 'Kunden har betalningsspärr. Koordinatorn kan häva den på kundkortet.' : null)
      setPlatsansvarig(ansvarig)
      setAvtalLaddar(false)
    })()
    return () => { avbruten = true }
  }, [radKund, kraverEnhet])

  // "Nu" följer klockan medan arket är öppet
  useEffect(() => {
    if (!oppen) return
    const t = window.setInterval(() => setTick(x => x + 1), 30_000)
    return () => window.clearInterval(t)
  }, [oppen])
  const nuTid = useMemo(() => nuStart(), [tick, steg, nar]) // eslint-disable-line react-hooks/exhaustive-deps

  const start = nar === 'nu' ? nuTid : franDatumOchTid(datum, klockslag)
  const slut = start ? plusMinuter(start, langd) : null

  const kravArbetsorder = kraverMarkning(kunder, kund, enhet, 'work_order_number_enabled')
  const kravObjekt = kraverMarkning(kunder, kund, enhet, 'work_object_enabled')
  const kravRum = kraverMarkning(kunder, kund, enhet, 'room_number_enabled')

  const jag = tekniker.find(t => t.id === minTek)
  const mittNamn = jag?.name || profile?.display_name || 'Du'

  if (!oppen) return null

  const valjKund = (id: string, enhet: string | null) => {
    setKundId(id)
    setEnhetId(enhet)
    setSok('')
  }

  const kanGaVidare = !!radKund && !sparrad
  const kanSkapa = kanGaVidare && !!start && !!slut && !!minTek && !sparar &&
    (!kravArbetsorder || !!arbetsorder.trim()) && (!kravObjekt || !!objekt.trim()) && (!kravRum || !!rum.trim())

  const skapa = async () => {
    if (!radKund || !kund || !minTek) return
    // "Nu" räknas om vid tryck, så att tiden inte hamnar bakåt om arket stått öppet
    const s = nar === 'nu' ? nuStart() : franDatumOchTid(datum, klockslag)
    if (!s) { toast.error('Ange datum och starttid'); return }
    const e = plusMinuter(s, langd)
    setSparar(true)
    try {
      const caseNumber = await CaseNumberService.generateUniqueCaseNumber()

      // Kontakt, adress och fakturamärkning som i koordinatorns Skapa ärende:
      // platsansvarig → enhet → avtalsdel → huvudkontor
      let kontakt = { person: kund.contact_person, telefon: kund.contact_phone, epost: kund.contact_email }
      let adress = kund.contact_address
      let markning = kund.billing_reference
      if (kraverEnhet && enhet) {
        const r = resolveSiteContact(enhet, kund, del)
        kontakt = {
          person: platsansvarig?.namn || r.contact_person || null,
          telefon: platsansvarig?.telefon || r.contact_phone || null,
          epost: platsansvarig?.epost || r.contact_email || null,
        }
        adress = r.contact_address ?? null
        markning = r.billing_reference ?? null
      }

      const kollegaNamn = (id: string) => tekniker.find(t => t.id === id)?.name ?? null
      const sek = sekundar || null
      const ter = tertiar || null

      const skapat = await skapaEtablering({
        caseNumber,
        customerId: radKund.id,
        siteId: kraverEnhet ? radKund.id : null,
        contractId: avtalId,
        contractPartId: del?.id ?? null,
        description: byggBeskrivning(vad, ute, inne),
        scheduledStart: toLocalISOStringWithOffset(s),
        scheduledEnd: toLocalISOStringWithOffset(e),
        primaryTechnicianId: minTek,
        primaryTechnicianName: mittNamn,
        secondaryTechnicianId: sek,
        tertiaryTechnicianId: ter,
        secondaryTechnicianName: sek ? kollegaNamn(sek) : null,
        tertiaryTechnicianName: ter ? kollegaNamn(ter) : null,
        createdByTechnicianId: minTek,
        createdByTechnicianName: mittNamn,
        contactPerson: kontakt.person || null,
        contactEmail: kontakt.epost || null,
        contactPhone: kontakt.telefon || null,
        address: adress || null,
        serviceId: ETABLERINGSKOSTNAD_SERVICE_ID,
        sendBookingConfirmation: false,
        invoiceMarking: markning?.trim() || null,
        workOrderNumber: arbetsorder.trim() || null,
        workObject: objekt.trim() || null,
        roomNumber: rum.trim() || null,
      })

      const kundNamn = kraverEnhet && enhet ? (enhet.site_name || enhet.company_name || '') : (kund.company_name || '')
      await notifieraNyEtablering({
        caseId: skapat.id,
        caseNumber,
        kund: kundNamn,
        tekniker: mittNamn,
        start: s,
        slut: e,
        kollegor: [sek, ter].filter((x): x is string => !!x).map(id => kollegaNamn(id) || '').filter(Boolean),
        skapareProfilId: profile?.id ?? null,
      })

      toast.success('Etablering skapad')
      meddelaArendenAndrade()
      onClose()
    } catch (err) {
      if (isPaymentBlockError(err)) {
        toast.error(paymentBlockErrorText(err))
      } else {
        console.error('[NyEtableringArk]', err)
        const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : ''
        toast.error(msg.includes('primär tekniker') ? msg : 'Kunde inte skapa etableringen')
      }
      setSparar(false)
    }
  }

  const underrubrik = steg === 1
    ? 'Välj kund och avtal'
    : (kraverEnhet && enhet ? (enhet.site_name || enhet.company_name) : kund?.company_name) || ''

  // ─── Teknikercirklar ───
  const andra = tekniker.filter(t => t.id !== minTek)
  const cirkel = (etikett: string, varde: string, satt: (v: string) => void, upptagen: string) => {
    const t = tekniker.find(x => x.id === varde)
    return (
      <div className="text-center">
        <div className="relative w-10 h-10 mx-auto">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
              t ? 'bg-[#20c58f]/20 border-2 border-[#20c58f]' : 'border-2 border-dashed border-slate-600 hover:border-slate-500'
            }`}
            title={t ? `${t.name} (${etikett})` : `${etikett} tekniker`}
          >
            {t ? <span className="text-xs font-bold text-[#20c58f]">{initialer(t.name)}</span> : <Icon name="allman.plus" size={16} className="text-slate-500" />}
          </div>
          <select
            value={varde}
            onChange={ev => satt(ev.target.value)}
            aria-label={`${etikett} tekniker`}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          >
            <option value="">Ingen</option>
            {andra.filter(x => x.id !== upptagen).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        <div className="text-[11px] text-slate-400 mt-1.5 max-w-[64px] truncate">{t ? t.name.split(' ')[0] : etikett}</div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-slate-950/70" aria-hidden="true" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="etablering-rubrik"
        className="relative w-full lg:max-w-xl max-h-[92vh] flex flex-col bg-slate-900 border-t lg:border border-slate-700 rounded-t-3xl lg:rounded-2xl shadow-2xl"
      >
        <header className="flex items-center gap-3 px-6 py-5 border-b border-slate-700/60">
          <span aria-hidden="true" className="w-10 h-10 flex-shrink-0 rounded-xl bg-[#20c58f]/15 text-[#20c58f] flex items-center justify-center">
            <Icon name="falt.etablering" size={24} />
          </span>
          <div className="flex-1 min-w-0">
            <h2 id="etablering-rubrik" className="text-lg font-bold text-white">Ny etablering</h2>
            <p className="text-sm text-slate-400 truncate">{underrubrik}</p>
          </div>
          <button
            ref={stangKnappRef}
            type="button"
            onClick={onClose}
            aria-label="Stäng"
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
          >
            <Icon name="allman.stang" size={20} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {steg === 1 ? (
            <>
              {/* Kund */}
              <div>
                <label htmlFor="etab-sok" className={ETIKETT}>Kund *</label>
                {kund ? (
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#20c58f]/10 border border-[#20c58f]/50">
                    <div className="min-w-0">
                      <div className="text-white font-medium truncate">{kund.company_name}</div>
                      {kund.contact_address && <div className="text-xs text-slate-400 truncate">{kund.contact_address}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => { setKundId(null); setEnhetId(null) }}
                      aria-label="Byt kund"
                      className="w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                    >
                      <Icon name="allman.stang" size={20} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"><Icon name="allman.sok" size={16} /></span>
                      <input
                        id="etab-sok"
                        type="search"
                        value={sok}
                        onChange={e => setSok(e.target.value)}
                        placeholder={laddarKunder ? 'Hämtar kunder …' : 'Sök avtalskund'}
                        className={`${FALT} pl-9`}
                        autoComplete="off"
                      />
                    </div>
                    {sok.trim() && (
                      <ul className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-slate-700 divide-y divide-slate-700/60">
                        {traffar.length === 0 ? (
                          <li className="px-3 py-3 text-sm text-slate-400">Ingen kund matchar.</li>
                        ) : traffar.map(c => (
                          <li key={c.id}>
                            <button type="button" onClick={() => valjKund(c.id, null)} className="w-full text-left px-3 py-2.5 min-h-[48px] hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]">
                              <span className="block text-white text-[15px]">{c.company_name}</span>
                              <span className="block text-xs text-slate-400 truncate">
                                {[c.customer_number ? `Kundnr ${c.customer_number}` : null, c.is_multisite ? 'Flera enheter' : null, c.contact_address].filter(Boolean).join(' · ')}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>

              {/* Besökta i dag */}
              {!kund && besokta.length > 0 && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Besökta i dag</div>
                  <ul className="space-y-2">
                    {besokta.map(b => (
                      <li key={`${b.kundId}:${b.enhetId ?? ''}`}>
                        <button
                          type="button"
                          onClick={() => valjKund(b.kundId, b.enhetId)}
                          className="w-full text-left p-3 rounded-xl bg-slate-800/50 border border-slate-700 hover:border-[#20c58f]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                        >
                          <span className="block text-white font-medium">{b.namn}</span>
                          <span className="block text-xs text-slate-400 truncate">{b.rad}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Enhet */}
              {kund && kraverEnhet && (
                <div>
                  <label htmlFor="etab-enhet" className={ETIKETT}>Enhet *</label>
                  <select id="etab-enhet" value={enhetId ?? ''} onChange={e => setEnhetId(e.target.value || null)} className={FALT}>
                    <option value="">Välj enhet</option>
                    {enheter.map(u => <option key={u.id} value={u.id}>{u.site_name || u.company_name}</option>)}
                  </select>
                </div>
              )}

              {/* Avtal */}
              {radKund && (
                <div>
                  <div className={ETIKETT}>Avtal</div>
                  <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-700 text-sm">
                    {avtalLaddar ? (
                      <span className="text-slate-400">Hämtar avtalet …</span>
                    ) : avtalId ? (
                      <span className="text-white">
                        <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rounded-full bg-[#20c58f] mr-2 align-middle" />
                        {kraverEnhet ? 'Enhetens enda avtal, valt automatiskt' : 'Kundens enda avtal, valt automatiskt'}
                        {del?.name ? <span className="text-slate-400"> · {del.name}</span> : null}
                      </span>
                    ) : (
                      <span className="text-slate-300">
                        <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 mr-2 align-middle" />
                        Inget eller flera gällande avtal. Ärendet skapas utan avtal och koordinatorn kopplar det.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {sparrad && (
                <p className="text-sm text-amber-400 flex items-start gap-2">
                  <Icon name="rapport.avvikelse" size={16} className="mt-0.5 flex-shrink-0" />
                  {sparrad}
                </p>
              )}
            </>
          ) : (
            <>
              <div>
                <label htmlFor="etab-vad" className={ETIKETT}>Vad ska göras</label>
                <textarea
                  id="etab-vad"
                  value={vad}
                  onChange={e => setVad(e.target.value)}
                  rows={3}
                  placeholder="T.ex. 4 betongstationer längs lastkajen."
                  className={`${FALT} resize-none`}
                />
              </div>

              <div className="flex gap-3">
                <Stegare etikett="Stationer ute" varde={ute} onChange={setUte} />
                <Stegare etikett="Stationer inne" varde={inne} onChange={setInne} />
              </div>

              <div>
                <div className={ETIKETT}>När</div>
                <div className="flex gap-2 flex-wrap">
                  <button type="button" onClick={() => setNar('nu')} className={VAL(nar === 'nu')} aria-pressed={nar === 'nu'}>
                    Nu, {hhmm(nuTid)}–{hhmm(plusMinuter(nuTid, langd))}
                  </button>
                  <button type="button" onClick={() => setNar('manuellt')} className={VAL(nar === 'manuellt')} aria-pressed={nar === 'manuellt'}>
                    Ange tid manuellt
                  </button>
                </div>
                {nar === 'manuellt' && (
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div>
                      <label htmlFor="etab-datum" className="block text-xs text-slate-400 mb-1">Datum</label>
                      <input id="etab-datum" type="date" value={datum} min={datumVarde(new Date())} onChange={e => setDatum(e.target.value)} className={FALT} />
                    </div>
                    <div>
                      <label htmlFor="etab-tid" className="block text-xs text-slate-400 mb-1">Starttid</label>
                      <input id="etab-tid" type="time" step={600} value={klockslag} onChange={e => setKlockslag(e.target.value)} className={FALT} />
                    </div>
                  </div>
                )}
                <div className="mt-3">
                  <div className="block text-xs text-slate-400 mb-1">Besökslängd</div>
                  <div className="flex gap-2 flex-wrap">
                    {LANGDER.map(min => (
                      <button key={min} type="button" onClick={() => setLangd(min)} className={VAL(langd === min)} aria-pressed={langd === min}>
                        {langdText(min)}
                      </button>
                    ))}
                  </div>
                </div>
                {start && slut && (
                  <p className="text-xs text-slate-500 mt-2">
                    {start.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })} {hhmm(start)}–{hhmm(slut)}
                  </p>
                )}
              </div>

              <div className="rounded-xl p-3 bg-slate-800/30 border border-slate-700/60">
                <div className="flex items-center gap-2 text-white font-semibold mb-3">
                  <Icon name="rapport.person" size={20} className="text-orange-400" />
                  Tekniker
                </div>
                <div className="flex items-start gap-4">
                  <div className="text-center">
                    <div className="relative w-10 h-10 mx-auto rounded-full flex items-center justify-center bg-[#20c58f]/20 border-2 border-[#20c58f]" title={`${mittNamn} (Primär, du)`}>
                      <span className="text-xs font-bold text-[#20c58f]">{initialer(mittNamn)}</span>
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900 border border-slate-600 flex items-center justify-center text-slate-300">
                        <Icon name="allman.las" size={16} className="w-3 h-3" title="Låst" />
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1.5">Du</div>
                  </div>
                  {cirkel('Sekundär', sekundar, setSekundar, tertiar)}
                  {cirkel('Tertiär', tertiar, setTertiar, sekundar)}
                </div>
                <p className="text-xs text-slate-500 mt-3">Du är primär tekniker. Tryck på en tom cirkel för att lägga till en kollega.</p>
              </div>

              {(kravArbetsorder || kravObjekt || kravRum) && (
                <div className="space-y-3">
                  {kravArbetsorder && (
                    <div>
                      <label htmlFor="etab-ao" className={ETIKETT}>Arbetsorder nr *</label>
                      <input id="etab-ao" value={arbetsorder} onChange={e => setArbetsorder(e.target.value)} className={FALT} />
                    </div>
                  )}
                  {kravObjekt && (
                    <div>
                      <label htmlFor="etab-objekt" className={ETIKETT}>Objekt *</label>
                      <input id="etab-objekt" value={objekt} onChange={e => setObjekt(e.target.value)} className={FALT} />
                    </div>
                  )}
                  {kravRum && (
                    <div>
                      <label htmlFor="etab-rum" className={ETIKETT}>Rum nr *</label>
                      <input id="etab-rum" value={rum} onChange={e => setRum(e.target.value)} className={FALT} />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <footer className="px-6 py-4 border-t border-slate-700/60 flex justify-end gap-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {steg === 1 ? (
            <>
              <button type="button" onClick={onClose} className={KNAPP_SEK}>Avbryt</button>
              <button type="button" onClick={() => setSteg(2)} disabled={!kanGaVidare} className={KNAPP_PRIM}>
                Nästa
                <Icon name="allman.chevron" size={20} />
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setSteg(1)} disabled={sparar} className={KNAPP_SEK}>Tillbaka</button>
              <button type="button" onClick={skapa} disabled={!kanSkapa} className={KNAPP_PRIM}>
                <Icon name="falt.etablering" size={20} />
                {sparar ? 'Skapar …' : 'Skapa etablering'}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  )
}
