// src/components/customer/CaseDetailsModal.tsx - Med kunduppgifter för PDF
import { countsAsControl } from '../../shared/avetablering'
import { useEffect, useState, useCallback, type ComponentProps } from 'react'
import AvetableringRapport from './AvetableringRapport'
import { createPortal } from 'react-dom'
import { apiFetch } from '../../lib/api'
import { isDocumentStepStatus } from '../../shared/documentStatus'
import {
  X,
  Calendar,
  Clock,
  User,
  MapPin,
  FileText,
  Images,
  AlertCircle,
  Download,
  Eye,
  Play,
  FileDown,
  Flag,
  Lightbulb,
  Package,
  ChevronDown,
  ChevronUp,
  Camera,
  Loader2
} from 'lucide-react'
import Button from '../ui/Button'
import Card from '../ui/Card'
import LoadingSpinner from '../shared/LoadingSpinner'
import CasePreparationsSection from '../shared/CasePreparationsSection'
import CustomerAssessmentPanel from './CustomerAssessmentPanel'
import CriticalAcknowledgmentBanner from './CriticalAcknowledgmentBanner'
import CloseWarningDialog from './CloseWarningDialog'
import RevisitHistorySection from '../shared/RevisitHistorySection'
import type { RevisitHistoryEntry } from '../shared/RevisitHistorySection'
import CaseJourneyTimeline from './CaseJourneyTimeline'
import TrafficLightBadge from '../organisation/TrafficLightBadge'
import { InspectionPhotoLightbox } from './InspectionPhotoLightbox'
import type { Photo } from './InspectionPhotoLightbox'
import { generatePDFReport } from '../../utils/pdfReportGenerator'
import { generateInspectionPDF, generateInspectionExcel } from '../../services/inspectionReportService'
import { getInspectionPhotoUrl } from '../../services/inspectionSessionService'
import { useInspectionStatusLabels } from '../../hooks/useInspectionStatusLabels'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import { CaseImageService } from '../../services/caseImageService'
import type { CaseImageWithUrl } from '../../services/caseImageService'
import { useAcknowledgment } from '../../hooks/useAcknowledgment'
import { requiresAcknowledgment } from '../../types/acknowledgment'
import toast from 'react-hot-toast'
import EquipmentMap from '../shared/equipment/EquipmentMap'
import { FloorPlanViewer } from '../shared/indoor/FloorPlanViewer'
import { EquipmentService } from '../../services/equipmentService'
import { FloorPlanService } from '../../services/floorPlanService'
import { IndoorStationService } from '../../services/indoorStationService'
import type { EquipmentPlacementWithRelations } from '../../types/database'
import type { FloorPlanWithRelations, IndoorStationWithRelations } from '../../types/indoor'
import { formatQuantityWithUnit, isHourUnit } from '../../shared/serviceUnit'

interface CaseDetailsModalProps {
  caseId: string
  clickupTaskId: string
  isOpen: boolean
  onClose: () => void
  // Fallback-data när clickupTaskId saknas
  fallbackData?: {
    case_number?: string
    title?: string
    pest_type?: string
    status?: string
    pest_level?: number | null
    problem_rating?: number | null
    price?: number | null
    completed_date?: string
    primary_technician_name?: string
    primary_technician_email?: string
    address?: { formatted_address?: string }
    location?: { lat: number; lng: number }
    description?: string
    recommendations?: string | null
    case_type?: 'private' | 'business' | 'contract'
    // Nya fält från cases-tabellen
    work_report?: string
    materials_used?: string
    time_spent_minutes?: number
    service_type?: string
    priority?: string
    work_started_at?: string
    // Filer/foton
    files?: Array<{
      name: string
      url: string
      type: string
      size: number
      uploaded_at: string
    }> | null
    // Trafikljus-metadata
    assessment_date?: string | null
    assessed_by?: string | null
    // Kontaktperson
    contact_person?: string
    contact_email?: string
    contact_phone?: string
    // Kund
    customer_id?: string
    // Datum
    created_at?: string
    updated_at?: string
    start_date?: string      // Privat/företag: timestamptz med tid
    due_date?: string        // Privat/företag: timestamptz med tid
    scheduled_date?: string  // Avtalskunder: endast datum
    // 🏷️ Ärendemärkning (kunder med aktiverad ärendemärkning)
    work_order_number?: string | null
    work_object?: string | null
    room_number?: string | null
  }
}

interface TaskDetails {
  success: boolean
  task_id: string
  task_info: {
    name: string
    status: string
    description: string
    url: string
    created: string
    updated: string
  }
  assignees: Array<{
    name: string
    email: string
  }>
  custom_fields: Array<{
    id: string
    name: string
    type: string
    value: any
    has_value: boolean
    type_config?: {
      options?: Array<{
        id: string
        name: string
        color: string
        orderindex: number
      }>
    }
  }>
  priority?: {
    priority: string
    color: string
  }
}

interface CustomerInfo {
  company_name: string
  org_number: string
  contact_person: string
}

