// src/components/coordinator/EgenkontrollCaseModal.tsx
// Modal för "Egenkontroll Trafikkontoret" — avtalsansvarig granskar stationer
// mot ISY-ROAD-checklistan och kan lägga till egna avvikelser.

import { useState, useEffect, useCallback, useRef, useMemo, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import {
  X, Building, Calendar, Save, Check, MapPin,
  CheckSquare, Square, XSquare, MessageSquare, History,
  Trash2, Users, User, Phone, Mail, ChevronDown,
  Plus, Search, Image as ImageIcon, ClipboardCheck,
  ChevronRight, AlertTriangle, Eye
} from 'lucide-react'
import { Icon as SvgIcon } from '../icons/Icon'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import Select from '../ui/Select'
import DatePicker from 'react-datepicker'
import { registerLocale } from 'react-datepicker'
import sv from 'date-fns/locale/sv'
import 'react-datepicker/dist/react-datepicker.css'
import toast from 'react-hot-toast'
import { sluttidForeStart, SLUTTID_FORE_START_FEL } from '../../utils/besokstid'
import { DROPDOWN_STATUSES } from '../../types/database'
import { toSwedishISOString, fromDatabaseDate } from '../../utils/dateHelpers'
import CommunicationSlidePanel from '../communication/CommunicationSlidePanel'
import { CaseType } from '../../types/communication'
import RevisitContractModal from './RevisitContractModal'
import VisitHistoryPanel from './VisitHistoryPanel'
import DeleteCaseConfirmDialog from '../shared/DeleteCaseConfirmDialog'
import { RonderingService, RonderingStationLog, RonderingAnnotation } from '../../services/ronderingService'
import { EquipmentService } from '../../services/equipmentService'
import RonderingMapSection from './RonderingMapSection'
import { EgenkontrollService, EgenkontrollStationReview, EgenkontrollQuestion } from '../../services/egenkontrollService'
import { CaseImageService } from '../../services/caseImageService'
import type { CaseImageWithUrl } from '../../services/caseImageService'
import ImageLightbox from '../shared/ImageLightbox'
import CaseSpecialReportsSection from '../shared/specialReports/CaseSpecialReportsSection'
import { useOsparatArende } from '../shared/specialReports/specialReportUtils'
// Nya arbetsvyn (stegflödet). Allt nedan används bara när useNyArbetsvy().aktiv är true.
import { useNyArbetsvy } from '../../hooks/useNyArbetsvy'
import { StegRad, StegKnappar } from '../technician/ny/steg/StegFlode'
import { ArendeVerktygArk, type ArendeVerktygGrupp } from '../technician/ny/steg/ArendeVerktygArk'
import { KlartSteg } from '../technician/ny/steg/KlartSteg'
import { useStegForArende, grannSteg, type StegId } from '../technician/ny/steg/stegKonfig'
import { HjalpText } from '../technician/ny/hjalp/HjalpText'
import { kontrolleraAvslut, type AvslutsHinder } from '../../services/arendeAvslutService'
import { useRapportUtkast } from '../../hooks/useRapportUtkast'
import { UtkastNotis, StangOsparatFraga } from '../shared/RapportUtkast'

registerLocale('sv', sv)

/** Fält som användaren redigerar och som räknas som osparade ändringar (3.56.0) */
const OSPARAT_FALT = [
  'description', 'status', 'contact_person', 'contact_phone', 'contact_email',
  'scheduled_start', 'scheduled_end', 'primary_technician_id', 'secondary_technician_id', 'work_report',
] as const

interface EgenkontrollCaseModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  caseData: any
}

interface Station {
  id: string
  serial_number: string | null
  comment: string | null
  latitude: number
  longitude: number
  status: string
}

const BAIT_LABEL: Record<'all' | 'partial' | 'none', string> = {
  all: 'Allt',
  partial: 'Delvis',
  none: 'Inget',
}

const BAIT_COLOR: Record<'all' | 'partial' | 'none', string> = {
  all: 'text-red-400',
  partial: 'text-amber-400',
  none: 'text-emerald-400',
}

const STATUS_LABEL: Record<string, string> = {
  ok: 'OK',
  action_required: 'Åtgärd krävs',
  missing: 'Saknas',
}

const STATUS_COLOR: Record<string, string> = {
  ok: 'text-emerald-400',
  action_required: 'text-amber-400',
  missing: 'text-red-400',
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) +
    ' ' + d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
}

