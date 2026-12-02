// src/components/admin/webLeads/WebLeadDetailModal.tsx
// Detaljvy för en webbförfrågan i Leads (Webb): kontaktuppgifter, formulärets svar, bilder, källa,
// statusflöde, tilldelning, anteckningar med historik och konvertering till ärende, offert (Oneflow-
// guiden, kopplas när offerten skickats) och B2B-lead. Matchning mot befintliga kunder: för en avtalskund
// öppnar Skapa ärende ärendemodalen i avtalsläge (extrabesök, stationskontroll, etablering) och ärendet ger
// status Befintlig kund. Koppla befintligt ärende för ärenden som redan skapats på annat sätt.
// Ärenden och intäkter (WebLeadIntakter) visar allt som räknas till förfrågan och dess fakturor.
// Modalstandard: inget Card, sektioner p-3 bg-slate-800/30, status som text med statuspunkt.

import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Phone, Mail, MapPin, MessageSquare, Image as ImageIcon, Globe, History, UserPlus, Target, Send, X, ClipboardPlus, ExternalLink, FileSignature, Link2 } from 'lucide-react'

// Länkar i åtgärdsraden ser ut som sekundära knappar (samma klasser som Button variant secondary, size sm).
const LANKKNAPP =
  'inline-flex items-center justify-center gap-1.5 font-medium transition-all duration-200 rounded-lg glass glass-hover text-white text-sm px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#20c58f] focus:ring-offset-2 focus:ring-offset-slate-950'
import toast from 'react-hot-toast'
import Modal from '../../ui/Modal'
import Button from '../../ui/Button'
import NyLeadModal, { type NyLeadForval } from '../leads/NyLeadModal'
import { LeadService } from '../../../services/leadService'
import type { LeadPerson } from '../../../types/leads'
import CreateCaseModal from '../coordinator/CreateCaseModal'
import { useAuth } from '../../../contexts/AuthContext'
import { WebInquiryService } from '../../../services/webInquiryService'
import { refreshWebLeadsBadge } from '../../../hooks/useWebLeadsBadge'
import {
  KUNDGRUPP_LABEL,
  STATUS_CONFIG,
  MANUELLA_STATUSAR,
  FRIST_DAGAR,
  FRIST_DAGAR_OFFERT,
  kallaLabel,
  tjanstLabel,
  type KundMatchning,
  type StaffProfile,
  type WebInquiryArendeTabell,
  type WebInquiry,
  type WebInquiryEvent,
  type WebInquiryStatus,
} from '../../../types/webInquiry'
import type { BusinessCasesInsert, PrivateCasesInsert, Technician } from '../../../types/database'
import { formatSvTid, svDatum } from './format'
import WebLeadUppgifter from './WebLeadUppgifter'
import WebLeadBefintligKund from './WebLeadBefintligKund'
import WebLeadKopplaArende from './WebLeadKopplaArende'
import WebLeadIntakter from './WebLeadIntakter'
import { LeadIcon } from './WebLeadIcons'
import { adressDelar, effektivtIdNummer, sattIhopAdress } from '../../../shared/webLeadUppgifter'

interface Props {
  inquiry: WebInquiry | null
  staff: StaffProfile[]
  /** Rollens bas: /admin, /koordinator eller /saljare. */
  basePath: string
  leadsBasePath: string
  /** Sidan där ärenden öppnas (sök ärenden). null när rollen inte skapar ärenden, t.ex. säljare. */
  arendeSokPath: string | null
  onClose: () => void
  onChanged: (updated: Partial<WebInquiry> & { id: string }) => void
}

const DETALJ_ETIKETT: Record<string, string> = {
  nar_ringa: 'När vi ska ringa',
  art: 'Art enligt artanalysen',
  sakerhet: 'Säkerhet',
  utfall: 'Analysens utfall',
  via: 'Kom till formuläret via',
}

/** Läsbara värden för detaljfält som sajten skickar som koder. */
const DETALJ_VARDE: Record<string, Record<string, string>> = {
  via: { film: 'Knappen under filmen' },
}

type Svar = { etikett: string; varde: string }

/** Formulärets svar (fråga och svar, följdfråga och artanalysens fält) som etikett och värde. */
function formularSvar(inquiry: WebInquiry): Svar[] {
  const svar: Svar[] = []
  const d = inquiry.details
  if (typeof d.fraga === 'string' && d.svar != null) svar.push({ etikett: d.fraga, varde: String(d.svar) })
  else if (d.svar != null && d.svar !== '') svar.push({ etikett: 'Svar', varde: String(d.svar) })
  if (typeof d.foljfraga === 'string' && d.folj != null) svar.push({ etikett: d.foljfraga, varde: String(d.folj) })
  for (const [k, etikett] of Object.entries(DETALJ_ETIKETT)) {
    if (d[k] != null && d[k] !== '') svar.push({ etikett, varde: DETALJ_VARDE[k]?.[String(d[k])] ?? String(d[k]) })
  }
  return svar
}

const OSPECIFICERAD = ['annat', 'vetinte', 'foretag']