export default function CaseDetailsModal({
  caseId,
  clickupTaskId,
  isOpen,
  onClose,
  fallbackData
}: CaseDetailsModalProps) {
  const [taskDetails, setTaskDetails] = useState<TaskDetails | null>(null)
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [useFallback, setUseFallback] = useState(false)
  const [caseImages, setCaseImages] = useState<CaseImageWithUrl[]>([])
  const [loadingImages, setLoadingImages] = useState(false)
  const [showCloseWarning, setShowCloseWarning] = useState(false)
  const [revisitHistory, setRevisitHistory] = useState<RevisitHistoryEntry[]>([])
  const [visitHistory, setVisitHistory] = useState<Array<{
    id: string
    visit_date: string
    visit_number: number | null
    technician_name: string | null
    work_performed: string | null
    recommendations: string | null
    pest_level: number | null
    time_spent_minutes: number | null
  }>>([])
  const [visitBillingItems, setVisitBillingItems] = useState<Array<{
    visit_number: number
    description: string
    quantity: number
    unit?: string | null
  }>>([])
  const [currentBillingItems, setCurrentBillingItems] = useState<Array<{
    id: string
    description: string
    quantity: number
    unit?: string | null
  }>>([])
  const [currentArticleItems, setCurrentArticleItems] = useState<Array<{
    id: string
    article_name: string | null
    article_code: string | null
    quantity: number
    mapped_service_id: string | null
  }>>([])
  const [placedStations, setPlacedStations] = useState<Array<{
    id: string
    equipment_type: string
    placed_at: string
    comment: string | null
    serial_number: string | null
    photo_path: string | null
    photo_url?: string
    isIndoor?: boolean
  }>>([])
  const [loadingStations, setLoadingStations] = useState(false)
  const [visitPreparations, setVisitPreparations] = useState<Array<{
    name: string
    registration_number: string | null
    quantity: number
    unit: string
  }>>([])
  const [equipmentFull, setEquipmentFull] = useState<EquipmentPlacementWithRelations[]>([])
  const [thisVisitOutdoorIds, setThisVisitOutdoorIds] = useState<Set<string>>(new Set())
  const [thisVisitIndoorIds, setThisVisitIndoorIds] = useState<Set<string>>(new Set())
  const [floorPlansWithStations, setFloorPlansWithStations] = useState<FloorPlanWithRelations[]>([])
  const [totalStationCount, setTotalStationCount] = useState<{ outdoor: number; indoor: number } | null>(null)

  const equipmentTypeLabel = (type: string) => {
    if (type === 'mechanical_trap' || type === 'mekanisk_falla') return 'Mekanisk fälla'
    if (type === 'slagfalla') return 'Slagfälla'
    if (type === 'concrete_station' || type === 'betongstation') return 'Betongstation'
    if (type === 'bait_station') return 'Betesstation'
    return type
  }

  const customerFriendlyServiceName = (name: string) =>
    name === 'Etableringskostnad' ? 'Etablering' : name

  const [inspectionSession, setInspectionSession] = useState<{
    id: string
    status: string
    completed_at: string | null
    total_outdoor_stations: number
    total_indoor_stations: number
    inspected_outdoor_stations: number
    inspected_indoor_stations: number
    notes: string | null
    technician?: { name: string } | null
    activityCount?: number
  } | null>(null)
  const [loadingSession, setLoadingSession] = useState(false)
  const [stationInspections, setStationInspections] = useState<{
    outdoor: any[]
    indoor: any[]
  } | null>(null)
  const [showStationDetails, setShowStationDetails] = useState(false)
  const [inspectionPhotos, setInspectionPhotos] = useState<Photo[]>([])
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState(0)
  const [generatingReport, setGeneratingReport] = useState<'pdf' | 'excel' | null>(null)
  const { profile } = useAuth()
  const { getLabel: getInspStatusLabel, getColor: getInspStatusColor } = useInspectionStatusLabels()

  // Hook för läskvitton
  const {
    acknowledgment,
    loading: acknowledgmentLoading,
    hasAcknowledged,
    acknowledge
  } = useAcknowledgment({
    caseId: caseId,
    userId: profile?.id,
    userEmail: profile?.email,
    userName: profile?.display_name
  })

  // Avgör om ärende kräver bekräftelse
  const currentPestLevel = fallbackData?.pest_level ?? null
  const currentProblemRating = fallbackData?.problem_rating ?? null

  // Kontrollera om situationen har försämrats sedan senaste bekräftelsen
  const hasWorsenedSinceAcknowledgment = acknowledgment && (
    (currentPestLevel ?? 0) > (acknowledgment.pest_level_at_acknowledgment ?? 0) ||
    (currentProblemRating ?? 0) > (acknowledgment.problem_rating_at_acknowledgment ?? 0)
  )

  // Kräv ny bekräftelse om:
  // 1. Kritisk status OCH inte bekräftat
  // 2. Kritisk status OCH situationen har försämrats sedan senaste bekräftelsen
  const needsAcknowledgment = requiresAcknowledgment(currentPestLevel, currentProblemRating) &&
    (!hasAcknowledged || hasWorsenedSinceAcknowledgment)

  // Handle acknowledgment
  const handleAcknowledge = useCallback(async () => {
    try {
      await acknowledge(currentPestLevel, currentProblemRating)
      toast.success('Tack för din bekräftelse!')
    } catch (error) {
      console.error('Error acknowledging case:', error)
      toast.error('Kunde inte spara bekräftelse')
    }
  }, [acknowledge, currentPestLevel, currentProblemRating])

  // Handle close with soft block
  const handleClose = useCallback(() => {
    // Om det krävs bekräftelse och användaren inte har bekräftat, visa varning
    if (needsAcknowledgment && !hasAcknowledged) {
      setShowCloseWarning(true)
    } else {
      onClose()
    }
  }, [needsAcknowledgment, hasAcknowledged, onClose])

  // Bekräfta stängning utan bekräftelse
  const handleConfirmClose = useCallback(() => {
    setShowCloseWarning(false)
    onClose()
  }, [onClose])

  // Gå tillbaka till ärendet
  const handleGoBack = useCallback(() => {
    setShowCloseWarning(false)
  }, [])

  useEffect(() => {
    if (isOpen) {
      // Hämta bilder för alla ärenden
      fetchCaseImages()
      // Hämta återbesökshistorik
      fetchRevisitHistory()
      // Hämta per-besökshistorik
      fetchVisitHistory()

      // Hämta inspektionssession om det är ett inspection-ärende
      if (countsAsControl(fallbackData?.service_type) && caseId) {
        setLoadingSession(true)
        setInspectionSession(null)
        setStationInspections(null)
        setInspectionPhotos([])
        supabase
          .from('station_inspection_sessions')
          .select('id, status, completed_at, total_outdoor_stations, total_indoor_stations, inspected_outdoor_stations, inspected_indoor_stations, notes, technician:technicians(name)')
          .eq('case_id', caseId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
          .then(async ({ data }) => {
            if (data) {
              const sessionId = (data as any).id as string

              // Hämta stationsinspektioner + aktivitetsräknare parallellt
              const [odActivity, indActivity, outdoorData, indoorData] = await Promise.all([
                supabase.from('outdoor_station_inspections').select('id', { count: 'exact', head: true }).eq('session_id', sessionId).eq('status', 'activity'),
                supabase.from('indoor_station_inspections').select('id', { count: 'exact', head: true }).eq('session_id', sessionId).eq('status', 'activity'),
                supabase.from('outdoor_station_inspections').select('id, status, findings, measurement_value, measurement_unit, photo_path, inspected_at, station:equipment_placements(id, serial_number, equipment_type, station_type_data:station_types(name, color, measurement_label, measurement_unit)), preparation:preparations(name, registration_number)').eq('session_id', sessionId).order('inspected_at'),
                supabase.from('indoor_station_inspections').select('id, status, findings, measurement_value, measurement_unit, photo_path, inspected_at, station:indoor_stations(id, station_number, station_type, floor_plan:floor_plans(name), station_type_data:station_types(name, color, measurement_label, measurement_unit)), preparation:preparations(name, registration_number)').eq('session_id', sessionId).order('inspected_at')
              ])

              setInspectionSession({ ...(data as any), activityCount: (odActivity.count || 0) + (indActivity.count || 0) })
              const outdoor = outdoorData.data || []
              const indoor = indoorData.data || []
              setStationInspections({ outdoor, indoor })

              // Hämta signed URLs för foton
              const allWithPhotos = [
                ...outdoor.filter((r: any) => r.photo_path).map((r: any) => ({ ...r, stationType: 'outdoor' as const })),
                ...indoor.filter((r: any) => r.photo_path).map((r: any) => ({ ...r, stationType: 'indoor' as const }))
              ]
              if (allWithPhotos.length > 0) {
                const photoPromises = allWithPhotos.map(async (r) => {
                  const url = await getInspectionPhotoUrl(r.photo_path)
                  if (!url) return null
                  const stationNumber = r.stationType === 'outdoor'
                    ? (r.station?.serial_number || 'Utomhus')
                    : (r.station?.station_number || 'Inomhus')
                  return {
                    url,
                    stationNumber,
                    stationType: r.stationType,
                    status: r.status,
                    inspectedAt: r.inspected_at,
                    findings: r.findings || undefined
                  } as Photo
                })
                const photos = (await Promise.all(photoPromises)).filter(Boolean) as Photo[]
                setInspectionPhotos(photos)
              }
            } else {
              setInspectionSession(null)
            }
            setLoadingSession(false)
          })
      }

      // Om vi har clickupTaskId, försök hämta från ClickUp
      if (clickupTaskId) {
        setUseFallback(false)
        fetchTaskDetails()
        fetchCustomerInfo()
      } else if (fallbackData) {
        // Använd fallback-data från cases-tabellen
        setUseFallback(true)
        setLoading(false)
        fetchCustomerInfo()
      } else {
        // Varken ClickUp-ID eller fallback - visa felmeddelande
        setUseFallback(true)
        setError('Ärendedetaljer saknas')
        setLoading(false)
      }
    }
  }, [isOpen, clickupTaskId, fallbackData])

  const fetchTaskDetails = async () => {
    setLoading(true)
    setError(null)
    
    try {
      const response = await apiFetch(`/api/test-clickup?task_id=${clickupTaskId}`)
      
      if (!response.ok) {
        throw new Error('Kunde inte hämta ärendedetaljer')
      }
      
      const data = await response.json()
      setTaskDetails(data)
    } catch (error) {
      console.error('Error fetching task details:', error)
      setError('Kunde inte ladda ärendedetaljer')
    } finally {
      setLoading(false)
    }
  }

  const fetchCustomerInfo = async () => {
    if (!profile?.customer_id) return

    try {
      const { data, error } = await supabase
        .from('customers')
        .select('company_name, organization_number, contact_person')
        .eq('id', profile.customer_id)
        .single()

      if (error) {
        console.error('Error fetching customer info:', error)
        return
      }

      setCustomerInfo({
        company_name: data.company_name,
        org_number: data.organization_number,
        contact_person: data.contact_person
      })
    } catch (error) {
      console.error('Error fetching customer info:', error)
    }
  }

  const fetchCaseImages = async () => {
    if (!caseId) return
    setLoadingImages(true)
    try {
      // Försök hämta som contract först, sen business, sen private
      let images = await CaseImageService.getCaseImages(caseId, 'contract')
      if (images.length === 0) {
        images = await CaseImageService.getCaseImages(caseId, 'business')
      }
      if (images.length === 0) {
        images = await CaseImageService.getCaseImages(caseId, 'private')
      }
      setCaseImages(images)
    } catch (error) {
      console.error('Error fetching case images:', error)
    } finally {
      setLoadingImages(false)
    }
  }

  // Hämta återbesökshistorik
  const fetchRevisitHistory = async () => {
    if (!caseId) return
    try {
      const { data, error } = await supabase
        .from('case_updates_log')
        .select('*')
        .eq('case_id', caseId)
        .eq('update_type', 'revisit_scheduled')
        .order('created_at', { ascending: false })

      if (error) {
        console.error('Error fetching revisit history:', error)
      } else {
        setRevisitHistory(data || [])
      }
    } catch (error) {
      console.error('Error fetching revisit history:', error)
    }
  }

  // Hämta per-besökshistorik + nuvarande billing items (utan priser för kunden)
  const fetchVisitHistory = async () => {
    if (!caseId) return
    try {
      const [visitsRes, billingRes, currentRes, articleRes] = await Promise.all([
        supabase
          .from('visits')
          .select('id, visit_date, visit_number, technician_name, work_performed, recommendations, pest_level, time_spent_minutes')
          .eq('case_id', caseId)
          .order('visit_date', { ascending: false }),
        supabase
          .from('case_billing_items')
          .select('visit_number, article_name, service_name, quantity, unit')
          .eq('case_id', caseId)
          .eq('item_type', 'service')
          .not('visit_number', 'is', null),
        supabase
          .from('case_billing_items')
          .select('id, article_name, service_name, quantity, unit')
          .eq('case_id', caseId)
          .eq('item_type', 'service')
          .eq('status', 'pending')
          .is('visit_number', null),
        // Artikelrader utan prisfält: kundrollen läser inte artikelrader på
        // basetabellen längre (inköpspriset är internt), utan via en RPC som
        // bara lämnar ut namn och antal.
        supabase
          .rpc('customer_case_article_lines', { p_case_id: caseId })
          .eq('status', 'pending')
          .is('visit_number', null)
      ])
      setVisitHistory(visitsRes.data || [])
      setVisitBillingItems(
        (billingRes.data || [])
          .filter(i => i.visit_number != null)
          .map(i => ({ visit_number: i.visit_number as number, description: i.service_name ?? i.article_name ?? '', quantity: i.quantity, unit: i.unit ?? null }))
      )
      setCurrentBillingItems(
        (currentRes.data || []).map(i => ({ id: i.id, description: i.service_name ?? i.article_name ?? '', quantity: i.quantity, unit: i.unit ?? null }))
      )
      setCurrentArticleItems(articleRes.data || [])

      // Hämta placerade stationer för etableringsärenden
      if (fallbackData?.service_type === 'establishment' && fallbackData.customer_id) {
        setLoadingStations(true)
        const caseCreatedAt = fallbackData.created_at ?? '1970-01-01'

        // Hämta alla etableringsärenden för kunden för att bestämma övre datumsgräns
        const { data: allEstablishments } = await supabase
          .from('cases')
          .select('id, created_at')
          .eq('customer_id', fallbackData.customer_id)
          .eq('service_type', 'establishment')
          .order('created_at', { ascending: true })

        let upperBound: string | null = null
        if (allEstablishments) {
          const idx = allEstablishments.findIndex(c =>
            Math.abs(new Date(c.created_at).getTime() - new Date(caseCreatedAt).getTime()) < 60000
          )
          if (idx !== -1 && idx + 1 < allEstablishments.length) {
            upperBound = allEstablishments[idx + 1].created_at
          }
        }

        // Utomhusstationer
        let outdoorQuery = supabase
          .from('equipment_placements')
          .select('id, equipment_type, placed_at, comment, serial_number, photo_path, station_type_data:station_types(name)')
          .eq('customer_id', fallbackData.customer_id)
          .eq('status', 'active')
          .gte('placed_at', caseCreatedAt)
        if (upperBound) outdoorQuery = outdoorQuery.lt('placed_at', upperBound)
        const { data: outdoorRaw } = await outdoorQuery.order('placed_at', { ascending: true })

        // Kunden ska se stationstypens namn, aldrig den interna koden
        // (avloppsfalla_ratexx). Koden är reserv för äldre rader utan typ.
        type TypNamn = { name?: string | null } | { name?: string | null }[] | null | undefined
        const typNamn = (t: TypNamn): string | null => (Array.isArray(t) ? t[0]?.name : t?.name) ?? null
        const outdoorStations = (outdoorRaw ?? []).map(s => ({
          id: s.id,
          equipment_type: typNamn(s.station_type_data as TypNamn) ?? s.equipment_type,
          placed_at: s.placed_at,
          comment: s.comment,
          serial_number: s.serial_number,
          photo_path: s.photo_path,
        }))

        // Inomhusstationer via floor_plans
        const { data: floorPlans } = await supabase
          .from('floor_plans')
          .select('id')
          .eq('customer_id', fallbackData.customer_id)

        type StationRow = { id: string; equipment_type: string; placed_at: string; comment: string | null; serial_number: string | null; photo_path: string | null; isIndoor?: boolean }
        let indoorStations: StationRow[] = []
        const floorPlanIds = (floorPlans ?? []).map(fp => fp.id)
        if (floorPlanIds.length > 0) {
          let indoorQuery = supabase
            .from('indoor_stations')
            .select('id, station_type, placed_at, comment, photo_path, station_type_data:station_types(name)')
            .in('floor_plan_id', floorPlanIds)
            .eq('status', 'active')
            .gte('placed_at', caseCreatedAt)
          if (upperBound) indoorQuery = indoorQuery.lt('placed_at', upperBound)
          const { data: indoor } = await indoorQuery.order('placed_at', { ascending: true })
          indoorStations = (indoor ?? []).map(s => ({
            id: s.id,
            equipment_type: typNamn(s.station_type_data as TypNamn) ?? s.station_type,
            placed_at: s.placed_at,
            comment: s.comment,
            serial_number: null,
            photo_path: s.photo_path ?? null,
            isIndoor: true
          }))
        }

        const allStations: StationRow[] = [...outdoorStations, ...indoorStations]
          .sort((a, b) => new Date(a.placed_at).getTime() - new Date(b.placed_at).getTime())

        if (allStations.length > 0) {
          const withUrls = await Promise.all(allStations.map(async (s) => {
            if (!s.photo_path) return { ...s, photo_url: undefined }
            const bucket = s.isIndoor ? 'indoor-station-photos' : 'equipment-images'
            const { data: urlData } = await supabase.storage
              .from(bucket)
              .createSignedUrl(s.photo_path, 3600)
            return { ...s, photo_url: urlData?.signedUrl ?? undefined }
          }))
          setPlacedStations(withUrls)
        }

        // Hämta preparat för detta etableringsärende
        const { data: prepData } = await supabase
          .from('case_preparations')
          .select('quantity, unit, preparation:preparations(name, registration_number)')
          .eq('case_id', caseId)
          .eq('case_type', 'contract')
        if (prepData && prepData.length > 0) {
          setVisitPreparations(prepData.map((p: any) => ({
            name: p.preparation.name,
            registration_number: p.preparation.registration_number ?? null,
            quantity: p.quantity,
            unit: p.unit
          })))
        }

        // Hämta full equipment-data för karta och statistik
        const [fullOutdoor, plans] = await Promise.all([
          EquipmentService.getEquipmentByCustomer(fallbackData.customer_id),
          FloorPlanService.getFloorPlansByCustomer(fallbackData.customer_id)
        ])

        const visitOutdoorIds = new Set((outdoorStations ?? []).map(s => s.id))
        setThisVisitOutdoorIds(visitOutdoorIds)
        // Visa ALLA kundens stationer på kartan; de nya markeras separat
        setEquipmentFull(fullOutdoor)

        // Planritningar med ALLA stationer — nya markeras via thisVisitIndoorIds
        const plansWithStations = await Promise.all(plans.map(async fp => {
          const stations = await IndoorStationService.getStationsByFloorPlan(fp.id)
          return { ...fp, stations }
        }))
        setFloorPlansWithStations(plansWithStations)

        // Beräkna vilka inomhusstationer som tillhör detta besök
        const allIndoorThisVisit = plansWithStations.flatMap(fp =>
          fp.stations.filter((s: IndoorStationWithRelations) => {
            const t = new Date(s.placed_at).getTime()
            const lower = new Date(caseCreatedAt).getTime()
            const upper = upperBound ? new Date(upperBound).getTime() : Infinity
            return t >= lower && t < upper
          })
        )
        setThisVisitIndoorIds(new Set(allIndoorThisVisit.map((s: IndoorStationWithRelations) => s.id)))

        setTotalStationCount({
          outdoor: fullOutdoor.filter(e => e.status === 'active').length,
          indoor: plans.reduce((sum, fp) => sum + (fp.station_count ?? 0), 0)
        })
        setLoadingStations(false)
      }
    } catch (error) {
      console.error('Error fetching visit history:', error)
      setLoadingStations(false)
    }
  }

  const formatDate = (timestamp: string) => {
    return new Date(parseInt(timestamp)).toLocaleDateString('sv-SE', {
      year: 'numeric',
      month: 'long', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const getStatusColor = (status: string) => {
    const statusColors: { [key: string]: string } = {
      'bokat': 'bg-blue-500',
      'pågående': 'bg-yellow-500',
      'avslutad': 'bg-green-500',
      'försenad': 'bg-red-500',
      'pausad': 'bg-gray-500',
    }
    return statusColors[status.toLowerCase()] || 'bg-blue-500'
  }

  const getPriorityDisplay = (priority: string | null) => {
    if (!priority) return null
    
    const priorityLower = priority.toLowerCase()
    
    // Prioritetskonfiguration med ClickUps färger
    const config = {
      'urgent': { 
        text: 'Akut', 
        color: '#f87171',
        flagColor: 'text-red-500',
        borderColor: 'border-red-500/50',
        textColor: 'text-red-400'
      },
      'high': { 
        text: 'Hög', 
        color: '#fb923c',
        flagColor: 'text-orange-500',
        borderColor: 'border-orange-500/50',
        textColor: 'text-orange-400'
      },
      'normal': { 
        text: 'Normal', 
        color: '#60a5fa',
        flagColor: 'text-blue-500',
        borderColor: 'border-blue-500/50',
        textColor: 'text-blue-400'
      },
      'low': { 
        text: 'Låg', 
        color: '#9ca3af',
        flagColor: 'text-gray-500',
        borderColor: 'border-gray-500/50',
        textColor: 'text-gray-400'
      }
    }
    
    const priorityConfig = config[priorityLower] || config['normal']
    
    return (
      <span 
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border ${priorityConfig.borderColor} ${priorityConfig.textColor} bg-transparent`}
      >
        <Flag className={`w-3 h-3 ${priorityConfig.flagColor}`} fill="currentColor" />
        <span>{priorityConfig.text}</span>
      </span>
    )
  }

  const getFieldValue = (fieldName: string) => {
    return taskDetails?.custom_fields.find(field => 
      field.name.toLowerCase() === fieldName.toLowerCase() && field.has_value
    )
  }

  const getFileIcon = (mimetype: string) => {
    if (mimetype.startsWith('image/')) return <Images className="w-4 h-4" />
    if (mimetype.startsWith('video/')) return <Play className="w-4 h-4" />
    return <FileText className="w-4 h-4" />
  }

  const getDropdownText = (field: any) => {
    if (!field || !field.has_value) return 'Ej specificerat'
    
    if (field.type_config?.options && Array.isArray(field.type_config.options)) {
      const selectedOption = field.type_config.options.find((option: any) => 
        option.orderindex === field.value
      )
      if (selectedOption) {
        return selectedOption.name
      }
    }
    
    return field.value?.toString() || 'Ej specificerat'
  }

  // Uppdaterad PDF-generator som inkluderar kunduppgifter
  const handleGeneratePDF = async () => {
    if (!taskDetails) return

    try {
      await generatePDFReport(taskDetails, customerInfo || undefined)
    } catch (error) {
      console.error('Error generating PDF:', error)
      alert('Kunde inte generera PDF-rapport')
    }
  }

  const handleInspectionPDF = async () => {
    if (!inspectionSession) return
    setGeneratingReport('pdf')
    try {
      await generateInspectionPDF(inspectionSession.id)
    } catch (error) {
      toast.error('Kunde inte generera PDF-rapport')
    } finally {
      setGeneratingReport(null)
    }
  }

  const handleInspectionExcel = async () => {
    if (!inspectionSession) return
    setGeneratingReport('excel')
    try {
      await generateInspectionExcel(inspectionSession.id)
    } catch (error) {
      toast.error('Kunde inte generera Excel-rapport')
    } finally {
      setGeneratingReport(null)
    }
  }

  if (!isOpen) return null

  // Hämta alla custom fields
  const addressField = getFieldValue('adress')
  const pestField = getFieldValue('skadedjur')
  const priceField = getFieldValue('pris')
  const reportField = getFieldValue('rapport')
  const filesField = getFieldValue('filer')
  const caseTypeField = getFieldValue('ärende')

  // Avgör vad som ska visas i header
  const displayTitle = useFallback
    ? (fallbackData?.title || 'Ärendedetaljer')
    : (taskDetails?.task_info.name || 'Laddar ärende...')

  const displayCaseNumber = useFallback
    ? fallbackData?.case_number
    : taskDetails?.task_id

  // Statusfärg som ren textfärg (ingen pill)
  const getStatusDotColor = (status: string): string => {
    if (status === 'open' || status === 'Öppen') return '#60a5fa'
    if (status === 'Bokad') return '#facc15'
    if (status === 'Avslutat') return '#34d399'
    if (status === 'Borttaget') return '#94a3b8'
    if (status === 'Återbesök') return '#a78bfa'
    if (isDocumentStepStatus(status)) return '#fb923c'
    if (status === 'Reklamation') return '#f87171'
    return '#94a3b8'
  }

  const getStatusDisplayLabel = (status: string): string => {
    const map: Record<string, string> = {
      'open': 'Öppen', 'Öppen': 'Öppen', 'Bokad': 'Bokad',
      'Avslutat': 'Genomförd', 'Borttaget': 'Avbokat',
      'Offert skickad': 'Offert skickad', 'Offert signerad - boka in': 'Offert signerad',
      'Avtal skickat': 'Avtal skickat', 'Avtal signerat - Etablera': 'Avtal signerat',
      'Bomkörning': 'Bomkörning', 'Ombokning': 'Ombokning', 'Reklamation': 'Reklamation',
      'Återbesök': 'Återbesök',
    }
    return map[status] ?? status
  }

  const serviceTypeLabel = (t?: string | null) => {
    if (!t) return ''
    if (t === 'routine') return 'Servicebesök'
    if (t === 'inspection') return 'Inspektion stationer'
    if (t === 'establishment') return 'Etablering'
    if (t === 'decommission') return 'Avetablering'
    if (t === 'acute') return 'Akut'
    return t
  }

  return createPortal(
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700/50 rounded-2xl shadow-2xl overflow-hidden">

        {/* ── HEADER ─────────────────────────────────────────── */}
        <div className="px-6 py-5 border-b border-slate-700/50 flex items-start justify-between shrink-0">
          <div className="flex-1 min-w-0 pr-4">
            <h2 className="text-lg font-semibold text-white leading-snug">
              {fallbackData?.case_number
                ? `Ärende: ${String(fallbackData.case_number).startsWith('BE-') ? fallbackData.case_number : `BE-${fallbackData.case_number}`}`
                : taskDetails?.task_id
                  ? `Ärende: #${taskDetails.task_id}`
                  : displayTitle}
            </h2>
            <div className="flex items-center gap-4 mt-1.5 flex-wrap">
              {/* Status som prick + text */}
              {(fallbackData?.status || taskDetails?.task_info.status) && (() => {
                const st = fallbackData?.status || taskDetails?.task_info.status || ''
                const dot = getStatusDotColor(st)
                return (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: dot }}>
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: dot }} />
                    {getStatusDisplayLabel(st)}
                  </span>
                )
              })()}
              {/* Servicetyp */}
              {fallbackData?.service_type && (
                <span className="text-xs text-slate-500">
                  {serviceTypeLabel(fallbackData.service_type)}
                </span>
              )}
              {/* Tekniker */}
              {fallbackData?.primary_technician_name && (
                <span className="text-xs text-slate-500 flex items-center gap-1">
                  <User className="w-3 h-3" />
                  {fallbackData.primary_technician_name}
                </span>
              )}
            </div>
          </div>
          <button
            onClick={handleClose}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── CONTENT ────────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">

          {/* Loading */}
          {loading && (
            <div className="flex items-center justify-center py-10">
              <LoadingSpinner />
            </div>
          )}

          {/* Error */}
          {error && !useFallback && (
            <div className="flex items-center justify-center py-10 text-red-400 gap-2 text-sm">
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          )}

          {/* ── FALLBACK-VY ────────────────────────────────── */}
          {useFallback && fallbackData && !error && (
            <>
              {/* Bokad tid */}
              {(fallbackData.start_date || fallbackData.scheduled_date) && (
                <div className="flex items-center gap-2 text-sm text-slate-400">
                  <Calendar className="w-4 h-4 shrink-0" />
                  <span className="text-slate-500">Bokad:</span>
                  {fallbackData.start_date ? (
                    <span className="text-white">
                      {new Date(fallbackData.start_date).toLocaleDateString('sv-SE', {
                        weekday: 'long', day: 'numeric', month: 'long',
                        timeZone: 'Europe/Stockholm'
                      })}
                      {' '}
                      <span className="text-slate-400">
                        {new Date(fallbackData.start_date).toLocaleTimeString('sv-SE', {
                          hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm'
                        })}
                        {fallbackData.due_date && (
                          <>
                            {'–'}
                            {new Date(fallbackData.due_date).toLocaleTimeString('sv-SE', {
                              hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm'
                            })}
                          </>
                        )}
                      </span>
                    </span>
                  ) : (
                    <span className="text-white">
                      {new Date(fallbackData.scheduled_date!).toLocaleDateString('sv-SE', {
                        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
                        timeZone: 'Europe/Stockholm'
                      })}
                    </span>
                  )}
                </div>
              )}

              {/* Kritisk bekräftelse */}
              {needsAcknowledgment && (
                <CriticalAcknowledgmentBanner
                  acknowledgment={acknowledgment}
                  loading={acknowledgmentLoading}
                  onAcknowledge={handleAcknowledge}
                />
              )}

              {/* 🏷️ Ärendemärkning: Arbetsorder nr + Objekt + Rum nr (kunder med inställningen) */}
              {(fallbackData.work_order_number || fallbackData.work_object || fallbackData.room_number) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {fallbackData.work_order_number && (
                    <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                      <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">Arbetsorder nr</p>
                      <p className="text-sm text-white font-medium">{fallbackData.work_order_number}</p>
                    </div>
                  )}
                  {fallbackData.work_object && (
                    <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                      <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">Objekt</p>
                      <p className="text-sm text-white font-medium">{fallbackData.work_object}</p>
                    </div>
                  )}
                  {fallbackData.room_number && (
                    <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                      <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">Rum nr</p>
                      <p className="text-sm text-white font-medium">{fallbackData.room_number}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Ärendebeskrivning — tidigt så kunden förstår ärendet direkt */}
              {fallbackData.description && (
                <div>
                  <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">Ärendebeskrivning</p>
                  <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                    <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{fallbackData.description}</p>
                  </div>
                </div>
              )}

              {/* Situationsöversikt — ej relevant för avtalade servicebesök */}
              {!countsAsControl(fallbackData.service_type) && (
                <>
                  {/* Situationsblock: bedömning + rekommendationer i samma container */}
                  {(((fallbackData.pest_level ?? 0) > 0 || (fallbackData.problem_rating ?? 0) > 0) || fallbackData.recommendations) && (
                    <div className="rounded-xl border border-slate-700/60 overflow-hidden">
                      {((fallbackData.pest_level ?? 0) > 0 || (fallbackData.problem_rating ?? 0) > 0) && (
                        <CustomerAssessmentPanel
                          pestLevel={fallbackData.pest_level ?? null}
                          problemRating={fallbackData.problem_rating ?? null}
                        />
                      )}
                      {fallbackData.recommendations && (
                        <div className="px-4 py-3 border-t border-slate-700/40 bg-amber-500/5">
                          <p className="text-xs font-medium text-amber-500/80 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                            <Lightbulb className="w-3.5 h-3.5" />
                            Teknikerns rekommendationer
                          </p>
                          <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{fallbackData.recommendations}</p>
                        </div>
                      )}
                    </div>
                  )}
                  {/* Ärendehistorik — visas bara om det finns återbesök */}
                  {visitHistory.length > 0 && (
                    <CaseJourneyTimeline
                      caseId={caseId}
                      currentPestLevel={fallbackData.pest_level}
                      currentProblemRating={fallbackData.problem_rating}
                      assessmentDate={fallbackData.assessment_date}
                      assessedBy={fallbackData.assessed_by}
                      defaultExpanded={false}
                      title="Ärendehistorik"
                    />
                  )}
                </>
              )}

              {/* ── INSPEKTIONSRESULTAT ── */}
              {countsAsControl(fallbackData.service_type) && (
                <div className="bg-slate-800/40 rounded-xl border border-slate-700/40 overflow-hidden">
                  {/* Sektionsrubrik */}
                  <div className="px-4 pt-4 pb-3 border-b border-slate-700/40">
                    <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                      Resultat av avtalat servicebesök
                      {inspectionSession?.completed_at && (
                        <span className="ml-2 normal-case font-normal text-slate-500">
                          {new Date(inspectionSession.completed_at).toLocaleDateString('sv-SE', {
                            day: 'numeric', month: 'long', year: 'numeric'
                          })}
                        </span>
                      )}
                    </p>
                  </div>

                  {loadingSession ? (
                    <div className="px-4 py-6 flex items-center gap-2 text-slate-400 text-sm">
                      <div className="w-4 h-4 border-2 border-slate-600 border-t-blue-400 rounded-full animate-spin" />
                      Hämtar kontrolldata...
                    </div>
                  ) : inspectionSession ? (
                    <>
                      {/* Sammanfattning */}
                      <div className="px-4 py-4">
                        <div className="grid grid-cols-3 gap-4 mb-4">
                          <div>
                            <p className="text-xs text-slate-500 mb-0.5">Kontrollerade</p>
                            <p className="text-2xl font-bold text-white leading-none">
                              {inspectionSession.inspected_outdoor_stations + inspectionSession.inspected_indoor_stations}
                              <span className="text-sm font-normal text-slate-500 ml-1">
                                / {inspectionSession.total_outdoor_stations + inspectionSession.total_indoor_stations}
                              </span>
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500 mb-0.5">Status</p>
                            <p className="text-sm font-medium text-emerald-400">
                              {inspectionSession.status === 'completed' ? 'Genomförd' :
                               inspectionSession.status === 'in_progress' ? 'Pågår' : 'Schemalagd'}
                            </p>
                          </div>
                          {inspectionSession.technician && (
                            <div>
                              <p className="text-xs text-slate-500 mb-0.5">Tekniker</p>
                              <p className="text-sm text-white truncate">{(inspectionSession.technician as any).name}</p>
                            </div>
                          )}
                        </div>
                        {/* Progress bar */}
                        <div className="h-px bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all"
                            style={{
                              width: `${Math.round(
                                ((inspectionSession.inspected_outdoor_stations + inspectionSession.inspected_indoor_stations) /
                                  Math.max(inspectionSession.total_outdoor_stations + inspectionSession.total_indoor_stations, 1)) * 100
                              )}%`
                            }}
                          />
                        </div>
                      </div>

                      {/* Aktivitetssummering */}
                      {stationInspections && (() => {
                        const all = [...stationInspections.outdoor, ...stationInspections.indoor]
                        const okCount = all.filter(r => r.status === 'ok' || r.status === 'none').length
                        const activityCount = all.filter(r => ['activity', 'medium', 'high', 'low', 'needs_service'].includes(r.status)).length
                        if (okCount + activityCount === 0) return null
                        return (
                          <div className="px-4 py-3 border-t border-slate-700/40 flex gap-6">
                            {okCount > 0 && (
                              <span className="flex items-center gap-1.5 text-xs text-slate-300">
                                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                {okCount} utan aktivitet
                              </span>
                            )}
                            {activityCount > 0 && (
                              <span className="flex items-center gap-1.5 text-xs text-slate-300">
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                {activityCount} med aktivitet
                              </span>
                            )}
                          </div>
                        )
                      })()}

                      {/* Stationstabell */}
                      {stationInspections && (stationInspections.outdoor.length + stationInspections.indoor.length) > 0 && (
                        <div className="border-t border-slate-700/40">
                          <button
                            onClick={() => setShowStationDetails(v => !v)}
                            className="w-full flex items-center justify-between px-4 py-2.5 text-xs text-slate-500 hover:text-slate-300 hover:bg-slate-800/40 transition-colors"
                          >
                            <span className="uppercase tracking-wider font-medium">
                              Stationer ({stationInspections.outdoor.length + stationInspections.indoor.length})
                            </span>
                            {showStationDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>

                          {showStationDetails && (() => {
                            const unitLabel: Record<string, string> = { gram: 'g', st: 'st', ml: 'ml', procent: '%', kg: 'kg' }
                            const rows = [
                              ...stationInspections.outdoor.map((r: any) => ({
                                ...r, _label: r.station?.station_type_data?.name || r.station?.equipment_type || 'Utomhus',
                                _color: r.station?.station_type_data?.color || '#6b7280'
                              })),
                              ...stationInspections.indoor.map((r: any) => ({
                                ...r, _label: r.station?.station_type_data?.name || r.station?.station_type || 'Inomhus',
                                _color: r.station?.station_type_data?.color || '#6b7280'
                              }))
                            ]
                            return (
                              <>
                                {/* Kolumnhuvud */}
                                <div className="px-4 py-2 bg-slate-900/40 flex items-center gap-3 text-[10px] text-slate-500 uppercase tracking-wider border-t border-slate-700/30">
                                  <span className="flex-1">Station</span>
                                  <span className="w-28 text-right">Status</span>
                                  <span className="w-16 text-right">Mätvärde</span>
                                  <span className="w-5" />
                                </div>
                                <div className="divide-y divide-slate-700/30 max-h-80 overflow-y-auto">
                                  {rows.map((row: any) => {
                                    const statusLabel = getInspStatusLabel(row.status)
                                    const statusColor = getInspStatusColor(row.status)
                                    const unit = row.measurement_unit || row.station?.station_type_data?.measurement_unit || ''
                                    const prepText = row.preparation?.name
                                      ? `${row.preparation.name}${row.preparation.registration_number ? ` · Reg.nr: ${row.preparation.registration_number}` : ''}`
                                      : null
                                    return (
                                      <div key={row.id} className="px-4 py-3 hover:bg-slate-800/40 transition-colors">
                                        <div className="flex items-center gap-3">
                                          <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: row._color }} />
                                          <span className="flex-1 text-sm text-white truncate">{row._label}</span>
                                          <span
                                            className="w-28 text-right text-xs font-medium shrink-0"
                                            style={{ color: statusColor }}
                                          >
                                            {statusLabel}
                                          </span>
                                          <span className="w-16 text-right text-xs text-slate-500 shrink-0">
                                            {row.measurement_value != null ? `${row.measurement_value} ${unitLabel[unit] || unit}` : ''}
                                          </span>
                                          <div className="w-5 shrink-0 flex justify-end">
                                            {row.photo_path && <Camera className="w-3.5 h-3.5 text-slate-500" />}
                                          </div>
                                        </div>
                                        {row.findings && (
                                          <p className="mt-1 ml-[22px] text-xs text-slate-500 line-clamp-2">{row.findings}</p>
                                        )}
                                        {prepText && (
                                          <p className="mt-0.5 ml-[22px] text-xs text-slate-400">{prepText}</p>
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              </>
                            )
                          })()}
                        </div>
                      )}

                      {/* Foton */}
                      {inspectionPhotos.length > 0 && (
                        <div className="border-t border-slate-700/40 px-4 py-3">
                          <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">
                            Foton ({inspectionPhotos.length})
                          </p>
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {inspectionPhotos.map((photo, i) => (
                              <button
                                key={i}
                                onClick={() => { setLightboxIndex(i); setLightboxOpen(true) }}
                                className="flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden border border-slate-700 hover:border-slate-500 transition-colors"
                              >
                                <img src={photo.url} alt={photo.stationNumber} className="w-full h-full object-cover" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Rapport-nedladdning — bara för genomförda besök */}
                      {inspectionSession.status === 'completed' && (
                        <div className="border-t border-slate-700/40 px-4 py-3 flex items-center gap-3">
                          <span className="text-xs text-slate-500 mr-1">Ladda ner rapport</span>
                          <button
                            onClick={handleInspectionPDF}
                            disabled={generatingReport !== null}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-slate-300 transition-colors disabled:opacity-50"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            {generatingReport === 'pdf' ? 'Genererar...' : 'PDF'}
                          </button>
                          <button
                            onClick={handleInspectionExcel}
                            disabled={generatingReport !== null}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-slate-300 transition-colors disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {generatingReport === 'excel' ? 'Genererar...' : 'Excel'}
                          </button>
                        </div>
                      )}

                      {/* Sessionnotering, saniterad från interna ärendenummer. Står den redan i
                          besöksrapporten (skrivs in vid klarmarkering sedan 2026-10-26) visas den inte två gånger. */}
                      {inspectionSession.notes && !(fallbackData?.work_report || '').includes(inspectionSession.notes.trim()) && (
                        <div className="border-t border-slate-700/40 px-4 py-3">
                          <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Kommentar från tekniker</p>
                          <p className="text-sm text-slate-300">
                            {inspectionSession.notes.replace(/'BE-\d+'/g, 'ett annat ärende')}
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="px-4 py-5">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ backgroundColor: '#20c58f20' }}>
                          <Calendar className="w-4 h-4" style={{ color: '#20c58f' }} />
                        </div>
                        <div>
                          <p className="text-sm font-medium text-white">Besöket är bokat</p>
                          <p className="text-xs text-slate-500">Resultatet visas här efter genomfört besök</p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 opacity-40 pointer-events-none select-none">
                        {['Kontrollerade stationer', 'Aktivitetsnivå'].map(label => (
                          <div key={label} className="bg-slate-800/40 rounded-lg px-3 py-2">
                            <p className="text-xs text-slate-500 mb-1">{label}</p>
                            <div className="h-3 bg-slate-700/40 rounded w-3/4" />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Avetablering: sista kontrollen och de upphämtade stationerna */}
              {(fallbackData.service_type as string | null) === 'decommission' && (
                <AvetableringRapport caseRow={fallbackData as unknown as ComponentProps<typeof AvetableringRapport>['caseRow']} />
              )}

              {/* Etablering — informationsrik rapport */}
              {fallbackData.service_type === 'establishment' && (
                <div className="rounded-xl border border-slate-700/60 overflow-hidden">
                  <div className="px-4 pt-3 pb-2 border-b border-slate-700/40 flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Etableringsrapport</p>
                    {loadingStations && <Loader2 className="w-3 h-3 text-slate-500 animate-spin" />}
                  </div>

                  <div className="px-4 py-3 space-y-4">
                    {/* Tekniker + datum */}
                    {fallbackData.primary_technician_name && (
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <User className="w-3 h-3 shrink-0" />
                          {fallbackData.primary_technician_name}
                        </span>
                        {fallbackData.created_at && (
                          <span className="flex items-center gap-1.5">
                            <Calendar className="w-3 h-3 shrink-0" />
                            {new Date(fallbackData.created_at).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', year: 'numeric' })}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Statistikblock */}
                    {!loadingStations && placedStations.length > 0 && (
                      <div className="grid grid-cols-3 gap-2">
                        <div className="bg-slate-800/50 rounded-lg p-2.5 text-center">
                          <p className="text-lg font-semibold text-white">{placedStations.length}</p>
                          <p className="text-[10px] text-slate-500 leading-tight mt-0.5">Tillagda detta besök</p>
                        </div>
                        {totalStationCount && (
                          <>
                            <div className="bg-slate-800/50 rounded-lg p-2.5 text-center">
                              <p className="text-lg font-semibold text-white">{totalStationCount.outdoor}</p>
                              <p className="text-[10px] text-slate-500 leading-tight mt-0.5">Utomhus totalt</p>
                            </div>
                            <div className="bg-slate-800/50 rounded-lg p-2.5 text-center">
                              <p className="text-lg font-semibold text-white">{totalStationCount.indoor}</p>
                              <p className="text-[10px] text-slate-500 leading-tight mt-0.5">Inomhus totalt</p>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Utrustningstyper — chips */}
                    {placedStations.length > 0 && (() => {
                      const counts = placedStations.reduce((acc, s) => {
                        const label = equipmentTypeLabel(s.equipment_type)
                        acc[label] = (acc[label] ?? 0) + 1
                        return acc
                      }, {} as Record<string, number>)
                      return (
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(counts).map(([label, count]) => (
                            <span key={label} className="px-2 py-0.5 rounded-full bg-slate-700/60 text-xs text-slate-300 border border-slate-600/40">
                              {count}× {label}
                            </span>
                          ))}
                        </div>
                      )
                    })()}

                    {/* Utomhuskarta */}
                    {equipmentFull.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">Tillagda stationer utomhus</p>
                        <div className="rounded-lg overflow-hidden border border-slate-700/40">
                          <EquipmentMap
                            showTypeIcons
                            equipment={equipmentFull}
                            height="220px"
                            readOnly
                            showControls={false}
                            showNumbers
                            newStationIds={thisVisitOutdoorIds}
                          />
                        </div>
                      </div>
                    )}

                    {/* Planritningar — visa bara planer med minst en station från detta besök */}
                    {floorPlansWithStations.filter(fp => fp.stations?.some(s => thisVisitIndoorIds.has(s.id))).map(fp => (
                      <div key={fp.id}>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">
                          Tillagda stationer inomhus — {fp.name}
                        </p>
                        <div className="rounded-lg overflow-hidden border border-slate-700/40">
                          <FloorPlanViewer
                            showTypeIcons
                            imageUrl={fp.image_url ?? ''}
                            imageWidth={fp.image_width}
                            imageHeight={fp.image_height}
                            stations={fp.stations ?? []}
                            placementMode="view"
                            showNumbers
                            height="220px"
                            highlightedStationId={fp.stations?.find(s => thisVisitIndoorIds.has(s.id))?.id ?? null}
                          />
                        </div>
                      </div>
                    ))}

                    {/* Stationslista */}
                    {placedStations.length > 0 ? (
                      <div>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">Utplacerade stationer detta besök</p>
                        <div className="divide-y divide-slate-700/30 border border-slate-700/40 rounded-lg overflow-hidden">
                          {placedStations.map(station => (
                            <div key={station.id} className="px-3 py-2.5 flex items-start gap-3">
                              {station.photo_url && (
                                <a href={station.photo_url} target="_blank" rel="noopener noreferrer"
                                  className="w-12 h-12 rounded-lg overflow-hidden border border-slate-700 shrink-0 hover:border-slate-500 transition-colors">
                                  <img src={station.photo_url} alt="" className="w-full h-full object-cover" />
                                </a>
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="text-sm text-white font-medium">{equipmentTypeLabel(station.equipment_type)}</p>
                                  {station.isIndoor && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">Inomhus</span>
                                  )}
                                </div>
                                {station.serial_number && <p className="text-xs text-slate-500">Nr: {station.serial_number}</p>}
                                {station.comment && <p className="text-xs text-slate-400 mt-0.5">{station.comment}</p>}
                                {visitPreparations.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {visitPreparations.map((p, i) => (
                                      <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/20">
                                        {p.name}{p.registration_number ? ` (${p.registration_number})` : ''} · {p.quantity} {p.unit}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <p className="text-xs text-slate-600 mt-0.5">
                                  {new Date(station.placed_at).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', year: 'numeric' })}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : loadingStations ? (
                      <div className="py-6 text-center text-xs text-slate-500">Hämtar stationsdata...</div>
                    ) : (
                      <p className="text-xs text-slate-500 py-4 text-center">Etableringsresultat fylls i efter genomfört besök</p>
                    )}
                  </div>
                </div>
              )}

              {/* ── BESÖKSBLOCK: arbetsrapport + tjänster + bilder + tekniker ── */}
              {(fallbackData.work_report?.trim() || currentBillingItems.length > 0 || currentArticleItems.length > 0 || caseImages.length > 0 || (fallbackData.files?.length ?? 0) > 0) && (
                <div className="rounded-xl border border-slate-700/60 overflow-hidden">
                  <div className="px-4 pt-3 pb-2 border-b border-slate-700/40">
                    <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Besöksrapport</p>
                  </div>

                  <div className="px-4 py-3 space-y-4">
                    {/* Arbetsrapport */}
                    {fallbackData.work_report && fallbackData.work_report.trim() !== '' && (
                      <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{fallbackData.work_report}</p>
                    )}

                    {/* Utförda tjänster */}
                    {(currentBillingItems.length > 0 || currentArticleItems.length > 0) && (
                      <div>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">Utförda tjänster</p>
                        <div className="space-y-3">
                          {currentBillingItems.map(item => {
                            const mappedArticles = currentArticleItems.filter(a => a.mapped_service_id === item.id)
                            return (
                              <div key={item.id}>
                                <div className="flex items-center justify-between text-sm">
                                  <span className="text-white font-medium">{customerFriendlyServiceName(item.description)}</span>
                                  {(item.quantity !== 1 || isHourUnit(item.unit)) && (
                                    <span className="text-slate-500 text-xs ml-2 flex-shrink-0">× {isHourUnit(item.unit) ? formatQuantityWithUnit(item.quantity, item.unit) : item.quantity}</span>
                                  )}
                                </div>
                                {mappedArticles.length > 0 && (
                                  <div className="mt-1.5 pl-3 border-l border-slate-700 space-y-0.5">
                                    {mappedArticles.map(a => (
                                      <div key={a.id} className="flex items-center gap-2 text-xs text-slate-400">
                                        <span>{a.article_name ?? a.article_code ?? '–'}</span>
                                        {a.quantity !== 1 && (
                                          <span className="text-slate-500">× {a.quantity}</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                          {currentBillingItems.length === 0 && currentArticleItems.filter(a => !a.mapped_service_id).map(a => (
                            <div key={a.id} className="flex items-center gap-2 text-sm text-slate-300">
                              <span>{a.article_name ?? a.article_code ?? '–'}</span>
                              {a.quantity !== 1 && (
                                <span className="text-slate-500 text-xs">× {a.quantity}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Bilder */}
                    {(caseImages.length > 0 || (fallbackData.files?.length ?? 0) > 0) && (
                      <div>
                        <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">
                          Bilder {caseImages.length > 0 ? `(${caseImages.length})` : `(${fallbackData.files?.length})`}
                        </p>
                        <div className="grid grid-cols-4 gap-2">
                          {caseImages.length > 0
                            ? caseImages.map((image) => (
                                <div
                                  key={image.id}
                                  className="relative group rounded-lg overflow-hidden bg-slate-800/50 border border-slate-700 aspect-square"
                                >
                                  <img src={image.url} alt={image.original_name} className="w-full h-full object-cover" />
                                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                                    <a href={image.url} target="_blank" rel="noopener noreferrer"
                                      className="p-1.5 bg-white/20 rounded-full hover:bg-white/30">
                                      <Eye className="w-3 h-3 text-white" />
                                    </a>
                                    <a href={image.url} download={image.original_name}
                                      className="p-1.5 bg-white/20 rounded-full hover:bg-white/30">
                                      <Download className="w-3 h-3 text-white" />
                                    </a>
                                  </div>
                                  {image.tags && image.tags.length > 0 && (
                                    <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[10px] bg-black/60 text-white rounded">
                                      {image.tags[0] === 'before' ? 'Före' : image.tags[0] === 'after' ? 'Efter' : 'Övrigt'}
                                    </span>
                                  )}
                                </div>
                              ))
                            : (fallbackData.files || []).map((file, index) => {
                                const isImage = file.type.startsWith('image/')
                                return (
                                  <div key={index}
                                    className="relative group rounded-lg overflow-hidden bg-slate-800/50 border border-slate-700 aspect-square">
                                    {isImage
                                      ? <img src={file.url} alt={file.name} className="w-full h-full object-cover" />
                                      : <div className="w-full h-full flex items-center justify-center"><FileText className="w-6 h-6 text-slate-400" /></div>
                                    }
                                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                                      <a href={file.url} target="_blank" rel="noopener noreferrer"
                                        className="p-1.5 bg-white/20 rounded-full hover:bg-white/30">
                                        <Eye className="w-3 h-3 text-white" />
                                      </a>
                                      <a href={file.url} download={file.name}
                                        className="p-1.5 bg-white/20 rounded-full hover:bg-white/30">
                                        <Download className="w-3 h-3 text-white" />
                                      </a>
                                    </div>
                                  </div>
                                )
                              })
                          }
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Tekniker-signatur i botten av besöksblocket */}
                  {fallbackData.primary_technician_name && (
                    <div className="px-4 py-2.5 border-t border-slate-700/40 flex items-center gap-1.5 text-xs text-slate-500">
                      <User className="w-3.5 h-3.5 shrink-0" />
                      <span>Utfört av <span className="text-slate-300">{fallbackData.primary_technician_name}</span></span>
                    </div>
                  )}
                </div>
              )}

              {/* Tidigare besök */}
              {visitHistory.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">Tidigare besök</p>
                  <div className="space-y-2">
                    {visitHistory.map((visit) => {
                      const itemsForVisit = visitBillingItems.filter(b => b.visit_number === visit.visit_number)
                      return (
                        <div key={visit.id} className="bg-slate-800/40 rounded-xl border border-slate-700/40 px-4 py-3">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs text-slate-500">
                              {visit.visit_number ? `Besök #${visit.visit_number} · ` : ''}
                              {new Date(visit.visit_date).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                            {visit.pest_level != null && visit.pest_level > 0 && (
                              <span className={`text-xs px-2 py-0.5 rounded-full border ${
                                visit.pest_level >= 3 ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                                visit.pest_level === 2 ? 'bg-orange-500/20 text-orange-400 border-orange-500/30' :
                                'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
                              }`}>
                                Nivå {visit.pest_level}
                              </span>
                            )}
                          </div>
                          {visit.work_performed && (
                            <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{visit.work_performed}</p>
                          )}
                          {visit.recommendations && (
                            <p className="text-xs text-amber-400 mt-1 italic">{visit.recommendations}</p>
                          )}
                          {itemsForVisit.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-slate-700/40">
                              <p className="text-xs text-slate-500 mb-1">Utförda tjänster</p>
                              <div className="space-y-0.5">
                                {itemsForVisit.map((item, i) => (
                                  <p key={i} className="text-xs text-slate-400">
                                    {item.description}{isHourUnit(item.unit) ? ` × ${formatQuantityWithUnit(item.quantity, item.unit)}` : item.quantity !== 1 ? ` × ${item.quantity}` : ''}
                                  </p>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Material / preparat (ej inspection) */}
              {!countsAsControl(fallbackData.service_type) && (
                <>
                  {fallbackData.materials_used && fallbackData.materials_used.trim() !== '' && (
                    <div>
                      <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5" />
                        Material
                      </p>
                      <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                        <p className="text-sm text-slate-300">{fallbackData.materials_used}</p>
                      </div>
                    </div>
                  )}
                  {caseId && (
                    <CasePreparationsSection
                      caseId={caseId}
                      caseType="contract"
                      isReadOnly={true}
                    />
                  )}
                </>
              )}

              {/* Kontaktinfo-footer */}
              {(fallbackData.address?.formatted_address || fallbackData.contact_person) && (
                <div className="flex flex-wrap gap-4 text-xs text-slate-500 pt-1">
                  {fallbackData.address?.formatted_address && (
                    <span className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {fallbackData.location ? (
                        <button
                          className="hover:text-slate-300 transition-colors text-left"
                          onClick={() => {
                            const { lat, lng } = fallbackData.location!
                            window.open(`https://maps.google.com?q=${lat},${lng}`, '_blank')
                          }}
                        >
                          {fallbackData.address.formatted_address}
                        </button>
                      ) : (
                        fallbackData.address.formatted_address
                      )}
                    </span>
                  )}
                  {fallbackData.contact_person && (
                    <span className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 shrink-0" />
                      <span>{fallbackData.contact_person}</span>
                      {fallbackData.contact_email && (
                        <a href={`mailto:${fallbackData.contact_email}`} className="hover:text-slate-300 transition-colors">
                          · {fallbackData.contact_email}
                        </a>
                      )}
                      {fallbackData.contact_phone && (
                        <a href={`tel:${fallbackData.contact_phone}`} className="hover:text-slate-300 transition-colors">
                          · {fallbackData.contact_phone}
                        </a>
                      )}
                    </span>
                  )}
                </div>
              )}
            </>
          )}

          {/* ── CLICKUP-VY (taskDetails) ────────────────────── */}
          {taskDetails && (
            <>
              {/* Status + datum */}
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-4 flex-wrap">
                  {(() => {
                    const st = taskDetails.task_info.status
                    const dot = getStatusDotColor(st)
                    return (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: dot }}>
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: dot }} />
                        {st}
                      </span>
                    )
                  })()}
                  {taskDetails.priority && getPriorityDisplay(taskDetails.priority.priority)}
                </div>
                <span className="text-xs text-slate-500">
                  Skapat {formatDate(taskDetails.task_info.created)}
                </span>
              </div>

              {/* Beskrivning */}
              {taskDetails.task_info.description && (
                <div>
                  <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">Beskrivning</p>
                  <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                    <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{taskDetails.task_info.description}</p>
                  </div>
                </div>
              )}

              {/* Teknikerrapport */}
              {reportField && (
                <div>
                  <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">Teknikerrapport</p>
                  <div className="bg-slate-800/40 rounded-xl px-4 py-3 border border-slate-700/40">
                    <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">{reportField.value}</p>
                  </div>
                </div>
              )}


              {/* Grid: Adress + Tekniker + Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {addressField && (
                  <div className="bg-slate-800/40 rounded-xl border border-slate-700/40 px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" />
                      Adress
                    </p>
                    <p className="text-sm text-white">{addressField.value.formatted_address}</p>
                    <button
                      className="mt-2 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                      onClick={() => {
                        const { lat, lng } = addressField.value.location
                        window.open(`https://maps.google.com?q=${lat},${lng}`, '_blank')
                      }}
                    >
                      Visa på karta
                    </button>
                  </div>
                )}

                {taskDetails.assignees.length > 0 && (
                  <div className="bg-slate-800/40 rounded-xl border border-slate-700/40 px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Tekniker</p>
                    {taskDetails.assignees.map((assignee, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-slate-700 rounded-full flex items-center justify-center text-slate-300 text-xs font-semibold shrink-0">
                          {assignee.name.split(' ').map(n => n[0]).join('').slice(0, 2)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-white font-medium">{assignee.name}</p>
                          <a
                            href={`mailto:${assignee.email}?subject=Fråga om ärende ${taskDetails.task_info.name}`}
                            className="text-xs text-slate-400 hover:text-slate-200 transition-colors truncate block"
                          >
                            {assignee.email}
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {(pestField || caseTypeField || (priceField && priceField.has_value && priceField.value > 0)) && (
                  <div className="bg-slate-800/40 rounded-xl border border-slate-700/40 px-4 py-3 space-y-2">
                    <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Ärendeinfo</p>
                    {pestField && (
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500">Skadedjur</span>
                        <span className="text-xs text-white">{getDropdownText(pestField)}</span>
                      </div>
                    )}
                    {caseTypeField && (
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500">Ärendetyp</span>
                        <span className="text-xs text-white">{getDropdownText(caseTypeField)}</span>
                      </div>
                    )}
                    {priceField && priceField.has_value && priceField.value > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500">Kostnad</span>
                        <span className="text-xs text-white font-medium">{priceField.value} kr</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Preparat */}
              {caseId && fallbackData?.pest_type !== 'Inspektion' && (
                <CasePreparationsSection
                  caseId={caseId}
                  caseType="contract"
                  isReadOnly={true}
                />
              )}

              {/* Filer från ClickUp */}
              {filesField && filesField.value && Array.isArray(filesField.value) && (
                <div>
                  <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Images className="w-3.5 h-3.5" />
                    Filer ({filesField.value.length})
                  </p>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {filesField.value.map((file: any) => (
                      <div key={file.id}
                        className="flex items-center gap-3 px-3 py-2.5 bg-slate-800/40 rounded-lg hover:bg-slate-800/60 transition-colors border border-slate-700/40">
                        <div className="text-slate-500">{getFileIcon(file.mimetype)}</div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-white truncate">{file.title}</p>
                          <p className="text-xs text-slate-500">{(file.size / 1024 / 1024).toFixed(1)} MB</p>
                        </div>
                        <div className="flex gap-1">
                          <button
                            onClick={() => window.open(file.url_w_query, '_blank')}
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              const link = document.createElement('a')
                              link.href = file.url_w_host
                              link.download = file.title
                              document.body.appendChild(link)
                              link.click()
                              document.body.removeChild(link)
                            }}
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* ── FOOTER ─────────────────────────────────────────── */}
        <div className="px-6 py-4 border-t border-slate-700/50 flex items-center justify-between shrink-0">
          <a href="tel:010-280-44-10" className="text-sm text-slate-500 hover:text-slate-300 transition-colors">
            010 280 44 10
          </a>
          <button
            onClick={handleClose}
            className="px-4 py-1.5 text-sm font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-slate-300 transition-colors"
          >
            Stäng
          </button>
        </div>
      </div>

      {/* Close Warning Dialog */}
      <CloseWarningDialog
        isOpen={showCloseWarning}
        onClose={() => setShowCloseWarning(false)}
        onConfirmClose={handleConfirmClose}
        onGoBack={handleGoBack}
      />

      {/* Foto-lightbox */}
      <InspectionPhotoLightbox
        photos={inspectionPhotos}
        initialIndex={lightboxIndex}
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />
    </div>,
    document.body
  )
}