// src/components/coordinator/EditContractCaseModal.tsx
// Enhanced modal för avtalsärenden med offert, rapport och tidloggning

import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { formatAddress } from '../../utils/addressFormatter'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import {
  X, User, Phone, Mail, MapPin, Calendar, AlertCircle, Save, Check,
  Clock, FileText, Users, Star, Play, Pause, RotateCcw,
  FileSignature, ChevronDown, Download, Send, ChevronRight, Receipt, Lightbulb,
  Building, Building2, Image as ImageIcon, Trash2, Plus, AlertTriangle, MessageSquare,
  Copy, History, Wrench, Wallet, ClipboardCheck, CheckCircle2,
  ClipboardList, Shield, Eye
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
import ServiceArticleSelector from '../shared/ServiceArticleSelector'
import type { Service } from '../../types/services'
import TechnicianDropdown from '../admin/TechnicianDropdown'
import WorkReportDropdown from '../shared/WorkReportDropdown'
import RoomNumberFields from '../shared/RoomNumberFields'
import { useModernWorkReportGeneration } from '../../hooks/useModernWorkReportGeneration'
import { toLocalISOStringWithOffset, fromDatabaseDate } from '../../utils/dateHelpers'
import CaseImageGallery, { CaseImageGalleryRef } from '../shared/CaseImageGallery'
import CasePreparationsSection from '../shared/CasePreparationsSection'
import CaseServiceSelector from '../shared/CaseServiceSelector'
import CustomerAcknowledgmentIndicator from '../shared/CustomerAcknowledgmentIndicator'
import Input from '../ui/Input'
import CaseModalSection from '../shared/CaseModalSection'
import InspectionReportSection from '../shared/InspectionReportSection'
import CaseSpecialReportsSection from '../shared/specialReports/CaseSpecialReportsSection'
import { useOsparatArende } from '../shared/specialReports/specialReportUtils'
import CaseStatusStepper from '../shared/CaseStatusStepper'

// Fakturering - ad-hoc billing för avtalskunder vid ärendeavslut
import { CaseBillingService } from '../../services/caseBillingService'
import { mapBillingItemsToPrefillServices, mapBillingItemsToSelectedArticles } from '../../utils/billingPrefill'
import { ContractBillingService } from '../../services/contractBillingService'
import { AddonAutoDecisionService } from '../../services/addonAutoDecisionService'

// Radering av ärenden
import DeleteCaseConfirmDialog from '../shared/DeleteCaseConfirmDialog'

// Duplicera-ärende-dialog
import DuplicateCaseDialog from '../shared/DuplicateCaseDialog'

// Kommunikation - endast för intern användning (ALDRIG för kundvyer)
import CommunicationSlidePanel from '../communication/CommunicationSlidePanel'
import { CaseType } from '../../types/communication'

// Återbesök-modal
import RevisitContractModal from './RevisitContractModal'

// Besökshistorik-panel
import VisitHistoryPanel from './VisitHistoryPanel'

// Provision
import CommissionSection from '../shared/CommissionSection'
import { VisitService, type Visit } from '../../services/visitService'
import { ProvisionService } from '../../services/provisionService'
import type { TechnicianShare } from '../../types/provision'
import type { CaseBillingSummary, CaseBillingItemWithRelations } from '../../types/caseBilling'
import { selectInvoiceableCaseRows, sumInvoiceableRows } from '../../shared/caseInvoiceRows'

// Nya arbetsvyn (bara tekniker med profiles.ny_arbetsvy i teknikervyn): stegflödet.
// Allt nedan används bara när useNyArbetsvy().aktiv är true.
import { lazy, Suspense, type ReactNode } from 'react'
import { useNyArbetsvy } from '../../hooks/useNyArbetsvy'
import { useProvisionsgrans, underProvisionsgrans } from '../technician/ny/steg/provisionsgrans'
import { StegRad, StegKnappar } from '../technician/ny/steg/StegFlode'
import { ArendeVerktygArk, type ArendeVerktygGrupp } from '../technician/ny/steg/ArendeVerktygArk'
import { KlartSteg } from '../technician/ny/steg/KlartSteg'
import { franArbetsrapport, useMinEpost } from '../technician/ny/rapporter/rapportHandlingar'
import { useSkickaTillKund } from '../shared/rapportMottagare/useSkickaTillKund'
import { useKontrollRapport } from '../technician/ny/rapporter/useKontrollRapport'
import { useStegForArende, stegTypForAvtalsarende, grannSteg, arAvtalsbesok, formateraKr, type StegId } from '../technician/ny/steg/stegKonfig'
import { HjalpText } from '../technician/ny/hjalp/HjalpText'
import { kontrolleraAvslut, kontrolleraPreparat, kraverRapport, RAPPORT_SAKNAS_FEL, statusAvslutSparr, type AvslutsHinder } from '../../services/arendeAvslutService'
import { scopeFromCase, type AvetableringScope } from '../technician/ny/utrustning/avetableringScope'
import { isDecommission } from '../../shared/avetablering'
const StationInspectionPanel = lazy(() => import('../technician/inspection/StationInspectionPanel'))
const AvetableringPanel = lazy(() => import('../technician/ny/utrustning/AvetableringPanel'))

// Registrera svensk lokalisering för DatePicker
registerLocale('sv', sv)

interface EditContractCaseModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  caseData: any
  isCustomerView?: boolean
  openCommunicationOnLoad?: boolean // Öppna kommunikationspanelen direkt vid öppning
  /** Anropas efter Radera så att listan/schemat kan ta bort ärendet direkt (annars onSuccess) */
  onDeleted?: (caseId: string) => void
}

import { CaseNumberService } from '../../services/caseNumberService'
import { warnIfPaymentBlocked } from '../../utils/paymentBlockWarning'
import { useRapportUtkast } from '../../hooks/useRapportUtkast'
import { UtkastNotis, StangOsparatFraga } from '../shared/RapportUtkast'
import { SmsUtskickVal, skickaArendeSms, tidenArAndrad, type SmsVal } from '../shared/SmsUtskickVal'

/** Fält som användaren redigerar och som räknas som osparade ändringar (3.56.0) */
const OSPARAT_FALT = [
  'title', 'description', 'status', 'contact_person', 'contact_phone', 'contact_email',
  'alternative_contact_person', 'alternative_contact_phone', 'alternative_contact_email',
  'address', 'pest_type', 'other_pest_type', 'service_id', 'scheduled_start', 'scheduled_end',
  'primary_technician_id', 'secondary_technician_id', 'tertiary_technician_id',
  'work_report', 'recommendations', 'materials_used', 'material_cost', 'price',
  'pest_level', 'problem_rating', 'work_order_number', 'work_object', 'room_number', 'invoice_marking',
] as const

