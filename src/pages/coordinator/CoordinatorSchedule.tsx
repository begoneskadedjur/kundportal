// CoordinatorSchedule.tsx — Egenbyggd schemavy
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { fetchAllRows } from '../../lib/fetchAllRows'
import { BeGoneCaseRow, Technician, WorkSchedule, isScheduledCase, ALL_VALID_STATUSES, isDocumentSignedAwaitingStatus } from '../../types/database'
import { isTechWorkingAt, formatTime } from '../../components/coordinator/schedule/scheduleUtils'
import { Case } from '../../types/cases'
import { AnimatePresence } from 'framer-motion'
import toast from 'react-hot-toast'

// Schema-komponenter
import { ScheduleHeader, type ViewMode, type CaseType } from '../../components/coordinator/schedule/ScheduleHeader'
import type { SearchCaseType } from '../../components/coordinator/schedule/ScheduleSearch'
import { ScheduleGrid } from '../../components/coordinator/schedule/ScheduleGrid'
import { ActionableCasesDrawer } from '../../components/coordinator/schedule/ActionableCasesDrawer'
import { CasePipelineService } from '../../services/casePipelineService'
import type { CoordinatorCaseAction } from '../../types/casePipeline'
import type { Absence } from '../../components/coordinator/schedule/AbsenceBlock'

// Befintliga modaler (återanvänds rakt av)
import EditCaseModal from '../../components/admin/technicians/EditCaseModal'
import EditContractCaseModal from '../../components/coordinator/EditContractCaseModal'
import RonderingCaseModal from '../../components/coordinator/RonderingCaseModal'
import EgenkontrollCaseModal from '../../components/coordinator/EgenkontrollCaseModal'
import CreateCaseModal from '../../components/admin/coordinator/CreateCaseModal'
import FranvaroModal, { FranvaroFlyttaDialog } from '../../components/coordinator/schedule/FranvaroModal'
import { franvaroRubrik } from '../../utils/franvaroTyper'
import { toLocalISOStringWithOffset } from '../../utils/dateHelpers'
import PendingRequestsNotifier from '../../components/coordinator/PendingRequestsNotifier'
import GlobalCoordinatorChat from '../../components/coordinator/GlobalCoordinatorChat'
import BokaIn from '../../components/coordinator/bokaIn/BokaIn'
import type { ArendeTabell } from '../../services/bokaInService'

const DEFAULT_ACTIVE_STATUSES = ALL_VALID_STATUSES.filter(
  s => s !== 'Avslutat' && s !== 'Borttaget'
)

// Typvalet i avtalsläge (nytt ärende för en känd avtalskund via ?newCase=1&customerId=)
const CONTRACT_CREATE_TYPES: Array<'contract' | 'inspection' | 'establishment'> = ['contract', 'inspection', 'establishment']