/** Ärendetyperna för en befintlig avtalskund. Rondering och egenkontroll ingår inte. */
const AVTALSTYPER: Array<'contract' | 'inspection' | 'establishment'> = ['contract', 'inspection', 'establishment']

/** Offertens innehållstext i guiden: djuret när kunden angett ett, annars en allmän formulering. */
function offertText(inquiry: WebInquiry): string {
  const p = inquiry.pest_type
  if (p && !OSPECIFICERAD.includes(p) && tjanstLabel(p) !== p) {
    return `Bekämpning av ${tjanstLabel(p).toLowerCase()}.`
  }
  return 'Inspektion och åtgärd mot skadedjur enligt överenskommelse.'
}

/** Oneflow-guidens förifyllning som offert, i samma format som guidens övriga ingångar. */
function offertFalt(inquiry: WebInquiry, returnPath: string) {
  const foretag = inquiry.kundgrupp !== 'privat'
  return {
    documentType: 'offer',
    partyType: foretag ? 'company' : 'individual',
    Kontaktperson: inquiry.name || '',
    'e-post-kontaktperson': inquiry.email || '',
    'telefonnummer-kontaktperson': inquiry.phone || '',
    'utforande-adress': sattIhopAdress(inquiry),
    foretag: foretag ? inquiry.company_name || '' : '',
    // Guiden har ett fält: Organisationsnummer för företag, Personnummer för privatperson
    'org-nr': idForArende(inquiry, foretag),
    agreementText: offertText(inquiry),
    // Mallen väljs i guiden; offertmallens kategori styr sedan företag eller privatperson
    targetStep: 2,
    webInquiryId: inquiry.id,
    // Förfrågans kund kopplas direkt i guiden
    customer_id: inquiry.customer_id ?? null,
    returnPath,
  }
}

/**
 * Personnummer eller org.nr för offertguiden och ärendet. Företag får org.nr (eller personnumret
 * om det är det som angetts, som för enskild firma); privatperson får bara ett personnummer.
 */
function idForArende(inquiry: WebInquiry, foretag: boolean): string {
  const id = effektivtIdNummer(inquiry)
  if (!id) return ''
  if (foretag) return id.varde
  return id.typ === 'personnummer' ? id.varde : ''
}

/** Ärendemodalens fält förifyllda från förfrågan. Det som saknas lämnas tomt. */
function arendeFalt(inquiry: WebInquiry, typ: 'private' | 'business' | 'avtal'): Partial<PrivateCasesInsert & BusinessCasesInsert> {
  const adress = sattIhopAdress(inquiry)
  const tjanst = inquiry.pest_type ? tjanstLabel(inquiry.pest_type) : ''
  const beskrivning = [
    `Webbförfrågan ${inquiry.referens} (${formatSvTid(inquiry.created_at)})`,
    inquiry.akut ? 'Akut: kunden bad om hjälp så snart som möjligt.' : '',
    tjanst ? `Tjänst: ${tjanst}` : '',
    ...formularSvar(inquiry).map((s) => `${s.etikett}: ${s.varde}`),
    inquiry.message ? `Kundens meddelande:\n${inquiry.message}` : '',
  ].filter(Boolean).join('\n')

  const falt: Partial<PrivateCasesInsert & BusinessCasesInsert> & { company_name?: string } = {
    kontaktperson: inquiry.name || '',
    telefon_kontaktperson: inquiry.phone || '',
    e_post_kontaktperson: inquiry.email || '',
    adress,
    skadedjur: tjanst,
    description: beskrivning,
  }
  if (typ === 'business') {
    falt.company_name = inquiry.company_name || ''
    falt.org_nr = idForArende(inquiry, true)
  } else if (typ === 'private') {
    falt.personnummer = idForArende(inquiry, false)
  }
  // Avtalskund: företagsnamn och org.nr kommer från kundregistret när kunden väljs i ärendemodalen
  return falt
}

/** Länk till ärendet: avtalsärenden öppnas i koordinatorns schema, övriga i sök ärenden. */
function arendeUrl(arendeSokPath: string | null, tabell: WebInquiryArendeTabell | string | null, caseId: string): string | null {
  if (!arendeSokPath) return null
  if (tabell === 'cases') return `${arendeSokPath.replace(/\/sok-arenden$/, '/schema')}?openCase=${caseId}`
  return `${arendeSokPath}?openCase=${caseId}&caseType=${tabell === 'business_cases' ? 'business' : 'private'}`
}