export default function EgenkontrollCaseModal({
  isOpen,
  onClose,
  onSuccess,
  caseData,
}: EgenkontrollCaseModalProps) {
  const { profile } = useAuth()
  const [loading, setLoading] = useState(false)
  const [customerData, setCustomerData] = useState<any>(null)

  const [formData, setFormData] = useState({
    case_number: '',
    title: '',
    description: '',
    status: 'Öppen',
    contact_person: '',
    contact_phone: '',
    contact_email: '',
    scheduled_start: null as Date | null,
    scheduled_end: null as Date | null,
    primary_technician_id: '',
    primary_technician_name: '',
    secondary_technician_id: '',
    secondary_technician_name: '',
    work_report: '',
  })

  // 3.56.0: osparade ändringar innan en specialrapport öppnas (fälten användaren redigerar).
  // Stationsgranskningen sparas direkt och räknas inte.
  const { markeraSparat, harOsparat } = useOsparatArende(formData, OSPARAT_FALT)
  const sparatOkRef = useRef(false)
  // 3.153.0: noteringen sparas som lokalt utkast medan den skrivs,
  // och stängning med osparade ändringar frågar först
  const utkast = useRapportUtkast(caseData?.id, isOpen, formData.work_report)
  const [visaStangFraga, setVisaStangFraga] = useState(false)

  const [technicians, setTechnicians] = useState<any[]>([])

  // Alla stationer i regionen (för stationsval)
  const [allStations, setAllStations] = useState<Station[]>([])
  const [loadingStations, setLoadingStations] = useState(false)
  const [stationSearch, setStationSearch] = useState('')
  const [showStationPicker, setShowStationPicker] = useState(false)

  // Valda stationer (från egenkontroll_station_reviews)
  const [reviews, setReviews] = useState<EgenkontrollStationReview[]>([])

  // Mallens frågor (dynamiska kontrollpunkter)
  const [questions, setQuestions] = useState<EgenkontrollQuestion[]>([])
  const [allowDeviations, setAllowDeviations] = useState(true)

  // Expanderade stationer i granskningstabellen
  const [expandedStation, setExpandedStation] = useState<string | null>(null)

  // Senaste ronderingsloggar per station (read-only display)
  const [latestLogs, setLatestLogs] = useState<Map<string, RonderingStationLog>>(new Map())
  const [latestAnnotations, setLatestAnnotations] = useState<RonderingAnnotation[]>([])

  // Bilder per station
  const [stationImages, setStationImages] = useState<Map<string, CaseImageWithUrl[]>>(new Map())
  const [lightbox, setLightbox] = useState<{ images: { url: string; alt?: string }[]; index: number } | null>(null)
  const fileInputRefs = useRef<Map<string, HTMLInputElement>>(new Map())

  // UI
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showCommunicationPanel, setShowCommunicationPanel] = useState(false)
  const [showVisitHistoryPanel, setShowVisitHistoryPanel] = useState(false)
  const [showActionDialog, setShowActionDialog] = useState(false)
  // Ärendet som det ser ut efter ett bokat återbesök. caseData-propen läses inte
  // om av föräldern, så utan detta visar nästa återbesök gamla tider och gammal
  // besöksdata (som redan sparats i besökshistoriken och nollställts).
  const [efterAterbesok, setEfterAterbesok] = useState<object | null>(null)
  const [annotations, setAnnotations] = useState<RonderingAnnotation[]>([])

  // Nollställ alla overlay/dialog-states när modalen stängs. Modalen förblir
  // monterad i föräldern (styrs via isOpen-prop) så kvarglömda flaggor skulle
  // annars auto-öppna overlays när nästa ärende öppnas.
  useEffect(() => {
    if (!isOpen) {
      setShowDeleteDialog(false)
      setShowCommunicationPanel(false)
      setShowVisitHistoryPanel(false)
      setShowActionDialog(false)
      setShowStationPicker(false)
      setLightbox(null)
    }
  }, [isOpen])

  // Memoizad för att undvika att RonderingMapSection re-renderar markörer vid varje knapptryckning
  const stationLogsForMap = useMemo(() => Array.from(latestLogs.values()), [latestLogs])

  // ═══════════════════════════════════════════════════════════════════════════
  // NYA ARBETSVYN: stegflödet. Gäller bara när useNyArbetsvy().aktiv är true
  // (profiles.ny_arbetsvy och teknikervyn). Annars används inget av detta och
  // modalen ser ut och beter sig som tidigare. Stegen visar samma sektioner
  // (samma JSX, samma handlers, samma spara); inget sparas på något annat sätt.
  // ═══════════════════════════════════════════════════════════════════════════
  const { aktiv: nyArbetsvy } = useNyArbetsvy()
  // 'steg' = stegflödet, 'flikar' = den vanliga långa vyn (Alla uppgifter)
  const [visning, setVisning] = useState<'steg' | 'flikar'>('steg')
  const stegLage = nyArbetsvy && visning === 'steg'
  const [aktivtSteg, setAktivtSteg] = useState<StegId>('framme')
  const [hinderSteg, setHinderSteg] = useState<StegId[]>([])
  const [visaVerktyg, setVisaVerktyg] = useState(false)
  const [stegUpptaget, setStegUpptaget] = useState(false)
  // Kartan monteras först när den syns (Google Maps i en dold ruta får fel zoom), sedan hålls den monterad
  const [kartaVisad, setKartaVisad] = useState(false)
  const innehallRef = useRef<HTMLDivElement>(null)
  // Nya arbetsvyn: sparningar mellan stegen meddelas föräldern först när modalen stängs,
  // annars stänger föräldern modalen (OppnaArende) mitt i flödet
  const sparatIPassetRef = useRef(false)
  // Statusen som ligger sparad (för steget Klart)
  const sparadStatusRef = useRef<string>(caseData?.status || 'Öppen')
  const stegLista = useStegForArende('egenkontroll')

  // Gamla läget: föräldern meddelas direkt. Nya arbetsvyn: när modalen stängs.
  const meddelaSparat = () => {
    if (nyArbetsvy) sparatIPassetRef.current = true
    else onSuccess?.()
  }

  const handleClose = useCallback(() => {
    // Bara nya arbetsvyn sätter flaggan (se meddelaSparat)
    if (sparatIPassetRef.current) {
      sparatIPassetRef.current = false
      onSuccess?.()
    }
    onClose()
  }, [onClose, onSuccess])

  // Ladda data
  useEffect(() => {
    if (!isOpen || !caseData) return
    setEfterAterbesok(null)

    const load = async () => {
      const init = {
        case_number: caseData.case_number || caseData.title || '',
        title: caseData.title || '',
        description: caseData.description || '',
        status: caseData.status || 'Öppen',
        contact_person: caseData.contact_person || '',
        contact_phone: caseData.contact_phone || '',
        contact_email: caseData.contact_email || '',
        scheduled_start: fromDatabaseDate(caseData.scheduled_start),
        scheduled_end: fromDatabaseDate(caseData.scheduled_end),
        primary_technician_id: caseData.primary_technician_id || '',
        primary_technician_name: caseData.primary_technician_name || '',
        secondary_technician_id: caseData.secondary_technician_id || '',
        secondary_technician_name: caseData.secondary_technician_name || '',
        work_report: caseData.work_report || '',
      }
      // Osparat utkast av noteringen läggs tillbaka, men räknas inte som sparat
      setFormData({ ...init, work_report: utkast.franDatabasen(init.work_report) })
      markeraSparat(init)

      if (caseData.customer_id) {
        const { data: customer } = await supabase
          .from('customers')
          .select('*')
          .eq('id', caseData.customer_id)
          .single()
        setCustomerData(customer)

        // Ladda kundens egenkontrollmall (frågor)
        try {
          const template = await EgenkontrollService.getTemplateForCustomer(caseData.customer_id)
          setQuestions((template?.questions ?? []).filter(q => q.active))
          setAllowDeviations(template?.allow_deviations ?? true)
        } catch (e) {
          console.error('Kunde inte ladda egenkontrollmall:', e)
        }
      }

      const { data: techs } = await supabase.from('technicians').select('*').eq('is_active', true).order('name')
      setTechnicians(techs || [])

      // Alla stationer i regionen
      setLoadingStations(true)
      try {
        const placements = await EquipmentService.getEquipmentByCustomer(caseData.customer_id)
        const active = placements
          .filter(p => p.status === 'active')
          .map(p => ({
            id: p.id,
            serial_number: p.serial_number,
            comment: p.comment,
            latitude: p.latitude,
            longitude: p.longitude,
            status: p.status,
          }))
          .sort((a, b) => {
            const na = parseInt(a.serial_number || '0', 10)
            const nb = parseInt(b.serial_number || '0', 10)
            return na - nb
          })
        setAllStations(active)
      } catch (e) {
        console.error('Kunde inte ladda stationer:', e)
      } finally {
        setLoadingStations(false)
      }

      // Granskningar för detta ärende
      const revs = await EgenkontrollService.getReviews(caseData.id)
      setReviews(revs)

      // Egna avvikelser för detta ärende
      const anns = await RonderingService.getAnnotationsForCase(caseData.id)
      setAnnotations(anns)

      // Senaste rondering för regionen — hämta senaste avslutat/bokad ärende
      const { data: latestCase } = await supabase
        .from('cases')
        .select('id')
        .eq('customer_id', caseData.customer_id)
        .eq('service_type', 'rondering_trafikkontoret')
        .order('scheduled_start', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (latestCase) {
        const [logs, latestAnns] = await Promise.all([
          RonderingService.getLogsForCase(latestCase.id),
          RonderingService.getAnnotationsForCase(latestCase.id),
        ])
        const logMap = new Map<string, RonderingStationLog>()
        for (const log of logs) logMap.set(log.station_id, log)
        setLatestLogs(logMap)
        setLatestAnnotations(latestAnns)
      }
    }

    load()
  }, [isOpen, caseData])

  // Ladda bilder för valda stationer
  useEffect(() => {
    if (!caseData?.id || reviews.length === 0) return
    const loadImages = async () => {
      const newMap = new Map<string, CaseImageWithUrl[]>()
      await Promise.all(
        reviews.map(async (rev) => {
          const all = await CaseImageService.getCaseImages(caseData.id, 'contract')
          const filtered = all.filter(img => img.description === `egenkontroll:${rev.station_id}`)
          newMap.set(rev.station_id, filtered)
        })
      )
      setStationImages(newMap)
    }
    loadImages()
  }, [caseData?.id, reviews.map(r => r.station_id).join(',')])

  // Sidfotens Spara (handleSubmit) stänger modalen efter sparandet som tidigare.
  // stang = false används bara av nya arbetsvyns steg, där modalen ska stå kvar.
  const sparaArende = async (stang: boolean) => {
    sparatOkRef.current = false
    if (sluttidForeStart(formData.scheduled_start, formData.scheduled_end)) {
      toast.error(SLUTTID_FORE_START_FEL)
      return
    }
    setLoading(true)
    try {
      const { data: updatedRows, error } = await supabase
        .from('cases')
        .update({
          description: formData.description || null,
          status: formData.status,
          contact_person: formData.contact_person || null,
          contact_phone: formData.contact_phone || null,
          contact_email: formData.contact_email || null,
          scheduled_start: formData.scheduled_start ? formData.scheduled_start.toISOString() : null,
          scheduled_end: formData.scheduled_end ? formData.scheduled_end.toISOString() : null,
          primary_technician_id: formData.primary_technician_id || null,
          primary_technician_name: formData.primary_technician_name || null,
          secondary_technician_id: formData.secondary_technician_id || null,
          secondary_technician_name: formData.secondary_technician_name || null,
          work_report: formData.work_report || null,
        })
        .eq('id', caseData.id)
        .select('id')

      if (error) throw error
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('Inga rader uppdaterades — behörighet kan saknas')
      }

      toast.success('Egenkontrollen sparad')
      sparatOkRef.current = true
      sparadStatusRef.current = formData.status
      markeraSparat(formData)
      utkast.sparat(formData.work_report)
      if (stang) {
        onSuccess?.()
        onClose()
      } else {
        meddelaSparat()
      }
    } catch (e: any) {
      toast.error(e.message || 'Kunde inte spara')
    } finally {
      setLoading(false)
    }
  }
  const handleSubmit = () => sparaArende(true)

  // Lägg till station i granskningen
  const addStation = async (station: Station) => {
    if (reviews.some(r => r.station_id === station.id)) return
    try {
      const rev = await EgenkontrollService.addStation(caseData.id, station.id)
      setReviews(prev => [...prev, rev])
      setExpandedStation(station.id)
    } catch (e: any) {
      toast.error(e.message || 'Kunde inte lägga till station')
    }
  }

  // Ta bort station från granskningen
  const removeStation = async (stationId: string) => {
    try {
      await EgenkontrollService.removeStation(caseData.id, stationId)
      setReviews(prev => prev.filter(r => r.station_id !== stationId))
      if (expandedStation === stationId) setExpandedStation(null)
    } catch (e: any) {
      toast.error(e.message || 'Kunde inte ta bort station')
    }
  }

  // Hjälpare: skriv ett svar i optimistisk state
  const setAnswerInState = (
    stationId: string,
    questionId: string,
    value: Partial<{ value_bool: boolean | null; value_percent: number | null; value_text: string | null; value_number: number | null }>
  ) => {
    setReviews(prev => prev.map(r => {
      if (r.station_id !== stationId) return r
      const prevAns = r.answers[questionId] || { question_id: questionId, value_bool: null, value_percent: null, value_text: null, value_number: null }
      return {
        ...r,
        answers: { ...r.answers, [questionId]: { ...prevAns, ...value } },
      }
    }))
  }

  // Generisk svarsuppsert för text/number/choice/rating
  const saveAnswer = async (
    stationId: string,
    questionId: string,
    value: Partial<{ value_text: string | null; value_number: number | null }>,
    rollback: Partial<{ value_text: string | null; value_number: number | null }>
  ) => {
    setAnswerInState(stationId, questionId, value)
    try {
      const reviewId = await EgenkontrollService.ensureReview(caseData.id, stationId)
      await EgenkontrollService.upsertAnswer(reviewId, questionId, value)
    } catch (e: any) {
      setAnswerInState(stationId, questionId, rollback)
      toast.error('Kunde inte spara')
    }
  }

  // Uppdatera yes_no-checklistepunkt — cyklar null → true → false → null
  const toggleCheckItem = async (stationId: string, questionId: string, currentVal: boolean | null) => {
    const nextVal = currentVal === null ? true : currentVal === true ? false : null
    setAnswerInState(stationId, questionId, { value_bool: nextVal })
    try {
      const reviewId = await EgenkontrollService.ensureReview(caseData.id, stationId)
      await EgenkontrollService.upsertAnswer(reviewId, questionId, { value_bool: nextVal })
    } catch (e: any) {
      setAnswerInState(stationId, questionId, { value_bool: currentVal })
      toast.error('Kunde inte spara')
    }
  }

  // Uppdatera procent-svar
  const setPercentAnswer = async (stationId: string, questionId: string, raw: string, prevVal: number | null) => {
    let parsed: number | null = null
    if (raw.trim() !== '') {
      const n = parseInt(raw, 10)
      if (!isNaN(n)) parsed = Math.max(0, Math.min(100, n))
    }
    setAnswerInState(stationId, questionId, { value_percent: parsed })
    try {
      const reviewId = await EgenkontrollService.ensureReview(caseData.id, stationId)
      await EgenkontrollService.upsertAnswer(reviewId, questionId, { value_percent: parsed })
    } catch (e: any) {
      setAnswerInState(stationId, questionId, { value_percent: prevVal })
      toast.error('Kunde inte spara')
    }
  }

  // Uppdatera notering
  const updateNote = async (stationId: string, note: string) => {
    setReviews(prev => prev.map(r => r.station_id === stationId ? { ...r, note } : r))
    try {
      await EgenkontrollService.upsertNote(caseData.id, stationId, note)
    } catch (e: any) {
      toast.error('Kunde inte spara notering')
    }
  }

  // Bilduppladdning per station
  const handleImageUpload = async (stationId: string, files: FileList) => {
    if (!files.length) return
    try {
      for (const file of Array.from(files)) {
        await CaseImageService.uploadCaseImage(
          caseData.id,
          'contract',
          file,
          ['general'],
          `egenkontroll:${stationId}`,
          profile?.id
        )
      }
      // Uppdatera bildlistan
      const all = await CaseImageService.getCaseImages(caseData.id, 'contract')
      const filtered = all.filter(img => img.description === `egenkontroll:${stationId}`)
      setStationImages(prev => new Map(prev).set(stationId, filtered))
      toast.success('Bild uppladdad')
    } catch (e: any) {
      toast.error('Kunde inte ladda upp bild')
    }
  }

  const reviewedCount = reviews.filter(r => {
    return EgenkontrollService.countChecked(r, questions) > 0
  }).length

  const yesNoTotal = EgenkontrollService.yesNoQuestionCount(questions)

  const selectedStationIds = new Set(reviews.map(r => r.station_id))

  const filteredAllStations = allStations.filter(s => {
    if (!stationSearch.trim()) return true
    const q = stationSearch.toLowerCase()
    return s.serial_number?.toLowerCase().includes(q) || s.comment?.toLowerCase().includes(q)
  })

  const modalTitle = (
    <div className="flex items-center gap-2">
      <span>Ärende: {formData.case_number || 'Laddar...'}</span>
      <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
        <ClipboardCheck className="w-3 h-3" />
        Egenkontroll
      </span>
    </div>
  )

  // ═══ Nya arbetsvyn: delarna som bara renderas när nyArbetsvy är true ═══

  // Startsteg: avslutat ärende öppnas i Klart, annars Framme
  useEffect(() => {
    if (!isOpen || !nyArbetsvy || !caseData?.id) return
    setVisning('steg')
    setVisaVerktyg(false)
    setHinderSteg([])
    setKartaVisad(false)
    sparatIPassetRef.current = false
    sparadStatusRef.current = caseData.status || 'Öppen'
    setAktivtSteg(caseData.status === 'Avslutat' ? 'klart' : 'framme')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, nyArbetsvy, caseData?.id])

  // Hela ärendet i steget Klart: status Avslutat och sedan den vanliga sparningen.
  // Den läser formData, därför körs den i en effekt efter att statusen har slagit igenom.
  const [stangBegard, setStangBegard] = useState(false)
  const stangSvarRef = useRef<((ok: boolean) => void) | null>(null)
  const statusForeStangRef = useRef('')
  const stangHelaArendet = () => new Promise<boolean>(resolve => {
    stangSvarRef.current = resolve
    statusForeStangRef.current = formData.status
    setFormData(prev => ({ ...prev, status: 'Avslutat' }))
    setStangBegard(true)
  })
  useEffect(() => {
    if (!stangBegard || formData.status !== 'Avslutat') return
    setStangBegard(false)
    ;(async () => {
      await sparaArende(false)
      const ok = sparatOkRef.current
      // Misslyckades sparandet: formuläret får tillbaka statusen det hade
      if (!ok && sparadStatusRef.current !== 'Avslutat') {
        setFormData(prev => ({ ...prev, status: statusForeStangRef.current }))
      }
      stangSvarRef.current?.(ok)
      stangSvarRef.current = null
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stangBegard, formData.status])

  // Sektionernas synlighet. Gamla läget: noden returneras orörd (ingen wrapper).
  // Nya läget: samma nod i en wrapper som visas i sina steg och alltid i Alla uppgifter.
  const iSteg = (steg: StegId[], node: ReactNode) => {
    if (!nyArbetsvy) return node
    const klass = stegLage ? (steg.includes(aktivtSteg) ? 'empty:hidden' : 'hidden') : 'empty:hidden'
    return <div className={klass}>{node}</div>
  }
  // Stegens egna block (rubrik, hjälptext): bara i stegflödet
  const stegBlock = (steg: StegId) => (stegLage && aktivtSteg === steg ? 'flex flex-col gap-3' : 'hidden')
  const kartaMonterad = !nyArbetsvy || kartaVisad

  const rullaUpp = () => {
    setTimeout(() => innehallRef.current?.parentElement?.scrollTo({ top: 0 }), 0)
  }
  const gaTillSteg = (steg: StegId) => {
    setVisning('steg')
    setAktivtSteg(steg)
    if (steg === 'arbete') setKartaVisad(true)
    rullaUpp()
  }
  const visaAllaUppgifter = () => {
    setVisning('flikar')
    setKartaVisad(true)
    rullaUpp()
  }

  const { foregaende: foregaendeSteg, nasta: nastaSteg } = grannSteg(stegLista, aktivtSteg)

  const sparaUtanAttStanga = async () => {
    await sparaArende(false)
    return sparatOkRef.current
  }

  // 3.153.0: Stäng och klick utanför frågar först om något är osparat
  function forsokStang() {
    if (harOsparat()) setVisaStangFraga(true)
    else handleClose()
  }

  // Vidare: sparar med den vanliga sparningen om något är ändrat och går till nästa steg.
  // Stationsgranskningen sparas direkt och behöver inget.
  const gaVidare = async () => {
    if (!nastaSteg || stegUpptaget) return
    setStegUpptaget(true)
    try {
      if (harOsparat()) {
        const ok = await sparaUtanAttStanga()
        if (!ok) return
      }
      gaTillSteg(nastaSteg.id)
    } finally {
      setStegUpptaget(false)
    }
  }

  // Hinder från avslutskontrollen. Tiden ändras i Framme. Steg som egenkontrollen
  // saknar (pris, egenkontrollen har ingen fakturadel) visas i Alla uppgifter.
  const gaTillHinder = (steg: StegId, hinder?: AvslutsHinder) => {
    if (hinder?.id === 'sluttid-fore-start') {
      gaTillSteg('framme')
      return
    }
    if (!stegLista.some(s => s.id === steg)) {
      visaAllaUppgifter()
      return
    }
    gaTillSteg(steg)
  }

  // Egenkontrollens spara kör bara tidsspärren, inte fakturaspärrarna (rabatt,
  // kundpris utan tjänst), och modalen har ingen fakturadel där de kan rättas.
  // Prishindren tas därför bort här, annars blir de en ny regel som teknikern
  // inte kan åtgärda. Samma utfall som när egenkontrollen sparas som Avslutat i dag.
  const kontrollAvslut = async (): Promise<AvslutsHinder[]> => {
    const hinder = await kontrolleraAvslut({
      caseId: caseData.id,
      kalla: 'cases',
      serviceType: 'egenkontroll_trafikkontoret',
    })
    return hinder.filter(h => h.steg !== 'pris')
  }

  const vadHanderVidStang = [
    'Ärendet får status Avslutat och dagens datum som avslutsdatum.',
    'Granskningen av stationerna, noteringarna och bilderna är redan sparade när du fyllde i dem.',
    'Egenkontrollen ingår i kundens avtal och faktureras inte. Ingen provision registreras.',
  ]

  const vadHanderVidBesok = [
    'Du väljer ny tid i återbesöksdialogen. Ärendet får status Återbesök och stängs inte.',
    'Finns en övergripande notering sparas besöket i besökshistoriken, och noteringen töms inför nästa besök.',
  ]

  const egenkontrollAvslutad = sparadStatusRef.current === 'Avslutat'
  const kundAdress: string = customerData?.contact_address || ''

  const ikonKnapp = 'w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
  const stegKnappKlass = 'min-h-[48px] px-4 rounded-xl border border-slate-600 bg-slate-800/60 text-white text-[15px] font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors'

  const nyttHuvud = (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => (stegLage ? visaAllaUppgifter() : gaTillSteg(aktivtSteg))}
        aria-label={stegLage ? 'Alla uppgifter i ärendet, den vanliga vyn' : 'Tillbaka till stegen'}
        title={stegLage ? 'Alla uppgifter' : 'Tillbaka till stegen'}
        className={ikonKnapp}
      >
        <SvgIcon name={stegLage ? 'falt.uppgifter' : 'guide.steg'} size={24} />
      </button>
      <button
        type="button"
        onClick={() => setVisaVerktyg(true)}
        aria-label="Ärendets verktyg"
        aria-haspopup="dialog"
        aria-expanded={visaVerktyg}
        title="Ärendets verktyg"
        className={ikonKnapp}
      >
        <SvgIcon name="falt.verktyg" size={24} />
      </button>
      {stegLage && (
        <button type="button" onClick={forsokStang} aria-label="Stäng ärendet" title="Stäng" className={ikonKnapp}>
          <SvgIcon name="allman.stang" size={24} />
        </button>
      )}
    </div>
  )

  const stegFooter = (
    <StegKnappar
      steg={stegLista}
      aktivt={aktivtSteg}
      onTillbaka={foregaendeSteg ? () => gaTillSteg(foregaendeSteg.id) : undefined}
      onNasta={nastaSteg ? gaVidare : undefined}
      upptagen={stegUpptaget || loading}
    />
  )

  // Ärendets verktyg: samma val och handlers som ikonerna i huvudet
  const verktygGrupper: ArendeVerktygGrupp[] = !nyArbetsvy ? [] : [
    {
      id: 'besok',
      rubrik: 'Besök',
      val: [
        {
          id: 'boka-aterbesok',
          ikon: 'arende.aterbesok',
          text: 'Boka återbesök',
          beskrivning: 'Flytta ärendet till ett nytt datum. Ärendet får status Återbesök.',
          onClick: () => setShowActionDialog(true),
        },
        {
          id: 'besokshistorik',
          ikon: 'allman.historik',
          text: 'Besökshistorik',
          beskrivning: 'Tidigare besök och återbesök.',
          onClick: () => setShowVisitHistoryPanel(true),
        },
      ],
    },
    {
      id: 'rapporter',
      rubrik: 'Rapporter',
      val: caseData?.id ? [{
        id: 'specialrapport',
        ikon: 'falt.specialrapport',
        text: 'Specialrapporter',
        beskrivning: 'Skapa, öppna och ladda ned specialrapporter. De finns i steget Rapport.',
        onClick: () => gaTillSteg('rapport'),
      }] : [],
    },
    {
      id: 'kontakt',
      rubrik: 'Kontakt',
      val: [
        {
          id: 'kommunikation',
          ikon: 'kontakt.mote',
          text: 'Kommunikation',
          beskrivning: 'Intern chatt om ärendet med kontoret och andra tekniker.',
          onClick: () => setShowCommunicationPanel(true),
        },
      ],
    },
    {
      id: 'arendet',
      rubrik: 'Ärendet',
      val: [
        {
          id: 'alla-uppgifter',
          ikon: 'falt.uppgifter',
          text: 'Alla uppgifter',
          beskrivning: 'Den vanliga vyn med alla delar av ärendet. Allt som sparas där syns i stegen.',
          onClick: visaAllaUppgifter,
        },
        {
          id: 'status',
          ikon: 'arende.status',
          text: 'Ändra status',
          beskrivning: `Nu ${formData.status}. Statusen väljer du under Ärendeinformation i Alla uppgifter. Spara efter bytet.`,
          onClick: visaAllaUppgifter,
        },
      ],
    },
    {
      id: 'ta-bort',
      rubrik: 'Ta bort',
      // Samma villkor som Radera i sidfoten: dold för tekniker
      val: profile?.role !== 'technician' ? [{
        id: 'radera',
        ikon: 'allman.radera',
        text: 'Radera ärende',
        beskrivning: 'Frågar en gång till innan ärendet tas bort.',
        fara: true,
        onClick: () => setShowDeleteDialog(true),
      }] : [],
    },
  ]

  const modalFooter = (
    <div className="flex items-center justify-between w-full">
      {profile?.role !== 'technician' && (
        <button
          onClick={() => setShowDeleteDialog(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-all"
        >
          <Trash2 className="w-3 h-3" />
          Radera
        </button>
      )}
      <div className="ml-auto flex items-center gap-2">
        <Button onClick={forsokStang} variant="secondary" size="sm">Stäng</Button>
        <Button onClick={handleSubmit} size="sm" loading={loading}>
          <Save className="w-4 h-4 mr-1" />Spara
        </Button>
      </div>
    </div>
  )

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={forsokStang}
        title={modalTitle}
        size="xl"
        footer={stegLage ? stegFooter : modalFooter}
        preventClose={true}
        allowBackdropClose={!loading}
        usePortal={true}
        mobilHelskarm={nyArbetsvy}
        headerActions={nyArbetsvy ? nyttHuvud : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowActionDialog(true)}
              className="p-2 text-slate-400 hover:text-teal-400 hover:bg-teal-500/20 rounded-lg transition-all"
              title="Boka återbesök"
            >
              <SvgIcon name="arende.aterbesok" size={20} />
            </button>
            <button
              type="button"
              onClick={() => setShowVisitHistoryPanel(true)}
              className="p-2 text-slate-400 hover:text-teal-400 hover:bg-teal-500/20 rounded-lg transition-all"
              title="Besökshistorik"
            >
              <History className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowCommunicationPanel(true)}
              className="p-2 text-slate-400 hover:text-purple-400 hover:bg-purple-500/20 rounded-lg transition-all"
              title="Intern kommunikation"
            >
              <MessageSquare className="w-5 h-5" />
            </button>
          </div>
        )}
      >
        {/* Nya arbetsvyn: stegraden överst */}
        {stegLage && (
          <StegRad steg={stegLista} aktivt={aktivtSteg} onValj={gaTillSteg} hinder={hinderSteg} />
        )}
        <div
          ref={nyArbetsvy ? innehallRef : undefined}
          className={stegLage ? 'p-4' : 'p-4 max-h-[80vh] overflow-y-auto scrollbar-thin scrollbar-thumb-slate-600 scrollbar-track-slate-800'}
        >
          <div className="space-y-3">

            {/* ═══ Nya arbetsvyn: stegens rubriker och hjälptexter (bara stegflödet) ═══ */}
            {nyArbetsvy && (
              <>
                <div className={stegBlock('framme')}>
                  <HjalpText id="steg-framme-egenkontroll" rubrik="Är du framme i regionen?">
                    Kontrollera den planerade tiden och vem som är ansvarig. Gå sedan vidare till stationerna.
                  </HjalpText>
                  {(kundAdress || formData.contact_phone) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {kundAdress && (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(kundAdress)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={stegKnappKlass}
                        >
                          <SvgIcon name="falt.navigera" size={20} />
                          <span className="truncate">Öppna i kartor</span>
                        </a>
                      )}
                      {formData.contact_phone && (
                        <a href={`tel:${formData.contact_phone.replace(/\s/g, '')}`} className={stegKnappKlass}>
                          <SvgIcon name="kontakt.telefon" size={20} />
                          <span className="truncate">Ring {formData.contact_person || formData.contact_phone}</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div className={stegBlock('arbete')}>
                  <HjalpText id="steg-arbete-egenkontroll" rubrik="Granska stationerna">
                    Lägg till stationerna du granskar och svara på kontrollpunkterna för var och en. Notering, avvikelse och bilder lägger du per station. Allt sparas direkt. Senaste ronderingen visas för jämförelse.
                  </HjalpText>
                </div>

                <div className={stegBlock('rapport')}>
                  <HjalpText id="steg-rapport-egenkontroll" rubrik="Rapport">
                    Sammanfatta besöket i den övergripande noteringen. Specialrapporter skapar och laddar du ned här.
                  </HjalpText>
                </div>
              </>
            )}

            {/* Kundinformation */}
            {iSteg(['framme'], customerData && (
              <div className="bg-gradient-to-r from-emerald-900/20 to-teal-900/20 rounded-xl p-4 border border-emerald-500/30">
                <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-emerald-400" />
                  Kundinformation
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-emerald-300 mb-1">Region</label>
                    <p className="text-white font-medium">{customerData.company_name}</p>
                  </div>
                  <div className="space-y-1 text-sm">
                    {formData.contact_person && (
                      <div className="flex items-center gap-1.5 text-slate-300">
                        <User className="w-3.5 h-3.5 text-emerald-400" />
                        {formData.contact_person}
                      </div>
                    )}
                    {formData.contact_phone && (
                      <div className="flex items-center gap-1.5 text-slate-300">
                        <Phone className="w-3.5 h-3.5 text-emerald-400" />
                        {formData.contact_phone}
                      </div>
                    )}
                    {formData.contact_email && (
                      <div className="flex items-center gap-1.5 text-slate-300">
                        <Mail className="w-3.5 h-3.5 text-emerald-400" />
                        {formData.contact_email}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {/* Ärendeinformation */}
            {iSteg(['framme'], (
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-slate-400" />
                Ärendeinformation
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Nya arbetsvyn: statusen byts i Alla uppgifter (Ärendets verktyg, Ändra status), stängs i steget Klart */}
                <div className={stegLage ? 'hidden' : undefined}>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Status</label>
                  <Select
                    value={formData.status}
                    onChange={val => setFormData(prev => ({ ...prev, status: val }))}
                    options={DROPDOWN_STATUSES.map(s => ({ value: s, label: s }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Planerat datum</label>
                  <DatePicker
                    selected={formData.scheduled_start}
                    onChange={date => setFormData(prev => ({ ...prev, scheduled_start: date }))}
                    showTimeSelect
                    timeFormat="HH:mm"
                    timeIntervals={15}
                    dateFormat="yyyy-MM-dd HH:mm"
                    locale="sv"
                    placeholderText="Välj datum och tid"
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                  />
                </div>
              </div>
            </div>
            ))}

            {/* Ansvarig */}
            {iSteg(['framme'], (
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-slate-400" />
                Ansvarig
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Primär ansvarig</label>
                  <select
                    value={formData.primary_technician_id}
                    onChange={e => {
                      const tech = technicians.find(t => t.id === e.target.value)
                      setFormData(prev => ({
                        ...prev,
                        primary_technician_id: e.target.value,
                        primary_technician_name: tech?.name || '',
                      }))
                    }}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                  >
                    <option value="">Välj ansvarig...</option>
                    {technicians.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Sekundär ansvarig</label>
                  <select
                    value={formData.secondary_technician_id}
                    onChange={e => {
                      const tech = technicians.find(t => t.id === e.target.value)
                      setFormData(prev => ({
                        ...prev,
                        secondary_technician_id: e.target.value,
                        secondary_technician_name: tech?.name || '',
                      }))
                    }}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                  >
                    <option value="">Ingen</option>
                    {technicians.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            ))}

            {/* Stationsval */}
            {iSteg(['arbete'], (
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-slate-400" />
                  Stationer att granska
                  <span className="text-xs text-slate-400 font-normal">({reviews.length} valda)</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowStationPicker(prev => !prev)}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs bg-[#20c58f]/10 border border-[#20c58f]/30 text-[#20c58f] rounded-lg hover:bg-[#20c58f]/20 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Lägg till stationer
                </button>
              </div>

              {/* Stationspicker */}
              {showStationPicker && (
                <div className="mb-3 p-3 bg-slate-800/50 border border-slate-600 rounded-xl">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={stationSearch}
                        onChange={e => setStationSearch(e.target.value)}
                        placeholder="Sök station..."
                        className="w-full bg-slate-700 border border-slate-600 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowStationPicker(false)}
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {loadingStations ? (
                    <p className="text-xs text-slate-400 text-center py-2">Laddar stationer...</p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto space-y-1">
                      {filteredAllStations.map(station => {
                        const already = selectedStationIds.has(station.id)
                        return (
                          <button
                            key={station.id}
                            type="button"
                            disabled={already}
                            onClick={() => addStation(station)}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                              already
                                ? 'text-slate-500 cursor-not-allowed'
                                : 'text-slate-200 hover:bg-slate-700 hover:text-white'
                            }`}
                          >
                            <span className="font-medium">#{station.serial_number || '—'}</span>
                            <span className="text-slate-400 truncate ml-2">{station.comment || ''}</span>
                            {already && <Check className="w-3 h-3 text-[#20c58f] ml-2 flex-shrink-0" />}
                          </button>
                        )
                      })}
                      {filteredAllStations.length === 0 && (
                        <p className="text-xs text-slate-500 text-center py-2">Inga stationer hittades</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Lista med valda stationer */}
              {reviews.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-3">
                  Inga stationer valda. Lägg till stationer att granska ovan.
                </p>
              ) : (
                <div className="space-y-2">
                  {reviews.map(review => {
                    const station = allStations.find(s => s.id === review.station_id)
                    const isExpanded = expandedStation === review.station_id
                    const checkedCount = EgenkontrollService.countChecked(review, questions)
                    const latestLog = latestLogs.get(review.station_id)
                    const stationAnns = latestAnnotations.filter(a => a.station_id === review.station_id)
                    const images = stationImages.get(review.station_id) || []

                    return (
                      <div key={review.station_id} className="bg-slate-800/40 border border-slate-700/50 rounded-xl overflow-hidden">
                        {/* Stationsrad header */}
                        <div
                          className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-slate-700/30 transition-colors"
                          onClick={() => setExpandedStation(isExpanded ? null : review.station_id)}
                        >
                          <ChevronRight className={`w-3.5 h-3.5 text-slate-400 flex-shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                          <span className="text-sm font-medium text-white">
                            #{station?.serial_number || '—'}
                          </span>
                          {station?.comment && (
                            <span className="text-xs text-slate-400 truncate flex-1">{station.comment}</span>
                          )}
                          {/* Checklista-progress */}
                          {yesNoTotal > 0 && (
                            <span className={`text-xs px-2 py-0.5 rounded-full ${
                              checkedCount === yesNoTotal
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : checkedCount > 0
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-700/50 text-slate-400'
                            }`}>
                              {checkedCount}/{yesNoTotal}
                            </span>
                          )}
                          {/* Senaste rondering-status */}
                          {latestLog && (
                            <span className={`text-xs ${STATUS_COLOR[latestLog.status] || 'text-slate-400'}`}>
                              {STATUS_LABEL[latestLog.status] || latestLog.status}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); removeStation(review.station_id) }}
                            className="ml-auto p-1 text-slate-500 hover:text-red-400 transition-colors flex-shrink-0"
                            title="Ta bort från granskning"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Expanderad granskningspanel */}
                        {isExpanded && (
                          <div className="border-t border-slate-700/50 px-3 py-3 space-y-3">

                            {/* Senaste rondering-data (read-only) */}
                            {latestLog && (
                              <div className="p-2.5 bg-slate-700/30 border border-slate-600/50 rounded-lg">
                                <p className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1">
                                  <Eye className="w-3 h-3 text-slate-400" />
                                  Senaste rondering
                                </p>
                                <div className="flex flex-wrap gap-3 text-xs text-slate-400">
                                  <span>
                                    Status: <span className={STATUS_COLOR[latestLog.status] || 'text-white'}>{STATUS_LABEL[latestLog.status] || latestLog.status}</span>
                                  </span>
                                  {latestLog.bait_consumed && (
                                    <span>
                                      Bete: <span className={BAIT_COLOR[latestLog.bait_consumed] || 'text-white'}>{BAIT_LABEL[latestLog.bait_consumed]}</span>
                                    </span>
                                  )}
                                  <span>
                                    {formatDateTime(latestLog.inspected_at)}
                                  </span>
                                  {latestLog.technician_name && (
                                    <span>{latestLog.technician_name}</span>
                                  )}
                                </div>
                                {latestLog.note && (
                                  <p className="text-xs text-slate-300 mt-1 italic">"{latestLog.note}"</p>
                                )}
                              </div>
                            )}

                            {/* Avvikelser från senaste rondering (read-only) */}
                            {stationAnns.length > 0 && (
                              <div className="p-2.5 bg-amber-900/10 border border-amber-500/20 rounded-lg">
                                <p className="text-xs font-semibold text-amber-300 mb-1.5 flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" />
                                  Avvikelser från rondering ({stationAnns.length})
                                </p>
                                {stationAnns.map(ann => (
                                  <p key={ann.id} className="text-xs text-slate-400">
                                    {ann.note || ann.category}
                                  </p>
                                ))}
                              </div>
                            )}

                            {/* Checklista */}
                            <div>
                              <p className="text-xs font-semibold text-white mb-2 flex items-center gap-1">
                                <ClipboardCheck className="w-3 h-3 text-[#20c58f]" />
                                Kontrollpunkter
                              </p>
                              {questions.length === 0 ? (
                                <p className="text-xs text-slate-500">Inga kontrollpunkter konfigurerade.</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {questions.map(q => {
                                    const ans = review.answers[q.id]
                                    if (q.answer_type === 'percent') {
                                      const percentVal = ans?.value_percent ?? null
                                      return (
                                        <div key={q.id} className="p-2 bg-slate-800/40 border border-slate-700/50 rounded-lg space-y-1.5">
                                          <span className="text-xs leading-relaxed text-slate-300 block">{q.question_text}</span>
                                          <div className="flex items-center gap-1.5">
                                            <input
                                              type="number"
                                              inputMode="numeric"
                                              min={0}
                                              max={100}
                                              defaultValue={percentVal ?? ''}
                                              key={`${review.station_id}-${q.id}-${percentVal ?? 'empty'}`}
                                              onBlur={e => setPercentAnswer(review.station_id, q.id, e.target.value, percentVal)}
                                              placeholder="0–100"
                                              className="w-24 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                                            />
                                            <span className="text-sm text-slate-400">%</span>
                                          </div>
                                        </div>
                                      )
                                    }
                                    if (q.answer_type === 'text') {
                                      const textVal = ans?.value_text ?? ''
                                      return (
                                        <div key={q.id} className="p-2 bg-slate-800/40 border border-slate-700/50 rounded-lg space-y-1.5">
                                          <span className="text-xs leading-relaxed text-slate-300 block">{q.question_text}</span>
                                          <input
                                            type="text"
                                            defaultValue={textVal}
                                            key={`${review.station_id}-${q.id}-${textVal}`}
                                            onBlur={e => saveAnswer(review.station_id, q.id, { value_text: e.target.value.trim() || null }, { value_text: ans?.value_text ?? null })}
                                            placeholder="Skriv svar..."
                                            className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                                          />
                                        </div>
                                      )
                                    }
                                    if (q.answer_type === 'number') {
                                      const numVal = ans?.value_number ?? null
                                      return (
                                        <div key={q.id} className="p-2 bg-slate-800/40 border border-slate-700/50 rounded-lg space-y-1.5">
                                          <span className="text-xs leading-relaxed text-slate-300 block">{q.question_text}</span>
                                          <div className="flex items-center gap-1.5">
                                            <input
                                              type="number"
                                              inputMode="decimal"
                                              defaultValue={numVal ?? ''}
                                              key={`${review.station_id}-${q.id}-${numVal ?? 'empty'}`}
                                              onBlur={e => {
                                                const n = e.target.value.trim() === '' ? null : parseFloat(e.target.value)
                                                saveAnswer(review.station_id, q.id, { value_number: (n !== null && !isNaN(n)) ? n : null }, { value_number: numVal })
                                              }}
                                              placeholder="Värde"
                                              className="w-28 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                                            />
                                            {q.unit && <span className="text-sm text-slate-400">{q.unit}</span>}
                                          </div>
                                        </div>
                                      )
                                    }
                                    if (q.answer_type === 'choice') {
                                      const choiceVal = ans?.value_text ?? null
                                      return (
                                        <div key={q.id} className="p-2 bg-slate-800/40 border border-slate-700/50 rounded-lg space-y-1.5">
                                          <span className="text-xs leading-relaxed text-slate-300 block">{q.question_text}</span>
                                          <div className="flex flex-wrap gap-1.5">
                                            {(q.options ?? []).map(opt => (
                                              <button
                                                key={opt}
                                                type="button"
                                                onClick={() => saveAnswer(review.station_id, q.id, { value_text: choiceVal === opt ? null : opt }, { value_text: choiceVal })}
                                                className={`px-3 py-2 text-sm rounded-lg border transition-colors ${
                                                  choiceVal === opt
                                                    ? 'bg-[#20c58f]/20 border-[#20c58f] text-[#20c58f]'
                                                    : 'bg-slate-800 border-slate-600 text-slate-300 hover:border-slate-500'
                                                }`}
                                              >
                                                {opt}
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      )
                                    }
                                    if (q.answer_type === 'rating') {
                                      const ratingVal = ans?.value_number ?? null
                                      const max = q.scale_max ?? 5
                                      return (
                                        <div key={q.id} className="p-2 bg-slate-800/40 border border-slate-700/50 rounded-lg space-y-1.5">
                                          <span className="text-xs leading-relaxed text-slate-300 block">{q.question_text}</span>
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            {Array.from({ length: max }, (_, i) => i + 1).map(n => (
                                              <button
                                                key={n}
                                                type="button"
                                                onClick={() => saveAnswer(review.station_id, q.id, { value_number: ratingVal === n ? null : n }, { value_number: ratingVal })}
                                                className={`w-9 h-9 text-sm rounded-lg border transition-colors ${
                                                  ratingVal !== null && n <= ratingVal
                                                    ? 'bg-[#20c58f]/20 border-[#20c58f] text-[#20c58f]'
                                                    : 'bg-slate-800 border-slate-600 text-slate-400 hover:border-slate-500'
                                                }`}
                                              >
                                                {n}
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      )
                                    }
                                    // yes_no
                                    const checked = ans?.value_bool ?? null
                                    return (
                                      <label
                                        key={q.id}
                                        onClick={() => toggleCheckItem(review.station_id, q.id, checked)}
                                        className="flex items-start gap-2.5 cursor-pointer group px-2 py-2 rounded-lg hover:bg-slate-800/30 transition-colors active:bg-slate-800/50"
                                        title={checked === true ? 'Godkänd — klicka för ej godkänd' : checked === false ? 'Ej godkänd — klicka för att återställa' : 'Ej kontrollerad — klicka för godkänd'}
                                      >
                                        <div className="mt-0.5 flex-shrink-0">
                                          {checked === true  && <CheckSquare className="w-5 h-5 text-[#20c58f]" />}
                                          {checked === false && <XSquare className="w-5 h-5 text-red-400" />}
                                          {checked === null  && <Square className="w-5 h-5 text-slate-500 group-hover:text-slate-300 transition-colors" />}
                                        </div>
                                        <span className={`text-sm leading-relaxed ${checked === true ? 'text-slate-300' : checked === false ? 'text-red-300' : 'text-slate-400'}`}>
                                          {q.question_text}
                                        </span>
                                      </label>
                                    )
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Notering */}
                            <div>
                              <label className="block text-xs font-medium text-slate-400 mb-1">{allowDeviations ? 'Notering / avvikelse' : 'Notering'}</label>
                              <textarea
                                value={review.note || ''}
                                onChange={e => updateNote(review.station_id, e.target.value)}
                                rows={2}
                                placeholder={allowDeviations ? 'Skriv en notering eller beskriv avvikelse...' : 'Skriv en notering...'}
                                className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#20c58f] resize-none"
                              />
                            </div>

                            {/* Bilder */}
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <label className="text-xs font-medium text-slate-400">Bilder</label>
                                <button
                                  type="button"
                                  onClick={() => fileInputRefs.current.get(review.station_id)?.click()}
                                  className="flex items-center gap-1 text-xs text-[#20c58f] hover:text-emerald-300 transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                  Ladda upp
                                </button>
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  className="hidden"
                                  ref={el => {
                                    if (el) fileInputRefs.current.set(review.station_id, el)
                                  }}
                                  onChange={e => e.target.files && handleImageUpload(review.station_id, e.target.files)}
                                />
                              </div>
                              {images.length > 0 ? (
                                <div className="flex gap-2 flex-wrap">
                                  {images.map((img, idx) => (
                                    <button
                                      key={img.id}
                                      type="button"
                                      onClick={() => setLightbox({
                                        images: images.map(i => ({ url: i.url, alt: `Bild ${i.id}` })),
                                        index: idx,
                                      })}
                                      className="w-16 h-16 rounded-lg overflow-hidden border border-slate-600 hover:border-[#20c58f]/50 transition-colors flex-shrink-0"
                                    >
                                      <img src={img.url} alt="" className="w-full h-full object-cover" />
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-slate-500">Inga bilder uppladdade</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
            ))}

            {/* Sammanfattning */}
            {iSteg(['arbete'], reviews.length > 0 && (
              <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                <p className="text-xs text-slate-400">
                  <span className="text-white font-medium">{reviewedCount}</span> av <span className="text-white font-medium">{reviews.length}</span> stationer har minst en bockad checkpunkt
                  {yesNoTotal > 0 && (
                    <>
                      {' · '}
                      <span className="text-white font-medium">{reviews.filter(r => EgenkontrollService.countChecked(r, questions) === yesNoTotal).length}</span> helt godkända
                    </>
                  )}
                </p>
              </div>
            ))}

            {/* Karta med avvikelser. Nya arbetsvyn: kartan monteras första gången den syns */}
            {iSteg(['arbete'], (
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-slate-400" />
                Karta och avvikelser
              </h3>
              {kartaMonterad && caseData && (
                <RonderingMapSection
                  caseId={caseData.id}
                  customerId={caseData.customer_id}
                  stations={allStations}
                  stationLogs={stationLogsForMap}
                  annotations={annotations}
                  onAnnotationAdded={ann => setAnnotations(prev => [...prev, ann])}
                  onAnnotationDeleted={id => setAnnotations(prev => prev.filter(a => a.id !== id))}
                  onStationClick={() => {}}
                  technicianName={formData.primary_technician_name || profile?.full_name || null}
                />
              )}
            </div>
            ))}

            {/* Notering om ärendet */}
            {iSteg(['rapport'], (
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
              <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-1.5">
                <CheckSquare className="w-4 h-4 text-slate-400" />
                Övergripande notering
              </h3>
              <textarea
                value={formData.work_report}
                onChange={e => setFormData(prev => ({ ...prev, work_report: e.target.value }))}
                rows={2}
                placeholder="Sammanfattning av egenkontrollbesöket..."
                className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#20c58f] resize-none"
              />
              {utkast.aterstalltTid && (
                <UtkastNotis
                  tid={utkast.aterstalltTid}
                  onSlang={() => setFormData(prev => ({ ...prev, work_report: utkast.slang() }))}
                />
              )}
            </div>
            ))}

            {/* Specialrapporter (3.56.0) */}
            {iSteg(['rapport'], caseData?.id && (
              <CaseSpecialReportsSection
                caseId={caseData.id}
                caseType="contract"
                caseNumber={formData.case_number}
                osparat={{
                  finns: harOsparat,
                  spara: async () => {
                    // Nya arbetsvyn: modalen står kvar (samma spara, utan att stänga)
                    await (nyArbetsvy ? sparaArende(false) : handleSubmit())
                    return sparatOkRef.current
                  },
                }}
              />
            ))}

            {/* ═══ Nya arbetsvyn: steget Klart ═══ */}
            {nyArbetsvy && caseData?.id && (
              <div className={stegBlock('klart')}>
                <KlartSteg
                  aktiv={stegLage && aktivtSteg === 'klart'}
                  steg={stegLista}
                  kontroll={kontrollAvslut}
                  onGaTillSteg={gaTillHinder}
                  gaTillText={h => (h.id === 'sluttid-fore-start'
                    ? 'Ändra tiden i steget Framme'
                    : !stegLista.some(s => s.id === h.steg) ? 'Visa i Alla uppgifter' : undefined)}
                  onStangHelaArendet={stangHelaArendet}
                  onBaraBesoket={() => setShowActionDialog(true)}
                  onSparaUtanAttStanga={sparaUtanAttStanga}
                  harOsparat={harOsparat}
                  status={formData.status}
                  arAvslutat={egenkontrollAvslutad}
                  avslutsdatum={caseData?.completed_date ?? null}
                  vadHander={vadHanderVidStang}
                  vadHanderBesok={vadHanderVidBesok}
                  helaArendetText="Egenkontrollen avslutas och får avslutsdatum. Den ingår i kundens avtal och faktureras inte."
                  onHinderChange={setHinderSteg}
                />
              </div>
            )}

          </div>
        </div>

        {/* Återbesök: MÅSTE renderas INUTI Modal (portal med max z-index), annars
            hamnar rutan bakom egenkontrollen. Samma props som EditContractCaseModal. */}
        {showActionDialog && caseData?.id && (
          <RevisitContractModal
            caseData={{
              ...caseData,
              ...(efterAterbesok ?? {}),
              id: caseData.id,
              case_number: formData.case_number,
              title: formData.title || caseData.title || 'Egenkontroll',
              description: formData.description,
              status: formData.status,
              contact_person: formData.contact_person,
              contact_phone: formData.contact_phone,
              contact_email: formData.contact_email,
              scheduled_start: formData.scheduled_start,
              scheduled_end: formData.scheduled_end,
              work_report: formData.work_report || null,
              primary_technician_id: formData.primary_technician_id || null,
              primary_technician_name: formData.primary_technician_name || null,
              secondary_technician_id: formData.secondary_technician_id || null,
              secondary_technician_name: formData.secondary_technician_name || null,
              customer_id: caseData.customer_id ?? null,
            }}
            onSuccess={(updatedCase) => {
              setEfterAterbesok(updatedCase)
              // Formuläret följer det nya besöket, annars skriver Spara tillbaka
              // den gamla tiden, statusen och den redan arkiverade noteringen
              // (bara de fält som återbesöket skrev, övriga osparade ändringar står kvar)
              const uppdaterat = {
                scheduled_start: fromDatabaseDate(updatedCase.scheduled_start as string | null) ?? formData.scheduled_start,
                scheduled_end: fromDatabaseDate(updatedCase.scheduled_end as string | null) ?? formData.scheduled_end,
                status: updatedCase.status || formData.status,
                work_report: updatedCase.work_report ?? '',
              }
              setFormData(prev => ({ ...prev, ...uppdaterat }))
              markeraSparat(uppdaterat)
              utkast.sparat(uppdaterat.work_report)
              sparadStatusRef.current = uppdaterat.status
              setShowActionDialog(false)
              meddelaSparat()
            }}
            onClose={() => setShowActionDialog(false)}
          />
        )}
      </Modal>

      {/* Nya arbetsvyn: Ärendets verktyg */}
      {nyArbetsvy && (
        <ArendeVerktygArk
          oppen={visaVerktyg}
          onStang={() => setVisaVerktyg(false)}
          underrubrik={[formData.case_number, customerData?.company_name].filter(Boolean).join(', ')}
          grupper={verktygGrupper}
        />
      )}

      {/* Avvikelse-lightbox */}
      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          isOpen={true}
          onClose={() => setLightbox(null)}
        />
      )}

      <StangOsparatFraga
        isOpen={visaStangFraga}
        onAvbryt={() => setVisaStangFraga(false)}
        onStang={() => { utkast.slang(); setVisaStangFraga(false); handleClose() }}
        onSpara={async () => {
          const ok = await sparaUtanAttStanga()
          if (ok) { setVisaStangFraga(false); handleClose() }
          return ok
        }}
      />

      {/* Radera */}
      {showDeleteDialog && (
        <DeleteCaseConfirmDialog
          isOpen={showDeleteDialog}
          onClose={() => setShowDeleteDialog(false)}
          caseId={caseData?.id || ''}
          caseType="contract"
          caseTitle={formData.case_number || caseData?.title || 'Egenkontroll'}
          onDeleted={() => {
            setShowDeleteDialog(false)
            onSuccess?.()
            onClose()
          }}
        />
      )}

      {/* Kommunikationspanel */}
      <CommunicationSlidePanel
        isOpen={showCommunicationPanel}
        onClose={() => setShowCommunicationPanel(false)}
        caseId={caseData?.id}
        caseType={'contract' as CaseType}
        caseNumber={formData.case_number}
      />

      {/* Besökshistorik */}
      {showVisitHistoryPanel && caseData?.id && (
        <VisitHistoryPanel
          caseId={caseData.id}
          caseTitle={formData.case_number || caseData?.title || 'Egenkontroll'}
          onClose={() => setShowVisitHistoryPanel(false)}
        />
      )}
    </>
  )
}