export default function EditContractCaseModal({
  isOpen,
  onClose,
  onSuccess,
  caseData,
  isCustomerView = false,
  openCommunicationOnLoad = false,
  onDeleted
}: EditContractCaseModalProps) {
  const navigate = useNavigate()
  const { profile, activeView } = useAuth()
  const [loading, setLoading] = useState(false)
  const [showSaveSuccess, setShowSaveSuccess] = useState(false)
  const [localCaseData, setLocalCaseData] = useState<any>(caseData)
  const [customerData, setCustomerData] = useState<any>(null)
  const [formData, setFormData] = useState({
    // Grundläggande information
    case_number: '',
    title: '',
    description: '',
    status: 'Öppen',
    customer_id: null as string | null,  // Koppling till avtalskund
    
    // Kontaktperson
    contact_person: '',
    contact_phone: '',
    contact_email: '',
    alternative_contact_person: '',
    alternative_contact_phone: '',
    alternative_contact_email: '',
    
    // Adress och tjänst
    address: '',
    pest_type: '',
    other_pest_type: '',
    service_id: null as string | null,
    service_group_id: null as string | null, // transient
    
    // Schemaläggning
    scheduled_start: null as Date | null,
    scheduled_end: null as Date | null,
    
    // Tekniker (upp till 3)
    primary_technician_id: '',
    primary_technician_name: '',
    secondary_technician_id: '',
    secondary_technician_name: '',
    tertiary_technician_id: '',
    tertiary_technician_name: '',
    
    // Arbetsrapport och rekommendationer
    work_report: '',
    recommendations: '',
    
    // Tid, material och pris
    time_spent_minutes: 0,
    materials_used: '',
    material_cost: 0,
    price: 0,
    
    // Nya fält för tidloggning
    work_started_at: null as string | null,
    
    // Rapporter och offerter
    quote_generated_at: null as string | null,
    report_generated_at: null as string | null,
    reports: [] as any[],
    
    // 🚦 Traffic Light System
    pest_level: undefined as number | undefined,  // 0-3
    problem_rating: undefined as number | undefined,  // 1-5
    
    // Completion tracking
    completed_date: null as string | null,

    // 🏷️ Ärendemärkning (kunder med aktiverad ärendemärkning)
    work_order_number: '',
    work_object: '',
    room_number: '',

    // 🧾 Märkning faktura — blir "Er referens" på merförsäljningsfakturan
    invoice_marking: '',
  })

  const [technicians, setTechnicians] = useState<any[]>([])
  const [isTimerRunning, setIsTimerRunning] = useState(false)
  const [sessionMinutes, setSessionMinutes] = useState(0)
  const [timerInterval, setTimerInterval] = useState<NodeJS.Timeout | null>(null)
  const [showQuoteDropdown, setShowQuoteDropdown] = useState(false)
  const [showReportDropdown, setShowReportDropdown] = useState(false)
  const [selectedRecipient, setSelectedRecipient] = useState<{
    role: 'platsansvarig' | 'regionchef' | 'verksamhetschef'
    userId?: string
    label: string
    sites?: string[]
    contactPerson?: string
    contactEmail?: string
    contactPhone?: string
  } | null>(null)
  const [organizationSites, setOrganizationSites] = useState<any[]>([])
  const [regionchefSiteIds, setRegionchefSiteIds] = useState<string[]>([])
  const [regionchefContactInfo, setRegionchefContactInfo] = useState<{contactPerson?: string, contactEmail?: string, contactPhone?: string} | null>(null)
  const [verksamhetschefContactInfo, setVerksamhetschefContactInfo] = useState<{contactPerson?: string, contactEmail?: string, contactPhone?: string} | null>(null)
  const [loadingRecipients, setLoadingRecipients] = useState(false)
  const [imageRefreshTrigger, setImageRefreshTrigger] = useState(0)
  const [hasPendingImageChanges, setHasPendingImageChanges] = useState(false)
  // 3.56.0: osparade ändringar innan en specialrapport öppnas (fälten användaren redigerar)
  const { markeraSparat, harOsparat } = useOsparatArende(formData, OSPARAT_FALT)
  const sparatOkRef = useRef(false)
  // 3.153.0: arbetsrapporten sparas som lokalt utkast medan den skrivs,
  // och stängning med osparade ändringar frågar först
  const utkast = useRapportUtkast(caseData?.id, isOpen && !isCustomerView, formData.work_report)
  const [visaStangFraga, setVisaStangFraga] = useState(false)
  const imageGalleryRef = useRef<CaseImageGalleryRef>(null)

  // Radering state
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)

  // Artikelgrupp-ID för filtrering av interna kostnader
  const [articleGroupId, setArticleGroupId] = useState<string | null>(null)

  // Härled service_group_id + artikelgrupp-ID från vald tjänst (utan att
  // rensa service_id). Triggas på formData i stället för caseData: init-
  // effekten nollställer service_group_id varje gång caseData får ny
  // referens, och då måste gruppen härledas om även när service_id-värdet
  // är oförändrat - annars ser tjänstevalet tomt ut fast tjänsten är sparad.
  useEffect(() => {
    const sid = formData.service_id
    if (!sid) { setArticleGroupId(null); return }
    if (formData.service_group_id) return
    ;(async () => {
      const { data: svc } = await supabase.from('services').select('group_id').eq('id', sid).single()
      if (!svc?.group_id) { setArticleGroupId(null); return }
      setFormData(prev => ({ ...prev, service_group_id: svc.group_id }))
      const { data: sg } = await supabase.from('service_groups').select('name').eq('id', svc.group_id).single()
      if (!sg?.name) { setArticleGroupId(null); return }
      const { data: ag } = await supabase.from('article_groups').select('id').eq('name', sg.name).maybeSingle()
      setArticleGroupId(ag?.id ?? null)
    })()
  }, [formData.service_id, formData.service_group_id])

  // Provision state
  const [commissionEligible, setCommissionEligible] = useState(false)
  const [billingSummary, setBillingSummary] = useState<CaseBillingSummary | null>(null)
  // Det som faktureras utöver avtalet när ärendet stängs: samma urval som
  // createAdHocItemsFromCase (tjänsterader med belopp som inte täcks av avtalet).
  // Används bara av texterna i nya arbetsvyn.
  const [utoverAvtaletKr, setUtoverAvtaletKr] = useState(0)
  const handleBillingSummaryChange = useCallback((items: CaseBillingItemWithRelations[], summary: CaseBillingSummary) => {
    setBillingSummary(summary)
    setUtoverAvtaletKr(sumInvoiceableRows(selectInvoiceableCaseRows(items || [], 'contract_adhoc')))
  }, [])
  const [commissionShares, setCommissionShares] = useState<TechnicianShare[]>([])
  const [commissionDeductions, setCommissionDeductions] = useState(0)
  const [commissionNotes, setCommissionNotes] = useState('')
  const [existingCommissionPosts, setExistingCommissionPosts] = useState(0)
  const [commissionPostsLocked, setCommissionPostsLocked] = useState(false)

  // Auto-sätt avdrag från underleverantörsartiklar
  useEffect(() => {
    if (billingSummary && existingCommissionPosts === 0) {
      setCommissionDeductions(billingSummary.subcontractor_total)
    }
  }, [billingSummary?.subcontractor_total, existingCommissionPosts])

  // Vald tjänsteartikel. Styrde tidigare om CasePreparationsSection doldes för
  // Inspektion; sedan preparatkravet (2026-12-14) visas sektionen för alla tjänster
  const [, setServiceArticle] = useState<Service | null>(null)

  // Följeärende-states (follow-up cases)
  const [showFollowUpDialog, setShowFollowUpDialog] = useState(false)
  const [followUpPestType, setFollowUpPestType] = useState('')
  const [followUpLoading, setFollowUpLoading] = useState(false)

  // Besöksräknare
  const [visitNumber, setVisitNumber] = useState(1)
  useEffect(() => {
    if (!caseData?.id) return
    ;(async () => {
      const { count } = await supabase
        .from('case_updates_log')
        .select('*', { count: 'exact', head: true })
        .eq('case_id', caseData.id)
        .eq('update_type', 'revisit_scheduled')
      setVisitNumber((count ?? 0) + 1)
    })()
  }, [caseData?.id])

  // Återbesök-states
  const [showActionDialog, setShowActionDialog] = useState(false)
  const [showRevisitModal, setShowRevisitModal] = useState(false)
  const [showDuplicateDialog, setShowDuplicateDialog] = useState(false)

  // Kommunikations-panel state - ENDAST för intern användning (ALDRIG för kundvyer)
  const [showCommunicationPanel, setShowCommunicationPanel] = useState(false)

  // Besökshistorik-panel state
  const [showVisitHistoryPanel, setShowVisitHistoryPanel] = useState(false)

  // Nollställ alla overlay/dialog-states när modalen stängs. Modalen förblir
  // monterad i föräldern (styrs via isOpen-prop) så kvarglömda flaggor skulle
  // annars auto-öppna overlays när nästa ärende öppnas.
  useEffect(() => {
    if (!isOpen) {
      setShowActionDialog(false)
      setShowRevisitModal(false)
      setShowDuplicateDialog(false)
      setShowFollowUpDialog(false)
      setShowDeleteDialog(false)
      setShowCommunicationPanel(false)
      setShowVisitHistoryPanel(false)
      setShowQuoteDropdown(false)
      setShowReportDropdown(false)
    }
  }, [isOpen])

  // Fliknavigering — ren UI-state. Alla flikpaneler förblir monterade vid
  // flikbyte (göms med display:none) så att timer, pågående uppladdningar
  // och barnkomponenternas state bevaras.
  const [activeTab, setActiveTab] = useState<'arende' | 'utforande' | 'ekonomi'>('arende')

  // Default-flik: tekniker som öppnar ett bokat/pågående ärende hamnar direkt på Utförande
  useEffect(() => {
    if (!isOpen) return
    const s = (caseData?.status || '').toLowerCase()
    const technicianWorking = activeView === 'technician' &&
      (s === 'bokad' || s.includes('pågående') || s.startsWith('återbesök'))
    setActiveTab(technicianWorking ? 'utforande' : 'arende')
  }, [isOpen, caseData?.id, activeView])

  // Etableringsärende (service_type='establishment') — visas i denna modal men med lime-badge och låst billing
  const isEstablishment = caseData?.service_type === 'establishment'

  // Inspektion stationer (service_type='inspection') — schemagenererad stationskontroll,
  // visas i denna modal med cyan-badge och "Gå till inspektion"-knapp i footern
  const isInspection = caseData?.service_type === 'inspection'

  // Avetablering (service_type='decommission'): skapas bara vid uppsägning.
  // Sista kontrollen med åtgång, sedan upphämtning. Omfattningen
  // (cases.decommission_scope) läses här eftersom alla vyer inte hämtar fältet.
  const isDecommissionCase = isDecommission(caseData?.service_type)
  const [avetableringScope, setAvetableringScope] = useState<AvetableringScope | null>(null)
  const [visaAvetablering, setVisaAvetablering] = useState(false)
  const [avetableringNyckel, setAvetableringNyckel] = useState(0)
  // Upphämtning i kontrollarket: avetableringslistan läser om (utan att kontrollen monteras om)
  const [avetableringListaNyckel, setAvetableringListaNyckel] = useState(0)
  useEffect(() => {
    setVisaAvetablering(false)
    if (!isOpen || !isDecommissionCase || !caseData?.id) {
      setAvetableringScope(null)
      return
    }
    let avbruten = false
    supabase
      .from('cases')
      .select('decommission_scope')
      .eq('id', caseData.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!avbruten) setAvetableringScope(scopeFromCase((data as { decommission_scope?: unknown } | null)?.decommission_scope))
      })
    return () => { avbruten = true }
  }, [isOpen, isDecommissionCase, caseData?.id])

  // Multisite recipient logic
  const isMultisiteCustomer = customerData?.is_multisite === true
  
  const getRecipientOptions = useCallback(() => {
    if (!isMultisiteCustomer || !customerData || !organizationSites.length) return []
    
    const options = []
    
    // Current site (platschef) - find by customer_id matching current case
    const currentSite = organizationSites.find(site => site.id === customerData.id)
    if (currentSite) {
      const siteName = currentSite.site_name || currentSite.company_name
      options.push({
        role: 'platsansvarig' as const,
        label: `Platschef för ${siteName}`,
        sites: [siteName],
        // For platschef, use the current case contact info (no special recipient)
        contactPerson: formData.contact_person || customerData.contact_person,
        contactEmail: formData.contact_email || customerData.contact_email,
        contactPhone: formData.contact_phone || customerData.contact_phone
      })
    }
    
    // Regional managers (regionchef) - use multisite_user_roles site_ids
    console.log('getRecipientOptions - regionchefSiteIds:', regionchefSiteIds)
    console.log('getRecipientOptions - organizationSites:', organizationSites)
    console.log('getRecipientOptions - regionchefContactInfo:', regionchefContactInfo)
    
    if (regionchefSiteIds.length > 0 && regionchefContactInfo) {
      const regionSites = organizationSites.filter(site => 
        regionchefSiteIds.includes(site.id)
      )
      
      console.log('getRecipientOptions - regionSites filtered:', regionSites)
      
      if (regionSites.length > 0) {
        const siteNames = regionSites.map(site => site.site_name || site.company_name).join(', ')
        const truncatedNames = siteNames.length > 50 
          ? `${regionSites.length} enheter i regionen` 
          : siteNames
          
        const contactName = regionchefContactInfo.contactPerson ? ` (${regionchefContactInfo.contactPerson})` : ''
        
        options.push({
          role: 'regionchef' as const,
          label: `Regionchef för ${truncatedNames}${contactName}`,
          sites: regionSites.map(site => site.site_name || site.company_name),
          contactPerson: regionchefContactInfo.contactPerson,
          contactEmail: regionchefContactInfo.contactEmail,
          contactPhone: regionchefContactInfo.contactPhone
        })
        console.log('getRecipientOptions - Added regionchef option:', options[options.length - 1])
      } else {
        console.log('getRecipientOptions - No regionSites found after filtering')
      }
    } else {
      console.log('getRecipientOptions - No regionchefSiteIds available or contact info missing')
    }
    
    // Business manager (verksamhetschef) - all sites in organization
    if (organizationSites.length > 0) {
      const contactName = verksamhetschefContactInfo?.contactPerson ? ` (${verksamhetschefContactInfo.contactPerson})` : ''
      
      options.push({
        role: 'verksamhetschef' as const,
        label: `Verksamhetschef${contactName}`,
        sites: organizationSites.map(site => site.site_name || site.company_name),
        contactPerson: verksamhetschefContactInfo?.contactPerson,
        contactEmail: verksamhetschefContactInfo?.contactEmail,
        contactPhone: verksamhetschefContactInfo?.contactPhone
      })
    }
    
    return options
  }, [isMultisiteCustomer, customerData, organizationSites, regionchefSiteIds, regionchefContactInfo, verksamhetschefContactInfo, formData])

  // Hook för rapport-generering
  const reportData = {
    ...caseData,
    case_type: 'contract' as const,
    rapport: formData.work_report,
    kontaktperson: formData.contact_person,
    telefon_kontaktperson: formData.contact_phone,
    e_post_kontaktperson: formData.contact_email,
    skadedjur: formData.pest_type,
    service_id: formData.service_id,
    adress: formData.address,
    case_price: formData.price,
    primary_assignee_name: formData.primary_technician_name,
    scheduled_start: formData.scheduled_start ? formData.scheduled_start.toISOString() : null,
    pest_level: formData.pest_level,
    problem_rating: formData.problem_rating,
    recommendations: formData.recommendations,
  }
  
  const arbetsrapport = useModernWorkReportGeneration(reportData)
  const {
    downloadReport,
    sendToTechnician,
    isGenerating,
    canGenerateReport,
    hasTechnicianEmail,
    hasContactEmail,
    totalReports,
    hasRecentReport,
    currentReport,
    getTimeSinceReport
  } = arbetsrapport

  useEffect(() => {
    if (caseData && isOpen) {
      const init = {
        case_number: caseData.case_number || '',
        title: caseData.title || '',
        description: caseData.description || '',
        status: caseData.status || 'Öppen',
        customer_id: caseData.customer_id || null,  // Inkludera customer_id
        contact_person: caseData.contact_person || caseData.kontaktperson || '',
        contact_phone: caseData.contact_phone || caseData.telefon_kontaktperson || '',
        contact_email: caseData.contact_email || caseData.email || '',
        alternative_contact_person: caseData.alternative_contact_person || '',
        alternative_contact_phone: caseData.alternative_contact_phone || '',
        alternative_contact_email: caseData.alternative_contact_email || '',
        address: formatAddress(caseData.address || caseData.adress),
        pest_type: caseData.pest_type || caseData.skadedjur || '',
        other_pest_type: caseData.other_pest_type || caseData.annat_skadedjur || '',
        service_id: caseData.service_id || null,
        service_group_id: null,
        scheduled_start: fromDatabaseDate(caseData.scheduled_start),
        scheduled_end: fromDatabaseDate(caseData.scheduled_end),
        primary_technician_id: caseData.primary_technician_id || '',
        primary_technician_name: caseData.primary_technician_name || '',
        secondary_technician_id: caseData.secondary_technician_id || '',
        secondary_technician_name: caseData.secondary_technician_name || '',
        tertiary_technician_id: caseData.tertiary_technician_id || '',
        tertiary_technician_name: caseData.tertiary_technician_name || '',
        work_report: caseData.work_report || caseData.rapport || '',
        recommendations: caseData.recommendations || '',
        time_spent_minutes: caseData.time_spent_minutes || 0,
        materials_used: caseData.materials_used || '',
        material_cost: caseData.material_cost || 0,
        price: caseData.price || 0,
        work_started_at: caseData.work_started_at || null,
        quote_generated_at: caseData.quote_generated_at || null,
        report_generated_at: caseData.report_generated_at || null,
        reports: caseData.reports || [],
        // 🚦 Traffic Light System
        pest_level: caseData.pest_level !== null ? caseData.pest_level : undefined,
        problem_rating: caseData.problem_rating !== null ? caseData.problem_rating : undefined,
        // Completion tracking
        completed_date: caseData.completed_date || null,
        // 🏷️ Ärendemärkning
        work_order_number: caseData.work_order_number || '',
        work_object: caseData.work_object || '',
        room_number: caseData.room_number || '',
        // 🧾 Märkning faktura
        invoice_marking: caseData.invoice_marking || '',
      }
      // Osparat utkast av rapporten läggs tillbaka, men räknas inte som sparat
      setFormData({ ...init, work_report: utkast.franDatabasen(init.work_report) })
      markeraSparat(init)

      // Check if timer was running
      if (caseData.work_started_at) {
        setIsTimerRunning(true)
        const startTime = new Date(caseData.work_started_at).getTime()
        const now = Date.now()
        const elapsed = Math.floor((now - startTime) / 60000)
        setSessionMinutes(elapsed)
      }
      // Initiera provision-state
      setCommissionEligible(caseData.is_commission_eligible || false)
      setCommissionShares([])
      setCommissionDeductions(0)
      setCommissionNotes('')
      ProvisionService.getPostsByCase(caseData.id)
        .then(posts => {
          setExistingCommissionPosts(posts.length)
          setCommissionPostsLocked(posts.some(p => p.status !== 'pending_invoice'))
        })
        .catch(() => {
          setExistingCommissionPosts(0)
          setCommissionPostsLocked(false)
        })
    }
  }, [caseData, isOpen])

  useEffect(() => {
    fetchTechnicians()

    // Generate BE number if not present
    if (isOpen && caseData && !caseData.case_number) {
      CaseNumberService.generateCaseNumber().then(number => {
        setFormData(prev => ({ ...prev, case_number: number }))
      })
    }
    
    // Fetch customer data if customer_id exists
    if (isOpen && caseData?.customer_id) {
      fetchCustomerData(caseData.customer_id)
      // Also fetch organization sites for multisite recipient selection
      fetchOrganizationSites(caseData.customer_id)
    }
  }, [isOpen, caseData])

  // Öppna kommunikationspanelen automatiskt om openCommunicationOnLoad är true
  // VIKTIGT: Endast för interna användare - ALDRIG för kundvyer
  useEffect(() => {
    if (isOpen && openCommunicationOnLoad && caseData && !isCustomerView) {
      setShowCommunicationPanel(true)
    }
  }, [isOpen, openCommunicationOnLoad, caseData, isCustomerView])

  useEffect(() => {
    // Timer logic
    if (isTimerRunning && formData.work_started_at) {
      const interval = setInterval(() => {
        const startTime = new Date(formData.work_started_at!).getTime()
        const now = Date.now()
        const elapsed = Math.floor((now - startTime) / 60000)
        setSessionMinutes(elapsed)
      }, 1000)
      
      setTimerInterval(interval)
      
      return () => {
        if (interval) clearInterval(interval)
      }
    } else if (timerInterval) {
      clearInterval(timerInterval)
      setTimerInterval(null)
    }
  }, [isTimerRunning, formData.work_started_at])

  // Synkronisera localCaseData med inkommande caseData prop när modal öppnas
  useEffect(() => {
    if (caseData && isOpen) {
      setLocalCaseData(caseData)
    }
  }, [caseData, isOpen])

  // Hämta alltid färsk data från DB när modalen öppnas. Prop:en kan vara
  // stale (t.ex. schemats listor efter drag & drop) - utan detta skriver
  // Spara tillbaka gamla schematider och ärendet "hoppar tillbaka".
  useEffect(() => {
    if (isOpen && caseData?.id) {
      refreshCaseData(caseData.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, caseData?.id])

  // Funktion för att hämta uppdaterad data från databasen
  const refreshCaseData = async (caseId?: string): Promise<any | null> => {
    const id = caseId ?? localCaseData?.id
    if (!id) return null

    try {
      const { data, error } = await supabase
        .from('cases')
        .select('*')
        .eq('id', id)
        .single()

      if (error) throw error

      if (data) {
        setLocalCaseData(data)
        const utkastText = utkast.franDatabasen(data.work_report)
        setFormData(prev => {
          const next = {
          ...prev,
          case_number: data.case_number || prev.case_number,
          title: data.title || prev.title,
          description: data.description ?? prev.description,
          status: data.status || prev.status,
          contact_person: data.contact_person ?? prev.contact_person,
          contact_phone: data.contact_phone ?? prev.contact_phone,
          contact_email: data.contact_email ?? prev.contact_email,
          // data.address kan vara ett JSON-objekt ({formatted_address}) — rendera aldrig rått
          address: data.address != null ? formatAddress(data.address) : prev.address,
          pest_type: data.pest_type ?? prev.pest_type,
          scheduled_start: data.scheduled_start ? new Date(data.scheduled_start) : prev.scheduled_start,
          scheduled_end: data.scheduled_end ? new Date(data.scheduled_end) : prev.scheduled_end,
          primary_technician_name: data.primary_technician_name ?? prev.primary_technician_name,
          work_report: data.work_report ?? prev.work_report,
          recommendations: data.recommendations ?? prev.recommendations,
          time_spent_minutes: data.time_spent_minutes ?? prev.time_spent_minutes,
          materials_used: data.materials_used ?? prev.materials_used,
          material_cost: data.material_cost ?? prev.material_cost,
          price: data.price ?? prev.price,
          pest_level: data.pest_level !== null ? data.pest_level : prev.pest_level,
          problem_rating: data.problem_rating !== null ? data.problem_rating : prev.problem_rating,
          invoice_marking: data.invoice_marking ?? prev.invoice_marking,
          work_order_number: data.work_order_number ?? prev.work_order_number,
          work_object: data.work_object ?? prev.work_object,
          room_number: data.room_number ?? prev.room_number,
          }
          // Det hämtade är det som ligger sparat
          markeraSparat(next)
          // Ett osparat utkast av rapporten (även text som skrivs just nu) skrivs inte över
          return data.work_report == null && utkastText === '' ? next : { ...next, work_report: utkastText }
        })
        return data
      }
    } catch (error) {
      console.error('Error refreshing case data:', error)
    }
    return null
  }

  const fetchTechnicians = async () => {
    try {
      const { data, error } = await supabase
        .from('technicians')
        .select('id, name, email')
        .eq('is_active', true)
        .order('name')

      if (error) throw error
      setTechnicians(data || [])
    } catch (error) {
      console.error('Error fetching technicians:', error)
    }
  }
  
  const fetchCustomerData = async (customerId: string) => {
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        .eq('id', customerId)
        .single()
      
      if (error) throw error
      
      // Multisite-enheter ärver org.nr, AM och ärendemärknings-flaggan från huvudkunden
      let finalCustomerData = data
      if (data && data.is_multisite && data.parent_customer_id) {
        const { data: parentData, error: parentError } = await supabase
          .from('customers')
          .select('organization_number, company_name, assigned_account_manager, work_order_number_enabled, work_object_enabled, room_number_enabled')
          .eq('id', data.parent_customer_id)
          .single()

        if (!parentError && parentData) {
          finalCustomerData = {
            ...data,
            organization_number: data.organization_number || parentData.organization_number,
            assigned_account_manager: data.assigned_account_manager || parentData.assigned_account_manager,
            work_order_number_enabled: data.work_order_number_enabled || parentData.work_order_number_enabled || false,
            work_object_enabled: data.work_object_enabled || parentData.work_object_enabled || false,
            room_number_enabled: data.room_number_enabled || parentData.room_number_enabled || false,
            parent_organization_number: parentData.organization_number,
            parent_company_name: parentData.company_name
          }
        }
      }
      
      setCustomerData(finalCustomerData)
      
      // Update form with customer data if needed
      if (finalCustomerData) {
        setFormData(prev => ({
          ...prev,
          contact_person: prev.contact_person || finalCustomerData.contact_person || '',
          contact_email: prev.contact_email || finalCustomerData.contact_email || '',
          contact_phone: prev.contact_phone || finalCustomerData.contact_phone || '',
          address: prev.address || formatAddress(finalCustomerData.contact_address)
        }))
      }
    } catch (error) {
      console.error('Error fetching customer:', error)
    }
  }

  const fetchOrganizationSites = async (customerId: string) => {
    try {
      setLoadingRecipients(true)
      
      // First get the customer to find organization_id
      const { data: customer, error: customerError } = await supabase
        .from('customers')
        .select('organization_id, parent_customer_id, region')
        .eq('id', customerId)
        .single()
      
      if (customerError || !customer) {
        console.error('Error fetching customer for organization:', customerError)
        return
      }
      
      // Determine the organization_id to use
      let orgId = customer.organization_id
      
      // If no organization_id, try parent customer
      if (!orgId && customer.parent_customer_id) {
        const { data: parentCustomer, error: parentError } = await supabase
          .from('customers')
          .select('organization_id')
          .eq('id', customer.parent_customer_id)
          .single()
        
        if (!parentError && parentCustomer) {
          orgId = parentCustomer.organization_id
        }
      }
      
      if (!orgId) {
        console.warn('No organization_id found for customer')
        return
      }
      
      console.log('fetchOrganizationSites - Using organization_id:', orgId)
      
      // Get all sites in the organization
      const { data: sites, error: sitesError } = await supabase
        .from('customers')
        .select('id, company_name, site_name, region, organization_id')
        .eq('organization_id', orgId)
        .eq('is_multisite', true)
        .eq('is_active', true)
        .order('site_name')
      
      if (sitesError) {
        console.error('Error fetching organization sites:', sitesError)
        return
      }
      
      setOrganizationSites(sites || [])
      console.log('fetchOrganizationSites - Found sites:', sites)
      
      // Fetch regionchef site_ids and contact info using the same approach as admin pages
      console.log('fetchOrganizationSites - Querying multisite_user_roles with org_id:', orgId)
      
      // Use secure query instead of the insecure view
      const { data: regionchefRoles, error: regionchefError } = await supabase
        .from('multisite_user_roles')
        .select(`
          site_ids,
          profiles!user_id (
            display_name,
            email,
            phone
          )
        `)
        .eq('organization_id', orgId)
        .eq('role_type', 'regionchef')
        .eq('is_active', true)
      
      if (regionchefError) {
        console.error('ERROR fetching regionchef roles:', regionchefError)
        console.error('Error code:', regionchefError.code)
        console.error('Error message:', regionchefError.message)
        console.error('Error details:', regionchefError.details)
        console.error('Error hint:', regionchefError.hint)
      } else {
        if (regionchefRoles && regionchefRoles.length > 0) {
          const allRegionchefSiteIds = regionchefRoles.flatMap(role => role.site_ids || [])
          setRegionchefSiteIds(allRegionchefSiteIds)
          
          // Set contact info from the first regionchef found
          const firstRegionchef = regionchefRoles[0]
          setRegionchefContactInfo({
            contactPerson: firstRegionchef.profiles?.display_name || undefined,
            contactEmail: firstRegionchef.profiles?.email || undefined,
            contactPhone: firstRegionchef.profiles?.phone || undefined
          })
        } else {
          setRegionchefSiteIds([])
          setRegionchefContactInfo(null)
        }
      }
      
      // Also fetch verksamhetschef contact info
      const { data: verksamhetschefRoles, error: verksamhetschefError } = await supabase
        .from('multisite_user_roles')
        .select(`
          profiles!user_id (
            display_name,
            email,
            phone
          )
        `)
        .eq('organization_id', orgId)
        .eq('role_type', 'verksamhetschef')
        .eq('is_active', true)
        .limit(1)
      
      if (verksamhetschefError) {
        console.error('Error fetching verksamhetschef roles:', verksamhetschefError)
      } else if (verksamhetschefRoles && verksamhetschefRoles.length > 0) {
        const verksamhetschef = verksamhetschefRoles[0]
        setVerksamhetschefContactInfo({
          contactPerson: verksamhetschef.profiles?.display_name || undefined,
          contactEmail: verksamhetschef.profiles?.email || undefined,
          contactPhone: verksamhetschef.profiles?.phone || undefined
        })
      } else {
        setVerksamhetschefContactInfo(null)
      }
    } catch (error) {
      console.error('Error fetching organization sites:', error)
    } finally {
      setLoadingRecipients(false)
    }
  }

  const saveQuoteRecipient = async (quoteId: string, recipient: typeof selectedRecipient, orgId: string) => {
    if (!recipient || !quoteId || !orgId) return
    
    try {
      let siteIds: string[] = []
      let region: string | null = null
      
      // Get current site info
      const currentSite = organizationSites.find(site => site.id === customerData?.id)
      
      if (recipient.role === 'platsansvarig') {
        // For platschef, only include current site
        siteIds = currentSite ? [currentSite.id] : []
      } else if (recipient.role === 'regionchef') {
        // For regionchef, use the site_ids from multisite_user_roles
        region = currentSite?.region || null
        siteIds = organizationSites
          .filter(site => regionchefSiteIds.includes(site.id))
          .map(site => site.id)
      } else if (recipient.role === 'verksamhetschef') {
        // For verksamhetschef, include all sites in organization
        siteIds = organizationSites.map(site => site.id)
      }
      
      console.log('Saving quote recipient:', {
        quote_id: quoteId,
        recipient_role: recipient.role,
        site_ids: siteIds,
        region,
        organization_id: orgId
      })
      
      const { error } = await supabase
        .from('quote_recipients')
        .insert({
          quote_id: quoteId,
          source_type: 'case',
          organization_id: orgId,
          recipient_role: recipient.role,
          site_ids: siteIds,
          region,
          is_active: true
        })
      
      if (error) {
        console.error('Error saving quote recipient:', error)
        throw error
      } else {
        console.log('Quote recipient saved successfully')
      }
    } catch (error) {
      console.error('Error saving quote recipient:', error)
      throw error
    }
  }

  // SMS vid ombokning: valet visas bara när tiden skiljer sig från den sparade.
  // Förvalt Nej, och tillbaka till Nej när tiden ändras tillbaka.
  const [smsVal, setSmsVal] = useState<SmsVal>('nej')
  // Avetablering: kunden får aldrig SMS (beslut 2026-12-09), därför inget val
  const tidAndrad = !isCustomerView && !isDecommissionCase && tidenArAndrad(
    localCaseData?.scheduled_start, localCaseData?.scheduled_end,
    formData.scheduled_start, formData.scheduled_end
  )
  useEffect(() => {
    if (!tidAndrad) setSmsVal('nej')
  }, [tidAndrad])
  // Samma reserv som servern: saknar ärendet nummer gäller kundens kontakt
  const smsTelefon = (formData.contact_phone || '').trim() || (customerData?.contact_phone || '')
  const smsKontaktnamn = (formData.contact_phone || '').trim()
    ? formData.contact_person
    : (customerData?.contact_person || formData.contact_person)

  const handleDateChange = (date: Date | null, fieldName: 'scheduled_start' | 'scheduled_end') => {
    // Om ett datum väljs utan tid, sätt standardtid till 08:00
    if (date) {
      const currentValue = formData[fieldName]
      // Kolla om användaren just valt ett nytt datum (inte bara ändrat tid)
      if (!currentValue || 
          (currentValue && new Date(currentValue).toDateString() !== date.toDateString())) {
        // Om tiden är 00:00 (vilket betyder att användaren just valt datum utan tid)
        if (date.getHours() === 0 && date.getMinutes() === 0) {
          date.setHours(8, 0, 0, 0) // Sätt tid till 08:00
        }
      }
    }

    setFormData(prev => {
      // Flyttas Från tid följer Till tid med och behåller besökets längd,
      // annars blir slutet kvar på det gamla datumet och besöket försvinner
      // ur schemat (negativ längd, hänt på BE-0009027 och BE-0009178)
      if (fieldName === 'scheduled_start' && date && prev.scheduled_end) {
        const gammalLangd = prev.scheduled_start
          ? prev.scheduled_end.getTime() - prev.scheduled_start.getTime()
          : 0
        const langd = gammalLangd > 0 && gammalLangd <= 24 * 60 * 60 * 1000
          ? gammalLangd
          : 60 * 60 * 1000
        return { ...prev, scheduled_start: date, scheduled_end: new Date(date.getTime() + langd) }
      }
      return { ...prev, [fieldName]: date }
    })
  }

  const handleTechnicianChange = (role: 'primary' | 'secondary' | 'tertiary', technicianId: string) => {
    const technician = technicians.find(t => t.id === technicianId)
    
    setFormData(prev => ({
      ...prev,
      [`${role}_technician_id`]: technicianId,
      [`${role}_technician_name`]: technician?.name || ''
    }))
  }

  // Timer functions
  const handleStartTimer = async () => {
    const now = new Date().toISOString()
    setFormData(prev => ({ ...prev, work_started_at: now }))
    setIsTimerRunning(true)
    // Don't reset sessionMinutes - keep counting from where we left off
    // setSessionMinutes(0) - REMOVED to allow resuming
    
    // Save to database immediately
    if (caseData?.id) {
      try {
        const { data, error } = await supabase
          .from('cases')
          .update({ work_started_at: now })
          .eq('id', caseData.id)
          .select('id')
        if (error) throw error
        if (!data || data.length === 0) {
          throw new Error('Inga rader uppdaterades — behörighet kan saknas')
        }
      } catch (error) {
        console.error('Error starting timer:', error)
        toast.error('Starttiden kunde inte sparas på ärendet')
        return
      }
    }

    const message = formData.time_spent_minutes > 0 ? 'Tidtagning återupptagen' : 'Tidtagning startad'
    toast.success(message)
  }

  const handleStopTimer = async () => {
    setIsTimerRunning(false)
    const totalMinutes = formData.time_spent_minutes + sessionMinutes
    setFormData(prev => ({ 
      ...prev, 
      time_spent_minutes: totalMinutes,
      work_started_at: null 
    }))
    setSessionMinutes(0) // Reset session since we've saved the total
    
    // Save to database immediately
    if (caseData?.id) {
      try {
        const { data, error } = await supabase
          .from('cases')
          .update({
            time_spent_minutes: totalMinutes,
            work_started_at: null
          })
          .eq('id', caseData.id)
          .select('id')
        if (error) throw error
        if (!data || data.length === 0) {
          throw new Error('Inga rader uppdaterades — behörighet kan saknas')
        }
      } catch (error) {
        console.error('Error saving time:', error)
        toast.error('Tiden kunde inte sparas på ärendet')
        return
      }
    }

    toast.success(`Tidtagning pausad. Total tid: ${formatTime(totalMinutes)}`)
  }

  const handleResetTimer = async () => {
    setIsTimerRunning(false)
    setSessionMinutes(0)
    setFormData(prev => ({ 
      ...prev, 
      work_started_at: null,
      time_spent_minutes: 0
    }))
    
    // Save to database immediately
    if (caseData?.id) {
      try {
        const { data, error } = await supabase
          .from('cases')
          .update({
            time_spent_minutes: 0,
            work_started_at: null
          })
          .eq('id', caseData.id)
          .select('id')
        if (error) throw error
        if (!data || data.length === 0) {
          throw new Error('Inga rader uppdaterades — behörighet kan saknas')
        }
      } catch (error) {
        console.error('Error resetting time:', error)
        toast.error('Tidtagningen kunde inte återställas på ärendet')
        return
      }
    }

    toast.success('Tidtagning återställd')
  }

  // Get Oneflow route based on user role
  const getOneflowRoute = useCallback(() => {
    const role = profile?.role || 'admin'
    switch (role) {
      case 'koordinator':
        return '/koordinator/oneflow-contract-creator'
      case 'technician':
        return '/technician/oneflow-contract-creator'
      default:
        return '/admin/skapa-avtal'
    }
  }, [profile?.role])
  
  // Prepare customer data for Oneflow
  const prepareCustomerDataForOneflow = useCallback(() => {
    if (!customerData && !formData.contact_person) {
      toast.error('Kundinformation saknas')
      return null
    }
    
    // Use selectedRecipient contact data if available (for regionchef/verksamhetschef),
    // otherwise use customer data/form data (for platsansvarig or no recipient)
    const contactPerson = selectedRecipient?.contactPerson || formData.contact_person || customerData?.contact_person || ''
    const email = selectedRecipient?.contactEmail || formData.contact_email || customerData?.contact_email || ''
    const phone = selectedRecipient?.contactPhone || formData.contact_phone || customerData?.contact_phone || ''
    const address = formData.address || formatAddress(customerData?.contact_address)
    
    console.log('prepareCustomerDataForOneflow - Contact data source:', {
      selectedRecipient: selectedRecipient ? {
        role: selectedRecipient.role,
        contactPerson: selectedRecipient.contactPerson,
        contactEmail: selectedRecipient.contactEmail,
        contactPhone: selectedRecipient.contactPhone
      } : null,
      finalValues: { contactPerson, email, phone }
    })
    
    // För multisite, hantera företagsnamn och organisationsnummer korrekt
    let companyName = customerData?.company_name || formData.contact_person || customerData?.contact_person || ''
    let orgNumber = customerData?.organization_number || ''
    
    if (customerData?.is_multisite) {
      // Visa alltid enhetsnamn tillsammans med företagsnamn för multisite
      if (customerData?.site_name) {
        companyName = customerData.company_name.includes(customerData.site_name) 
          ? customerData.company_name 
          : `${customerData.company_name} - ${customerData.site_name}`
      }
      
      // Använd organisationsnummer (antingen enhetens eget eller huvudkundens)
      // Detta är redan hanterat i fetchCustomerData
      orgNumber = customerData?.organization_number || ''
      
      // Lägg till debug-loggning för multisite
      console.log('Multisite customer data:', {
        site_name: customerData.site_name,
        company_name: customerData.company_name,
        organization_number: customerData.organization_number,
        parent_organization_number: customerData.parent_organization_number,
        is_multisite: customerData.is_multisite
      })
    }
    
    return {
      Kontaktperson: contactPerson,
      'e-post-kontaktperson': email,
      'telefonnummer-kontaktperson': phone,
      'utforande-adress': address,
      foretag: companyName,
      'org-nr': orgNumber,
      partyType: orgNumber ? 'company' : 'individual',
      // Lägg till extra metadata för Oneflow
      is_multisite: customerData?.is_multisite || false,
      site_name: customerData?.site_name || '',
      parent_company: customerData?.parent_company_name || ''
    }
  }, [customerData, formData, selectedRecipient])
  
  // Quote generation via Oneflow
  const handleGenerateQuote = async () => {
    const oneflowData = prepareCustomerDataForOneflow()
    if (!oneflowData) return
    
    // For multisite customers, ensure recipient is selected
    if (isMultisiteCustomer && !selectedRecipient) {
      toast.error('Välj vem som ska motta offerten')
      return
    }

    // Hämta ärendets tjänster/artiklar så wizarden vet om produktsteget kan hoppas över.
    // Avtalsärendens rader ligger i case_billing_items med case_type='contract'.
    let prefillServices: ReturnType<typeof mapBillingItemsToPrefillServices> = []
    let prefillArticles: ReturnType<typeof mapBillingItemsToSelectedArticles> = []
    if (caseData?.id) {
      try {
        const billingItems = await CaseBillingService.getCaseBillingItems(caseData.id, 'contract')
        prefillServices = mapBillingItemsToPrefillServices(billingItems)
        prefillArticles = mapBillingItemsToSelectedArticles(billingItems)
      } catch (err) {
        console.warn('Kunde inte hämta ärendets tjänster för offert-prefill:', err)
      }
    }

    const prefillData = {
      ...oneflowData,
      documentType: 'offer',
      selectedTemplate: '8598798', // Template ID for "Offertförslag – Exkl Moms (Företag)"
      autoSelectTemplate: true, // Flag to trigger auto-selection and skip to step 6
      // Add technician info
      anstalld: formData.primary_technician_name || profile?.display_name || 'BeGone Medarbetare',
      'e-post-anstlld': profile?.email || '',
      // For offers, we still set these values (they won't be shown in UI but are needed for API compatibility)
      avtalslngd: '1',
      begynnelsedag: new Date().toISOString().split('T')[0],
      // Add case details for reference
      caseNumber: formData.case_number,
      caseTitle: formData.title,
      pestType: formData.pest_type,
      // Add case_id for webhook linking
      case_id: caseData?.id,
      // Ärendets kund kopplas direkt i guiden
      customer_id: caseData?.customer_id ?? null,
      // Avtalsärenden lagrar billing-rader med case_type='contract'
      caseType: 'contract',
      // Ärendets tjänster/artiklar — styr om wizarden får hoppa förbi produktsteget
      prefillServices,
      prefillArticles,
      // Add customer price list for article pricing
      selectedPriceListId: customerData?.price_list_id || null,
      // Add multisite recipient information
      multisite_recipient: selectedRecipient ? {
        role: selectedRecipient.role,
        userId: selectedRecipient.userId,
        label: selectedRecipient.label,
        sites: selectedRecipient.sites,
        organization_id: customerData?.organization_id
      } : null
    }
    
    // Debug logging
    console.log('Sending prefill data to Oneflow:', prefillData)
    
    // Save customer data to sessionStorage for Oneflow
    sessionStorage.setItem('prefill_customer_data', JSON.stringify(prefillData))
    
    // Navigate to Oneflow contract creator
    const oneflowRoute = getOneflowRoute()
    navigate(`${oneflowRoute}?prefill=offer`)
    
    const successMessage = isMultisiteCustomer && selectedRecipient 
      ? `Navigerar till offertskapning för ${selectedRecipient.label.toLowerCase()}...`
      : 'Navigerar till offertskapning med kundinformation...'
    
    toast.success(successMessage)
    setShowQuoteDropdown(false)
    
    // Mark quote as generated
    const now = new Date().toISOString()
    if (caseData?.id) {
      const { data: markedRows, error: markError } = await supabase
        .from('cases')
        .update({ quote_generated_at: now })
        .eq('id', caseData.id)
        .select('id')
      if (markError || !markedRows || markedRows.length === 0) {
        console.error('Error marking quote as generated:', markError)
        toast.error('Kunde inte markera ärendet som offererat — behörighet kan saknas')
      }
    }
    
    // Reset recipient selection after successful navigation
    setSelectedRecipient(null)
  }

  const handleSubmit = async () => {
    sparatOkRef.current = false
    if (!localCaseData?.id) return

    if (sluttidForeStart(formData.scheduled_start, formData.scheduled_end)) {
      toast.error(SLUTTID_FORE_START_FEL)
      return
    }

    // SPÄRR: rabattrader utan motivering blockerar avslut. Körs FÖRE alla
    // skrivningar (statusändring, ad-hoc-fakturering, provision, avtalstillägg).
    // Avtalstilläggsrader räknas inte som rabatt (exkluderas i servicen).
    if (formData.status === 'Avslutat' && localCaseData.status !== 'Avslutat') {
      // SPÄRR: kontroller och etableringar avslutas bara den riktiga vägen (alla roller)
      const avslutsvag = statusAvslutSparr({ serviceType: localCaseData.service_type, profil: profile, nyArbetsvy })
      if (avslutsvag) {
        toast.error(avslutsvag, { id: 'avslut-via-status', duration: 8000 })
        return
      }
      // SPÄRR: arbetsrapporten ska vara skriven, utom för kontroller och etableringar
      if (kraverRapport('cases', localCaseData.service_type) && !formData.work_report?.trim()) {
        toast.error(RAPPORT_SAKNAS_FEL, { duration: 8000 })
        return
      }
      try {
        // SPÄRR: preparat registrerat eller Inget preparat använt, utom
        // stationsbaserade ärenden (UTAN_PREPARATKRAV, 2026-12-14)
        const preparatHinder = await kontrolleraPreparat({
          caseId: localCaseData.id,
          kalla: 'cases',
          serviceType: localCaseData.service_type,
        })
        if (preparatHinder.length > 0) {
          toast.error(preparatHinder[0].text, { id: 'preparat-saknas', duration: 8000 })
          return
        }
        const unmotivated = await CaseBillingService.getUnmotivatedDiscountItems(localCaseData.id)
        if (unmotivated.length > 0) {
          const names = unmotivated.map(i => `${i.name} (-${i.discount_percent}%)`).join(', ')
          toast.error(
            `Motivera rabatten på ${names} under Tjänster & fakturarader innan ärendet avslutas`,
            { duration: 8000 }
          )
          return
        }
        // Avtalat material (artiklar med kundpris) måste vara mappat mot en tjänst,
        // annars faktureras det aldrig utan försvinner som intern kostnad.
        const unmappedPriced = await CaseBillingService.getUnmappedCustomerPricedArticles(localCaseData.id)
        if (unmappedPriced.length > 0) {
          toast.error(
            `${unmappedPriced.map(u => `${u.quantity} st ${u.name}`).join(', ')} har kundpris men ingen tjänst att faktureras på. Mappa dem mot en tjänst i prisguiden först.`,
            { duration: 8000 }
          )
          return
        }
      } catch (guardError: any) {
        toast.error(`Kunde inte kontrollera rabattmotiveringar: ${guardError.message}`)
        return
      }
    }

    setLoading(true)
    try {
      // Clean form data
      const cleanedFormData = {
        ...formData,
        primary_technician_id: formData.primary_technician_id || null,
        secondary_technician_id: formData.secondary_technician_id || null,
        tertiary_technician_id: formData.tertiary_technician_id || null,
        primary_technician_name: formData.primary_technician_name || null,
        secondary_technician_name: formData.secondary_technician_name || null,
        tertiary_technician_name: formData.tertiary_technician_name || null,
        scheduled_start: formData.scheduled_start ? formData.scheduled_start.toISOString() : null,
        scheduled_end: formData.scheduled_end ? formData.scheduled_end.toISOString() : null,
        // 🚦 Traffic Light System
        pest_level: formData.pest_level !== undefined ? formData.pest_level : null,
        problem_rating: formData.problem_rating !== undefined ? formData.problem_rating : null,
        assessment_date: (formData.pest_level !== undefined || formData.problem_rating !== undefined)
          ? new Date().toISOString() : null,
        assessed_by: (formData.pest_level !== undefined || formData.problem_rating !== undefined)
          ? profile?.email || null : null,
        // Automatically set completed_date when status changes to "Avslutat"
        completed_date: (formData.status === 'Avslutat' && localCaseData.status !== 'Avslutat')
          ? toLocalISOStringWithOffset(new Date())
          : (formData.status !== 'Avslutat' ? null : localCaseData.completed_date || null),
        // 📝 Besöksrapport — spara null istället för tom sträng, annars ser
        // besökshistoriken ut att ha en rapport som bara innehåller blanksteg
        work_report: formData.work_report?.trim() || null,
        recommendations: formData.recommendations?.trim() || null,
        materials_used: formData.materials_used?.trim() || null,
        // 🏷️ Ärendemärkning — spara null istället för tom sträng
        work_order_number: formData.work_order_number?.trim() || null,
        work_object: formData.work_object?.trim() || null,
        room_number: formData.room_number?.trim() || null,
        // 🧾 Märkning faktura — spara null istället för tom sträng
        invoice_marking: formData.invoice_marking?.trim() || null,
        // Formuläret visar saknat pris som 0. Är priset orört sparas det som
        // förut (null blir inte 0, till exempel på avetableringen)
        price: localCaseData.price == null && !Number(formData.price) ? null : formData.price
      }

      // Remove fields that don't exist in database
      delete cleanedFormData.reports
      delete (cleanedFormData as any).service_group_id  // transient fält
      // Kontroller och etableringar i nya vyn: arbetsrapporten skrivs bara av avslutet
      // (klarmarkering eller Färdig med etablering), så modalens kopia får aldrig skriva över den
      if (nyArbetsvy && (isInspection || isEstablishment || isDecommissionCase)) delete (cleanedFormData as any).work_report

      // Provision-flagga
      ;(cleanedFormData as any).is_commission_eligible = commissionEligible

      // Försök hitta och koppla customer_id om den saknas
      let customerId = formData.customer_id
      if (!customerId && formData.contact_email) {
        const { data: customer } = await supabase
          .from('customers')
          .select('id')
          .eq('contact_email', formData.contact_email)
          .single()

        if (customer) {
          customerId = customer.id
        }
      }

      const { data, error } = await supabase
        .from('cases')
        .update({
          ...cleanedFormData,
          customer_id: customerId || null
        })
        .eq('id', localCaseData.id)
        .select()

      if (error) throw error
      if (!data || data.length === 0) {
        throw new Error('Inga rader uppdaterades — behörighet kan saknas')
      }

      // SMS vid ombokning, först när den nya tiden är sparad. Väntas inte in:
      // ett misslyckat SMS visas som egen toast och stoppar inte resten.
      if (tidAndrad && smsVal !== 'nej') {
        void skickaArendeSms({
          caseId: localCaseData.id,
          caseKalla: 'cases',
          templateSlug: 'rescheduled',
          tidslage: smsVal,
        })
        setSmsVal('nej')
      }

      // 🚦 Logga trafikljusändring om pest_level eller problem_rating har ändrats
      const originalPestLevel = localCaseData.pest_level
      const originalProblemRating = localCaseData.problem_rating
      const newPestLevel = cleanedFormData.pest_level
      const newProblemRating = cleanedFormData.problem_rating

      const trafficLightChanged =
        originalPestLevel !== newPestLevel ||
        originalProblemRating !== newProblemRating

      if (trafficLightChanged && profile) {
        try {
          await supabase.from('case_updates_log').insert({
            case_id: localCaseData.id,
            case_table: 'cases',
            updated_by: profile.id,  // Obligatoriskt fält
            field_changes: {         // Obligatoriskt fält
              pest_level: { old: originalPestLevel, new: newPestLevel },
              problem_rating: { old: originalProblemRating, new: newProblemRating }
            },
            user_role: profile.role || 'technician',
            update_type: 'traffic_light_updated',
            previous_value: JSON.stringify({
              pest_level: originalPestLevel,
              problem_rating: originalProblemRating
            }),
            new_value: JSON.stringify({
              pest_level: newPestLevel,
              problem_rating: newProblemRating,
              work_report: cleanedFormData.work_report || null,
              recommendations: cleanedFormData.recommendations || null
            }),
            updated_by_id: profile.id,
            updated_by_name: profile.full_name || profile.display_name || profile.email || 'Okänd',
            case_type: 'contract'
          })
        } catch (logError) {
          console.warn('Kunde inte logga trafikljusändring:', logError)
          // Fortsätt ändå - loggning ska inte blockera sparandet
        }
      }

      // Spara bildändringar om det finns några
      if (imageGalleryRef.current?.hasPendingChanges()) {
        const imageResult = await imageGalleryRef.current.commitChanges()
        if (!imageResult.success && imageResult.errors.length > 0) {
          console.warn('Några bildändringar kunde inte sparas:', imageResult.errors)
        }
      }

      // ═══════════════════════════════════════════════════════════════════════════
      // BESÖKSSNAPSHOT: slutbesöket måste finnas INNAN fakturering och provision,
      // annars saknar raderna och provisionsposterna besökskoppling. RPC:n är
      // idempotent (ett slutbesök per ärende) och stämplar ärendets ostämplade
      // case_billing_items med besöket.
      // ═══════════════════════════════════════════════════════════════════════════
      let finalVisit: Visit | null = null
      if (formData.status === 'Avslutat' && localCaseData.status !== 'Avslutat') {
        finalVisit = await VisitService.createVisitSnapshot({
          caseId: localCaseData.id,
          caseType: 'contract',
          source: 'completion',
          isFinal: true,
          customerId: customerId || formData.customer_id || null,
          visitDate: cleanedFormData.completed_date || new Date().toISOString(),
          technicianId: cleanedFormData.primary_technician_id,
          technicianName: cleanedFormData.primary_technician_name,
          // Hela besökets bemanning, inte bara primärteknikern
          technicians: [
            { id: cleanedFormData.primary_technician_id || null, name: cleanedFormData.primary_technician_name || '', role: 'primary' as const },
            { id: cleanedFormData.secondary_technician_id || null, name: cleanedFormData.secondary_technician_name || '', role: 'secondary' as const },
            { id: cleanedFormData.tertiary_technician_id || null, name: cleanedFormData.tertiary_technician_name || '', role: 'tertiary' as const },
          ].filter(t => t.name.trim().length > 0),
          workPerformed: cleanedFormData.work_report,
          recommendations: cleanedFormData.recommendations,
          materialsUsed: cleanedFormData.materials_used,
          timeSpentMinutes: await VisitService.besoketsMinuter(caseData.id, cleanedFormData.time_spent_minutes),
          pestLevel: cleanedFormData.pest_level ?? null,
          problemRating: cleanedFormData.problem_rating ?? null,
          findings: cleanedFormData.pest_level != null
            ? `Skadedjursnivå: ${cleanedFormData.pest_level}`
            : null,
        })
        if (!finalVisit) {
          toast.error('Besöket kunde inte sparas i historiken. Ärendet är avslutat, men kontakta admin.', { duration: 10000 })
        }
      }

      // ═══════════════════════════════════════════════════════════════════════════
      // AD-HOC BILLING: Kopiera artiklar till avtalsfakturering vid ärendeavslut
      // ═══════════════════════════════════════════════════════════════════════════
      let billingItemsCreated = 0
      if (formData.status === 'Avslutat' && localCaseData.status !== 'Avslutat') {
        const effectiveCustomerId = customerId || formData.customer_id

        if (effectiveCustomerId) {
          try {
            // Kontrollera om det finns billing items
            const hasBillingItems = await CaseBillingService.caseHasBillingItems(
              localCaseData.id,
              'contract'
            )

            if (hasBillingItems) {
              // Kopiera till contract_billing_items med ärendets avslutsdatum
              // som invoice_date (trumfar tidszoner och andra datumkällor).
              const completedAt = new Date()
              const result = await ContractBillingService.createAdHocItemsFromCase(
                localCaseData.id,
                effectiveCustomerId,
                completedAt
              )
              billingItemsCreated = result.created
              console.log('[EditContractCaseModal] Skapade', result.created, 'ad-hoc faktureringsrader, totalt:', result.totalAmount, 'kr')
              if (result.invoiceError) {
                toast.error(`Ärendet sparades men fakturan kunde inte skapas: ${result.invoiceError}. Raderna ligger kvar ofakturerade - kontakta admin.`, { duration: 10000 })
              }
            }
          } catch (billingError: any) {
            console.warn('[EditContractCaseModal] Kunde inte skapa ad-hoc billing:', billingError)
            toast.error(`Ad-hoc fakturering misslyckades: ${billingError.message}`)
          }
        } else {
          console.warn('[EditContractCaseModal] Ingen customer_id - kan inte skapa ad-hoc billing')
        }
      }

      // Tilläggsstationer på avtal som beslutas direkt: servern beslutar och
      // skapar glappfakturan (även när teknikern stänger, alternativ B)
      if (formData.status === 'Avslutat' && localCaseData.status !== 'Avslutat') {
        void AddonAutoDecisionService.requestForCase(localCaseData.id)
      }

      // ═══════════════════════════════════════════════════════════════════════════
      // PROVISION: Skapa provisionsposter om ärendet avslutas och är provisionsgrundande
      // ═══════════════════════════════════════════════════════════════════════════
      let commissionCreated = false
      if (formData.status === 'Avslutat' && localCaseData.status !== 'Avslutat') {
        if (commissionEligible && commissionShares.length > 0 && existingCommissionPosts === 0) {
          try {
            const casePrice = billingSummary?.subtotal || Number(formData.price) || 0
            // Provision per besök: ärendets bas fördelas proportionellt mot
            // besökens nettointäkt. Saknas besök (snapshotet misslyckades)
            // faller servicen tillbaka på en post per ärende.
            const caseVisits = finalVisit
              ? await VisitService.getVisitsForCase(localCaseData.id)
              : []
            await ProvisionService.upsertPostsForVisits(
              {
                case_id: localCaseData.id,
                case_type: 'contract',
                case_title: formData.title || localCaseData.title,
                case_number: formData.case_number || localCaseData.case_number,
                base_amount: casePrice,
              },
              commissionShares,
              caseVisits.map(v => ({ id: v.id, visit_number: v.visit_number, revenue: v.revenue })),
              { deductions: commissionDeductions, notes: commissionNotes || undefined }
            )
            commissionCreated = true
          } catch (commErr: any) {
            console.warn('[EditContractCaseModal] Provision kunde inte skapas:', commErr)
            toast.error(`Provision: ${commErr.message}`)
          }
        }
      }

      // Visa lämpligt meddelande baserat på resultat
      if (billingItemsCreated > 0 && commissionCreated) {
        toast.success(`Ärende avslutat! ${billingItemsCreated} artikel(er) till fakturering + provision skapad.`)
      } else if (billingItemsCreated > 0) {
        toast.success(`Ärende avslutat! ${billingItemsCreated} artikel(er) skickade till fakturering.`)
      } else if (commissionCreated) {
        toast.success('Ärende avslutat och provision skapad!')
      } else {
        toast.success('Ärende uppdaterat!')
      }
      // Visa visuell bekräftelse på knappen
      setShowSaveSuccess(true)
      setTimeout(() => setShowSaveSuccess(false), 2000)
      sparatOkRef.current = true
      markeraSparat(formData)
      utkast.sparat(formData.work_report)
      // Refresha data istället för att stänga - tekniker kan nu boka återbesök direkt
      const refreshed = await refreshCaseData()
      // Skicka ny data till parent så att useEffect inte återställer formData med gammal data
      onSuccess?.(refreshed || localCaseData)
    } catch (error) {
      console.error('Error updating case:', error)
      toast.error(error instanceof Error && error.message ? error.message : 'Kunde inte uppdatera ärendet')
    } finally {
      setLoading(false)
    }
  }

  // Handle closing with timer running
  const handleClose = async () => {
    // If timer is running, save current progress
    if (isTimerRunning && localCaseData?.id) {
      const totalMinutes = formData.time_spent_minutes + sessionMinutes
      try {
        const { data, error } = await supabase
          .from('cases')
          .update({
            time_spent_minutes: totalMinutes,
            // Keep work_started_at so timer can resume
          })
          .eq('id', localCaseData.id)
          .select('id')
        if (error) throw error
        if (!data || data.length === 0) {
          throw new Error('Inga rader uppdaterades — behörighet kan saknas')
        }
      } catch (error) {
        console.error('Error saving time on close:', error)
        toast.error('Tiden kunde inte sparas när ärendet stängdes')
      }
    }
    onClose()
  }

  // Skapa följeärende (follow-up case)
  const handleCreateFollowUpCase = async () => {
    if (!followUpPestType) {
      toast.error('Välj skadedjurstyp för följeärendet')
      return
    }

    setFollowUpLoading(true)
    try {
      // Generera nytt BE-nummer
      const newCaseNumber = await CaseNumberService.generateCaseNumber()

      // Hämta inloggad användares info — bara tekniker-rollen ska kopplas som skapare
      const technicianId = (activeView === 'technician' ? profile?.technician_id : null) || formData.primary_technician_id
      const technicianName = (activeView === 'technician' ? profile?.display_name : null) || formData.primary_technician_name

      // Skapa följeärendet med data från ursprungsärendet
      const followUpCaseData = {
        case_number: newCaseNumber,
        title: `Följeärende: ${followUpPestType} - ${formData.contact_person || customerData?.contact_person || 'Kund'}`,
        description: `Följeärende skapat från ${formData.case_number}.\n\nUrsprungligt ärende: ${formData.title || caseData?.title || 'Ej angivet'}`,
        status: 'Bokad',
        customer_id: formData.customer_id || caseData?.customer_id || null,
        contact_person: formData.contact_person,
        contact_phone: formData.contact_phone,
        contact_email: formData.contact_email,
        alternative_contact_person: formData.alternative_contact_person,
        alternative_contact_phone: formData.alternative_contact_phone,
        alternative_contact_email: formData.alternative_contact_email,
        address: formData.address,
        pest_type: followUpPestType,
        // Kopiera tekniker-tilldelning
        primary_technician_id: formData.primary_technician_id || null,
        primary_technician_name: formData.primary_technician_name || null,
        secondary_technician_id: formData.secondary_technician_id || null,
        secondary_technician_name: formData.secondary_technician_name || null,
        tertiary_technician_id: formData.tertiary_technician_id || null,
        tertiary_technician_name: formData.tertiary_technician_name || null,
        // Följeärende-koppling
        parent_case_id: caseData?.id,
        created_by_technician_id: technicianId || null,
        created_by_technician_name: technicianName || null,
        // Datum
        created_date: new Date().toISOString(),
      }

      // Betalningsspärr (3.128.0): följeärenden varnar men stoppas inte
      await warnIfPaymentBlocked({ customerId: followUpCaseData.customer_id, context: 'Följeärendet skapas ändå.' })

      const { data: newCase, error } = await supabase
        .from('cases')
        .insert(followUpCaseData)
        .select()
        .single()

      if (error) throw error

      toast.success(`Följeärende ${newCaseNumber} skapat!`)
      setShowFollowUpDialog(false)
      setFollowUpPestType('')

      // Uppdatera listan
      if (onSuccess) onSuccess()

    } catch (error) {
      console.error('Error creating follow-up case:', error)
      toast.error('Kunde inte skapa följeärende')
    } finally {
      setFollowUpLoading(false)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // NYA ARBETSVYN: stegflödet. Gäller bara när useNyArbetsvy().aktiv är true
  // (profiles.ny_arbetsvy och teknikervyn). Annars används inget av detta och
  // modalen ser ut och beter sig som tidigare. Stegen visar samma sektioner som
  // flikarna (samma JSX, samma handlers, samma handleSubmit); inget sparas på
  // något annat sätt.
  // ═══════════════════════════════════════════════════════════════════════════
  const { aktiv: nyArbetsvy } = useNyArbetsvy()
  const provisionsgrans = useProvisionsgrans(nyArbetsvy)
  // Klart-stegets rapportruta. Stationskontrollens session läses om när kontrollen
  // klarmarkerats (kontrollNyckel), så att kontrollrapporten finns direkt.
  const { epost: minEpost, namn: minNamn } = useMinEpost()
  // Skicka till kontaktperson öppnar arket: kontaktpersonen förifylld, fler mottagare kan läggas till
  const kundArk = useSkickaTillKund(franArbetsrapport(arbetsrapport, {
    sort: 'arende',
    arendenummer: formData.case_number || null,
    kundEpost: formData.contact_email,
    kundNamn: formData.contact_person || null,
    minEpost,
    minNamn,
  }))
  const [kontrollNyckel, setKontrollNyckel] = useState(0)
  const { rapport: kontrollRapport } = useKontrollRapport({
    caseId: nyArbetsvy && isInspection && !isCustomerView ? caseData?.id ?? null : null,
    arendenummer: formData.case_number || null,
    reservEpost: customerData?.contact_email || formData.contact_email,
    reservNamn: customerData?.contact_person || formData.contact_person,
    minEpost,
    uppdatera: kontrollNyckel,
  })
  // 'steg' = stegflödet, 'flikar' = den vanliga flikvyn (Alla uppgifter)
  const [visning, setVisning] = useState<'steg' | 'flikar'>('steg')
  const stegLage = nyArbetsvy && visning === 'steg'
  const [aktivtSteg, setAktivtSteg] = useState<StegId>('framme')
  const [hinderSteg, setHinderSteg] = useState<StegId[]>([])
  const [visaVerktyg, setVisaVerktyg] = useState(false)
  const [stegUpptaget, setStegUpptaget] = useState(false)
  // Stationskontrollen monteras först när steget Arbetet har öppnats, sedan hålls den monterad
  const [arbeteBesokt, setArbeteBesokt] = useState(false)
  const innehallRef = useRef<HTMLDivElement>(null)
  const stegServiceType: string | null = caseData?.service_type ?? null
  // Återkommande besök enligt avtal (stationskontroll, rondering, egenkontroll):
  // besöket ingår i avtalet och debiteras inte, steget pris blir Utöver avtalet
  const avtalsbesok = arAvtalsbesok(stegServiceType)
  const stegLista = useStegForArende(stegTypForAvtalsarende(stegServiceType), {
    ingarIAvtalet: avtalsbesok,
    utanPris: isCustomerView,
    // Bedömningen visas bara där sektionen visas i dag, och aldrig för stationstyperna
    utanBedomning: !caseData?.customer_id || isEstablishment || isInspection || isDecommissionCase || /^(egenkontroll|rondering)/.test(stegServiceType || ''),
  })

  const rullaUpp = () => {
    setTimeout(() => innehallRef.current?.parentElement?.scrollTo({ top: 0 }), 0)
  }

  const gaTillSteg = (steg: StegId) => {
    setVisning('steg')
    setAktivtSteg(steg)
    if (steg === 'arbete') setArbeteBesokt(true)
    rullaUpp()
  }

  // Startsteg härlett ur ärendet: avslutat → Klart, arbete startat eller
  // pågående kontrollrunda → Arbetet, annars Framme
  useEffect(() => {
    if (!isOpen || !nyArbetsvy || !caseData?.id) return
    setVisning('steg')
    setVisaVerktyg(false)
    setHinderSteg([])
    setArbeteBesokt(false)
    if ((caseData.status || '').toLowerCase().includes('avslutat')) {
      setAktivtSteg('klart')
      return
    }
    if (caseData.work_started_at) {
      setAktivtSteg('arbete')
      setArbeteBesokt(true)
      return
    }
    setAktivtSteg('framme')
    if (caseData.service_type !== 'inspection' && caseData.service_type !== 'decommission') return
    let avbruten = false
    supabase
      .from('station_inspection_sessions')
      .select('status')
      .eq('case_id', caseData.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (!avbruten && data?.status === 'in_progress') {
          setAktivtSteg('arbete')
          setArbeteBesokt(true)
        }
      })
    return () => { avbruten = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, nyArbetsvy, caseData?.id])

  // Hela ärendet i steget Klart: status Avslutat och sedan den vanliga
  // handleSubmit (som själv kör spärrarna, besöksposten, faktureringen och
  // provisionen). handleSubmit läser formData, därför körs den i en effekt
  // efter att statusen har slagit igenom i formuläret.
  const [stangBegard, setStangBegard] = useState(false)
  const stangSvarRef = useRef<((ok: boolean) => void) | null>(null)
  // Arbetstiden startar av sig själv vid Framme. Går klockan när ärendet
  // stängs räknas tiden in i samma sparning och klockan stoppas, annars får
  // besöket 0 minuter och klockan fortsätter på ett avslutat ärende.
  const stangHelaArendet = () => new Promise<boolean>(resolve => {
    stangSvarRef.current = resolve
    const klockanGar = isTimerRunning
    setFormData(prev => {
      const tid = klockanGar && prev.work_started_at
        ? { time_spent_minutes: prev.time_spent_minutes + Math.max(0, Math.floor((Date.now() - new Date(prev.work_started_at).getTime()) / 60000)), work_started_at: null }
        : {}
      return { ...prev, ...tid, status: 'Avslutat' }
    })
    if (klockanGar) {
      setIsTimerRunning(false)
      setSessionMinutes(0)
    }
    setStangBegard(true)
  })

  // Bara besöket: klockan stoppas och tiden sparas innan återbesöksdialogen öppnas
  const oppnaAterbesokSteg = async () => {
    if (isTimerRunning) await handleStopTimer()
    setShowRevisitModal(true)
  }
  useEffect(() => {
    if (!stangBegard || formData.status !== 'Avslutat') return
    setStangBegard(false)
    ;(async () => {
      await handleSubmit()
      const ok = sparatOkRef.current
      // Stoppades sparandet: läs tillbaka det som ligger sparat (statusen blir den gamla)
      if (!ok) await refreshCaseData()
      stangSvarRef.current?.(ok)
      stangSvarRef.current = null
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stangBegard, formData.status])

  if (!isOpen) return null

  const formatTime = (minutes: number) => {
    const hours = Math.floor(minutes / 60)
    const mins = minutes % 60
    return `${hours}h ${mins}m`
  }

  // Statuschipets färger i headern — samma färgspråk som schemat
  const getHeaderStatusChip = (status: string) => {
    const ls = (status || '').toLowerCase()
    if (ls.includes('avslutat')) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
    if (ls.startsWith('återbesök')) return 'bg-blue-500/20 text-blue-300 border-blue-500/30'
    if (ls.includes('signerad') || ls.startsWith('avtal signerat')) return 'bg-[#20c58f]/20 text-[#20c58f] border-[#20c58f]/30'
    if (ls.includes('offert') || ls.startsWith('avtal s')) return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
    if (ls.includes('bokad')) return 'bg-amber-500/20 text-amber-300 border-amber-500/30'
    if (ls.includes('öppen')) return 'bg-sky-500/20 text-sky-300 border-sky-500/30'
    return 'bg-slate-500/20 text-slate-300 border-slate-600/50'
  }

  const modalTitle = (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="font-mono text-white">{formData.case_number || 'Genererar...'}</span>
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${getHeaderStatusChip(formData.status)}`}>
        <span className="w-1.5 h-1.5 rounded-full bg-current" />
        {formData.status}
      </span>
      {isDecommissionCase && (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-300">
          <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-orange-400" />
          Avetablering
        </span>
      )}
      {isEstablishment && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border bg-lime-500/20 text-lime-300 border-lime-500/30">
          <Building2 className="w-3 h-3" />
          Etablering
        </span>
      )}
      {isInspection && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border bg-purple-500/20 text-purple-300 border-purple-500/30">
          <MapPin className="w-3 h-3" />
          Inspektion stationer
        </span>
      )}
      {visitNumber > 1 && (
        <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
          Besök {visitNumber}
        </span>
      )}
    </div>
  )

  // Undertext i headern — läsdatan som tidigare visades i kundinformationskortet
  const companyDisplay = customerData
    ? (customerData.is_multisite && customerData.site_name
        ? `${customerData.company_name}${customerData.company_name.includes(customerData.site_name) ? '' : ` - ${customerData.site_name}`}`
        : customerData.company_name)
    : null
  const modalSubtitle = customerData
    ? [
        companyDisplay,
        `Org.nr ${customerData.organization_number || 'Ej angivet'}`,
        customerData.is_multisite && customerData.parent_company_name ? `Del av ${customerData.parent_company_name}` : null,
        customerData.assigned_account_manager ? `AM: ${customerData.assigned_account_manager}` : null
      ].filter(Boolean).join(' · ')
    : undefined

  // Samma statuslista (och ordning) som den gamla status-selecten erbjöd
  const statusOptions = (() => {
    const manual = ['Öppen', 'Bokad', 'Avslutat']
    const auto = ['Återbesök', 'Offert skickad', 'Offert signerad - boka in', 'Avtal skickat', 'Avtal signerat - Etablera']
    const list = [...manual]
    if (auto.includes(formData.status) && !list.includes(formData.status)) list.push(formData.status)
    return list
  })()

  // Bedömningsstatus — exakt samma uttryck som tidigare användes inline
  const isCriticalAssessment = formData.problem_rating >= 4 || formData.pest_level >= 3
  const isWarningAssessment = formData.problem_rating === 3 || formData.pest_level === 2

  // Segmentstil för nivåknapparna i Bedömning & Rekommendationer
  const assessmentToneClasses: Record<string, string> = {
    emerald: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300',
    amber: 'bg-amber-500/20 border-amber-500/50 text-amber-300',
    red: 'bg-red-500/20 border-red-500/50 text-red-300'
  }
  const segmentClass = (selected: boolean, tone: string) =>
    `p-2.5 rounded-lg border text-center transition-all duration-200 ${
      selected ? assessmentToneClasses[tone] : 'bg-slate-800/50 border-slate-700 text-slate-400 hover:border-slate-500'
    }`

  // Gemensam neutral stil för snabbrekommendations-knapparna
  const quickRecClass = 'flex items-center justify-center gap-1.5 px-3 py-2 text-sm bg-slate-800/50 border border-slate-700 rounded-lg text-slate-300 hover:border-[#20c58f]/50 hover:text-[#20c58f] transition-colors'

  // Flikar — Ekonomi döljs för kundvyn (innehållet är helt internt)
  const tabs: { id: 'arende' | 'utforande' | 'ekonomi'; label: string; icon: typeof FileText }[] = [
    { id: 'arende', label: 'Ärende', icon: FileText },
    { id: 'utforande', label: 'Utförande', icon: ClipboardCheck },
    ...(!isCustomerView ? [{ id: 'ekonomi' as const, label: 'Ekonomi', icon: Wallet }] : [])
  ]

  // Offert- och Rapportknapparna — visas i modalheadern.
  // Döljs för stationskontroll: offert är inte aktuellt och Rapport-knappen genererar
  // saneringsrapporten — kontrollrapporten skapas från kontrollrundan/stationsdatan
  const documentActions = !isCustomerView && !isInspection && (
    <>
        {/* Quote dropdown */}
        <div className="relative">
          <button
            onClick={() => setShowQuoteDropdown(!showQuoteDropdown)}
            className="flex items-center justify-center gap-1.5 h-9 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 hover:border-emerald-500/50 rounded-lg text-emerald-300 hover:text-emerald-200 text-sm font-medium transition-all duration-200 active:scale-95"
          >
            <FileSignature className="w-4 h-4 shrink-0" />
            <span>Offert</span>
            <ChevronDown className="w-3 h-3 shrink-0 opacity-50" />
          </button>

          {showQuoteDropdown && (
            <div className="absolute right-0 sm:right-0 mt-2 w-[calc(100vw-2rem)] sm:w-80 max-w-80 bg-slate-800 border border-slate-700 rounded-lg shadow-xl overflow-hidden z-50">
              {/* Multisite recipient selection */}
              {isMultisiteCustomer && (
                <div className="p-4 border-b border-slate-700">
                  <label className="block text-xs font-medium text-slate-400 mb-2">
                    Vem ska motta offerten?
                  </label>
                  {loadingRecipients ? (
                    <div className="flex items-center gap-2 px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-slate-400 text-sm">
                      <div className="animate-spin w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full"></div>
                      Laddar mottagare...
                    </div>
                  ) : (
                    <Select
                      value={selectedRecipient?.role ?? ''}
                      onChange={(role) => {
                        const option = getRecipientOptions().find(opt => opt.role === role) ?? null
                        setSelectedRecipient(option)
                      }}
                      disabled={getRecipientOptions().length === 0}
                      placeholder={getRecipientOptions().length === 0 ? 'Inga mottagare tillgängliga...' : 'Välj mottagare...'}
                      options={getRecipientOptions().map(opt => ({ value: opt.role, label: opt.label }))}
                    />
                  )}
                  {selectedRecipient && selectedRecipient.role === 'regionchef' && (
                    <div className="mt-2 p-2 bg-blue-500/10 border border-blue-500/20 rounded text-xs text-blue-300">
                      <div className="flex items-center gap-1 mb-1">
                        <Building2 className="w-3 h-3" />
                        Ansvarar för enheter:
                      </div>
                      <div className="text-slate-300 leading-relaxed">
                        {selectedRecipient.sites?.join(', ')}
                      </div>
                    </div>
                  )}
                  {selectedRecipient && selectedRecipient.role === 'verksamhetschef' && (
                    <div className="mt-2 p-2 bg-purple-500/10 border border-purple-500/20 rounded text-xs text-purple-300">
                      <div className="flex items-center gap-1 mb-1">
                        <Building className="w-3 h-3" />
                        Hela organisationen:
                      </div>
                      <div className="text-slate-300">
                        {organizationSites[0]?.company_name?.split(' - ')[0] || customerData?.parent_company_name || 'Organisation'} ({selectedRecipient.sites?.length || 0} enheter)
                      </div>
                    </div>
                  )}
                </div>
              )}
              
              <button
                onClick={handleGenerateQuote}
                disabled={isMultisiteCustomer && !selectedRecipient}
                className="w-full px-4 py-2 text-left text-sm text-slate-300 hover:bg-slate-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Receipt className="w-4 h-4" />
                Skapa offert via Oneflow
                <ChevronRight className="w-3 h-3 ml-auto opacity-60" />
              </button>
              <div className="px-4 py-2 text-xs text-slate-500 border-t border-slate-700">
                {isMultisiteCustomer 
                  ? selectedRecipient 
                    ? `Offerten skickas till ${selectedRecipient.label.toLowerCase()}` 
                    : 'Välj mottagare för att fortsätta'
                  : 'Öppnar Oneflow med förifyllda kunduppgifter'
                }
              </div>
            </div>
          )}
        </div>

        {/* Report dropdown */}
        <WorkReportDropdown
          onDownload={downloadReport}
          onSendToTechnician={sendToTechnician}
          onSendToContact={kundArk.oppna}
          disabled={!canGenerateReport || isGenerating}
          technicianName={formData.primary_technician_name}
          contactName={formData.contact_person}
          totalReports={totalReports}
          hasRecentReport={hasRecentReport}
          currentReport={currentReport}
          getTimeSinceReport={getTimeSinceReport}
        />
    </>
  )

  // Sidfotens Gå till utplacering och Gå till inspektion (används även av
  // Ärendets verktyg och stegen i nya arbetsvyn)
  const gaTillUtplacering = () => {
    navigate(`/technician/equipment?customer=${caseData.customer_id}`)
    onClose()
  }
  // Avetablering: nya vyn har kontrollen och upphämtningen i steget Arbetet,
  // gamla vyn visar samma delar i modalen
  const gaTillAvetablering = () => {
    if (nyArbetsvy) gaTillSteg('arbete')
    else setVisaAvetablering(true)
  }
  const gaTillInspektion = () => {
    navigate(`/technician/inspection/${caseData.id}`)
    onClose()
  }

  // Modal footer
  const modalFooter = (
    <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
      <div>
        {!isCustomerView && (
          <button
            type="button"
            onClick={() => setShowDeleteDialog(true)}
            className="flex items-center gap-1.5 text-xs text-red-400/60 hover:text-red-400 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            Radera
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button onClick={forsokStang} variant="secondary" size="sm">
          Stäng
        </Button>
        {isEstablishment && profile?.role === 'technician' && (
          <Button
            variant="primary"
            size="sm"
            onClick={gaTillUtplacering}
            className="flex items-center gap-2"
          >
            <MapPin className="w-4 h-4" />
            Gå till utplacering
          </Button>
        )}
        {isDecommissionCase && !isCustomerView && (
          <Button variant="primary" size="sm" onClick={gaTillAvetablering} className="flex items-center gap-2">
            <SvgIcon name="bokning.avetablering" size={16} />
            Gå till avetablering
          </Button>
        )}
        {/* Gå till inspektion — routen kräver technician-roll (admin har överåtkomst,
            koordinator släpps inte in av ProtectedRoute och ska inte se knappen) */}
        {isInspection && (profile?.role === 'technician' || profile?.role === 'admin' || profile?.is_admin) && (
          <Button
            variant="primary"
            size="sm"
            onClick={gaTillInspektion}
            className="flex items-center gap-2"
          >
            <Play className="w-4 h-4" />
            Gå till inspektion
          </Button>
        )}
        {!isCustomerView && (
          <Button
            onClick={handleSubmit}
            variant="primary"
            size="sm"
            loading={loading}
            disabled={showSaveSuccess}
            className={`${showSaveSuccess ? 'bg-[#20c58f] hover:bg-[#20c58f]' : ''} transition-colors duration-300`}
          >
            {showSaveSuccess ? (
              <><Check className="w-4 h-4 mr-1" />Sparat!</>
            ) : (
              <><Save className="w-4 h-4 mr-1" />Spara</>
            )}
          </Button>
        )}
      </div>
    </div>
  )

  // Kontrollera om kommunikation kan visas - ENDAST för interna användare
  // KRITISKT: isCustomerView måste ALLTID blockera kommunikation
  const showCommunication = caseData && !isCustomerView

  // ═══ Nya arbetsvyn: delarna som bara renderas när nyArbetsvy är true ═══

  // Sektionernas synlighet. Gamla läget: noden returneras orörd (ingen wrapper).
  // Nya läget: samma nod i en wrapper som visas i sina steg och alltid i flikvyn.
  const iSteg = (steg: StegId[], node: ReactNode) => {
    if (!nyArbetsvy) return node
    const klass = stegLage ? (steg.includes(aktivtSteg) ? 'empty:hidden' : 'hidden') : 'empty:hidden'
    return <div className={klass}>{node}</div>
  }
  // Stegens egna block (rubrik, hjälptext, knappar): bara i stegflödet
  const stegForTjanst: StegId[] = isInspection || isEstablishment ? [] : ['arbete']
  const stegBlock = (steg: StegId) => (stegLage && aktivtSteg === steg ? 'flex flex-col gap-3' : 'hidden')

  const { foregaende: foregaendeSteg, nasta: nastaSteg } = grannSteg(stegLista, aktivtSteg)
  // En kollega som öppnat ärendet (inte tilldelad) ska inte starta tiden
  const arKollega = nyArbetsvy && !!profile?.technician_id && !profile?.is_admin && !profile?.is_koordinator
    && ![formData.primary_technician_id, formData.secondary_technician_id, formData.tertiary_technician_id].includes(profile.technician_id)
  // Tiden räknas i bakgrunden: den startar varje gång teknikern är framme
  const startaTidVidFramme = aktivtSteg === 'framme' && !isCustomerView && !isTimerRunning && !arKollega

  // Vidare: sparar med den vanliga handleSubmit om något är ändrat, startar
  // tiden i steget Framme (befintliga handleStartTimer) och går till nästa steg
  const gaVidare = async () => {
    if (!nastaSteg || stegUpptaget) return
    // Spärren först (Jag är framme och Vidare): stoppar utan att spara eller starta tiden
    if (!isCustomerView && sluttidForeStart(formData.scheduled_start, formData.scheduled_end)) {
      toast.error(SLUTTID_FORE_START_FEL)
      return
    }
    setStegUpptaget(true)
    try {
      if (!isCustomerView && (harOsparat() || hasPendingImageChanges)) {
        await handleSubmit()
        if (!sparatOkRef.current) return
      }
      if (startaTidVidFramme) await handleStartTimer()
      gaTillSteg(nastaSteg.id)
    } finally {
      setStegUpptaget(false)
    }
  }

  // 3.153.0: Stäng och klick utanför frågar först om något är osparat.
  // Funktionsdeklaration (hissas) eftersom footern byggs längre upp.
  function forsokStang() {
    if (!isCustomerView && (harOsparat() || hasPendingImageChanges)) setVisaStangFraga(true)
    else void handleClose()
  }

  const sparaUtanAttStanga = async () => {
    await handleSubmit()
    return sparatOkRef.current
  }

  // Hinder från avslutskontrollen: steget om det finns, annars flikvyn
  const gaTillHinder = (steg: StegId, hinder?: AvslutsHinder) => {
    if (hinder?.id === 'sluttid-fore-start' || !stegLista.some(s => s.id === steg)) {
      setVisning('flikar')
      setActiveTab(hinder?.id === 'sluttid-fore-start' ? 'arende' : steg === 'pris' ? 'ekonomi' : 'utforande')
      rullaUpp()
      return
    }
    gaTillSteg(steg)
  }

  const kontrollAvslut = () => kontrolleraAvslut({
    caseId: localCaseData?.id || caseData.id,
    kalla: 'cases',
    serviceType: stegServiceType,
  })

  const provisionText = (() => {
    if (isEstablishment || isCustomerView) return 'Ingen provision registreras för etablering.'
    if (!commissionEligible) return 'Ärendet är inte markerat som provisionsgrundande, ingen provision registreras.'
    if (existingCommissionPosts > 0) return 'Provisionen är redan registrerad och ändras inte.'
    if (commissionShares.length === 0) return `Provision är vald men ingen tekniker har en andel. Fördela den under ${avtalsbesok ? 'Utöver avtalet' : 'Pris och fakturering'}, annars registreras ingen provision.`
    const underGrans = underProvisionsgrans(billingSummary?.subtotal || Number(formData.price) || 0, provisionsgrans)
    if (underGrans) return underGrans
    return `Provisionen registreras på ${commissionShares.map(s => `${s.technician_name} ${s.share_percentage} %`).join(', ')}.`
  })()

  // Återkommande besök enligt avtal: besöket faktureras inte, bara det som
  // ligger under Utöver avtalet (rader med belopp som inte täcks av avtalet)
  const utoverAvtaletText = utoverAvtaletKr > 0
    ? `Besöket ingår i kundens avtal och faktureras inte. ${formateraKr(utoverAvtaletKr)} exkl. moms under Utöver avtalet faktureras utöver avtalet.`
    : `Besöket ingår i kundens avtal och faktureras inte. Inget är tillagt utöver avtalet${isInspection || isEstablishment ? '.' : ', så ingen faktura skapas.'}`

  const vadHanderVidStang = [
    'Ärendet får status Avslutat och dagens datum som avslutsdatum.',
    'Besöket sparas i besökshistoriken med teknikerna, rapporten och tiden.',
    avtalsbesok
      ? utoverAvtaletText
      : 'Raderna under Pris och fakturering skickas till fakturering på kunden. Utan rader skapas ingen faktura.',
    provisionText,
    'Rapporten skickas inte av sig själv. Skicka den i steget Rapport.',
  ]

  const vadHanderVidBesok = [
    'Du väljer ny tid i återbesöksdialogen. Ärendet får status Återbesök och stängs inte.',
    'Besöket sparas i besökshistoriken, och rapport, tid, material och bedömning töms inför nästa besök.',
    'Delfakturering är en kryssruta i samma dialog. Den visas när ärendet har tillagda artiklar med inköpskostnad som inte är fakturerade.',
  ]

  const ikonKnapp = 'w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

  const nyttHuvud = (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => {
          if (stegLage) {
            setVisning('flikar')
            rullaUpp()
          } else {
            gaTillSteg(aktivtSteg)
          }
        }}
        aria-label={stegLage ? 'Alla uppgifter i ärendet, den vanliga flikvyn' : 'Tillbaka till stegen'}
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
      nastaText={startaTidVidFramme ? 'Jag är framme' : undefined}
      // Stationskontrollen pågår: Klarmarkera kontrollen är huvudvalet, Vidare blir vit
      nastaSekundar={isInspection && aktivtSteg === 'arbete' && localCaseData?.status !== 'Avslutat'}
      upptagen={stegUpptaget || loading}
    />
  )

  // Ärendets verktyg: samma val, villkor och handlers som huvudet, menyerna och sidfoten
  const visaDokumentVal = !isCustomerView && !isInspection
  const verktygGrupper: ArendeVerktygGrupp[] = !nyArbetsvy ? [] : [
    {
      id: 'rapporter',
      rubrik: 'Rapporter',
      val: [
        ...(visaDokumentVal ? [
          {
            id: 'ladda-ned',
            ikon: 'rapport.ladda' as const,
            text: 'Ladda ned rapporten',
            beskrivning: 'Arbetsrapporten som PDF. Finns en rapport redan frågar appen om en ny version.',
            disabled: !canGenerateReport || isGenerating,
            onClick: () => { void downloadReport() },
          },
          {
            id: 'skicka-tekniker',
            ikon: 'rapport.skicka' as const,
            text: 'Skicka till ansvarig tekniker',
            beskrivning: formData.primary_technician_name ? `Skicka till ${formData.primary_technician_name}` : 'Skicka till ansvarig tekniker',
            disabled: !canGenerateReport || isGenerating,
            onClick: () => { void sendToTechnician() },
          },
          {
            id: 'skicka-kontakt',
            ikon: 'kontakt.mejl' as const,
            text: 'Skicka till kontaktperson',
            beskrivning: formData.contact_person ? `Skicka till ${formData.contact_person}` : 'Skicka till kontaktperson',
            villkorText: hasContactEmail ? undefined : 'Kontaktpersonen saknar e-post',
            disabled: !canGenerateReport || isGenerating,
            onClick: () => { void kundArk.oppna() },
          },
        ] : []),
        ...(isInspection && !isCustomerView ? [{
          id: 'kontrollrapport',
          ikon: 'falt.rapport' as const,
          text: 'Kontrollrapport',
          beskrivning: 'PDF, Excel och utskick till kunden finns i steget Rapport när kontrollrundan är avslutad.',
          onClick: () => gaTillSteg('rapport'),
        }] : []),
        ...(!isCustomerView && caseData?.id ? [{
          id: 'specialrapport',
          ikon: 'falt.specialrapport' as const,
          text: 'Specialrapporter',
          beskrivning: 'Skapa, öppna och ladda ned specialrapporter. De finns i steget Rapport.',
          onClick: () => gaTillSteg('rapport'),
        }] : []),
      ],
      not: visaDokumentVal && hasRecentReport && currentReport && getTimeSinceReport
        ? `Rapport framtagen ${getTimeSinceReport(currentReport)}, version ${currentReport.version} av ${totalReports}${currentReport.sent_to_customer ? ', skickad till kund' : ''}${currentReport.sent_to_technician ? ', skickad till tekniker' : ''}.`
        : undefined,
    },
    {
      id: 'aterbesok',
      rubrik: 'Återbesök och delfakturering',
      val: !isCustomerView ? [
        {
          id: 'boka-aterbesok',
          ikon: 'arende.aterbesok' as const,
          text: 'Boka återbesök',
          beskrivning: 'Flytta ärendet till ett framtida datum för uppföljning.',
          onClick: () => setShowRevisitModal(true),
        },
        {
          id: 'delfakturera',
          ikon: 'sok.faktura' as const,
          text: 'Delfakturera',
          beskrivning: avtalsbesok
            ? 'Bockas i när du bokar återbesöket. Gäller bara det som är tillagt utöver avtalet, själva besöket faktureras inte.'
            : 'Bockas i när du bokar återbesöket. Visas när ärendet har tillagda artiklar med inköpskostnad.',
          villkorText: 'Bara tillsammans med ett återbesök',
          onClick: () => setShowRevisitModal(true),
        },
        {
          id: 'besokshistorik',
          ikon: 'allman.historik' as const,
          text: 'Besökshistorik',
          beskrivning: 'Besök, återbesök och fakturor i ärendet, och kundens tidigare ärenden.',
          onClick: () => setShowVisitHistoryPanel(true),
        },
      ] : [],
    },
    {
      id: 'nytt-arende',
      rubrik: 'Nytt ärende från det här',
      val: !isCustomerView ? [
        {
          id: 'kopiera',
          ikon: 'allman.plus' as const,
          text: 'Kopiera ärende',
          beskrivning: 'Nytt problem hos samma kund (annat skadedjur).',
          onClick: () => setShowFollowUpDialog(true),
        },
        {
          id: 'duplicera',
          ikon: 'rapport.kopia' as const,
          text: 'Duplicera ärende',
          beskrivning: 'Skapa en kopia och välj vad som följer med.',
          onClick: () => setShowDuplicateDialog(true),
        },
      ] : [],
    },
    {
      id: 'offert',
      rubrik: 'Offert',
      val: visaDokumentVal ? [{
        id: 'skapa-offert',
        ikon: 'dok.offert' as const,
        text: 'Skapa offert via Oneflow',
        beskrivning: isMultisiteCustomer
          ? selectedRecipient
            ? `Offerten skickas till ${selectedRecipient.label.toLowerCase()}`
            : 'Välj mottagare för att fortsätta'
          : 'Öppnar Oneflow med förifyllda kunduppgifter',
        disabled: isMultisiteCustomer && !selectedRecipient,
        onClick: () => { void handleGenerateQuote() },
        extra: isMultisiteCustomer ? (
          loadingRecipients ? (
            <p className="text-sm text-slate-400">Laddar mottagare...</p>
          ) : getRecipientOptions().length === 0 ? (
            <p className="text-sm text-slate-400">Inga mottagare tillgängliga.</p>
          ) : (
            <div role="radiogroup" aria-label="Vem ska motta offerten?" className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-slate-400">Vem ska motta offerten?</p>
              {getRecipientOptions().map(opt => (
                <button
                  key={opt.role}
                  type="button"
                  role="radio"
                  aria-checked={selectedRecipient?.role === opt.role}
                  onClick={() => setSelectedRecipient(opt)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-left text-sm transition-colors ${
                    selectedRecipient?.role === opt.role ? 'border-2 border-[#20c58f] text-white' : 'border border-slate-600 text-slate-300 hover:border-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )
        ) : undefined,
      }] : [],
    },
    {
      id: 'kontakt',
      rubrik: 'Kontakt och plats',
      val: [
        ...(showCommunication ? [{
          id: 'kommunikation',
          ikon: 'kontakt.mote' as const,
          text: 'Kommunikation',
          beskrivning: 'Intern chatt om ärendet med kontoret och andra tekniker.',
          onClick: () => setShowCommunicationPanel(true),
        }] : []),
        ...(formData.address ? [{
          id: 'kartor',
          ikon: 'falt.navigera' as const,
          text: 'Öppna adressen i kartor',
          beskrivning: formData.address,
          onClick: () => { window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formData.address)}`, '_blank', 'noopener,noreferrer') },
        }] : []),
        ...(formData.contact_phone ? [{
          id: 'ring',
          ikon: 'kontakt.telefon' as const,
          text: `Ring ${formData.contact_person || 'kontaktpersonen'}`,
          beskrivning: formData.contact_phone,
          onClick: () => { window.location.href = `tel:${formData.contact_phone.replace(/\s/g, '')}` },
        }] : []),
      ],
    },
    {
      id: 'arendet',
      rubrik: 'Ärendet',
      val: [
        {
          id: 'alla-uppgifter',
          ikon: 'falt.uppgifter' as const,
          text: 'Alla uppgifter',
          beskrivning: `Den vanliga flikvyn med Ärende, Utförande${!isCustomerView ? ' och Ekonomi' : ''}. Allt som sparas där syns i stegen.`,
          onClick: () => { setVisning('flikar'); rullaUpp() },
        },
        ...(!isCustomerView ? [{
          id: 'status',
          ikon: 'arende.status' as const,
          text: 'Ändra status',
          beskrivning: `Nu ${formData.status}. Statusstegen visas överst i Alla uppgifter. Spara efter bytet.`,
          onClick: () => { setVisning('flikar'); rullaUpp() },
        }] : []),
        ...(isDecommissionCase && !isCustomerView ? [{
          id: 'avetablering',
          ikon: 'bokning.avetablering' as const,
          text: 'Gå till avetablering',
          beskrivning: 'Sista kontrollen med åtgång och upphämtningen av stationerna, i steget Arbetet.',
          onClick: gaTillAvetablering,
        }] : []),
        ...(isEstablishment && (profile?.role === 'technician' || nyArbetsvy) ? [{
          id: 'utplacering',
          ikon: 'bokning.etablering' as const,
          text: 'Gå till utplacering',
          beskrivning: 'Placera ut stationer hos kunden på sidan Utrustning.',
          onClick: gaTillUtplacering,
        }] : []),
        ...(isInspection && (profile?.role === 'technician' || profile?.role === 'admin' || profile?.is_admin) ? [{
          id: 'inspektion',
          ikon: 'station.runda' as const,
          text: 'Gå till inspektion',
          beskrivning: 'Kontrollrundan på egen sida. Samma kontroll som i steget Arbetet.',
          onClick: gaTillInspektion,
        }] : []),
      ],
    },
    {
      id: 'ta-bort',
      rubrik: 'Ta bort',
      val: !isCustomerView ? [{
        id: 'radera',
        ikon: 'allman.radera' as const,
        text: 'Radera ärende',
        beskrivning: 'Frågar en gång till innan ärendet tas bort.',
        fara: true,
        onClick: () => setShowDeleteDialog(true),
      }] : [],
    },
  ]

  // Tre snabbval i Bedömning som fyller i båda fälten; de går att justera nedanför
  const bedomningSnabbval = [
    { id: 'kontroll', rubrik: 'Under kontroll', text: 'Ingen eller låg förekomst. Ingen åtgärd krävs av kunden.', pest: 1, rating: 2, punkt: 'bg-emerald-400' },
    { id: 'bevakas', rubrik: 'Behöver bevakas', text: 'Måttlig förekomst eller något som kräver uppmärksamhet.', pest: 2, rating: 3, punkt: 'bg-amber-400' },
    { id: 'atgard', rubrik: 'Åtgärd krävs', text: 'Hög förekomst eller allvarligt läge. Kunden kvitterar bedömningen.', pest: 3, rating: 4, punkt: 'bg-red-500' },
  ]

  const stegKnappKlass = 'min-h-[48px] px-4 rounded-xl border border-slate-600 bg-slate-800/60 text-white text-[15px] font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors'

  return (
    <Modal
      isOpen={isOpen}
      onClose={forsokStang}
      title={modalTitle}
      subtitle={modalSubtitle}
      size="full"
      footer={stegLage ? stegFooter : modalFooter}
      preventClose={true}
      allowBackdropClose={!loading}
      usePortal={true}
      className="scroll-smooth"
      mobilHelskarm={nyArbetsvy}
      headerActions={nyArbetsvy ? nyttHuvud : !isCustomerView ? (
        <div className="flex items-center gap-1.5">
          {documentActions}
          {/* Återbesök/Kopiera-ikon */}
          <button
            type="button"
            onClick={() => setShowActionDialog(true)}
            className="p-2 text-slate-400 hover:text-teal-400 hover:bg-teal-500/20 rounded-lg transition-all duration-200"
            title="Boka återbesök eller kopiera ärende"
          >
            <SvgIcon name="arende.aterbesok" size={20} />
          </button>
          {/* Besökshistorik */}
          <button
            type="button"
            onClick={() => setShowVisitHistoryPanel(true)}
            className="p-2 text-slate-400 hover:text-teal-400 hover:bg-teal-500/20 rounded-lg transition-all duration-200"
            title="Visa besökshistorik"
          >
            <History className="w-5 h-5" />
          </button>
          {/* Kommunikation */}
          {showCommunication && (
            <button
              type="button"
              onClick={() => setShowCommunicationPanel(true)}
              className="p-2 text-slate-400 hover:text-purple-400 hover:bg-purple-500/20 rounded-lg transition-all duration-200"
              title="Öppna intern kommunikation"
            >
              <MessageSquare className="w-5 h-5" />
            </button>
          )}
        </div>
      ) : undefined}
    >
      {/* Status-stepper — ersätter den gamla status-selecten fullständigt.
          Nya arbetsvyn: visas i flikvyn (Alla uppgifter), inte i stegflödet */}
      {!stegLage && (
      <CaseStatusStepper
        status={formData.status}
        statuses={statusOptions}
        onChange={(s) => {
          // Samma spärr som spara: beskedet direkt när Avslutat väljs
          const avslutsvag = s === 'Avslutat' && localCaseData?.status !== 'Avslutat'
            ? statusAvslutSparr({ serviceType: localCaseData?.service_type ?? caseData?.service_type, profil: profile, nyArbetsvy })
            : null
          if (avslutsvag) {
            toast.error(avslutsvag, { id: 'avslut-via-status', duration: 8000 })
            return
          }
          setFormData(prev => ({ ...prev, status: s }))
        }}
        disabled={isCustomerView}
        stepDates={[
          caseData?.created_at || caseData?.created_date,
          formData.scheduled_start ? formData.scheduled_start.toISOString() : null,
          formData.completed_date
        ]}
      />
      )}

      {/* Nya arbetsvyn: stegraden i stället för flikraden */}
      {stegLage && (
        <StegRad steg={stegLista} aktivt={aktivtSteg} onValj={gaTillSteg} hinder={hinderSteg} />
      )}

      {/* Flikrad — panelerna avmonteras ALDRIG vid flikbyte, de göms med display:none */}
      {!stegLage && (
      <div className="sticky top-0 z-10 flex gap-1 px-4 py-2 bg-slate-900/95 backdrop-blur-xl border-b border-slate-700/50">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors duration-200 ${
              activeTab === tab.id
                ? 'bg-[#20c58f]/15 text-[#20c58f] border-[#20c58f]/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 border-transparent'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
          </button>
        ))}
      </div>
      )}

      <div ref={nyArbetsvy ? innehallRef : undefined} className={stegLage ? 'p-4 flex flex-col gap-3' : 'p-4'}>
        {/* ═══ Nya arbetsvyn: stegens rubriker och hjälptexter (bara stegflödet) ═══ */}
        {nyArbetsvy && (
          <>
            <div className={stegBlock('framme')}>
              <HjalpText id="steg-framme" rubrik="Är du framme hos kunden?">
                {arKollega
                  ? 'Du är inte tilldelad ärendet. Du kan läsa det och svara i kommunikationen, men ärendet sköts av den som har det.'
                  : 'Tryck på den gröna knappen när du står på plats. Kontrollera kontakten.'}
              </HjalpText>
              {(formData.address || formData.contact_phone) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {formData.address && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formData.address)}`}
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
              {isInspection ? (
                <HjalpText id="steg-arbete-station" rubrik="Kontrollera stationerna">
                  Tryck på en station på kartan eller i listan, eller starta en runda så tar appen dem i nummerordning. Alla stationer måste vara kontrollerade innan besöket kan klarmarkeras. Klarmarkera gör du med den stora knappen överst i kontrollen nedanför. Den fylls i takt med stationerna, ute och inne, och blir grön när alla är klara.
                </HjalpText>
              ) : isEstablishment ? (
                <HjalpText id="steg-arbete-etablering" rubrik="Placera ut stationerna">
                  Utplaceringen görs på sidan Stationer. När du trycker Färdig med etablering där avslutas ärendet.
                </HjalpText>
              ) : (
                <HjalpText id="steg-arbete" rubrik="Vad ska göras?">
                  Uppdraget står i beskrivningen. Välj tjänsten och fyll i märkningen om kunden kräver den.
                </HjalpText>
              )}
            </div>

            <div className={stegBlock('bedomning')}>
              <HjalpText
                id="steg-bedomning"
                rubrik="Hur är läget hos kunden?"
                hoger={
                  <button type="button" onClick={() => nastaSteg && gaTillSteg(nastaSteg.id)} className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#20c58f] hover:bg-slate-800 transition-colors">
                    Hoppa över
                  </button>
                }
              >
                Valfritt steg. Fyll i om du har en samlad bild av läget. Återstår arbete hoppar du över steget, ärendet kan stängas ändå.
              </HjalpText>
              {!isCustomerView && (
                <div role="radiogroup" aria-label="Hur är läget hos kunden?" className="flex flex-col gap-2">
                  {bedomningSnabbval.map(alt => {
                    const vald = formData.pest_level === alt.pest && formData.problem_rating === alt.rating
                    return (
                      <button
                        key={alt.id}
                        type="button"
                        role="radio"
                        aria-checked={vald}
                        onClick={() => setFormData(prev => ({ ...prev, pest_level: alt.pest, problem_rating: alt.rating }))}
                        className={`min-h-[64px] p-3 rounded-2xl flex items-center gap-3 text-left transition-colors ${
                          vald ? 'border-2 border-[#20c58f] bg-[#20c58f]/10' : 'border border-slate-600 bg-slate-800/40 hover:border-slate-400'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full flex-shrink-0 ${alt.punkt}`} aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block text-[15px] font-semibold text-white">{alt.rubrik}</span>
                          <span className="block text-sm text-slate-400">{alt.text}</span>
                        </span>
                      </button>
                    )
                  })}
                  <p className="text-sm text-slate-400">Valet fyller i förekomst och problemnivå. Justera dem och skriv rekommendationer nedanför.</p>
                </div>
              )}
            </div>

            <div className={stegBlock('foton')}>
              <HjalpText id="steg-foton" rubrik="Foton och preparat">
                Fotografera det kunden behöver åtgärda och lägg in preparat du har använt. Preparat från stationsplaceringen finns redan med och ska inte läggas in igen.{!isEstablishment && !isDecommissionCase && ' Använde du inget preparat kryssar du i Inget preparat använt, annars går ärendet inte att avsluta.'}
              </HjalpText>
            </div>

            <div className={stegBlock('rapport')}>
              {isInspection ? (
                <HjalpText id="steg-rapport-station" rubrik="Rapport">
                  Kontrollrapporten visas här när kontrollrundan är avslutad. Där laddar du ned den som PDF eller Excel och skickar den till kunden. Arbetsrapporten skrivs automatiskt med antalet stationer och din Kommentar från tekniker.
                </HjalpText>
              ) : isEstablishment ? (
                <HjalpText id="steg-rapport-etablering" rubrik="Rapport">
                  Arbetsrapporten skrivs automatiskt när du trycker Färdig med etablering: antalet utplacerade stationer och din Kommentar från tekniker.
                </HjalpText>
              ) : (
                <HjalpText id="steg-rapport" rubrik="Rapport">
                  Skriv vad du gjorde. Rapporten skickas inte av sig själv, ladda ned den eller skicka den med knapparna längst ner i steget.
                </HjalpText>
              )}
            </div>

            <div className={stegBlock('pris')}>
              {avtalsbesok ? (
                <HjalpText id="steg-pris-avtal" rubrik="Utöver avtalet">
                  {isEstablishment ? 'Etableringen' : 'Besöket'} ingår i kundens avtal och faktureras inte. Lägg bara till det kunden har beställt utöver avtalet, till exempel extra material eller arbete.
                  {isInspection && ' Tilläggsstationer sköts i kontrollrundan, inte här.'}
                  {isEstablishment && ' Tilläggsstationer som du sätter ut utöver avtalet räknas när du trycker Färdig i utplaceringen och faktureras då.'}
                </HjalpText>
              ) : (
                <HjalpText id="steg-pris" rubrik="Pris och fakturering">
                  Lägg in tjänster och artiklar som gick åt. Prisguiden visar inköpspris och marginal. Raderna faktureras när ärendet stängs. Provisionen fördelar du längst ner.
                </HjalpText>
              )}
            </div>
          </>
        )}

        {/* ═══ Flik: Ärende ═══ */}
        <div className={stegLage ? 'contents' : activeTab === 'arende' ? 'space-y-3' : 'hidden'}>
          {/* Ärendeinformation - Beskrivning */}
          {iSteg(['arbete'], (
          <CaseModalSection icon={FileText} iconClassName="text-sky-400" title="Ärendeinformation">
            <textarea
              value={formData.description}
              onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
              rows={2}
              className="w-full px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              disabled={isCustomerView}
            />
          </CaseModalSection>
          ))}

          {/* 🧾 Märkning faktura (alltid synlig) + 🏷️ Ärendemärkning (kundinställning) */}
          {iSteg(['arbete'], (
          <CaseModalSection icon={Receipt} iconClassName="text-amber-400" title="Ärendemärkning">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                type="text"
                label="Märkning faktura"
                value={formData.invoice_marking}
                onChange={(e) => setFormData(prev => ({ ...prev, invoice_marking: e.target.value }))}
                disabled={isCustomerView}
                helperText="Visas som Er referens på merförsäljningsfakturan"
              />
              {(customerData?.work_order_number_enabled || formData.work_order_number) && (
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Arbetsorder nr</label>
                  <input
                    type="text"
                    value={formData.work_order_number}
                    onChange={(e) => setFormData(prev => ({ ...prev, work_order_number: e.target.value }))}
                    disabled={isCustomerView}
                    className="w-full px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                  />
                </div>
              )}
              {(customerData?.work_object_enabled || formData.work_object) && (
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Objekt</label>
                  <input
                    type="text"
                    value={formData.work_object}
                    onChange={(e) => setFormData(prev => ({ ...prev, work_object: e.target.value }))}
                    disabled={isCustomerView}
                    className="w-full px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                  />
                </div>
              )}
              {(customerData?.room_number_enabled || formData.room_number) && (
                <RoomNumberFields
                  value={formData.room_number}
                  onChange={(v) => setFormData(prev => ({ ...prev, room_number: v }))}
                  disabled={isCustomerView}
                />
              )}
            </div>
          </CaseModalSection>
          ))}

          {/* Kontakt vid besök — fälten från det gamla kundinformationskortet */}
          {iSteg(['framme'], customerData && (
            <CaseModalSection icon={User} iconClassName="text-cyan-400" title="Kontakt vid besök">
              {/* Adress - klickbar maps-länk */}
              {formData.address && (
                <div className="mb-2">
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formData.address)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm text-white hover:text-[#20c58f] transition-colors"
                  >
                    <MapPin className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                    {formData.address}
                  </a>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={formData.contact_person}
                  onChange={(e) => setFormData(prev => ({ ...prev, contact_person: e.target.value }))}
                  placeholder="Namn"
                  className="px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                  disabled={isCustomerView}
                />
                <input
                  type="tel"
                  value={formData.contact_phone}
                  onChange={(e) => setFormData(prev => ({ ...prev, contact_phone: e.target.value }))}
                  placeholder="Telefon"
                  className="px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                  disabled={isCustomerView}
                />
                <input
                  type="email"
                  value={formData.contact_email}
                  onChange={(e) => setFormData(prev => ({ ...prev, contact_email: e.target.value }))}
                  placeholder="E-post"
                  className="px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                  disabled={isCustomerView}
                />
              </div>
            </CaseModalSection>
          ))}

          {/* Tekniker-tilldelning (upp till 3) */}
          {iSteg([], !isCustomerView && (
            <CaseModalSection icon={Users} iconClassName="text-teal-400" title="Tekniker">
              <div className="flex items-center gap-1.5">
                {([
                  { key: 'primary_technician_id' as const, label: 'Primär' },
                  { key: 'secondary_technician_id' as const, label: 'Sekundär' },
                  { key: 'tertiary_technician_id' as const, label: 'Tertiär' },
                ]).map((slot) => {
                  const techId = formData[slot.key] || ''
                  const tech = technicians.find(t => t.id === techId)
                  const initials = tech ? tech.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase() : ''
                  return (
                    <div key={slot.key} className="relative">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                          tech
                            ? 'bg-[#20c58f]/20 border-2 border-[#20c58f]'
                            : 'border-2 border-dashed border-slate-600 hover:border-slate-500'
                        }`}
                        title={tech ? `${tech.name} (${slot.label})` : `${slot.label} tekniker`}
                      >
                        {tech ? (
                          <span className="text-xs font-bold text-[#20c58f]">{initials}</span>
                        ) : (
                          <Plus className="w-3 h-3 text-slate-500" />
                        )}
                      </div>
                      <select
                        value={techId}
                        onChange={(e) => handleTechnicianChange(slot.key.replace('_technician_id', '') as 'primary' | 'secondary' | 'tertiary', e.target.value)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        title={slot.label}
                      >
                        <option value="">Ingen</option>
                        {technicians.map(t => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  )
                })}
              </div>
            </CaseModalSection>
          ))}

          {/* Tjänst */}
          {iSteg(stegForTjanst, (
          <CaseModalSection icon={Wrench} iconClassName="text-orange-400" title="Tjänst">
            <ServiceArticleSelector
                  groupId={formData.service_group_id ?? null}
                  serviceId={formData.service_id ?? null}
                  onGroupChange={async (gid) => {
                    // Sätt bara service_group_id – rensa ALDRIG service_id här.
                    // service_id rensas av ServiceArticleSelector internt via onServiceChange
                    // när användaren aktivt byter grupp i dropdownen.
                    setFormData(prev => ({ ...prev, service_group_id: gid }))
                    if (gid) {
                      const { data: sg } = await supabase.from('service_groups').select('name').eq('id', gid).single()
                      if (sg?.name) {
                        const { data: ag } = await supabase.from('article_groups').select('id').eq('name', sg.name).maybeSingle()
                        setArticleGroupId(ag?.id ?? null)
                      }
                    } else {
                      setArticleGroupId(null)
                    }
                  }}
                  onServiceChange={(sid, svc) => {
                    setFormData(prev => ({ ...prev, service_id: sid }))
                    setServiceArticle(svc)
                  }}
              disabled={isCustomerView}
              bookingOnly
            />
            {!formData.service_id && formData.pest_type && (
              <p className="mt-1 text-xs text-slate-500">Befintlig: {formData.pest_type}</p>
            )}
          </CaseModalSection>
          ))}

          {/* Schemaläggning */}
          {iSteg([], (
          <CaseModalSection icon={Calendar} iconClassName="text-blue-400" title="Schemaläggning - Ankomsttid">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Från tid
                    </label>
                    <DatePicker
                      selected={formData.scheduled_start}
                      onChange={(date) => handleDateChange(date, 'scheduled_start')}
                      locale="sv"
                      showTimeSelect
                      timeFormat="HH:mm"
                      timeIntervals={15}
                      dateFormat="yyyy-MM-dd HH:mm"
                      timeCaption="Tid"
                      placeholderText="Välj från-tid..."
                      isClearable
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Till tid
                    </label>
                    <DatePicker
                      selected={formData.scheduled_end}
                      onChange={(date) => handleDateChange(date, 'scheduled_end')}
                      locale="sv"
                      showTimeSelect
                      timeFormat="HH:mm"
                      timeIntervals={15}
                      dateFormat="yyyy-MM-dd HH:mm"
                      timeCaption="Tid"
                      placeholderText="Välj till-tid..."
                      isClearable
                      minDate={formData.scheduled_start || undefined}
                    />
                  </div>
                </div>
                {tidAndrad && (
                  <div className="mt-3 p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                    <SmsUtskickVal
                      rubrik="Tiden är ändrad. Skicka SMS till kunden?"
                      fotnot="Skickas när du trycker Spara ändringar."
                      val={smsVal}
                      onChange={setSmsVal}
                      caseId={localCaseData?.id}
                      caseKalla="cases"
                      templateSlug="rescheduled"
                      start={formData.scheduled_start}
                      slut={formData.scheduled_end}
                      kontaktnamn={smsKontaktnamn}
                      telefon={smsTelefon}
                      tekniker={formData.primary_technician_name}
                      namn={`ombokning-sms-${localCaseData?.id ?? 'nytt'}`}
                      disabled={loading}
                    />
                  </div>
                )}
                {formData.scheduled_start && formData.scheduled_end && (
                  <div className="mt-2 p-2.5 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                    <p className="text-xs text-blue-300">
                      <Clock className="inline w-3.5 h-3.5 mr-1" />
                      Tekniker anländer: {formData.scheduled_start.toLocaleDateString('sv-SE')} mellan {formData.scheduled_start.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })} - {formData.scheduled_end.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                )}
          </CaseModalSection>
          ))}
        </div>

        {/* ═══ Flik: Utförande ═══ */}
        <div className={stegLage ? 'contents' : activeTab === 'utforande' ? 'space-y-3' : 'hidden'}>
          {/* Arbetstid - tidtagning */}
          {/* Nya arbetsvyn: tiden räknas i bakgrunden och visas inte, varken i stegen eller i flikvyn */}
          {iSteg([], !nyArbetsvy && !isCustomerView && (
            <CaseModalSection icon={Clock} iconClassName="text-purple-400" title="Arbetstid">
                  <div className="flex items-center gap-3">
                    <span className={`text-lg font-bold font-mono ${isTimerRunning ? 'text-green-400' : 'text-white'}`}>
                      {formatTime(formData.time_spent_minutes + sessionMinutes)}
                    </span>
                    <span className="text-xs text-slate-500">
                      {isTimerRunning ? (
                        <span className="text-green-400 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse" />
                          Aktiv
                        </span>
                      ) : formData.time_spent_minutes > 0 ? 'Pausad' : 'Ej påbörjad'}
                    </span>
                    <div className="ml-auto flex items-center gap-1.5">
                      {isTimerRunning ? (
                        <>
                          <Button type="button" variant="warning" size="sm" onClick={handleStopTimer} className="flex items-center gap-1 text-xs px-2.5 py-1">
                            <Pause className="w-3 h-3" />Pausa
                          </Button>
                          <Button type="button" variant="success" size="sm" onClick={handleStopTimer} className="flex items-center gap-1 text-xs px-2.5 py-1">
                            <Save className="w-3 h-3" />Slutför
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button type="button" variant="primary" size="sm" onClick={handleStartTimer} className="flex items-center gap-1 text-xs px-2.5 py-1">
                            <Play className="w-3 h-3" />{formData.time_spent_minutes > 0 ? 'Återuppta' : 'Starta'}
                          </Button>
                          {formData.time_spent_minutes > 0 && (
                            <Button type="button" variant="ghost" size="sm" onClick={handleResetTimer} className="flex items-center gap-1 text-xs px-2 py-1 text-slate-400 hover:text-red-400">
                              <RotateCcw className="w-3 h-3" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
            </CaseModalSection>
          ))}

          {/* Avetablering i gamla vyn: samma kontroll och upphämtning som steget Arbetet */}
          {!nyArbetsvy && isDecommissionCase && visaAvetablering && caseData?.id && caseData.customer_id && avetableringScope && (
            <div className="space-y-3">
              <Suspense fallback={<p className="p-4 text-sm text-slate-400">Laddar avetableringen...</p>}>
                <StationInspectionPanel
                  key={`${caseData.id}-${avetableringNyckel}`}
                  caseId={caseData.id}
                  embedded
                  hideHeader
                  avetablering={avetableringScope}
                  onStationerAndrade={() => setAvetableringListaNyckel(n => n + 1)}
                  beforeComplete={() =>
                    kontrolleraAvslut({ caseId: caseData.id, kalla: 'cases', serviceType: 'decommission' })
                      .then(h => h.filter(x => x.id !== 'stationer-okontrollerade').map(x => x.text))
                  }
                  onCompleted={async () => {
                    if (isTimerRunning) await handleStopTimer()
                    await refreshCaseData()
                    onSuccess?.()
                  }}
                />
                <AvetableringPanel
                  caseId={caseData.id}
                  customerId={caseData.customer_id}
                  scope={avetableringScope}
                  technicianId={profile?.technician_id ?? caseData.primary_technician_id ?? null}
                  technicianName={caseData.primary_technician_name ?? null}
                  lasEndast={(formData.status || '').toLowerCase().includes('avslutat')}
                  onAndrad={() => setAvetableringNyckel(n => n + 1)}
                  laddaOmNyckel={avetableringListaNyckel}
                />
              </Suspense>
            </div>
          )}

          {/* Arbetsrapport */}
          {iSteg(['rapport'], (
          <CaseModalSection icon={FileText} iconClassName="text-purple-400" title="Arbetsrapport">
            {/* Kontroller och etableringar i nya vyn (2026-10-26): teknikern skriver
                Kommentar från tekniker i kontrollrundan eller när etableringen avslutas.
                Arbetsrapporten skrivs automatiskt vid avslutet och visas här som läsbar text. */}
            {nyArbetsvy && (isInspection || isEstablishment || isDecommissionCase) ? (
              formData.work_report?.trim() ? (
                <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{formData.work_report}</p>
              ) : (
                <p className="text-sm text-slate-400">
                  Skrivs automatiskt när {isInspection || isDecommissionCase ? 'kontrollen klarmarkeras' : 'etableringen avslutas'}: antalet stationer och din Kommentar från tekniker.
                </p>
              )
            ) : (
            <textarea
              value={formData.work_report}
              onChange={(e) => setFormData(prev => ({ ...prev, work_report: e.target.value }))}
              rows={4}
              placeholder="Beskriv utfört arbete..."
              className="w-full px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              disabled={isCustomerView}
            />
            )}
            {utkast.aterstalltTid && !isCustomerView && (
              <UtkastNotis
                tid={utkast.aterstalltTid}
                onSlang={() => setFormData(prev => ({ ...prev, work_report: utkast.slang() }))}
              />
            )}
          </CaseModalSection>
          ))}

          {/* Kontrollrapport — visas bara när ärendet har en avslutad inspektionssession.
              Ligger i Utförande eftersom rapporten är resultatet av kontrollrundan;
              kunden hämtar samma rapport själv under Kontrollrapporter i portalen. */}
          {iSteg(['rapport'], caseData?.id && !isCustomerView && (
            <InspectionReportSection
              caseId={caseData.id}
              caseNumber={formData.case_number}
              fallbackEmail={customerData?.contact_email || formData.contact_email}
              fallbackContactName={customerData?.contact_person || formData.contact_person}
              uppdateraNyckel={kontrollNyckel}
            />
          ))}

          {/* Specialrapport: fri rapport kopplad till ärendet (3.50.0) */}
          {iSteg(['rapport'], caseData?.id && !isCustomerView && (
            <CaseSpecialReportsSection
              caseId={caseData.id}
              caseType="contract"
              caseNumber={formData.case_number}
              osparat={{
                finns: () => harOsparat() || hasPendingImageChanges,
                spara: async () => {
                  await handleSubmit()
                  return sparatOkRef.current
                },
              }}
            />
          ))}

          {/* Bilder sektion — inte för stationskontroll (foton tas per station i kontrollrundan) */}
          {iSteg(['foton'], caseData?.id && !isInspection && (
            <CaseModalSection icon={ImageIcon} iconClassName="text-cyan-400" title="Bilder">
              <CaseImageGallery
                ref={imageGalleryRef}
                caseId={caseData.id}
                caseType="contract"
                canDelete={!isCustomerView}
                canEdit={!isCustomerView}
                refreshTrigger={imageRefreshTrigger}
                showCategories={true}
                draftMode={false}
                immediateUpload={true}
                userId={profile?.id}
                onPendingChangesUpdate={setHasPendingImageChanges}
              />
            </CaseModalSection>
          ))}

          {/* Använda preparat - inte för stationskontroll (preparat per station i kontrollrundan).
              Extrabesök visar den för alla tjänster, även inspektion: ärendet avslutas inte
              utan preparat eller krysset Inget preparat använt (2026-12-14) */}
          {iSteg(['foton'], caseData?.id && !isInspection && (
            <CasePreparationsSection
              caseId={caseData.id}
              caseType="contract"
              serviceGroupId={formData.service_group_id || null}
              serviceType={formData.service_type || caseData?.service_type || null}
              technicianId={formData.primary_technician_id || null}
              technicianName={formData.primary_technician_name || null}
              isReadOnly={isCustomerView}
            />
          ))}

          {/* Bedömning & Rekommendationer - inte för etablering eller stationskontroll
              (kontrollresultat rapporteras per station i kontrollrundan → /organisation) */}
          {iSteg(['bedomning'], caseData.customer_id && !isEstablishment && !isInspection && (
            <CaseModalSection icon={AlertTriangle} iconClassName="text-amber-400" title="Bedömning & Rekommendationer">

                  {!isCustomerView ? (
                    <div className="space-y-3">
                      {/* Assessment Grid */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {/* Pest Level Assessment */}
                        <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                          <label className="block text-xs font-medium text-slate-400 mb-2">
                            Skadedjursnivå (0-3)
                          </label>
                          <div className="grid grid-cols-4 gap-2">
                            {[
                              { value: 0, label: 'Ingen', tone: 'emerald' },
                              { value: 1, label: 'Låg', tone: 'emerald' },
                              { value: 2, label: 'Måttlig', tone: 'amber' },
                              { value: 3, label: 'Hög', tone: 'red' }
                            ].map(level => (
                              <button
                                key={level.value}
                                type="button"
                                onClick={() => setFormData(prev => ({ ...prev, pest_level: level.value }))}
                                className={segmentClass(formData.pest_level === level.value, level.tone)}
                              >
                                <div className="font-bold text-lg">{level.value}</div>
                                <div className="text-xs leading-tight">{level.label}</div>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Problem Rating Assessment */}
                        <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                          <label className="block text-xs font-medium text-slate-400 mb-2">
                            Övergripande problembild (1-5)
                          </label>
                          <div className="grid grid-cols-5 gap-1.5">
                            {[
                              { value: 1, label: 'Utmärkt', tone: 'emerald' },
                              { value: 2, label: 'Bra', tone: 'emerald' },
                              { value: 3, label: 'OK', tone: 'amber' },
                              { value: 4, label: 'Allvarligt', tone: 'red' },
                              { value: 5, label: 'Kritiskt', tone: 'red' }
                            ].map(rating => (
                              <button
                                key={rating.value}
                                type="button"
                                onClick={() => setFormData(prev => ({ ...prev, problem_rating: rating.value }))}
                                className={segmentClass(formData.problem_rating === rating.value, rating.tone)}
                              >
                                <div className="font-bold text-lg">{rating.value}</div>
                                <div className="text-xs leading-tight">{rating.label}</div>
                              </button>
                            ))}
                          </div>
                          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                            1-2: Inga åtgärder • 3: Övervakning • 4-5: Kundengagemang krävs
                          </p>
                        </div>
                      </div>

                      {/* Dynamic Assessment Status */}
                      {(formData.pest_level !== undefined || formData.problem_rating !== undefined) && (
                        <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                          <div className="flex items-center justify-between gap-3 flex-wrap">
                            <span className="text-xs font-medium text-slate-400">
                              Automatisk statusbedömning
                            </span>
                            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border ${
                              isCriticalAssessment
                                ? 'bg-red-500/20 text-red-400 border-red-500/30'
                                : isWarningAssessment
                                ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                            }`}>
                              {isCriticalAssessment
                                ? <AlertCircle className="w-4 h-4 flex-shrink-0" />
                                : isWarningAssessment
                                ? <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                                : <CheckCircle2 className="w-4 h-4 flex-shrink-0" />}
                              <span>
                                {isCriticalAssessment
                                  ? 'Kritisk - omedelbar åtgärd'
                                  : isWarningAssessment
                                  ? 'Varning - övervakning krävs'
                                  : 'OK - kontrollerad situation'}
                              </span>
                            </div>
                          </div>
                          {isCriticalAssessment && (
                            <div className="mt-2 p-3 bg-red-500/20 border border-red-500/30 rounded-lg">
                              <p className="text-sm text-red-400 flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                                <span>Denna bedömning indikerar att kundens aktiva engagemang krävs för att lösa problemet effektivt.</span>
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Customer Acknowledgment Indicator - endast för kritiska ärenden */}
                      {(formData.pest_level !== undefined && formData.pest_level >= 3 ||
                        formData.problem_rating !== undefined && formData.problem_rating >= 4) && caseData?.id && (
                        <CustomerAcknowledgmentIndicator
                          caseId={caseData.id}
                          pestLevel={formData.pest_level}
                          problemRating={formData.problem_rating}
                        />
                      )}

                      {/* Context-Aware Quick Recommendations */}
                      <div>
                        <label className="text-xs font-medium text-slate-400 mb-2 flex items-center gap-1.5">
                          <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                          Kontextanpassade rekommendationer
                        </label>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                          {/* Context-aware recommendations based on assessment */}
                          {isCriticalAssessment ? (
                            // Critical status recommendations
                            <>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🔴 AKUT: Omedelbar åtgärd krävs - kontakta oss inom 24h vid förvärring.'
                                }))}
                                className={quickRecClass}
                              >
                                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                                Akut åtgärd
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '📋 Kunden måste implementera föreslagna åtgärder omedelbart för att förhindra spridning.'
                                }))}
                                className={quickRecClass}
                              >
                                <ClipboardList className="w-3.5 h-3.5 flex-shrink-0" />
                                Kundåtgärd
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🔄 Daglig uppföljning rekommenderas tills situationen är under kontroll.'
                                }))}
                                className={quickRecClass}
                              >
                                <RotateCcw className="w-3.5 h-3.5 flex-shrink-0" />
                                Daglig kontroll
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🛡️ Förstärkt skyddsplan krävs - vi föreslår omfattande åtgärdsprogram.'
                                }))}
                                className={quickRecClass}
                              >
                                <Shield className="w-3.5 h-3.5 flex-shrink-0" />
                                Förstärkt skydd
                              </button>
                            </>
                          ) : isWarningAssessment ? (
                            // Warning status recommendations
                            <>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🟡 ÖVERVAKNING: Situation kräver regelbunden uppföljning inom 1-2 veckor.'
                                }))}
                                className={quickRecClass}
                              >
                                <Eye className="w-3.5 h-3.5 flex-shrink-0" />
                                Övervakning
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '📅 Uppföljningsbesök rekommenderas inom 2-4 veckor för kontroll.'
                                }))}
                                className={quickRecClass}
                              >
                                <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                                Uppföljning
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🔧 Förebyggande åtgärder rekommenderas för att undvika framtida problem.'
                                }))}
                                className={quickRecClass}
                              >
                                <Wrench className="w-3.5 h-3.5 flex-shrink-0" />
                                Förebyggande
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '📋 Kunden bör vara uppmärksam på tidiga varningstecken och rapportera förändringar.'
                                }))}
                                className={quickRecClass}
                              >
                                <Eye className="w-3.5 h-3.5 flex-shrink-0" />
                                Tidig upptäckt
                              </button>
                            </>
                          ) : (
                            // Good status recommendations
                            <>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🟢 UTMÄRKT: Situationen är under kontroll - fortsätt med befintligt underhåll.'
                                }))}
                                className={quickRecClass}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                                Bibehåll status
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🛡️ Regelbundet underhåll krävs för att bibehålla den höga skyddsnivån.'
                                }))}
                                className={quickRecClass}
                              >
                                <Shield className="w-3.5 h-3.5 flex-shrink-0" />
                                Rutinunderhåll
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '📊 Rekommenderar säsongsbaserad kontroll för att upprätthålla skyddet.'
                                }))}
                                className={quickRecClass}
                              >
                                <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                                Säsongskontroll
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ 
                                  ...prev, 
                                  recommendations: (prev.recommendations ? prev.recommendations + '\n\n' : '') + 
                                    '🎯 Befintligt skyddsystem fungerar optimalt - inga ytterligare åtgärder just nu.'
                                }))}
                                className={quickRecClass}
                              >
                                <Star className="w-3.5 h-3.5 flex-shrink-0" />
                                Optimal status
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Professional Recommendations Text Area */}
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Detaljerade rekommendationer till kund
                        </label>
                        <textarea
                          value={formData.recommendations}
                          onChange={(e) => setFormData(prev => ({ ...prev, recommendations: e.target.value }))}
                          rows={5}
                          placeholder="Beskriv detaljerade, professionella rekommendationer baserat på bedömningen..."
                          className="w-full px-3 py-1.5 bg-slate-800/50 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f] leading-relaxed"
                        />
                        <div className="flex items-center justify-between mt-2">
                          <p className="text-xs text-slate-500">
                            Rekommendationerna baseras på trafikljusstatus och visas för kunden som professionella åtgärdsförslag
                          </p>
                          {formData.recommendations && formData.recommendations.length > 200 && (
                            <p className="text-xs text-slate-400">
                              {formData.recommendations.length} tecken
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    // Customer View - Read-only display of assessment and recommendations
                    <div className="space-y-3">
                      {/* Assessment Results Display */}
                      {(formData.pest_level !== undefined || formData.problem_rating !== undefined) && (
                        <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                          <h4 className="text-sm font-semibold text-white mb-3">
                            Professionell bedömning av er situation
                          </h4>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                            {formData.pest_level !== undefined && (
                              <div className="flex items-center gap-3 p-3 bg-slate-800/40 rounded-lg">
                                {formData.pest_level <= 1
                                  ? <CheckCircle2 className="w-6 h-6 text-emerald-400 flex-shrink-0" />
                                  : formData.pest_level === 2
                                  ? <AlertTriangle className="w-6 h-6 text-amber-400 flex-shrink-0" />
                                  : <AlertCircle className="w-6 h-6 text-red-400 flex-shrink-0" />}
                                <div>
                                  <p className="text-sm font-medium text-slate-300">Skadedjursnivå</p>
                                  <p className="text-lg font-bold text-white">
                                    {formData.pest_level === 0 ? 'Ingen förekomst' : 
                                     formData.pest_level === 1 ? 'Låg nivå' : 
                                     formData.pest_level === 2 ? 'Måttlig nivå' : 'Hög nivå/Infestation'}
                                  </p>
                                </div>
                              </div>
                            )}
                            
                            {formData.problem_rating !== undefined && (
                              <div className="flex items-center gap-3 p-3 bg-slate-800/40 rounded-lg">
                                <div className="text-2xl font-bold text-white">{formData.problem_rating}</div>
                                <div>
                                  <p className="text-sm font-medium text-slate-300">Övergripande status</p>
                                  <p className="text-lg font-bold text-white">
                                    {formData.problem_rating === 1 ? 'Utmärkt' :
                                     formData.problem_rating === 2 ? 'Bra' :
                                     formData.problem_rating === 3 ? 'Kräver uppmärksamhet' :
                                     formData.problem_rating === 4 ? 'Allvarligt' : 'Kritiskt'}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                          
                          {/* Overall Status */}
                          <div className={`p-3 rounded-lg border ${
                            isCriticalAssessment
                              ? 'bg-red-500/10 border-red-500/30 text-red-400'
                              : isWarningAssessment
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                          }`}>
                            <p className="font-semibold flex items-center gap-2 text-sm">
                              {isCriticalAssessment
                                ? <AlertCircle className="w-4 h-4 flex-shrink-0" />
                                : isWarningAssessment
                                ? <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                                : <CheckCircle2 className="w-4 h-4 flex-shrink-0" />}
                              {isCriticalAssessment
                                ? 'Kritisk situation - åtgärd krävs omgående'
                                : isWarningAssessment
                                ? 'Varning - övervakning krävs'
                                : 'OK - situation under kontroll'}
                            </p>
                          </div>
                        </div>
                      )}
                      
                      {/* Recommendations Display */}
                      {formData.recommendations && (
                        <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl">
                          <h4 className="text-sm font-semibold text-white mb-2 flex items-center gap-1.5">
                            <Lightbulb className="w-4 h-4 text-amber-400" />
                            Våra professionella rekommendationer för er
                          </h4>
                          <p className="text-slate-300 text-sm leading-relaxed whitespace-pre-line">
                            {formData.recommendations}
                          </p>
                        </div>
                      )}
                      
                      {(!formData.pest_level && !formData.problem_rating && !formData.recommendations) && (
                        <div className="text-center py-4">
                          <ClipboardList className="w-8 h-8 mb-2 mx-auto text-slate-500" />
                          <p className="text-slate-400">Bedömning och rekommendationer kommer att visas här när tekniker har genomfört inspektionen.</p>
                        </div>
                      )}
                    </div>
                  )}
            </CaseModalSection>
          ))}
        </div>

        {/* ═══ Flik: Ekonomi ═══ */}
        <div className={stegLage ? 'contents' : activeTab === 'ekonomi' ? 'space-y-3' : 'hidden'}>
          {/* Utförda tjänster/artiklar för fakturering */}
          {iSteg(['pris'], caseData?.id && !isCustomerView && (
            <div className="p-1 bg-slate-800/30 border border-slate-700 rounded-xl overflow-hidden">
              <CaseServiceSelector
                caseId={caseData.id}
                caseType="contract"
                customerId={caseData.customer_id || undefined}
                technicianId={formData.primary_technician_id || undefined}
                technicianName={formData.primary_technician_name || undefined}
                primaryServiceId={formData.service_id}
                articleGroupId={articleGroupId}
                onChange={handleBillingSummaryChange}
              />
            </div>
          ))}

          {/* Provision sektion */}
          {iSteg(['pris'], caseData?.id && !isCustomerView && !isEstablishment && (
            <CaseModalSection>
              <CommissionSection
                isEligible={commissionEligible}
                onEligibleChange={setCommissionEligible}
                assignedTechnicians={
                  [
                    formData.primary_technician_id && formData.primary_technician_name
                      ? { id: formData.primary_technician_id, name: formData.primary_technician_name }
                      : null,
                    formData.secondary_technician_id && formData.secondary_technician_name
                      ? { id: formData.secondary_technician_id, name: formData.secondary_technician_name }
                      : null,
                    formData.tertiary_technician_id && formData.tertiary_technician_name
                      ? { id: formData.tertiary_technician_id, name: formData.tertiary_technician_name }
                      : null,
                  ].filter(Boolean) as { id: string; name: string }[]
                }
                technicianShares={commissionShares}
                onSharesChange={setCommissionShares}
                deductions={commissionDeductions}
                onDeductionsChange={setCommissionDeductions}
                notes={commissionNotes}
                onNotesChange={setCommissionNotes}
                baseAmount={billingSummary?.subtotal || Number(formData.price) || 0}
                existingPostCount={existingCommissionPosts}
                postsLocked={commissionPostsLocked}
                subcontractorDeduction={billingSummary?.subcontractor_total || 0}
              />
            </CaseModalSection>
          ))}
        </div>

        {/* ═══ Nya arbetsvyn: stegens egna delar längst ner i steget ═══ */}
        {nyArbetsvy && (
          <>
            {/* Arbetet, stationskontroll: samma kontroll som /technician/inspection/:id.
                Monteras när steget öppnats första gången och hålls sedan monterad. */}
            {(isInspection || (isDecommissionCase && avetableringScope)) && caseData?.id && (
              <div className={stegLage && aktivtSteg === 'arbete' ? '-mx-4 border-y border-slate-700/50' : 'hidden'}>
                {arbeteBesokt && (
                  <Suspense fallback={<p className="p-4 text-sm text-slate-400">Laddar stationskontrollen...</p>}>
                    <StationInspectionPanel
                      key={isDecommissionCase ? `${caseData.id}-${avetableringNyckel}` : caseData.id}
                      caseId={caseData.id}
                      embedded
                      hideHeader
                      avetablering={isDecommissionCase ? avetableringScope : null}
                      onStationerAndrade={isDecommissionCase ? () => setAvetableringListaNyckel(n => n + 1) : undefined}
                      beforeComplete={() =>
                        kontrolleraAvslut({ caseId: caseData.id, kalla: 'cases', serviceType: isDecommissionCase ? 'decommission' : 'inspection' })
                          // Stationerna räknar panelen själv (knappen är avstängd tills alla är kontrollerade)
                          .then(h => h.filter(x => x.id !== 'stationer-okontrollerade').map(x => x.text))
                      }
                      onCompleted={async () => {
                        // Klockan startade vid Framme: stoppa den så att tiden sparas på ärendet
                        if (isTimerRunning) await handleStopTimer()
                        await refreshCaseData()
                        setKontrollNyckel(n => n + 1)
                        onSuccess?.()
                        gaTillSteg('klart')
                      }}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {/* Arbetet, avetablering: upphämtning en och en, Saknas och Hämta upp alla */}
            {isDecommissionCase && avetableringScope && caseData?.id && caseData.customer_id && (
              <div className={stegBlock('arbete')}>
                {arbeteBesokt && (
                  <Suspense fallback={<p className="p-4 text-sm text-slate-400">Laddar avetableringen...</p>}>
                    <AvetableringPanel
                      caseId={caseData.id}
                      customerId={caseData.customer_id}
                      scope={avetableringScope}
                      technicianId={profile?.technician_id ?? caseData.primary_technician_id ?? null}
                      technicianName={caseData.primary_technician_name ?? null}
                      lasEndast={(formData.status || '').toLowerCase().includes('avslutat')}
                      onAndrad={() => setAvetableringNyckel(n => n + 1)}
                      laddaOmNyckel={avetableringListaNyckel}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {/* Arbetet, etablering: befintliga Gå till utplacering (samma villkor som sidfoten) */}
            {isEstablishment && (profile?.role === 'technician' || nyArbetsvy) && (
              <div className={stegBlock('arbete')}>
                <button type="button" onClick={gaTillUtplacering} className={stegKnappKlass}>
                  <SvgIcon name="bokning.etablering" size={20} />
                  Gå till utplacering
                </button>
              </div>
            )}

            {/* Rapport: samma handlers som rapportmenyn i huvudet (WorkReportDropdown) */}
            {visaDokumentVal && (
              <div className={stegBlock('rapport')}>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button type="button" onClick={() => { void downloadReport() }} disabled={!canGenerateReport || isGenerating} className={stegKnappKlass}>
                    <SvgIcon name="rapport.ladda" size={20} />
                    Ladda ned
                  </button>
                  <button type="button" onClick={() => { void kundArk.oppna() }} disabled={!canGenerateReport || isGenerating} className={stegKnappKlass}>
                    <SvgIcon name="kontakt.mejl" size={20} />
                    <span className="truncate">Skicka till {formData.contact_person || 'kontaktperson'}</span>
                  </button>
                  <button type="button" onClick={() => { void sendToTechnician() }} disabled={!canGenerateReport || isGenerating} className={stegKnappKlass}>
                    <SvgIcon name="rapport.skicka" size={20} />
                    <span className="truncate">Skicka till {formData.primary_technician_name || 'ansvarig tekniker'}</span>
                  </button>
                </div>
                {!hasContactEmail && (
                  <p className="text-sm text-amber-300">Kontaktpersonen saknar e-post. Lägg till den under Framme innan du skickar rapporten.</p>
                )}
                {!canGenerateReport && (
                  <p className="text-sm text-slate-400">Rapporten kan tas fram när ärendet har en titel.</p>
                )}
                {hasRecentReport && currentReport && (
                  <p className="text-sm text-slate-400">
                    Rapport framtagen {getTimeSinceReport(currentReport)}, version {currentReport.version} av {totalReports}
                    {currentReport.sent_to_customer ? ', skickad till kund' : ''}
                    {currentReport.sent_to_technician ? ', skickad till tekniker' : ''}.
                  </p>
                )}
              </div>
            )}

            {/* Klart */}
            {!isCustomerView && caseData?.id && (
              <div className={stegBlock('klart')}>
                <KlartSteg
                  aktiv={stegLage && aktivtSteg === 'klart'}
                  steg={stegLista}
                  kontroll={kontrollAvslut}
                  onGaTillSteg={gaTillHinder}
                  gaTillText={h => (h.id === 'sluttid-fore-start' ? 'Ändra tiden i Alla uppgifter' : undefined)}
                  onStangHelaArendet={stangHelaArendet}
                  onBaraBesoket={() => { void oppnaAterbesokSteg() }}
                  onSparaUtanAttStanga={sparaUtanAttStanga}
                  harOsparat={() => harOsparat() || hasPendingImageChanges}
                  status={localCaseData?.status || formData.status}
                  arAvslutat={(localCaseData?.status || '').toLowerCase().includes('avslutat')}
                  avslutsdatum={localCaseData?.completed_date || formData.completed_date || null}
                  vadHander={vadHanderVidStang}
                  vadHanderBesok={vadHanderVidBesok}
                  helaArendetText={avtalsbesok
                    ? `Besöket avslutas och får avslutsdatum. Det ingår i kundens avtal och faktureras inte.${utoverAvtaletKr > 0 ? ` ${formateraKr(utoverAvtaletKr)} faktureras utöver avtalet.` : ''}`
                    : undefined}
                  helaArendetViaSteg={isInspection ? {
                    steg: 'arbete',
                    text: `Du stänger besöket med knappen Klarmarkera kontrollen överst i stationskontrollen i steget Arbetet. ${utoverAvtaletText}`,
                  } : isEstablishment ? {
                    steg: 'arbete',
                    text: `Du avslutar etableringen med Färdig i utplaceringen, som du når från steget Arbetet. Där räknas tilläggsstationerna som satts ut, och de faktureras utöver avtalet. Det som ingår i avtalet faktureras inte.`,
                  } : undefined}
                  onHinderChange={setHinderSteg}
                  rapport={isInspection ? kontrollRapport : franArbetsrapport(arbetsrapport, {
                    sort: 'arende',
                    arendenummer: formData.case_number || null,
                    kundEpost: formData.contact_email,
                    kundNamn: formData.contact_person || null,
                    minEpost,
                    minNamn,
                  })}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Nya arbetsvyn: Ärendets verktyg */}
      {nyArbetsvy && (
        <ArendeVerktygArk
          oppen={visaVerktyg}
          onStang={() => setVisaVerktyg(false)}
          underrubrik={[formData.case_number, companyDisplay].filter(Boolean).join(', ')}
          grupper={verktygGrupper}
        />
      )}

      {/* Följeärende-dialog */}
      {showFollowUpDialog && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[10000] p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Plus className="w-5 h-5 text-amber-400" />
              Skapa följeärende
            </h3>

            <p className="text-sm text-slate-400 mb-4">
              Ett följeärende skapas baserat på detta ärende. Kundinformation och tekniker kopieras automatiskt.
            </p>

            {/* Visa information om ursprungsärendet */}
            <div className="bg-slate-700/50 rounded-lg p-3 mb-4">
              <p className="text-xs text-slate-400 mb-1">Ursprungsärende</p>
              <p className="text-sm text-white font-medium">{formData.case_number} - {formData.title || caseData?.title}</p>
            </div>

            {/* Välj skadedjurstyp */}
            <div className="mb-6">
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Skadedjurstyp för följeärendet *
              </label>
              <Select
                value={followUpPestType}
                onChange={setFollowUpPestType}
                placeholder="Välj skadedjurstyp..."
                options={PEST_TYPES.map(p => ({ value: p, label: p }))}
              />
            </div>

            {/* Knappar - MOBILANPASSADE */}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
              <button
                onClick={() => {
                  setShowFollowUpDialog(false)
                  setFollowUpPestType('')
                }}
                disabled={followUpLoading}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2.5 text-sm text-slate-400 hover:text-white border border-slate-600 sm:border-transparent rounded-lg transition-colors active:scale-95"
              >
                Avbryt
              </button>
              <button
                onClick={handleCreateFollowUpCase}
                disabled={!followUpPestType || followUpLoading}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2.5 text-sm bg-amber-500 hover:bg-amber-600 text-[#fff] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 active:scale-95"
              >
                {followUpLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Skapar...
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    Skapa följeärende
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Val-dialog: Återbesök eller Nytt ärende */}
      {showActionDialog && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[10000] flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-teal-400" />
              Vad vill du göra?
            </h3>

            {/* Alternativ 1: Återbesök */}
            <button
              onClick={() => {
                setShowRevisitModal(true)
                setShowActionDialog(false)
              }}
              className="w-full p-4 mb-3 bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/30 rounded-lg text-left transition-colors"
            >
              <div className="flex items-center gap-3">
                <RotateCcw className="w-5 h-5 text-teal-400" />
                <div>
                  <p className="text-white font-medium">Boka återbesök</p>
                  <p className="text-sm text-slate-400">Flytta ärendet till ett framtida datum för uppföljning</p>
                </div>
              </div>
            </button>

            {/* Alternativ 2: Kopiera ärende */}
            <button
              onClick={() => {
                setShowFollowUpDialog(true)
                setShowActionDialog(false)
              }}
              className="w-full p-4 mb-3 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-lg text-left transition-colors"
            >
              <div className="flex items-center gap-3">
                <Plus className="w-5 h-5 text-amber-400" />
                <div>
                  <p className="text-white font-medium">Kopiera ärende</p>
                  <p className="text-sm text-slate-400">Nytt problem hos samma kund (annat skadedjur)</p>
                </div>
              </div>
            </button>

            {/* Alternativ 3: Duplicera ärende */}
            <button
              onClick={() => {
                setShowDuplicateDialog(true)
                setShowActionDialog(false)
              }}
              className="w-full p-4 bg-[#20c58f]/10 hover:bg-[#20c58f]/20 border border-[#20c58f]/30 rounded-lg text-left transition-colors"
            >
              <div className="flex items-center gap-3">
                <Copy className="w-5 h-5 text-[#20c58f]" />
                <div>
                  <p className="text-white font-medium">Duplicera ärende</p>
                  <p className="text-sm text-slate-400">Skapa en kopia och välj vad som följer med</p>
                </div>
              </div>
            </button>

            {/* Avbryt */}
            <button
              onClick={() => setShowActionDialog(false)}
              className="w-full mt-4 py-2 text-slate-400 hover:text-white transition-colors"
            >
              Avbryt
            </button>
          </div>
        </div>
      )}

      {/* Återbesök-modal för kontraktsärenden - MÅSTE renderas INUTI Modal för att visas ovanpå */}
      {showRevisitModal && localCaseData && (
        <RevisitContractModal
          caseData={{
            ...localCaseData,
            case_number: formData.case_number,
            title: formData.title,
            description: formData.description,
            status: formData.status,
            contact_person: formData.contact_person,
            contact_phone: formData.contact_phone,
            contact_email: formData.contact_email,
            pest_type: formData.pest_type,
            address: formData.address,
            scheduled_start: formData.scheduled_start,
            scheduled_end: formData.scheduled_end,
            work_report: formData.work_report,
            customer_id: formData.customer_id,
            // Tiden som just stoppades ligger i formuläret, inte i localCaseData
            time_spent_minutes: formData.time_spent_minutes,
            id: localCaseData.id
          }}
          onSuccess={async (updatedCase) => {
            // Uppdatera lokal data med nya datum från återbesöksbokningen
            setLocalCaseData(updatedCase)
            setFormData(prev => ({
              ...prev,
              scheduled_start: updatedCase.scheduled_start ? new Date(updatedCase.scheduled_start) : prev.scheduled_start,
              scheduled_end: updatedCase.scheduled_end ? new Date(updatedCase.scheduled_end) : prev.scheduled_end,
              status: updatedCase.status || prev.status
            }))
            // Meddela parent att data uppdaterats
            if (onSuccess) onSuccess()
            // Återbesöksrutan stänger sig själv efter bokningen (onClose)
          }}
          onClose={() => setShowRevisitModal(false)}
        />
      )}

      {/* Duplicera-ärende-dialog */}
      {localCaseData && (
        <DuplicateCaseDialog
          isOpen={showDuplicateDialog}
          onClose={() => setShowDuplicateDialog(false)}
          caseData={{
            id: localCaseData.id,
            case_type: 'contract',
            title: formData.title ?? null,
            case_number: formData.case_number ?? null,
            startAt: formData.scheduled_start ? new Date(formData.scheduled_start).toISOString() : null,
            endAt: formData.scheduled_end ? new Date(formData.scheduled_end).toISOString() : null,
          }}
          createdByTechnicianId={profile?.technician_id ?? null}
          createdByTechnicianName={profile?.display_name ?? null}
          onDuplicated={() => {
            setShowDuplicateDialog(false)
            // Uppdatera listan i parent — kopian visas där
            if (onSuccess) onSuccess()
          }}
        />
      )}

      {/* Kommunikations-panel (slide-in från höger) */}
      {/* KRITISKT: Endast för interna användare - ALDRIG för kundvyer */}
      {showCommunication && (
        <CommunicationSlidePanel
          isOpen={showCommunicationPanel}
          onClose={() => setShowCommunicationPanel(false)}
          caseId={caseData?.id || ''}
          caseType={'contract' as CaseType}
          caseTitle={formData.title || caseData?.title || 'Avtalsärende'}
          oneflowContractId={caseData?.oneflow_contract_id || undefined}
          senderEmail={profile?.technicians?.email || undefined}
        />
      )}

      {/* Besökshistorik-panel */}
      {showVisitHistoryPanel && (
        <VisitHistoryPanel
          caseId={caseData?.id || ''}
          caseTitle={formData.title || caseData?.title || 'Avtalsärende'}
          customerId={caseData?.customer_id || null}
          onClose={() => setShowVisitHistoryPanel(false)}
        />
      )}

      <StangOsparatFraga
        isOpen={visaStangFraga}
        onAvbryt={() => setVisaStangFraga(false)}
        onStang={() => { utkast.slang(); setVisaStangFraga(false); void handleClose() }}
        onSpara={async () => {
          const ok = await sparaUtanAttStanga()
          if (ok) { setVisaStangFraga(false); await handleClose() }
          return ok
        }}
      />

      {/* Bekräftelsedialog för radering */}
      {!isCustomerView && (
        <DeleteCaseConfirmDialog
          isOpen={showDeleteDialog}
          onClose={() => setShowDeleteDialog(false)}
          onDeleted={() => {
            // Låt listan/schemat ta bort ärendet direkt, stäng sedan modalen
            const deletedId = caseData?.id
            handleClose();
            if (onDeleted && deletedId) onDeleted(deletedId);
            else if (onSuccess) onSuccess();
          }}
          caseId={caseData?.id || ''}
          caseType="contract"
          caseTitle={formData.title || caseData?.title || 'Namnlöst ärende'}
        />
      )}
      {kundArk.ark}
    </Modal>
  )
}