/** Skeleton-loading som matchar ScheduleGrid-layouten */
function ScheduleSkeleton() {
  const rows = 6 // Placeholder-tekniker
  return (
    <div className="flex flex-1 overflow-hidden animate-pulse">
      {/* Teknikerkolumn */}
      <div className="flex-shrink-0 border-r border-slate-700/50" style={{ width: 224 }}>
        <div className="border-b border-slate-700/50 bg-slate-900/95 h-8" />
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-2 px-3 border-b border-slate-800/60" style={{ height: 88 }}>
            <div className="w-1 self-stretch rounded-full bg-slate-700/50" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-24 bg-slate-800/60 rounded" />
              <div className="h-2 w-16 bg-slate-800/40 rounded" />
              <div className="h-1 w-full bg-slate-800/30 rounded-full" />
            </div>
          </div>
        ))}
      </div>
      {/* Grid-area */}
      <div className="flex-1 overflow-hidden">
        <div className="h-8 bg-slate-900/95 border-b border-slate-700/50" />
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="border-b border-slate-800/60 relative" style={{ height: 88 }}>
            {/* Subtila vertikala linjer */}
            {Array.from({ length: 14 }, (_, h) => (
              <div key={h} className="absolute top-0 h-full border-l border-slate-800/20" style={{ left: h * 120 }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function CoordinatorSchedule() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [loading, setLoading] = useState(true)
  const [allCases, setAllCases] = useState<BeGoneCaseRow[]>([])
  const [contractCases, setContractCases] = useState<Case[]>([])
  const [absences, setAbsences] = useState<Absence[]>([])
  const [technicians, setTechnicians] = useState<Technician[]>([])
  const [selectedTechnicianIds, setSelectedTechnicianIds] = useState<Set<string>>(new Set())
  const [activeStatuses, setActiveStatuses] = useState<Set<string>>(new Set(DEFAULT_ACTIVE_STATUSES))

  // Refs för att undvika dubbel fetch-loop
  const selectedTechRef = useRef(selectedTechnicianIds)
  selectedTechRef.current = selectedTechnicianIds
  const isInitialLoad = useRef(true)

  // Vy-state
  const [currentDate, setCurrentDate] = useState(new Date())
  const [viewMode, setViewMode] = useState<ViewMode>('day')

  // Modal-state
  const [selectedCase, setSelectedCase] = useState<BeGoneCaseRow | null>(null)
  const [selectedContractCase, setSelectedContractCase] = useState<Case | null>(null)
  const [selectedRonderingCase, setSelectedRonderingCase] = useState<Case | null>(null)
  const [selectedEgenkontrollCase, setSelectedEgenkontrollCase] = useState<Case | null>(null)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isEditContractModalOpen, setIsEditContractModalOpen] = useState(false)
  const [isRonderingModalOpen, setIsRonderingModalOpen] = useState(false)
  const [isEgenkontrollModalOpen, setIsEgenkontrollModalOpen] = useState(false)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [caseTypeForCreate, setCaseTypeForCreate] = useState<CaseType | null>(null)
  // Förvald avtalskund (och enhet) när ett nytt ärende öppnas via ?newCase=1&customerId=
  const [createContractPrefill, setCreateContractPrefill] = useState<{ customerId: string; siteId: string | null } | null>(null)
  const [isAbsenceModalOpen, setIsAbsenceModalOpen] = useState(false)
  const [selectedAbsence, setSelectedAbsence] = useState<Absence | null>(null)
  // Gruppfrånvaro som dragits till ny tid: flytta alla eller bara en
  const [absenceMove, setAbsenceMove] = useState<{ absence: Absence; start: Date; end: Date; count: number } | null>(null)
  const [absenceMoveSaving, setAbsenceMoveSaving] = useState(false)
  const [openCommunicationOnLoad, setOpenCommunicationOnLoad] = useState(false)
  const [isActionableDrawerOpen, setIsActionableDrawerOpen] = useState(false)
  const [actionMap, setActionMap] = useState<Record<string, CoordinatorCaseAction>>({})
  // Boka in från lådan Att boka in: förstegsdialog + förifylld bokning (BokaIn)
  const [bokaIn, setBokaIn] = useState<{ caseId: string; tabell: ArendeTabell } | null>(null)

  // ─── Data-fetching (identisk med befintlig CoordinatorSchedule) ───

  const adaptCaseToBeGoneRow = (contractCase: Case & { customer?: any }): BeGoneCaseRow => {
    const customer = contractCase.customer || (contractCase as any).customer_data
    let displayTitle = contractCase.title
    if (customer?.is_multisite && customer?.site_name) {
      displayTitle = `${contractCase.title} - ${customer.site_name}`
    } else if (customer?.is_multisite && customer?.company_name) {
      displayTitle = `${contractCase.title} - ${customer.company_name}`
    }
    return {
      id: contractCase.id,
      case_id: contractCase.case_number,
      title: displayTitle,
      status: contractCase.status,
      priority: contractCase.priority,
      // Ärendets egen adress vinner — kunden kan ha angett en annan plats än
      // den som står på kundkortet. Adressen sparas som JSONB {formatted_address}
      // men äldre rader kan ha en rå sträng, så båda formaten hanteras.
      adress: (typeof contractCase.address === 'string'
        ? contractCase.address
        : contractCase.address?.formatted_address)
        || (contractCase as any).address_formatted
        || customer?.contact_address,
      // Ärendets kontaktuppgifter vinner över kundkortets — kunden kan ha angett
      // en annan kontaktperson för just detta ärende
      kontaktperson: contractCase.contact_person || customer?.contact_person,
      telefon: contractCase.contact_phone || customer?.contact_phone,
      email: contractCase.contact_email || customer?.contact_email,
      // Alternativ kontakt som kunden angett i anmälan
      alternative_contact_person: (contractCase as any).alternative_contact_person || null,
      alternative_contact_phone: (contractCase as any).alternative_contact_phone || null,
      alternative_contact_email: (contractCase as any).alternative_contact_email || null,
      start_date: contractCase.scheduled_start,
      due_date: contractCase.scheduled_end,
      primary_assignee_id: contractCase.primary_technician_id,
      primary_assignee_name: contractCase.primary_technician_name || null,
      primary_assignee_email: contractCase.primary_technician_email || null,
      // Sekundär/tertiär tekniker måste mappas - annars visas ärendet
      // bara på primärteknikerns schemarad (ScheduleGrid fördelar på alla tre)
      secondary_assignee_id: (contractCase as any).secondary_technician_id || null,
      secondary_assignee_name: (contractCase as any).secondary_technician_name || null,
      secondary_assignee_email: (contractCase as any).secondary_technician_email || null,
      tertiary_assignee_id: (contractCase as any).tertiary_technician_id || null,
      tertiary_assignee_name: (contractCase as any).tertiary_technician_name || null,
      tertiary_assignee_email: (contractCase as any).tertiary_technician_email || null,
      case_type: (
        contractCase.service_type === 'establishment' ? 'establishment' :
        // Avetablering: skapas bara vid uppsägning, öppnas som avtalsärende
        (contractCase.service_type as string) === 'decommission' ? 'decommission' :
        contractCase.service_type === 'inspection' ? 'inspection' :
        contractCase.service_type === 'rondering_trafikkontoret' ? 'rondering' :
        contractCase.service_type === 'egenkontroll_trafikkontoret' ? 'egenkontroll' :
        'contract'
      ) as any,
      description: contractCase.description,
      price: contractCase.price,
      created_at: contractCase.created_at,
      updated_at: contractCase.updated_at,
      skadedjur: contractCase.pest_type,
      annat_skadedjur: (contractCase as any).other_pest_type || null,
      pest_type: contractCase.pest_type,
      other_pest_type: (contractCase as any).other_pest_type,
      organization_number: customer?.organization_number || null,
      customer_id: contractCase.customer_id,
      bestallare: customer?.company_name || null,
      faktura_email: customer?.billing_email || customer?.contact_email || null,
      faktura_adress: customer?.billing_address || customer?.contact_address || null,
      parent_customer_id: customer?.parent_customer_id || null,
      oneflow_contract_id: contractCase.oneflow_contract_id || null,
      // Kundens ursprungliga tjänstetyp måste överleva inbokningen — case_type
      // ovan är en grövre gruppering och räcker inte för att skriva tillbaka rätt
      service_type: contractCase.service_type || null,
      // Enheten kunden valde i anmälan — avgör vilken enhet bokningsmodalen förväljer
      site_id: (contractCase as any).site_id || null,
      contract_id: (contractCase as any).contract_id || null,
      service_id: (contractCase as any).service_id || null,
      // Ärendemärkning som kunden fyllt i — koordinatorn ska slippa fråga efter den
      work_order_number: (contractCase as any).work_order_number || null,
      work_object: (contractCase as any).work_object || null,
      room_number: (contractCase as any).room_number || null,
      markning_faktura: (contractCase as any).invoice_marking || null,
    } as BeGoneCaseRow
  }

  const fetchData = useCallback(async () => {
    try {
      if (isInitialLoad.current) setLoading(true)

      // Ärendetabellerna hämtas i block om 1 000 (fetchAllRows). Utan det
      // stannade PostgREST tyst vid 1 000 rader: 2026-10-26 hade cases 1 088
      // rader och 40 kommande ärenden, bland dem Mathias Syrisk ortodoxa
      // 2026-10-23, syntes inte i schemat. id som andra sorteringsnyckel ger
      // stabila block.
      const [techResult, privateRows, businessRows, contractRows, absenceResult] = await Promise.all([
        supabase.from('technicians').select('*').eq('is_active', true).order('name'),
        fetchAllRows((from, to) => supabase.from('private_cases').select(`
          id, title, status, priority, start_date, due_date, created_at, updated_at,
          adress, kontaktperson, skadedjur, annat_skadedjur,
          e_post_kontaktperson, telefon_kontaktperson, personnummer, pris,
          primary_assignee_id, primary_assignee_name, primary_assignee_email,
          secondary_assignee_id, secondary_assignee_name, secondary_assignee_email,
          tertiary_assignee_id, tertiary_assignee_name, tertiary_assignee_email,
          description, rapport, r_rot_rut, r_fastighetsbeteckning,
          r_arbetskostnad, r_material_utrustning, r_servicebil,
          reklamation, vaggloss_angade_rum, case_number,
          material_cost, time_spent_minutes, work_started_at,
          parent_case_id, created_by_technician_id, created_by_technician_name,
          service_id, service:services!service_id(name),
          oneflow_contract_id
        `).is('legacy_archived_at', null).is('deleted_at', null).in('status', ALL_VALID_STATUSES).order('created_at', { ascending: false }).order('id').range(from, to)),
        fetchAllRows((from, to) => supabase.from('business_cases').select(`
          id, title, status, priority, start_date, due_date, created_at, updated_at,
          adress, kontaktperson, skadedjur, annat_skadedjur, bestallare, company_name,
          e_post_kontaktperson, telefon_kontaktperson, org_nr, pris,
          e_post_faktura, markning_faktura, customer_group_id,
          primary_assignee_id, primary_assignee_name, primary_assignee_email,
          secondary_assignee_id, secondary_assignee_name, secondary_assignee_email,
          tertiary_assignee_id, tertiary_assignee_name, tertiary_assignee_email,
          description, rapport, reklamation, vaggloss_angade_rum, case_number,
          material_cost, time_spent_minutes, work_started_at,
          parent_case_id, created_by_technician_id, created_by_technician_name,
          service_id, service:services!service_id(name),
          oneflow_contract_id
        `).is('legacy_archived_at', null).is('deleted_at', null).in('status', ALL_VALID_STATUSES).order('created_at', { ascending: false }).order('id').range(from, to)),
        fetchAllRows((from, to) => supabase.from('cases').select(`
          *, customer:customers(
            company_name, contact_address, contact_person, contact_phone,
            contact_email, billing_email, billing_address,
            organization_number, parent_customer_id, site_name, is_multisite
          ),
          contract:contracts!cases_contract_id_fkey(
            id, address_label, contact_address, oneflow_contract_id
          )
        `).is('deleted_at', null).in('status', ALL_VALID_STATUSES).order('created_at', { ascending: false }).order('id').range(from, to)),
        supabase.from('technician_absences').select('*'),
      ])

      if (techResult.error) throw techResult.error
      if (absenceResult.error) throw absenceResult.error

      const fetchedTechnicians = techResult.data || []
      setTechnicians(fetchedTechnicians)
      setAbsences(absenceResult.data || [])
      setContractCases(contractRows)

      // Fas 13b: oneflow_contract_id läses nu direkt från private_cases /
      // business_cases-kolumnen (ingen runtime-lookup behövs). case_type
      // är fortfarande JS-flagga för tabellrouting.
      const combinedCases = [
        ...privateRows.map(c => ({ ...c, case_type: 'private' as const })),
        ...businessRows.map(c => ({ ...c, case_type: 'business' as const })),
        ...contractRows.map(adaptCaseToBeGoneRow),
      ]

      // Batch-hämta besöksräknare från case_updates_log
      // Hämtar alla revisit_scheduled-rader (ej filtrerat på case_id — undviker för lång URL)
      const caseIds = combinedCases.map(c => c.id)
      const caseIdSet = new Set(caseIds)
      let visitCountMap: Record<string, number> = {}
      if (caseIds.length > 0) {
        const logRows = await fetchAllRows<{ case_id: string }>((from, to) => supabase
          .from('case_updates_log')
          .select('case_id')
          .eq('update_type', 'revisit_scheduled')
          .order('id')
          .range(from, to))
        if (logRows) {
          for (const row of logRows) {
            if (caseIdSet.has(row.case_id)) {
              visitCountMap[row.case_id] = (visitCountMap[row.case_id] || 0) + 1
            }
          }
        }
      }

      setAllCases(combinedCases.map(c => ({
        ...c,
        visit_number: (visitCountMap[c.id] || 0) + 1
      })) as BeGoneCaseRow[])

      if (selectedTechRef.current.size === 0 && fetchedTechnicians.length > 0) {
        const defaultSelected = fetchedTechnicians.filter(t => t.role === 'Skadedjurstekniker').map(t => t.id)
        setSelectedTechnicianIds(new Set(defaultSelected))
      }
    } catch (err) {
      console.error('Fel vid datahämtning:', err)
    } finally {
      setLoading(false)
      isInitialLoad.current = false
    }
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // ─── Öppna ärende från URL-param ───

  useEffect(() => {
    const openCaseId = searchParams.get('openCase')
    const scheduleCaseId = searchParams.get('scheduleCase')

    // Grundorsaksutredning från kundkortets rumsanalys — öppna bokningen förifylld
    const grundorsak = sessionStorage.getItem('begone-grundorsak-prefill')
    if (grundorsak) {
      sessionStorage.removeItem('begone-grundorsak-prefill')
      try {
        setSelectedCase(JSON.parse(grundorsak))
        setIsCreateModalOpen(true)
      } catch { /* trasig prefill ignoreras */ }
      return
    }

    // Öppna bokningsmodulen (CreateCaseModal) från Offerthantering "Boka"-knapp
    if (scheduleCaseId && allCases.length > 0) {
      const foundCase = allCases.find(c => c.id === scheduleCaseId)
      if (foundCase) {
        setSelectedCase(foundCase)
        setIsCreateModalOpen(true)
      }
      setSearchParams({})
      return
    }

    // Öppna EditCaseModal med kommunikationspanel (från Historik-knapp)
    if (!openCaseId || allCases.length === 0) return
    const foundCase = allCases.find(c => c.id === openCaseId)
    if (foundCase) {
      // comm=0 öppnar bara ärendet (t.ex. tillbaka från en specialrapport)
      if (searchParams.get('comm') !== '0') setOpenCommunicationOnLoad(true)
      // Avtalsärenden (även rondering och egenkontroll) får sin egen modal via openContractCase
      const cc = contractCases.find(c => c.id === foundCase.id)
      if (cc) {
        openContractCase(cc)
      } else if (foundCase.case_type !== 'contract') {
        setSelectedCase(foundCase); setIsEditModalOpen(true)
      }
      setSearchParams({})
    } else if (!loading) {
      setSearchParams({})
    }
  }, [searchParams, allCases, contractCases, loading])

  // ─── Förval av tekniker från URL-param (?tech=<id>[,<id>]) ───
  // Körs när teknikerna laddats och ersätter standardurvalet. Okända id:n ignoreras.
  useEffect(() => {
    const techParam = searchParams.get('tech')
    if (!techParam || technicians.length === 0) return
    const wanted = techParam.split(',').map(s => s.trim()).filter(Boolean)
    const valid = wanted.filter(id => technicians.some(t => t.id === id))
    if (valid.length > 0) {
      setSelectedTechnicianIds(new Set(valid))
    } else {
      toast.error('Teknikern kunde inte hittas i schemat')
    }
    const next = new URLSearchParams(searchParams)
    next.delete('tech')
    setSearchParams(next, { replace: true })
  }, [searchParams, technicians, setSearchParams])

  // ─── Nytt ärende från URL-param (?newCase=1[&customerId=<id>]) ───
  // Med customerId öppnas bokningen i avtalsläge med kunden förvald; är kunden en
  // enhet förväljs huvudkontoret som kund och enheten som enhet.
  useEffect(() => {
    if (searchParams.get('newCase') !== '1') return
    const customerIdParam = searchParams.get('customerId')
    const next = new URLSearchParams(searchParams)
    next.delete('newCase')
    next.delete('customerId')
    setSearchParams(next, { replace: true })

    if (!customerIdParam) {
      setSelectedCase(null)
      setCaseTypeForCreate(null)
      setCreateContractPrefill(null)
      setIsCreateModalOpen(true)
      return
    }

    // Ingen avbrytning vid omkörning: parametern rensas ovan, vilket kör effekten igen
    ;(async () => {
      const { data: customer, error } = await supabase
        .from('customers')
        .select('id, parent_customer_id')
        .eq('id', customerIdParam)
        .maybeSingle()
      if (error) throw error
      setSelectedCase(null)
      setCaseTypeForCreate(null)
      if (customer) {
        setCreateContractPrefill(customer.parent_customer_id
          ? { customerId: customer.parent_customer_id, siteId: customer.id }
          : { customerId: customer.id, siteId: null })
      } else {
        toast.error('Kunden kunde inte hittas, välj kund i formuläret')
        setCreateContractPrefill(null)
      }
      setIsCreateModalOpen(true)
    })().catch(err => {
      console.error('Kunde inte förbereda nytt ärende:', err)
      toast.error('Kunde inte öppna nytt ärende för kunden')
    })
  }, [searchParams, setSearchParams])

  // ─── Filtrerade ärenden ───

  const scheduledCases = useMemo(() => allCases.filter(isScheduledCase), [allCases])
  const actionableCases = useMemo(() =>
    allCases.filter(c => isDocumentSignedAwaitingStatus(c.status) && c.oneflow_contract_id),
    [allCases]
  )

  // Hämta coordinator actions för "att boka in"-ärenden
  useEffect(() => {
    if (actionableCases.length === 0) return
    const ids = actionableCases.map(c => c.id)
    CasePipelineService.getActionsForCases(ids)
      .then(setActionMap)
      .catch(err => console.warn('Kunde inte hämta coordinator actions:', err))
  }, [actionableCases])

  const handleActionUpdate = useCallback((caseId: string, action: CoordinatorCaseAction) => {
    setActionMap(prev => ({ ...prev, [caseId]: action }))
  }, [])

  const filteredScheduledCases = useMemo(() => {
    return scheduledCases.filter(c => {
      if (!activeStatuses.has(c.status)) return false
      if (selectedTechnicianIds.size > 0) {
        const ids = [c.primary_assignee_id, c.secondary_assignee_id, c.tertiary_assignee_id].filter(Boolean)
        if (ids.length > 0 && !ids.some(id => selectedTechnicianIds.has(id!))) return false
      }
      return true
    })
  }, [scheduledCases, activeStatuses, selectedTechnicianIds])

  // Filtrerade tekniker (bara valda)
  const filteredTechnicians = useMemo(
    () => technicians.filter(t => selectedTechnicianIds.size === 0 || selectedTechnicianIds.has(t.id)),
    [technicians, selectedTechnicianIds]
  )

  // ─── Modal-hantering ───

  // OBS: 'inspection' (avtalat servicebesök) går numera till EditContractCaseModal
  // (fullfjädrad modal med "Gå till inspektion"-knapp) — InspectionCaseModal är utfasad
  const openContractCase = useCallback((cc: Case) => {
    if (cc.service_type === 'rondering_trafikkontoret') {
      setSelectedRonderingCase(cc); setIsRonderingModalOpen(true)
    } else if (cc.service_type === 'egenkontroll_trafikkontoret') {
      setSelectedEgenkontrollCase(cc); setIsEgenkontrollModalOpen(true)
    } else {
      setSelectedContractCase(cc); setIsEditContractModalOpen(true)
    }
  }, [])

  const handleOpenCaseModal = useCallback((caseData: BeGoneCaseRow) => {
    if (caseData.case_type === 'contract' || caseData.case_type === 'establishment' || (caseData as { case_type?: string }).case_type === 'decommission' || caseData.case_type === 'inspection' || (caseData as any).case_type === 'rondering' || (caseData as any).case_type === 'egenkontroll') {
      const cc = contractCases.find(c => c.id === caseData.id)
      if (cc) openContractCase(cc)
    } else {
      setSelectedCase(caseData); setIsEditModalOpen(true)
    }
  }, [contractCases, openContractCase])

  const handleOpenHistory = useCallback((caseData: BeGoneCaseRow) => {
    setOpenCommunicationOnLoad(true)
    handleOpenCaseModal(caseData)
  }, [handleOpenCaseModal])

  // Öppna ett befintligt ärende i sin hanteringsmodal — från kundkortets läsvy
  // ("Öppna i schemat"). Nyckeln konsumeras först när ärendelistan är laddad.
  useEffect(() => {
    const raw = sessionStorage.getItem('begone-oppna-arende')
    if (!raw || allCases.length === 0) return
    try {
      const target = JSON.parse(raw) as { id?: string }
      const found = allCases.find(c => c.id === target.id)
      if (found) {
        sessionStorage.removeItem('begone-oppna-arende')
        handleOpenCaseModal(found)
      } else if (!loading) {
        sessionStorage.removeItem('begone-oppna-arende')
        toast.error('Ärendet kunde inte öppnas i schemat — det ligger utanför schemats statusar.')
      }
    } catch {
      sessionStorage.removeItem('begone-oppna-arende')
    }
  }, [allCases, loading, handleOpenCaseModal])

  const handleSchedulePendingCase = (caseData: Case & { customer?: any }) => {
    const adaptedCase = adaptCaseToBeGoneRow(caseData)
    setSelectedCase(adaptedCase)
    setIsCreateModalOpen(true)
  }

  // Signerat dokument: Boka in skapar ett nytt ärende, flyttar offertens rader,
  // stänger ursprungsärendet och markerar dokumentet bokat (bokaInService)
  const handleScheduleFromDrawer = useCallback((caseData: BeGoneCaseRow) => {
    const caseType = (caseData as { case_type?: string }).case_type
    const tabell: ArendeTabell = caseType === 'private'
      ? 'private_cases'
      : caseType === 'business' ? 'business_cases' : 'cases'
    setBokaIn({ caseId: caseData.id, tabell })
    setIsActionableDrawerOpen(false)
  }, [])

  const handleUpdateSuccess = () => {
    setIsEditModalOpen(false)
    setIsEditContractModalOpen(false)
    fetchData()
  }

  // Radera i ärendemodalen: ta bort besöket ur schemat direkt
  const handleCaseDeleted = (caseId: string) => {
    setAllCases(prev => prev.filter(c => c.id !== caseId))
    setContractCases(prev => prev.filter(c => c.id !== caseId))
    setIsEditModalOpen(false)
    setIsEditContractModalOpen(false)
  }

  const handleCaseMoved = useCallback(async (
    caseId: string,
    newStart: Date,
    caseData: BeGoneCaseRow,
    newTechnicianId?: string
  ) => {
    const startRaw = caseData.start_date || caseData.due_date
    const endRaw = caseData.due_date || caseData.start_date
    const duration = startRaw && endRaw
      ? new Date(endRaw).getTime() - new Date(startRaw).getTime()
      : 60 * 60 * 1000
    const newEnd = new Date(newStart.getTime() + Math.abs(duration))
    const shouldChangeTech = newTechnicianId && newTechnicianId !== caseData.primary_assignee_id
    const newTech = (shouldChangeTech && newTechnicianId)
      ? technicians.find(t => t.id === newTechnicianId)
      : undefined

    // Schemavalidering — avvisa drop utanför arbetstid
    const techForCheck = shouldChangeTech ? newTech : technicians.find(t => t.id === caseData.primary_assignee_id)
    if (techForCheck?.work_schedule) {
      if (!isTechWorkingAt(techForCheck.work_schedule as WorkSchedule, newStart)) {
        toast.error(`${techForCheck.name} arbetar inte ${formatTime(newStart)} den dagen`)
        return
      }
    }

    // Optimistisk uppdatering
    setAllCases(prev => prev.map(c =>
      c.id === caseId
        ? {
            ...c,
            start_date: newStart.toISOString(),
            due_date: newEnd.toISOString(),
            ...(shouldChangeTech ? {
              primary_assignee_id: newTechnicianId,
              ...(newTech ? { primary_assignee_name: newTech.name } : {}),
            } : {}),
          }
        : c
    ))
    // VIKTIGT: även contractCases måste uppdateras - handleOpenCaseModal
    // hämtar avtalsärenden därifrån, och en stale rad gör att modalen
    // öppnas med gamla tider som sedan skrivs tillbaka vid Spara
    setContractCases(prev => prev.map(c =>
      c.id === caseId
        ? {
            ...c,
            scheduled_start: newStart.toISOString(),
            scheduled_end: newEnd.toISOString(),
            ...(shouldChangeTech && newTech ? {
              primary_technician_id: newTechnicianId,
              primary_technician_name: newTech.name,
            } : {}),
          }
        : c
    ))

    try {
      // Avtalsbaserade ärenden ligger i cases-tabellen men får case_type efter
      // sin tjänstetyp vid inläsning (adaptCaseToBeGoneRow) — alla dessa måste
      // skrivas till cases, inte private/business_cases.
      const CONTRACT_CASE_TYPES = ['contract', 'establishment', 'decommission', 'inspection', 'rondering', 'egenkontroll']
      if (CONTRACT_CASE_TYPES.includes(caseData.case_type as string)) {
        const updateData: Record<string, string> = {
          scheduled_start: newStart.toISOString(),
          scheduled_end: newEnd.toISOString(),
        }
        if (shouldChangeTech && newTech) {
          updateData.primary_technician_id = newTechnicianId!
          updateData.primary_technician_name = newTech.name || ''
        }
        const { data, error } = await supabase.from('cases').update(updateData).eq('id', caseId).select('id')
        if (error) throw error
        // 0 träffade rader är "OK" i Supabase — behandla som fel så att en
        // felriktad uppdatering aldrig ser ut som en lyckad sparning
        if (!data || data.length === 0) throw new Error(`Inget avtalsärende med id ${caseId}`)
      } else {
        const table = caseData.case_type === 'business' ? 'business_cases' : 'private_cases'
        const updateData: Record<string, string> = {
          start_date: newStart.toISOString(),
          due_date: newEnd.toISOString(),
        }
        if (shouldChangeTech && newTech) {
          updateData.primary_assignee_id = newTechnicianId!
          updateData.primary_assignee_name = newTech.name || ''
        }
        const { data, error } = await supabase.from(table).update(updateData).eq('id', caseId).select('id')
        if (error) throw error
        if (!data || data.length === 0) throw new Error(`Inget ärende med id ${caseId} i ${table}`)
      }
    } catch (err) {
      console.error('Error moving case:', err)
      toast.error('Kunde inte flytta ärendet')
      fetchData()
    }
  }, [fetchData, technicians])

  const handleAbsenceClick = useCallback((a: Absence) => {
    setSelectedAbsence(a); setIsAbsenceModalOpen(true)
  }, [])

  // Uppdatera tiden på frånvarorader, lokalt först och sedan i databasen
  const moveAbsenceRows = useCallback(async (ids: string[], start: Date, end: Date, extra: Partial<Absence> = {}) => {
    const fields = { start_date: toLocalISOStringWithOffset(start), end_date: toLocalISOStringWithOffset(end), ...extra }
    setAbsences(prev => prev.map(a => ids.includes(a.id) ? { ...a, ...fields } : a))
    const { error } = await supabase.from('technician_absences').update(fields).in('id', ids)
    if (error) throw error
  }, [])

  const handleAbsenceMoved = useCallback(async (absenceId: string, newStart: Date, technicianId: string) => {
    const a = absences.find(x => x.id === absenceId)
    if (!a) return
    const duration = new Date(a.end_date).getTime() - new Date(a.start_date).getTime()
    const newEnd = new Date(newStart.getTime() + duration)
    if (newStart.getTime() === new Date(a.start_date).getTime() && technicianId === a.technician_id) return
    const members = a.group_id ? absences.filter(x => x.group_id === a.group_id) : [a]
    if (members.length > 1) {
      setAbsenceMove({ absence: a, start: newStart, end: newEnd, count: members.length })
      return
    }
    try {
      // Enskild frånvaro kan också dras till en annan tekniker
      await moveAbsenceRows([a.id], newStart, newEnd, technicianId !== a.technician_id ? { technician_id: technicianId } : {})
      toast.success(`${franvaroRubrik(a)} flyttad till ${formatTime(newStart)}`)
    } catch (err) {
      console.error('Kunde inte flytta frånvaron:', err)
      toast.error('Kunde inte flytta frånvaron')
      fetchData()
    }
  }, [absences, moveAbsenceRows, fetchData])

  const confirmAbsenceMove = useCallback(async (all: boolean) => {
    if (!absenceMove) return
    const { absence: a, start, end, count } = absenceMove
    setAbsenceMoveSaving(true)
    try {
      if (all) {
        const ids = absences.filter(x => x.group_id === a.group_id).map(x => x.id)
        await moveAbsenceRows(ids, start, end)
        toast.success(`${franvaroRubrik(a)} flyttad till ${formatTime(start)} för ${count} tekniker`)
      } else {
        // Raden lämnar gruppen och blir en egen frånvaro
        await moveAbsenceRows([a.id], start, end, { group_id: null })
        const name = technicians.find(t => t.id === a.technician_id)?.name ?? 'teknikern'
        toast.success(`${franvaroRubrik(a)} flyttad till ${formatTime(start)} för ${name}`)
      }
    } catch (err) {
      console.error('Kunde inte flytta frånvaron:', err)
      toast.error('Kunde inte flytta frånvaron')
      fetchData()
    } finally {
      setAbsenceMoveSaving(false)
      setAbsenceMove(null)
    }
  }, [absenceMove, absences, moveAbsenceRows, technicians, fetchData])

  const handleSearchSelectCase = useCallback(async (caseId: string, caseType: SearchCaseType) => {
    try {
      if (caseType === 'contract') {
        // Redan inläst i schemat? Annars (t.ex. borttaget) hämtas raden med samma form
        const loaded = contractCases.find(c => c.id === caseId)
        if (loaded) { openContractCase(loaded); return }
        const { data } = await supabase.from('cases').select(`
          *, customer:customers(
            company_name, contact_address, contact_person, contact_phone,
            contact_email, billing_email, billing_address,
            organization_number, parent_customer_id, site_name, is_multisite
          ),
          contract:contracts!cases_contract_id_fkey(
            id, address_label, contact_address, oneflow_contract_id
          )
        `).eq('id', caseId).single()
        if (data) openContractCase(data as Case)
        return
      }
      const table = caseType === 'private' ? 'private_cases' : 'business_cases'
      const { data } = await supabase.from(table).select('*').eq('id', caseId).single()
      if (data) {
        const caseData = { ...data, case_type: caseType } as BeGoneCaseRow
        setSelectedCase(caseData)
        setIsEditModalOpen(true)
      }
    } catch (err) {
      console.error('Could not open case:', err)
    }
  }, [contractCases, openContractCase])

  // Async så CreateCaseModal kan await:a och vänta in färsk data innan
  // modalen stängs — annars renderar EditCaseModal stale state vid klick.
  const handleCreateSuccess = async () => {
    setIsCreateModalOpen(false)
    setSelectedCase(null)
    setCreateContractPrefill(null)
    await fetchData()
  }
  const handleAbsenceSaved = () => { fetchData() }

  // ─── Render ───

  return (
    <>
      <div className="text-white flex flex-col h-[calc(100vh-3rem)]">
        <ScheduleHeader
          currentDate={currentDate}
          viewMode={viewMode}
          onChangeDate={setCurrentDate}
          onChangeView={setViewMode}
          onCreateCase={(type) => { setSelectedCase(null); setCaseTypeForCreate(type); setIsCreateModalOpen(true) }}
          onCreateAbsence={() => { setSelectedAbsence(null); setIsAbsenceModalOpen(true) }}
          stats={{
            scheduled: filteredScheduledCases.length,
            toBook: actionableCases.length,
            technicians: filteredTechnicians.length,
          }}
          activeStatuses={activeStatuses}
          setActiveStatuses={setActiveStatuses}
          defaultStatuses={new Set(DEFAULT_ACTIVE_STATUSES)}
          technicians={technicians}
          selectedTechnicianIds={selectedTechnicianIds}
          setSelectedTechnicianIds={setSelectedTechnicianIds}
          isActionableOpen={isActionableDrawerOpen}
          onToggleActionable={() => setIsActionableDrawerOpen(v => !v)}
          onSelectCase={handleSearchSelectCase}
        />

        <AnimatePresence>
          {isActionableDrawerOpen && (
            <ActionableCasesDrawer
              cases={actionableCases}
              actionMap={actionMap}
              onScheduleCase={handleScheduleFromDrawer}
              onActionUpdate={handleActionUpdate}
              onOpenHistory={handleOpenHistory}
              onOpenCase={handleOpenCaseModal}
              onClose={() => setIsActionableDrawerOpen(false)}
            />
          )}
        </AnimatePresence>

        {loading ? (
          <ScheduleSkeleton />
        ) : (
          <ScheduleGrid
            technicians={filteredTechnicians}
            cases={filteredScheduledCases}
            absences={absences}
            currentDate={currentDate}
            viewMode={viewMode}
            onCaseClick={handleOpenCaseModal}
            onAbsenceClick={handleAbsenceClick}
            onChangeView={setViewMode}
            onChangeDate={setCurrentDate}
            onCaseMoved={handleCaseMoved}
            onAbsenceMoved={handleAbsenceMoved}
          />
        )}
      </div>

      {/* Modaler — identiska med befintlig sida */}
      <EditCaseModal
        isOpen={isEditModalOpen}
        onClose={() => { setIsEditModalOpen(false); setOpenCommunicationOnLoad(false) }}
        onSuccess={handleUpdateSuccess}
        onDeleted={handleCaseDeleted}
        caseData={selectedCase as any}
        technicians={technicians}
        openCommunicationOnLoad={openCommunicationOnLoad}
      />
      <EditContractCaseModal
        isOpen={isEditContractModalOpen}
        onClose={() => { setIsEditContractModalOpen(false); setSelectedContractCase(null); setOpenCommunicationOnLoad(false) }}
        onSuccess={handleUpdateSuccess}
        onDeleted={handleCaseDeleted}
        caseData={selectedContractCase}
      />
      <RonderingCaseModal
        isOpen={isRonderingModalOpen}
        onClose={() => { setIsRonderingModalOpen(false); setSelectedRonderingCase(null) }}
        onSuccess={handleUpdateSuccess}
        caseData={selectedRonderingCase}
      />
      <EgenkontrollCaseModal
        isOpen={isEgenkontrollModalOpen}
        onClose={() => { setIsEgenkontrollModalOpen(false); setSelectedEgenkontrollCase(null) }}
        onSuccess={handleUpdateSuccess}
        caseData={selectedEgenkontrollCase}
      />
      <CreateCaseModal
        isOpen={isCreateModalOpen}
        onClose={() => { setIsCreateModalOpen(false); setSelectedCase(null); setCaseTypeForCreate(null); setCreateContractPrefill(null) }}
        onSuccess={handleCreateSuccess}
        technicians={technicians}
        initialCaseData={selectedCase}
        initialCaseType={caseTypeForCreate}
        allowedCaseTypes={createContractPrefill ? CONTRACT_CREATE_TYPES : null}
        initialContractCustomerId={createContractPrefill?.customerId ?? null}
        initialSiteId={createContractPrefill?.siteId ?? null}
      />
      {bokaIn && (
        <BokaIn
          kalla={{ typ: 'arende', caseId: bokaIn.caseId, tabell: bokaIn.tabell }}
          oppen
          onStang={() => setBokaIn(null)}
          onKlar={() => { setBokaIn(null); fetchData() }}
          tekniker={technicians}
        />
      )}
      <FranvaroModal
        isOpen={isAbsenceModalOpen}
        onClose={() => { setIsAbsenceModalOpen(false); setSelectedAbsence(null) }}
        onSaved={handleAbsenceSaved}
        technicians={technicians}
        absences={absences}
        cases={scheduledCases}
        absence={selectedAbsence}
        defaultDate={currentDate}
      />
      <FranvaroFlyttaDialog
        fraga={absenceMove ? {
          rubrik: franvaroRubrik(absenceMove.absence),
          nyTid: `${formatTime(absenceMove.start)} till ${formatTime(absenceMove.end)}`,
          antal: absenceMove.count,
          teknikerNamn: technicians.find(t => t.id === absenceMove.absence.technician_id)?.name ?? 'den här teknikern',
        } : null}
        onAlla={() => confirmAbsenceMove(true)}
        onBaraEn={() => confirmAbsenceMove(false)}
        onAvbryt={() => setAbsenceMove(null)}
        sparar={absenceMoveSaving}
      />
      <PendingRequestsNotifier onScheduleClick={handleSchedulePendingCase} />
      <GlobalCoordinatorChat
        currentPage="schedule"
        contextData={{ technicians, scheduledCases: filteredScheduledCases, actionableCases, absences }}
      />
    </>
  )
}