export default function WebLeadDetailModal({ inquiry, staff, basePath, leadsBasePath, arendeSokPath, onClose, onChanged }: Props) {
  const { profile, isAdmin, isKoordinator } = useAuth()
  const [leadPersonal, setLeadPersonal] = useState<LeadPerson[]>([])
  const navigate = useNavigate()
  const [events, setEvents] = useState<WebInquiryEvent[]>([])
  const [bilder, setBilder] = useState<{ path: string; url: string }[]>([])
  const [storBild, setStorBild] = useState<string | null>(null)
  const [anteckning, setAnteckning] = useState('')
  const [sparar, setSparar] = useState(false)
  const [visaSkapaLead, setVisaSkapaLead] = useState(false)
  // Skapa ärende: tekniker, förifyllda fält och bilder hämtas innan ärendemodalen öppnas
  const [forbereder, setForbereder] = useState(false)
  const [arendeUnderlag, setArendeUnderlag] = useState<{
    typ: 'private' | 'business' | 'avtal'
    falt: Partial<PrivateCasesInsert & BusinessCasesInsert>
    bilder: File[]
    tekniker: Technician[]
    /** Avtalsläge: förvald kund (huvudkontoret för en enhet) och enhet. */
    kundId?: string | null
    enhetId?: string | null
  } | null>(null)
  // Befintliga kunder som förfrågan matchar, valt kundkort och om koordinatorn valt bort matchningen
  const [matchningar, setMatchningar] = useState<KundMatchning[]>([])
  const [valdKundId, setValdKundId] = useState<string | null>(null)
  const [matchBortvald, setMatchBortvald] = useState(false)
  const [visaKoppla, setVisaKoppla] = useState(false)
  // Bekräftelsen i Ärenden och intäkter ligger ovanpå: Escape ska bara stänga den
  const [intaktBekraftar, setIntaktBekraftar] = useState(false)

  const id = inquiry?.id
  const matchNyckel = inquiry
    ? [inquiry.id, inquiry.id_nummer ?? '', inquiry.id_nummer_typ ?? '', inquiry.organization_number ?? '', inquiry.email ?? '', inquiry.phone].join('|')
    : ''

  useEffect(() => {
    setMatchningar([])
    setValdKundId(null)
    setMatchBortvald(false)
    setVisaKoppla(false)
    setIntaktBekraftar(false)
  }, [id])

  useEffect(() => {
    if (!inquiry || !matchNyckel) return
    let avbruten = false
    WebInquiryService.findCustomerMatches(inquiry)
      .then((m) => {
        if (avbruten) return
        setMatchningar(m)
        setValdKundId((prev) => (prev && m.some((x) => x.customer_id === prev && x.har_avtal) ? prev : m.find((x) => x.har_avtal)?.customer_id ?? null))
      })
      .catch(() => {
        if (!avbruten) setMatchningar([])
      })
    return () => {
      avbruten = true
    }
    // Matchningen görs om när org.nr, e-post eller telefon ändras, inte vid varje statusbyte
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchNyckel])

  const laddaHistorik = useCallback(async () => {
    if (!id) return
    try {
      setEvents(await WebInquiryService.listEvents(id))
    } catch {
      toast.error('Historiken kunde inte hämtas')
    }
  }, [id])

  useEffect(() => {
    setEvents([])
    setBilder([])
    setAnteckning('')
    if (!id) return
    void laddaHistorik()
    WebInquiryService.imageUrls(id).then(setBilder).catch(() => setBilder([]))
  }, [id, laddaHistorik])

  if (!inquiry) return null

  const namnFor = (profileId: string | null) => {
    if (!profileId) return 'Systemet'
    const p = staff.find((s) => s.id === profileId)
    return p ? p.display_name || p.email : 'Okänd användare'
  }

  // Matchad avtalskund som Skapa ärende ska använda, om koordinatorn inte valt bort matchningen
  const avtalskund = matchBortvald
    ? null
    : matchningar.find((m) => m.har_avtal && m.customer_id === valdKundId) ?? matchningar.find((m) => m.har_avtal) ?? null

  const byttStatus = async (status: WebInquiryStatus) => {
    if (status === inquiry.status) return
    setSparar(true)
    try {
      await WebInquiryService.setStatus(inquiry.id, status)
      onChanged({ id: inquiry.id, status })
      refreshWebLeadsBadge()
      void laddaHistorik()
    } catch {
      toast.error('Statusen kunde inte sparas')
    } finally {
      setSparar(false)
    }
  }

  const tilldela = async (profileId: string | null) => {
    setSparar(true)
    try {
      await WebInquiryService.assign(inquiry.id, profileId)
      onChanged({ id: inquiry.id, tilldelad_till: profileId })
      void laddaHistorik()
    } catch {
      toast.error('Tilldelningen kunde inte sparas')
    } finally {
      setSparar(false)
    }
  }

  // Arkivera eller återställ: triggern sätter tidpunkt och användare och skriver historiken
  const bytArkiv = async (arkivera: boolean) => {
    setSparar(true)
    try {
      const [rad] = await WebInquiryService.setArchived([inquiry.id], arkivera)
      if (rad) onChanged(rad)
      refreshWebLeadsBadge()
      void laddaHistorik()
      toast.success(arkivera ? 'Förfrågan arkiverad' : 'Förfrågan återställd från arkivet')
    } catch {
      toast.error(arkivera ? 'Arkiveringen kunde inte sparas' : 'Återställningen kunde inte sparas')
    } finally {
      setSparar(false)
    }
  }

  const sparaAnteckning = async () => {
    if (!anteckning.trim() || !profile?.id) return
    setSparar(true)
    try {
      await WebInquiryService.addNote(inquiry.id, profile.id, anteckning)
      setAnteckning('')
      void laddaHistorik()
    } catch {
      toast.error('Anteckningen kunde inte sparas')
    } finally {
      setSparar(false)
    }
  }

  const leadData: NyLeadForval = {
    company_name: inquiry.company_name || inquiry.name,
    contact_person: inquiry.name,
    phone_number: inquiry.phone,
    email: inquiry.email || null,
    organization_number: effektivtIdNummer(inquiry)?.typ === 'orgnr' ? inquiry.id_nummer || inquiry.organization_number || null : null,
    web_inquiry_id: inquiry.id,
    customer_group: inquiry.kundgrupp === 'brf_fastighet' ? 'forening' : 'foretag',
    address: sattIhopAdress(inquiry),
    problem_type: tjanstLabel(inquiry.pest_type),
    business_type: typeof inquiry.details.svar === 'string' && inquiry.customer_kind === 'foretag' ? inquiry.details.svar : null,
    source: 'webbforfragan',
    notes: [`Webbförfrågan ${inquiry.referens} (${formatSvTid(inquiry.created_at)})`, inquiry.message].filter(Boolean).join('\n\n'),
  }

  const efterLead = async (leadId: string) => {
    try {
      await WebInquiryService.linkLead(inquiry.id, leadId)
      onChanged({ id: inquiry.id, lead_id: leadId })
      void laddaHistorik()
    } catch {
      toast.error('Leaden skapades men kopplingen till förfrågan kunde inte sparas')
    }
  }

  const oppnaSkapaArende = async () => {
    setForbereder(true)
    try {
      // Färsk rad: en kollega kan ha skapat ärendet medan modalen stod öppen
      const farsk = await WebInquiryService.get(inquiry.id)
      if (farsk?.arende_id) {
        onChanged(farsk)
        toast.error('Förfrågan har redan ett ärende')
        return
      }
      const avtalsMatch = avtalskund
      const typ: 'private' | 'business' | 'avtal' = avtalsMatch ? 'avtal' : inquiry.kundgrupp === 'privat' ? 'private' : 'business'
      const [tekniker, filer] = await Promise.all([
        WebInquiryService.listTechnicians(),
        WebInquiryService.imageFiles(inquiry.id).catch(() => [] as File[]),
      ])
      if (inquiry.bilder.some((b) => b.uppladdad) && filer.length === 0) {
        toast.error('Bilderna kunde inte hämtas och följer inte med till ärendet')
      }
      setArendeUnderlag({
        typ,
        falt: arendeFalt(inquiry, typ),
        bilder: filer,
        tekniker,
        // En enhet förväljs under sitt huvudkontor, som ärendemodalens enhetsval kräver
        kundId: avtalsMatch ? (avtalsMatch.ar_enhet && avtalsMatch.huvudkontor_id ? avtalsMatch.huvudkontor_id : avtalsMatch.customer_id) : null,
        enhetId: avtalsMatch && avtalsMatch.ar_enhet ? avtalsMatch.customer_id : null,
      })
    } catch {
      toast.error('Ärendemodalen kunde inte öppnas')
    } finally {
      setForbereder(false)
    }
  }

  // Skapa offert: Oneflow-guiden öppnas förifylld. Förfrågan kopplas först när offerten skickats.
  const oppnaSkapaOffert = async () => {
    setForbereder(true)
    try {
      const farsk = await WebInquiryService.get(inquiry.id)
      if (farsk?.arende_id) {
        onChanged(farsk)
        toast.error('Förfrågan har redan ett ärende')
        return
      }
      const guide = basePath === '/admin' ? '/admin/skapa-avtal' : `${basePath}/oneflow-contract-creator`
      sessionStorage.setItem('prefill_customer_data', JSON.stringify(offertFalt(inquiry, `${basePath}/leads-webb?id=${inquiry.id}`)))
      navigate(`${guide}?prefill=offer`)
    } catch {
      toast.error('Offertguiden kunde inte öppnas')
    } finally {
      setForbereder(false)
    }
  }

  // Efter borttagen eller tillagd koppling: databasen har räknat om utfallet, raden och historiken hämtas om
  const efterIntaktAndring = async () => {
    try {
      const farsk = await WebInquiryService.get(inquiry.id)
      if (farsk) onChanged(farsk)
      refreshWebLeadsBadge()
      void laddaHistorik()
    } catch {
      toast.error('Förfrågan kunde inte hämtas om')
    }
  }

  const efterArende = async (caseId: string, caseType: 'private' | 'business' | 'contract') => {
    try {
      const uppdaterad = await WebInquiryService.linkCase(
        inquiry.id,
        caseType === 'contract' ? 'cases' : caseType === 'business' ? 'business_cases' : 'private_cases',
        caseId,
      )
      onChanged(uppdaterad)
      refreshWebLeadsBadge()
      void laddaHistorik()
    } catch {
      toast.error('Ärendet skapades men kopplingen till förfrågan kunde inte sparas')
    }
  }

  const svar = formularSvar(inquiry)
  const ort = adressDelar(inquiry).ort || inquiry.city || ''

  const status = STATUS_CONFIG[inquiry.status]
  const arForetag = inquiry.kundgrupp !== 'privat'
  const bokad = !!inquiry.arende_id
  const fristDagar = inquiry.haft_offert ? FRIST_DAGAR_OFFERT : FRIST_DAGAR
  const fristDatum = inquiry.bokad_at
    ? svDatum(new Date(new Date(inquiry.bokad_at).getTime() + fristDagar * 86400000))
    : null
  const arendeLank = inquiry.arende_id ? arendeUrl(arendeSokPath, inquiry.arende_tabell, inquiry.arende_id) : null
  const befintligKund = inquiry.status === 'befintlig_kund'

  return (
    <>
      <Modal
        isOpen={!!inquiry}
        onClose={onClose}
        // Ärendemodalen ligger ovanpå: Escape ska inte stänga förfrågan och kasta det ifyllda ärendet
        preventClose={!!arendeUnderlag || intaktBekraftar}
        size="xl"
        title={
          <span className="flex items-center gap-3">
            <span>{inquiry.company_name || inquiry.name}</span>
            <span className="font-mono text-sm text-slate-400">{inquiry.referens}</span>
          </span>
        }
        subtitle={`${tjanstLabel(inquiry.pest_type)}${ort ? `, ${ort}` : ''} · inkom ${formatSvTid(inquiry.created_at)}`}
      >
        <div className="p-4 space-y-3">
          {/* Status och tilldelning */}
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className={`flex items-center gap-1.5 ${status.text}`}>
                <span className={`w-2 h-2 rounded-full ${status.dot}`} />
                {status.label}
              </span>
              {inquiry.akut && (
                <span className="flex items-center gap-1.5 text-red-400">
                  <span className="w-2 h-2 rounded-full bg-red-500" />
                  Akut
                </span>
              )}
              <span className="text-slate-400">{KUNDGRUPP_LABEL[inquiry.kundgrupp]}</span>
              {inquiry.forsta_kontakt_at && (
                <span className="text-slate-500">Första kontakt {formatSvTid(inquiry.forsta_kontakt_at)}</span>
              )}
              {inquiry.archived_at && (
                <span className="flex items-center gap-1.5 text-slate-400">
                  <LeadIcon name="arkiv" className="w-4 h-4" />
                  Arkiverad {formatSvTid(inquiry.archived_at)}
                  {inquiry.archived_by ? ` av ${namnFor(inquiry.archived_by)}` : ''}
                </span>
              )}
            </div>
            {bokad ? (
              <div className="text-sm">
                <p className="text-xs font-medium text-slate-400 mb-1">Utfall</p>
                <p className="text-slate-300">
                  {inquiry.arende_nummer ? `Ärende ${inquiry.arende_nummer} ` : 'Ärende '}
                  {inquiry.arende_kopplat ? 'kopplat' : 'skapat'}
                  {inquiry.bokad_at ? ` ${formatSvTid(inquiry.bokad_at)}. ` : '. '}
                  {befintligKund && (
                    <>Befintlig kund: avtalskundens ärende räknas inte som nyförsäljning och får inget utfall vunnen eller förlorad.</>
                  )}
                  {inquiry.status === 'bokad' && fristDatum && (
                    <>Räknas som vunnen när något av kundens ärenden eller avtal fakturerats. Utan faktura blir den förlorad tidigast {fristDatum} ({fristDagar} dagar från bokningen, 90 om offert eller avtal skickats). Sätts automatiskt en gång per dygn.</>
                  )}
                  {inquiry.status === 'vunnen' && (
                    <>Vunnen: kunden fakturerades{inquiry.fakturerad_at ? ` ${formatSvTid(inquiry.fakturerad_at)}` : ''}.</>
                  )}
                  {inquiry.status === 'forlorad' && (
                    <>Förlorad: ingen faktura på kundens ärenden eller avtal inom fristen. Prövas om varje natt och blir vunnen om kunden faktureras senare.</>
                  )}
                </p>
              </div>
            ) : (
            <div>
              <p className="text-xs font-medium text-slate-400 mb-1">Status</p>
              <div className="flex flex-wrap border-b border-slate-700/50">
                {MANUELLA_STATUSAR.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={sparar}
                    onClick={() => byttStatus(s)}
                    className={`px-3 py-1.5 text-sm -mb-px border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                      inquiry.status === s
                        ? 'border-[#20c58f] text-white font-medium'
                        : 'border-transparent text-slate-400 hover:text-white'
                    }`}
                  >
                    {STATUS_CONFIG[s].label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Offert sätts när en offert skickas med Skapa offert. Bokad sätts när ett ärende skapas eller kopplas, Befintlig kund när det är ett ärende för en avtalskund. Vunnen sätts automatiskt när något av kundens ärenden eller avtal fakturerats.
              </p>
              {inquiry.offert_skickad_at && (
                <p className="text-xs text-slate-400 mt-1">Offert skickad {formatSvTid(inquiry.offert_skickad_at)}. Bokas ett ärende gäller 90 dagars frist.</p>
              )}
            </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px]">
                <label className="block text-xs font-medium text-slate-400 mb-1" htmlFor="wi-tilldelad">Tilldelad</label>
                <select
                  id="wi-tilldelad"
                  value={inquiry.tilldelad_till ?? ''}
                  disabled={sparar}
                  onChange={(e) => tilldela(e.target.value || null)}
                  className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                >
                  <option value="">Ingen</option>
                  {staff.map((p) => (
                    <option key={p.id} value={p.id}>{p.display_name || p.email}</option>
                  ))}
                </select>
              </div>
              {profile?.id && inquiry.tilldelad_till !== profile.id && (
                <Button variant="secondary" size="sm" disabled={sparar} onClick={() => tilldela(profile.id)}>
                  <UserPlus className="w-4 h-4 mr-1.5" />
                  Ta
                </Button>
              )}
              {arendeSokPath && !bokad && inquiry.status !== 'skrap' && (
                <Button variant="primary" size="sm" disabled={forbereder || sparar} onClick={oppnaSkapaArende}>
                  <ClipboardPlus className="w-4 h-4 mr-1.5" />
                  {forbereder ? 'Förbereder...' : 'Skapa ärende'}
                </Button>
              )}
              {arendeSokPath && !bokad && inquiry.status !== 'skrap' && !visaKoppla && (
                <Button variant="secondary" size="sm" disabled={forbereder || sparar} onClick={() => setVisaKoppla(true)}>
                  <Link2 className="w-4 h-4 mr-1.5" />
                  Koppla befintligt ärende
                </Button>
              )}
              {!bokad && inquiry.status !== 'skrap' && (
                <Button variant="secondary" size="sm" disabled={forbereder || sparar} onClick={oppnaSkapaOffert}>
                  <FileSignature className="w-4 h-4 mr-1.5" />
                  {inquiry.offert_oneflow_id ? 'Skapa ny offert' : 'Skapa offert'}
                </Button>
              )}
              {arendeLank && (
                <Link to={arendeLank} className={LANKKNAPP}>
                  <ExternalLink className="w-4 h-4 text-[#20c58f]" />
                  {inquiry.arende_nummer ? `Öppna ärende ${inquiry.arende_nummer}` : 'Öppna ärendet'}
                </Link>
              )}
              {befintligKund && inquiry.customer_id && (
                <Link to={`${basePath}/befintliga-kunder/${inquiry.customer_id}`} className={LANKKNAPP}>
                  <ExternalLink className="w-4 h-4 text-[#20c58f]" />
                  Öppna kunden
                </Link>
              )}
              {bokad && !arendeLank && (
                <span className="text-sm text-slate-400">{inquiry.arende_nummer ? `Ärende ${inquiry.arende_nummer}` : 'Ärende skapat'}</span>
              )}
              {inquiry.offert_oneflow_id && (
                <a
                  href={`https://app.oneflow.com/contracts/${inquiry.offert_oneflow_id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={LANKKNAPP}
                >
                  <ExternalLink className="w-4 h-4 text-[#20c58f]" />
                  Öppna offerten i Oneflow
                </a>
              )}
              {arForetag && !inquiry.lead_id && (
                <Button variant="primary" size="sm" onClick={() => { LeadService.personal().then(setLeadPersonal).catch(() => setLeadPersonal([])); setVisaSkapaLead(true) }}>
                  <Target className="w-4 h-4 mr-1.5" />
                  Skapa B2B-lead
                </Button>
              )}
              {inquiry.lead_id && (
                <Link to={`${leadsBasePath}?id=${inquiry.lead_id}`} className={LANKKNAPP}>
                  <ExternalLink className="w-4 h-4 text-[#20c58f]" />
                  Öppna B2B-leaden
                </Link>
              )}
              {inquiry.archived_at ? (
                <Button variant="secondary" size="sm" disabled={sparar} onClick={() => bytArkiv(false)}>
                  <LeadIcon name="aterstall" className="w-4 h-4 mr-1.5" />
                  Återställ från arkivet
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={sparar}
                  onClick={() => bytArkiv(true)}
                  title="Döljer förfrågan i Inkorg och Alla. Går att återställa."
                >
                  <LeadIcon name="arkiv" className="w-4 h-4 mr-1.5" />
                  Arkivera
                </Button>
              )}
            </div>
          </div>

          {!bokad && (
            <WebLeadBefintligKund
              matchningar={matchningar}
              valdId={valdKundId}
              onValj={setValdKundId}
              bortvald={matchBortvald}
              onBortval={setMatchBortvald}
              basePath={basePath}
              kanSkapaArende={!!arendeSokPath}
            />
          )}

          {visaKoppla && !bokad && (
            <WebLeadKopplaArende
              inquiry={inquiry}
              onStang={() => setVisaKoppla(false)}
              onKopplad={(uppdaterad) => {
                setVisaKoppla(false)
                onChanged(uppdaterad)
                refreshWebLeadsBadge()
                void laddaHistorik()
              }}
            />
          )}

          {/* Ärenden och intäkter: allt som räknas till förfrågan. Avtalskundens ärende och skräp räknas inte. */}
          {!befintligKund && inquiry.status !== 'skrap' && (
            <WebLeadIntakter
              inquiryId={inquiry.id}
              arendeId={inquiry.arende_id}
              arendeLank={(tabell, caseId) => arendeUrl(arendeSokPath, tabell, caseId)}
              onAndrad={() => void efterIntaktAndring()}
              onBekraftar={setIntaktBekraftar}
            />
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Kontakt */}
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                <Phone className="w-4 h-4 text-[#20c58f]" /> Kontakt
              </h3>
              <dl className="space-y-1.5 text-sm">
                <div><dt className="text-xs text-slate-400">Namn</dt><dd className="text-white">{inquiry.name}</dd></div>
                {inquiry.company_name && (
                  <div>
                    <dt className="text-xs text-slate-400">Företag</dt>
                    <dd className="text-white">{inquiry.company_name}{inquiry.organization_number ? <span className="font-mono text-slate-400"> {inquiry.organization_number}</span> : null}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-slate-400">Telefon</dt>
                  <dd><a href={`tel:${inquiry.phone}`} className="text-[#20c58f] hover:underline font-mono">{inquiry.phone}</a></dd>
                </div>
                {inquiry.email && (
                  <div>
                    <dt className="text-xs text-slate-400">E-post</dt>
                    <dd className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-500" />
                      <a href={`mailto:${inquiry.email}?subject=${encodeURIComponent(`Din förfrågan ${inquiry.referens}`)}`} className="text-[#20c58f] hover:underline break-all">{inquiry.email}</a>
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-slate-400">Adress</dt>
                  <dd className="text-white flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 mt-0.5 flex-shrink-0" />
                    <span>
                      {sattIhopAdress(inquiry) || 'Saknas'}
                      {!inquiry.omrade_tackt && <span className="block text-xs text-amber-400">Postnumret ligger utanför sajtens område</span>}
                    </span>
                  </dd>
                </div>
                {inquiry.email && (
                  <div className="text-xs text-slate-500">
                    {inquiry.kvittens_skickad_at ? `Bekräftelse skickad ${formatSvTid(inquiry.kvittens_skickad_at)}` : 'Ingen bekräftelse skickad'}
                  </div>
                )}
              </dl>
            </div>

            {/* Formulärets svar */}
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                <MessageSquare className="w-4 h-4 text-[#20c58f]" /> Förfrågan
              </h3>
              <dl className="space-y-1.5 text-sm">
                <div>
                  <dt className="text-xs text-slate-400">{inquiry.bokad_tjanst ? 'Tjänst enligt kunden' : 'Tjänst'}</dt>
                  <dd className="text-white">{tjanstLabel(inquiry.pest_type)}</dd>
                </div>
                {inquiry.bokad_tjanst && (
                  <div><dt className="text-xs text-slate-400">Bokad tjänst</dt><dd className="text-white">{inquiry.bokad_tjanst}</dd></div>
                )}
                {svar.map((s) => (
                  <div key={s.etikett}><dt className="text-xs text-slate-400">{s.etikett}</dt><dd className="text-white">{s.varde}</dd></div>
                ))}
                <div>
                  <dt className="text-xs text-slate-400">Meddelande</dt>
                  <dd className="text-white whitespace-pre-wrap">{inquiry.message || <span className="text-slate-500">Inget meddelande</span>}</dd>
                </div>
              </dl>
            </div>
          </div>

          <WebLeadUppgifter
            inquiry={inquiry}
            namnFor={namnFor}
            onSaved={(upd) => {
              onChanged(upd)
              void laddaHistorik()
            }}
          />

          {/* Bilder */}
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
              <ImageIcon className="w-4 h-4 text-[#20c58f]" /> Bilder
            </h3>
            {bilder.length === 0 ? (
              <p className="text-sm text-slate-500">
                {inquiry.bilder.length > 0 ? 'Bilderna har inte kommit fram.' : 'Inga bilder.'}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {bilder.map((b) => (
                  <button
                    key={b.path}
                    type="button"
                    onClick={() => setStorBild(b.url)}
                    className="w-28 h-28 rounded-lg overflow-hidden border border-slate-700 hover:border-[#20c58f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                  >
                    <img src={b.url} alt="Bild från kunden" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Källa */}
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
              <Globe className="w-4 h-4 text-[#20c58f]" /> Källa
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
              <div><dt className="text-xs text-slate-400">Formulär</dt><dd className="text-white">{kallaLabel(inquiry)}</dd></div>
              <div><dt className="text-xs text-slate-400">Sida</dt><dd className="text-white font-mono break-all">{inquiry.sida || 'Okänd'}</dd></div>
              {inquiry.referrer && <div><dt className="text-xs text-slate-400">Kom från</dt><dd className="text-white break-all">{inquiry.referrer}</dd></div>}
              {(inquiry.utm_source || inquiry.utm_campaign || inquiry.gclid) && (
                <div>
                  <dt className="text-xs text-slate-400">Kampanj</dt>
                  <dd className="text-white break-all">
                    {[inquiry.utm_source, inquiry.utm_medium, inquiry.utm_campaign, inquiry.utm_term, inquiry.utm_content].filter(Boolean).join(' / ')}
                    {inquiry.gclid ? ' (Google Ads)' : ''}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/* Anteckningar och historik */}
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
              <History className="w-4 h-4 text-[#20c58f]" /> Anteckningar och historik
            </h3>
            <div className="flex gap-2 mb-3">
              <textarea
                value={anteckning}
                onChange={(e) => setAnteckning(e.target.value)}
                rows={2}
                maxLength={4000}
                placeholder="Skriv en anteckning, till exempel vad kunden sa i telefon"
                className="flex-1 px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              />
              <Button variant="primary" size="sm" disabled={sparar || !anteckning.trim()} onClick={sparaAnteckning} aria-label="Spara anteckning">
                <Send className="w-4 h-4" />
              </Button>
            </div>
            {events.length === 0 ? (
              <p className="text-sm text-slate-500">Ingen historik än.</p>
            ) : (
              <ul className="space-y-2">
                {events.map((e) => (
                  <li key={e.id} className="px-3 py-2 bg-slate-800/20 border border-slate-700/50 rounded-xl text-sm">
                    <div className="flex justify-between gap-3 text-xs text-slate-400 mb-0.5">
                      <span>{namnFor(e.profile_id)}</span>
                      <span>{formatSvTid(e.created_at)}</span>
                    </div>
                    <p className="text-white whitespace-pre-wrap">
                      {handelseText(e, namnFor)}
                      {e.typ === 'konvertering' && arendeSokPath && e.till_varde && /^(private_cases|business_cases|cases):/.test(e.till_varde) && (
                        <>
                          {' '}
                          <Link
                            to={arendeUrl(arendeSokPath, e.till_varde.split(':')[0], e.till_varde.split(':')[1]) ?? ''}
                            className="text-[#20c58f] hover:underline"
                          >
                            Öppna ärendet
                          </Link>
                        </>
                      )}
                      {e.typ === 'konvertering' && e.till_varde?.startsWith('offert:') && (
                        <>
                          {' '}
                          <a
                            href={`https://app.oneflow.com/contracts/${e.till_varde.slice(7)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#20c58f] hover:underline"
                          >
                            Öppna offerten
                          </a>
                          {', '}
                          <Link to={`${basePath}/dokumentsignering`} className="text-[#20c58f] hover:underline">
                            Dokumentsignering
                          </Link>
                        </>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Modal>

      {storBild && (
        <div
          className="fixed inset-0 z-[200] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setStorBild(null)}
          role="dialog"
          aria-label="Förstorad bild"
        >
          <button type="button" onClick={() => setStorBild(null)} className="absolute top-4 right-4 text-[#fff]" aria-label="Stäng">
            <X className="w-6 h-6" />
          </button>
          <img src={storBild} alt="Bild från kunden" className="max-w-full max-h-full object-contain rounded-lg" />
        </div>
      )}

      <NyLeadModal
        isOpen={visaSkapaLead}
        onClose={() => setVisaSkapaLead(false)}
        personal={leadPersonal}
        minProfilId={profile?.id ?? null}
        arLeadAdmin={isAdmin || isKoordinator}
        arTekniker={false}
        forval={leadData}
        onSkapad={(lead) => {
          setVisaSkapaLead(false)
          void efterLead(lead.id)
        }}
        onOppnaBefintlig={(id) => {
          setVisaSkapaLead(false)
          navigate(`${leadsBasePath}?id=${id}`)
        }}
      />

      {arendeUnderlag && (
        <CreateCaseModal
          isOpen
          onClose={() => setArendeUnderlag(null)}
          onSuccess={() => undefined}
          technicians={arendeUnderlag.tekniker}
          initialCaseType={arendeUnderlag.typ === 'avtal' ? null : arendeUnderlag.typ}
          initialFormData={arendeUnderlag.falt}
          initialImages={arendeUnderlag.bilder}
          onCaseCreated={efterArende}
          allowedCaseTypes={arendeUnderlag.typ === 'avtal' ? AVTALSTYPER : null}
          initialContractCustomerId={arendeUnderlag.kundId ?? null}
          initialSiteId={arendeUnderlag.enhetId ?? null}
        />
      )}
    </>
  )
}

function handelseText(e: WebInquiryEvent, namnFor: (id: string | null) => string): string {
  switch (e.typ) {
    case 'anteckning':
      return e.text ?? ''
    case 'status': {
      const fran = e.fran_varde ? STATUS_CONFIG[e.fran_varde as WebInquiryStatus]?.label ?? e.fran_varde : ''
      const till = e.till_varde ? STATUS_CONFIG[e.till_varde as WebInquiryStatus]?.label ?? e.till_varde : ''
      return `Status ändrad från ${fran} till ${till}`
    }
    case 'tilldelning':
      return e.till_varde ? `Tilldelad ${namnFor(e.till_varde)}` : 'Tilldelningen borttagen'
    case 'konvertering':
      return e.text || 'Konverterad'
    case 'bilder':
      return e.text || 'Bilder uppladdade'
    case 'arkivering':
      return e.text || (e.till_varde === 'aterstalld' ? 'Återställd från arkivet' : 'Arkiverad')
    default:
      return e.text ?? ''
  }
}
