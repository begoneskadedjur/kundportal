// src/components/admin/customers/record/CustomerRecordContent.tsx
// Delat record-innehåll för kundsidan (density='full') och peek-panelen
// (density='peek'). Sidan visar flikar (hidden-pattern); peek visar en kompakt
// version: RecordHeader + avtalskorten (kollapsade). Kunddata kommer från
// useCustomerRecord via anroparen.
//
// Avtalskarta 2, etapp 3a (3.145.0): sidan är ett träd till vänster (kund,
// avtal, delar, enheter, avrop) och flikar överst som alla filtreras på
// urvalet i trädet. ?tab= och ?urval= ligger i URL:en.
//
// 3.159.0: kundkortet förlitar sig helt på det nya sättet att hantera avtal.
// Gamla avtalskartan (ContractMapSection) monteras inte längre. Det som
// kartan gjorde finns här: avtalets inställningsgrupper i flödet under
// Inställningar (kundkort2/AvtalsInstallningar), arbetslistans uppgifter som
// rutor (kundkort2/UppgiftModal, AddonDecisionModal), Kontrollera fakturorna
// (kundkort2/useFakturaKontroll), Nytt avtal (kundkort2/NyttAvtalModal) och
// Lägg till enheter i § 1 (kundkort2/LaggTillEnheter). Gamla länkar med
// ?tab=avtalskarta, ?panel= och ?todo= tolkas av readInitialView.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Archive } from 'lucide-react'
import {
  DATAMANGD_TEXT,
  contractDisplayName,
  contractEffectiveAnnualValue,
  customerRowName,
  isEndedContract,
  isImportedContract,
  type CustomerRecordData,
  type Datamangd,
  type RecordInvoice,
  type RecordAddition,
  type RecordBillingItem,
  type RecordCase,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
  type RecordPremiumEvent,
} from '../../../../hooks/useCustomerRecord'
import RecordHeader from './RecordHeader'
import ContractCard from './ContractCard'
import {
  buildFamilyTimeline,
  nextUpcomingEvent,
} from './ContractTimelineList'
import { buildUpcomingInvoiceEvents, useUpcomingInvoices } from './useUpcomingInvoices'
import ContractTimeline from './ContractTimeline'
import BillingChainSection from './BillingChainSection'
import InvoiceDeliveryPanel from '../../invoicing/InvoiceDeliveryPanel'
import AdhocGroupingRow from './AdhocGroupingRow'
import { useAuth } from '../../../../contexts/AuthContext'
import UnitsSection from './UnitsSection'
import AccessAccountsSection from './AccessAccountsSection'
import CustomerCasesSection from './CustomerCasesSection'
import RevenueSection from './RevenueSection'
import CustomerPulseRow from './CustomerPulseRow'
import CaseDetailPanel from './CaseDetailPanel'
import CustomerEquipmentSection from './CustomerEquipmentSection'
import PaymentBlockSection, { PaymentBlockStrip } from './PaymentBlockSection'
import { EmptyContractsIllustration } from './ContractGlyphs'
import { contractState, isTerminatedButRunning, todayKey } from '../../../../utils/contractLifecycle'
import { AngraUppsagningModal, SagUppAvtaletModal, angraUppsagningen, sagUppAvtalet } from './AvtalUppsagning'
import { fetchContractWorkItems, refreshContractWorkItems } from '../../../../hooks/useContractWorkItems'
import { addonBricksFromStationer, addonUnitIdsForContract, bricksForUnits } from '../../../../hooks/useAddonBricks'
import { supabase } from '../../../../lib/supabase'
import { inomhusPerAgare, stationInfoFran, useStationer } from './kundkort2/useStationer'
import { Felruta, Laddar } from './kundkort3/Felruta'
import type { ContractWorkItem } from '../../../../shared/contractWorkItems'
import type { AddonBrick } from '../../../../types/addonStations'
import { ContractScopeService } from '../../../../services/contractScopeService'
import { buildRenewalPrefill } from '../../../../utils/contractRenewalPrefill'
import AddonDecisionModal from './AddonDecisionModal'
import type { AddonDecisionPrompt } from './AddonDecisionCore'
import { useFrameworkAgreements } from '../../../../hooks/useFrameworkAgreements'
import { Icon } from '../../../icons/Icon'
import type { SettingsGroup } from './contractCompleteness'
import ContractTree from './kundkort2/ContractTree'
import { regionalKindLabel, unitsInRegion } from '../../../../shared/siteHierarchy'
import { RegionMapCard } from './kundkort2/RegionMapCard'
import { useRegionShapes } from './kundkort2/useRegionMap'
import { partLabel, taktText } from './kundkort2/agreement'
import { buildRegionLookup } from './kundkort2/unitGroups'
import AgreementDocument from './kundkort2/AgreementDocument'
import AvtalsTidslinje from './kundkort2/AvtalsTidslinje'
import AttGora from './kundkort2/AttGora'
import { buildTodos, type TodoItem } from './kundkort2/todos'
import { AvropOverview, ContractUnitsOverview, PartOverview, UnitCard, type RegionUnitRow } from './kundkort2/ScopeOverview'
import { AvropSettings, ContractSettings, PartSettings, UnitSettings } from './kundkort2/SettingsTab'
import { sumOnSite, useAddonData, useContractLines, useContractPartsFor, useCustomerNotes } from './kundkort2/useKundkortData'
import Anteckningar, { AnteckningarKort } from './kundkort2/Anteckningar'
import { filterNotes, isFlagged, noteTarget, noteTodos, noteWhere, openNoteCount } from './kundkort2/notes'
import type { CustomerNote } from '../../../../types/customerNotes'
import NyDel from './kundkort2/NyDel'
import TillaggUtfall from './kundkort2/TillaggUtfall'
import { KNAPP_PRIMAR, KNAPP_SEKUNDAR, SEKUNDAR_KOMPAKT, SPARA_KOMPAKT } from './kundkort2/styles'
import AvtalsInstallningar from './kundkort2/AvtalsInstallningar'
import UppgiftModal from './kundkort2/UppgiftModal'
import NyttAvtalModal from './kundkort2/NyttAvtalModal'
import KundensAvtalsfakturering from './kundkort2/KundensAvtalsfakturering'
import { useFakturaKontroll } from './kundkort2/useFakturaKontroll'
import { Fakta, FaktaLista, Sektion, SektionsRubrik } from './kundkort2/ui'
import { KUND_HJALP } from './kundkort2/installningarHjalp'
import {
  KUND,
  RECORD_TABS,
  buildTree,
  filterAccess,
  filterAdditions,
  filterBillingItems,
  filterCases,
  filterContractSites,
  filterContracts,
  filterInspections,
  filterInvoices,
  filterSchedules,
  filterUnits,
  filterWorkItems,
  findContract,
  findPart,
  findUnit,
  normalizeSelection,
  parseSelection,
  readInitialView,
  resolveScope,
  scopedFamily,
  serializeSelection,
  type RecordTab,
  type Selection,
} from './kundkort2/selection'

function WhisperHeader({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs uppercase tracking-wide text-slate-500 mb-3">{children}</h2>
}

/**
 * Datamängderna varje flik visar (etapp 2). Laddar någon av dem visas en
 * laddrad i stället för fliken, har någon felat visas felrutan med Försök
 * igen i stället för en tom lista. Översikten och Inställningar visar sitt
 * innehåll med felrutorna överst, eftersom de bara delvis bygger på mängderna.
 */
const FLIKENS_MANGDER: Record<RecordTab, Datamangd[]> = {
  oversikt: [],
  anteckningar: [],
  arenden: ['arenden', 'kontroller', 'scheman', 'fakturor', 'omfattning'],
  utrustning: ['kontroller'],
  fakturering: ['fakturor', 'arenden', 'underlag'],
  intakter: ['fakturor', 'tillagg', 'arenden', 'underlag', 'arbetsrader'],
  installningar: ['premie', 'omfattning', 'arenden', 'kontroller', 'scheman', 'handelser', 'tillagg', 'underlag'],
  atkomst: ['atkomst'],
}

/** Kortets arbetslista läses om så här ofta även utan realtidshändelse (samma som arbetslistans sida) */
const ARBETSLISTA_INTERVALL_MS = 120000

interface Props {
  data: CustomerRecordData
  /** T.ex. "/admin/befintliga-kunder" */
  basePath: string
  /** 'full' = hela sidan med flikar, 'peek' = kompakt högerpanel */
  density: 'peek' | 'full'
  /** Refetch efter mutation (Avtalskartan). Saknas den göms kartfliken. */
  onDataChanged?: () => void | Promise<void>
  /** Försök igen för en datamängd som inte gick att hämta (useCustomerRecord.retry) */
  onRetry?: (m: Datamangd) => void | Promise<void>
}

export default function CustomerRecordContent({ data, basePath, density, onDataChanged, onRetry }: Props) {
  // ?tab= och ?urval= öppnar rätt flik och urval direkt. Gamla länkar
  // (?tab=avtalskarta, ?panel=, ?todo= från notiser, kundlistan och
  // fakturorna) leder till rätt ställe här (readInitialView).
  const [initialView] = useState(() => readInitialView(typeof window !== 'undefined' ? window.location.search : ''))
  const [activeTab, setActiveTab] = useState<RecordTab>(initialView.tab)
  // Flikpanelerna monteras vid första besöket och göms sedan med hidden
  // (avmonteras aldrig). Förut monterades alla dolda flikar direkt vid start.
  const [besokta, setBesokta] = useState<ReadonlySet<RecordTab>>(() => new Set([initialView.tab]))
  if (!besokta.has(activeTab)) setBesokta(new Set([...besokta, activeTab]))
  const navigate = useNavigate()
  /** Avtalets inställningsgrupp som är öppen under Inställningar (contractId null = första avtalet) */
  const [settingsOpen, setSettingsOpen] = useState<{ contractId: string | null; group: SettingsGroup; focusAnchor: boolean; jump?: number } | null>(
    () => (onDataChanged ? initialView.settings : null)
  )
  /** Arbetslistans uppgift från länken, och uppgiften vars ruta är öppen */
  const [pendingWorkItem, setPendingWorkItem] = useState(() => (onDataChanged ? initialView.workItem : null))
  const [openWorkItem, setOpenWorkItem] = useState<ContractWorkItem | null>(null)
  /** Nytt avtal, valfritt med förvald utgångspunkt (kundrad:<id>, import:<id>) */
  const [nyttAvtal, setNyttAvtal] = useState<{ source: string | null } | null>(null)
  // Säg upp avtalet / Ångra uppsägningen (knappen vid flikraden)
  const [uppsagningOppen, setUppsagningOppen] = useState(false)
  const [uppsagningBusy, setUppsagningBusy] = useState(false)
  // Ångra uppsägningen från tidslinjen i Löptid (samma bekräftelseruta)
  const [angraFranTidslinje, setAngraFranTidslinje] = useState<RecordContract | null>(null)
  const [rawUrval, setRawUrval] = useState<string | null>(() =>
    initialView.urval ?? (data.customer.id !== data.root.id ? `enhet:${data.customer.id}` : null)
  )
  /** Bumpas efter skrivningar i kundkortet så delar och avtalsrader läses om */
  const [reloadKey, setReloadKey] = useState(0)
  const [notesKey, setNotesKey] = useState(0)
  /** Anteckningen att skrolla till när fliken Anteckningar öppnas från Att göra eller Översikt */
  const [focusNote, setFocusNote] = useState<string | null>(null)
  /** Ny del eller Dela upp i delar, öppen för ett avtal */
  const [partWizard, setPartWizard] = useState<{ contractId: string; mode: 'ny' | 'dela' } | null>(null)
  /** Skrolla till Tillägg och utfall när Utrustning-fliken öppnats från § 3 */
  const [scrollToAddons, setScrollToAddons] = useState(false)
  // Ärendet visas i en LÄSVY som hämtar sin egen data. Redigering sker i
  // ärendevyn — de fulla modalerna är arbetsverktyg med tabellspecifika
  // fältnamn och hör inte hemma här.
  const [openCase, setOpenCase] = useState<RecordCase | null>(null)
  // Betalningsspärren (3.128.0): räknare som läser om raden och sektionen efter en åtgärd
  const [paymentBlockVersion, setPaymentBlockVersion] = useState(0)
  /** Besluta tillägg: beslutet som ska öppnas (länken eller knappen), och rutan som är öppen */
  // afterLoad: rutan öppnas först när brickorna lästs om efter begäran (färska stationer)
  const [pendingDecide, setPendingDecide] = useState<{ contractId: string | null; unitId: string | null; afterLoad: number } | null>(
    () => (onDataChanged && initialView.addonDecide ? { ...initialView.addonDecide, afterLoad: 0 } : null)
  )
  const [addonDecision, setAddonDecision] = useState<AddonDecisionPrompt | null>(null)
  const [bricksKey, setBricksKey] = useState(0)

  const derived = useMemo(() => {
    const { customer, root, units, contracts, billingItems, additions, premiumEvents, contractSites, caseCounts } = data

    const family: RecordCustomer[] = [root, ...units]
    const nameById = new Map(family.map((c) => [c.id, customerRowName(c)]))
    const customerById = new Map(family.map((c) => [c.id, c]))

    const additionsByCustomer = new Map<string, RecordAddition[]>()
    for (const a of additions) {
      const list = additionsByCustomer.get(a.customer_id) ?? []
      list.push(a)
      additionsByCustomer.set(a.customer_id, list)
    }
    const billingByCustomer = new Map<string, RecordBillingItem[]>()
    for (const b of billingItems) {
      const list = billingByCustomer.get(b.customer_id) ?? []
      list.push(b)
      billingByCustomer.set(b.customer_id, list)
    }

    // Premietrappa + omfattning grupperade per avtal (etapp 4)
    const premiumByContract = new Map<string, RecordPremiumEvent[]>()
    for (const e of premiumEvents) {
      const list = premiumByContract.get(e.contract_id) ?? []
      list.push(e)
      premiumByContract.set(e.contract_id, list)
    }
    const sitesByContract = new Map<string, RecordContractSite[]>()
    for (const cs of contractSites) {
      const list = sitesByContract.get(cs.contract_id) ?? []
      list.push(cs)
      sitesByContract.set(cs.contract_id, list)
    }

    // Den visade radens avtal först, därefter org → enheter i familjeordning
    const familyOrder = new Map(family.map((c, i) => [c.id, i]))
    const sortedContracts = [...contracts].sort((a, b) => {
      const aViewed = a.customer_id === customer.id ? 0 : 1
      const bViewed = b.customer_id === customer.id ? 0 : 1
      if (aViewed !== bViewed) return aViewed - bViewed
      return (familyOrder.get(a.customer_id ?? '') ?? 99) - (familyOrder.get(b.customer_id ?? '') ?? 99)
    })

    // Importrester och trashade rader är historik från importen, inte avtal.
    // Avtalskartan gör samma uppdelning — utan den blandas de rakt av med de
    // riktiga avtalen och kunden ser ut att ha dubbletter.
    const realContracts = sortedContracts.filter(
      (c) => !isImportedContract(c) && (c.status as string) !== 'trashed'
    )
    // Importrester delas i två: de som väntar på åtgärd, och de som redan
    // ersatts av ett portalskapat avtal. De senare är tomma skal — historiken
    // flyttades vid konverteringen — men får INTE raderas: de bär de riktiga
    // Oneflow-id:na, och nattsynken återskapar allt som saknas i DB som nya
    // AKTIVA avtal. Avtalskartan gör redan samma uppdelning.
    const allLeftovers = sortedContracts.filter(
      (c) => isImportedContract(c) || (c.status as string) === 'trashed'
    )
    const importLeftovers = allLeftovers.filter((c) => !isEndedContract(c))
    const replacedLeftovers = allLeftovers.filter((c) => isEndedContract(c))

    const activeContracts = realContracts.filter((c) => !isEndedContract(c))
    // Uppsagt-men-löpande räknas som levande: det faktureras och schemaläggs
    // till sista giltiga dagen och hör därför hemma bland de aktiva korten.
    const liveContracts = realContracts.filter((c) => contractState(c) !== 'ended')
    const endedContracts = realContracts.filter((c) => contractState(c) === 'ended')
    // Fördelning: var avtalen bor (organisationen vs enheterna)
    const unitIds = new Set(units.map((u) => u.id))
    const contractsOnUnits = activeContracts.filter((c) => unitIds.has(c.customer_id ?? '')).length
    const contractsOnOrg = activeContracts.length - contractsOnUnits
    const contractDistribution = units.length > 0 && activeContracts.length > 0
      ? [
          contractsOnOrg > 0 ? `${contractsOnOrg} på organisationen` : null,
          contractsOnUnits > 0 ? `${contractsOnUnits} på enheterna` : null,
        ].filter(Boolean).join(', ')
      : null
    // AKTUELLT årsvärde: premietrappan styr när events finns, annars annual_value
    const familyAnnualValue = activeContracts.reduce(
      (sum, c) => sum + contractEffectiveAnnualValue(c, premiumByContract.get(c.id) ?? []),
      0
    )

    // realContracts, inte sortedContracts: importresterna är samma avtal i sin
    // gamla form, så varje avtalsstart, periodskifte och slutdatum skrevs två
    // gånger i tidslinjen.
    // Det som redan hänt och avtalens egna datum. Kommande fakturor läggs på
    // nedan när planeraren räknat, de finns inte i databasen förrän utkastet gör det.
    const baseTimelineEvents = buildFamilyTimeline(
      realContracts,
      additionsByCustomer,
      billingByCustomer,
      nameById,
      premiumByContract
    )

    const totalCases = Object.values(caseCounts).reduce((sum, n) => sum + n, 0)

    return {
      customerById,
      additionsByCustomer,
      billingByCustomer,
      premiumByContract,
      sitesByContract,
      sortedContracts,
      realContracts,
      liveContracts,
      endedContracts,
      importLeftovers,
      replacedLeftovers,
      activeContracts,
      familyAnnualValue,
      contractDistribution,
      baseTimelineEvents,
      totalCases,
    }
  }, [data])

  const { customer, root, units, caseCounts, access } = data
  const { profile, user } = useAuth()
  const {
    customerById,
    additionsByCustomer,
    billingByCustomer,
    premiumByContract,
    sitesByContract,
    realContracts,
    liveContracts,
    endedContracts,
    importLeftovers,
    replacedLeftovers,
    activeContracts,
    familyAnnualValue,
    contractDistribution,
    baseTimelineEvents,
  } = derived

  // Kommande fakturor ur planeraren: utkast som väntar, perioder som skapas
  // längre fram och första perioden efter horisonten. Samma källa som
  // Fakturering-flikens "Kommande fakturor", så tidslinjen och listan stämmer.
  // Planen räknas om när antalet fakturor ändras efter en skrivning. Första
  // gången fakturorna kommer (de hämtas efter kärnan) räknas den inte om.
  const [fakturaBas, setFakturaBas] = useState<RecordInvoice[] | null>(null)
  if (fakturaBas === null && data.lage.fakturor !== 'laddar') setFakturaBas(data.invoices)
  const planTrigger = fakturaBas === null || fakturaBas === data.invoices ? 0 : data.invoices.length + 1
  const { upcoming, error: upcomingError, beyond, retry: retryPlan } = useUpcomingInvoices(root.id, liveContracts, planTrigger)
  const sharedUpcoming = useMemo(() => ({ upcoming, error: upcomingError }), [upcoming, upcomingError])
  const timelineEvents = useMemo(
    () => [...baseTimelineEvents, ...buildUpcomingInvoiceEvents(upcoming, beyond, liveContracts)],
    [baseTimelineEvents, upcoming, beyond, liveContracts]
  )
  const nextEvent = useMemo(() => nextUpcomingEvent(timelineEvents), [timelineEvents])

  // ---- Avtalskarta 2: trädet, urvalet och filtren (bara hela sidan) ----
  const full = density === 'full'
  const treeContractIds = useMemo(() => (full ? liveContracts.map((c) => c.id) : []), [full, liveContracts])
  const familyIds = useMemo(() => (full ? [root.id, ...units.map((u) => u.id)] : []), [full, root.id, units])
  // Regionskund: "Region" eller "Enhet" per kundrad i trädet. Vanliga kunder: ingen etikett.
  const unitKind = useMemo(() => {
    if (!root.is_regional) return undefined
    const byId = new Map(units.map((u) => [u.id, u]))
    return (unitId: string) => {
      const u = byId.get(unitId)
      return u ? regionalKindLabel(u, root) : null
    }
  }, [root, units])
  const partsByContract = useContractPartsFor(treeContractIds, reloadKey)
  // Stationerna läses EN gång (useStationer) och räknas om till trädets antal,
  // Tillägg och utfall, Besluta tillägg och regionkartan. Läses om efter
  // skrivningar i kortet och efter ett beslut om tillägg.
  const stationer = useStationer(familyIds, `${reloadKey}|${bricksKey}`, full)
  const stationInfo = useMemo(() => (stationer.rader ? stationInfoFran(stationer.rader) : null), [stationer.rader])
  const indoorByOwner = useMemo(() => (stationer.rader ? inomhusPerAgare(stationer.rader) : null), [stationer.rader])
  // Regionskund: enheterna grupperas per region i trädet och i § 1
  const regionLookup = useMemo(() => buildRegionLookup(root, units, stationInfo?.total ?? null), [root, units, stationInfo])
  const contractLines = useContractLines(treeContractIds, reloadKey)
  const addonData = useAddonData(familyIds, treeContractIds, full && activeTab === 'utrustning', reloadKey, stationer.rader)
  const frameworks = useFrameworkAgreements(full ? root.id : null, liveContracts.map((c) => c.framework_id ?? null))
  // Tilläggsstationer att besluta (samma regel som gamla avtalskartan), ur samma stationsrader
  const { addonBricksByCustomer, stationsByCustomer, loadCount: bricksLoadCount } = useMemo(
    () => addonBricksFromStationer(stationer),
    [stationer.rader, stationer.laddningar] // eslint-disable-line react-hooks/exhaustive-deps
  )
  // Kontrollera fakturorna (Faktura att skapa, Planera fakturor, kundens inställningar)
  const refreshRecord = useCallback(async () => {
    setReloadKey((k) => k + 1)
    await onDataChanged?.()
  }, [onDataChanged])
  const fakturaKontroll = useFakturaKontroll(root.id, refreshRecord)
  const openPlanCheck = fakturaKontroll.open
  // Uppgiften från länken (?todo=): läses direkt ur arbetslistan för kunden
  // och öppnas här. Faktura att skapa blir Kontrollera fakturorna. Ingen
  // avbrytning vid omrendering: effekten nollar själv pendingWorkItem.
  useEffect(() => {
    if (!pendingWorkItem) return
    const want = pendingWorkItem
    setPendingWorkItem(null)
    fetchContractWorkItems(root.id)
      .then((items) => {
        const hit =
          items.find(
            (w) =>
              w.kind === want.kind &&
              (!want.contractId || w.contract_id === want.contractId) &&
              (!want.unitId || w.unit_id === want.unitId)
          ) ?? null
        if (want.kind === 'gap_invoice') {
          void openPlanCheck()
          return
        }
        if (!hit) {
          toast('Uppgiften är redan åtgärdad.')
          return
        }
        setOpenWorkItem(hit)
      })
      .catch(() => toast.error('Arbetslistan kunde inte läsas.'))
  }, [pendingWorkItem, root.id, openPlanCheck])
  // Arbetslistan för just den här kunden (förut hämtades hela listan för
  // alla kunder och filtrerades här). Samma regel som arbetslistans sida:
  // bara faktureringsansvariga får uppgifter. Läses om vid ändringar i
  // stationstabellerna (samma realtidshändelser som den globala listan),
  // efter skrivningar i kortet och med intervall som reserv.
  const workAllowed = full && !!profile?.can_approve_invoices
  const [workItems, setWorkItems] = useState<ContractWorkItem[]>([])
  const [workKey, setWorkKey] = useState(0)
  const refreshWorkItems = useCallback(() => {
    // Den globala listan (sidomenyns plupp, arbetslistans sida) följer med
    refreshContractWorkItems()
    setWorkKey((k) => k + 1)
  }, [])
  useEffect(() => {
    if (!workAllowed) {
      setWorkItems([])
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const t0 = performance.now()
    let matt = false
    const las = () => {
      fetchContractWorkItems(root.id)
        .then((rows) => {
          if (cancelled) return
          setWorkItems(rows)
          if (matt) return
          matt = true
          try {
            performance.measure('kundkort:arbetslista', { start: t0, end: performance.now() })
          } catch {
            // ingen mätning
          }
        })
        .catch((err) => console.error('Kunde inte läsa kundens arbetslista:', err))
    }
    const lasSnart = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(las, 800)
    }
    las()
    const channel = supabase
      .channel(`kundkort-arbetslista-${root.id}-${workKey}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipment_placements' }, lasSnart)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'indoor_stations' }, lasSnart)
      .subscribe()
    const interval = setInterval(las, ARBETSLISTA_INTERVALL_MS)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      clearInterval(interval)
      void supabase.removeChannel(channel)
    }
  }, [workAllowed, root.id, workKey, reloadKey])
  const pendingAddonUnits = useMemo(
    () => new Set(workItems.filter((w) => w.kind === 'addon_decide' && w.unit_id).map((w) => w.unit_id as string)),
    [workItems]
  )
  const pendingStationsFor = useCallback(
    (contractId: string | null, unitIds: Set<string> | null) =>
      workItems
        .filter((w) => w.kind === 'addon_decide' && (!contractId || w.contract_id === contractId) && (!unitIds || unitIds.has(w.unit_id ?? '')))
        .reduce((s, w) => s + w.station_count, 0),
    [workItems]
  )

  const model = useMemo(
    () =>
      buildTree({
        root,
        units,
        contracts: liveContracts,
        contractSites: data.contractSites,
        partsByContract,
        stationsByUnit: stationInfo?.total ?? null,
        schedules: data.schedules,
        pendingAddonUnits,
        today: todayKey(),
      }),
    [root, units, liveContracts, data.contractSites, partsByContract, stationInfo, data.schedules, pendingAddonUnits]
  )
  // Besluta tillägg: när brickorna är lästa väljs avtalet (länkens, annars
  // det första med tillägg på enheten eller över huvud taget) och rutan
  // öppnas med brickorna för enheten, eller hela avtalets när enhet saknas.
  // Rutans innehåll fryses när den öppnas, så omläsningen efter beslutet
  // inte stänger kvittot.
  useEffect(() => {
    if (!pendingDecide || bricksLoadCount <= pendingDecide.afterLoad) return
    const want = pendingDecide
    setPendingDecide(null)
    const today = todayKey()
    const unitIdList = units.map((u) => u.id)
    const candidates = liveContracts.filter((c) => !c.fromCustomerRow && !isImportedContract(c))
    const bricksOf = (c: RecordContract) =>
      bricksForUnits(addonBricksByCustomer, addonUnitIdsForContract(c, root.id, unitIdList, data.contractSites, today))
    const contract =
      (want.contractId ? candidates.find((c) => c.id === want.contractId) : undefined) ??
      (want.unitId ? candidates.find((c) => bricksOf(c).some((b) => b.unitId === want.unitId)) : undefined) ??
      candidates.find((c) => bricksOf(c).length > 0)
    const all = contract ? bricksOf(contract) : []
    const forUnit = want.unitId ? all.filter((b) => b.unitId === want.unitId) : []
    const bricks = forUnit.length > 0 ? forUnit : all
    if (!contract || bricks.length === 0) {
      toast('Det finns inga tilläggsstationer att besluta just nu.')
      return
    }
    const nameOf = (id: string) => {
      const c = id === root.id ? root : units.find((u) => u.id === id)
      return c ? customerRowName(c) : 'enhet'
    }
    setAddonDecision({
      contractId: contract.id,
      contractLabel: contractDisplayName(contract),
      bricks: bricks.map((brick) => ({ brick, unitName: nameOf(brick.unitId) })),
      zone: 'equipment',
      annualInForce: contract.annual_value != null ? Number(contract.annual_value) : null,
    })
  }, [pendingDecide, bricksLoadCount, addonBricksByCustomer, liveContracts, root, units, data.contractSites])

  // Inställningar från länken utan avtal (?panel= utan ?contract=): kundens första avtal
  useEffect(() => {
    if (!settingsOpen || settingsOpen.contractId) return
    const first = model.contracts.find((t) => !t.contract.fromCustomerRow)
    if (!first) return
    setSettingsOpen({ ...settingsOpen, contractId: first.contract.id })
    if (model.contracts.length > 1) setRawUrval(`avtal:${first.contract.id}`)
  }, [settingsOpen, model])

  const selection = useMemo(() => parseSelection(rawUrval, model), [rawUrval, model])
  const scope = useMemo(() => resolveScope(selection, model), [selection, model])

  // Regionskund: regionernas färg och gräns (§ 1 och kortet Karta) och, när en
  // region är vald, de vanliga enheterna i regionen till kartan
  const regionIds = useMemo(
    () => (full && root.is_regional ? units.filter((u) => u.is_regional).map((u) => u.id) : []),
    [full, root.is_regional, units]
  )
  const regionShapes = useRegionShapes(regionIds)
  const regionColors = useMemo(() => {
    const m = new Map<string, string>()
    for (const [id, sh] of regionShapes ?? []) if (sh.color) m.set(id, sh.color)
    return m
  }, [regionShapes])
  const selectedRegionId = selection.kind === 'enhet' && regionIds.includes(selection.unitId) ? selection.unitId : null
  const regionMapUnits = useMemo(
    () => (selectedRegionId ? unitsInRegion(selectedRegionId, units).map((u) => ({ id: u.id, name: customerRowName(u) })) : []),
    [selectedRegionId, units]
  )

  // Anteckningar (customer_notes): bara admin och koordinator
  const isOffice =
    profile?.role === 'admin' || profile?.role === 'koordinator' || !!profile?.is_admin || !!profile?.is_koordinator
  const allNotes = useCustomerNotes(familyIds, isOffice, notesKey)
  const today = todayKey()
  /** Orange punkt i trädet när urvalet har en viktig anteckning eller förfallen uppföljning */
  const noteFlag = useCallback(
    (sel: Selection) => !!allNotes && filterNotes(allNotes, sel, model, root.id).some((n) => isFlagged(n, today)),
    [allNotes, model, root.id, today]
  )

  // Filtrerade underlag till de befintliga sektionerna (samma referens tills urvalet eller datan ändras)
  const filtered = useMemo(
    () => ({
      casesF: filterCases(data.cases, scope),
      inspectionsF: filterInspections(data.inspections, scope),
      schedulesF: filterSchedules(data.schedules, scope),
      invoicesF: filterInvoices(data.invoices, scope, stationInfo?.unitOf ?? null),
      billingF: filterBillingItems(data.billingItems, scope),
      additionsF: filterAdditions(data.additions, scope),
      workF: filterWorkItems(data.workItems, scope),
      contractsF: filterContracts(realContracts, scope),
      sitesF: filterContractSites(data.contractSites, scope),
      unitsF: filterUnits(units, scope),
      accessF: filterAccess(access, scope),
      equipmentFamily: scopedFamily(root, units, scope),
    }),
    [data, scope, stationInfo, realContracts, units, access, root]
  )

  // URL:en följer flik och urval (replaceState, routerns state behålls)
  useEffect(() => {
    if (!full || typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const q = url.searchParams
    q.set('tab', activeTab)
    if (rawUrval && rawUrval !== 'kund') q.set('urval', rawUrval)
    else q.delete('urval')
    ;['panel', 'todo', 'contract', 'unit'].forEach((k) => q.delete(k))
    const next = `${url.pathname}?${q.toString()}${url.hash}`
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', next)
    }
  }, [full, activeTab, rawUrval])

  useEffect(() => {
    if (!scrollToAddons || activeTab !== 'utrustning') return
    const t = window.setTimeout(() => {
      document.getElementById('tillagg-och-utfall')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setScrollToAddons(false)
    }, 200)
    return () => window.clearTimeout(t)
  }, [scrollToAddons, activeTab, addonData])

  // Fliken Anteckningar finns bara för admin och koordinator
  useEffect(() => {
    if (activeTab === 'anteckningar' && profile && !isOffice) setActiveTab('oversikt')
  }, [activeTab, profile, isOffice])

  // Skrolla till anteckningen som öppnades från Att göra eller rutan i Översikt
  useEffect(() => {
    if (!focusNote || activeTab !== 'anteckningar' || !allNotes) return
    const t = window.setTimeout(() => {
      const el = document.getElementById(`anteckning-${focusNote}`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus({ preventScroll: true })
      setFocusNote(null)
    }, 100)
    return () => window.clearTimeout(t)
  }, [focusNote, activeTab, allNotes])

  const renderContractCards = (compact: boolean, list: RecordContract[] = realContracts) =>
    list.map((contract) => {
      const owner = customerById.get(contract.customer_id ?? '') ?? root
      return (
        <ContractCard
          key={contract.id}
          contract={contract}
          owner={owner}
          root={root}
          additions={additionsByCustomer.get(owner.id) ?? []}
          billingItems={billingByCustomer.get(owner.id) ?? []}
          premiumEvents={premiumByContract.get(contract.id) ?? []}
          contractSites={sitesByContract.get(contract.id) ?? []}
          customerById={customerById}
          compact={compact}
        />
      )
    })

  // Regionskund: antal regioner och regionen en vanlig enhet ligger i
  const regionRow = root.is_regional && !customer.is_regional && customer.region_customer_id
    ? units.find((u) => u.id === customer.region_customer_id)
    : undefined
  const header = (
    <RecordHeader
      customer={customer}
      root={root}
      unitsCount={units.length}
      regionsCount={root.is_regional ? units.filter((u) => u.is_regional).length : 0}
      regionName={regionRow ? customerRowName(regionRow) : null}
      familyAnnualValue={familyAnnualValue}
      activeContractsCount={activeContracts.length}
      contractDistribution={contractDistribution}
      nextEvent={nextEvent}
      basePath={basePath}
    />
  )

  // Peek: kompakt version — header + avtalskorten (kollapsade, expanderbara)
  if (density === 'peek') {
    return (
      <div>
        {header}
        <section className="mt-5">
          <WhisperHeader>
            Avtal ({realContracts.length})
            {familyAnnualValue > 0 && (
              <span className="tabular-nums"> · {familyAnnualValue.toLocaleString('sv-SE')} kr/år</span>
            )}
          </WhisperHeader>
          <div className="space-y-3">{renderContractCards(false)}</div>
          {realContracts.length === 0 && (
            <p className="text-sm text-slate-500">Inga avtal registrerade för kunden.</p>
          )}
        </section>
      </div>
    )
  }

  // ---- Hela sidan: träd, brödsmulor, flikar ----
  const canEdit = profile?.role === 'admin' || profile?.role === 'koordinator' || !!profile?.is_admin
  const isAdmin = profile?.role === 'admin' || !!profile?.is_admin

  // ---- Laddläge och felrutor per datamängd (etapp 2) ----
  const felrutor = (mangder: Datamangd[]) => {
    const fel = mangder.filter((m) => data.lage[m] === 'fel')
    if (fel.length === 0) return null
    return (
      <div className="flex flex-col gap-2 mb-4">
        {fel.map((m) => (
          <Felruta key={m} mangd={DATAMANGD_TEXT[m]} detalj={data.fel[m]} onForsokIgen={onRetry ? () => onRetry(m) : undefined} />
        ))}
      </div>
    )
  }
  const laddarText = (mangder: Datamangd[]) => {
    const laddar = mangder.filter((m) => data.lage[m] === 'laddar')
    return laddar.length > 0 ? `Hämtar ${laddar.map((m) => DATAMANGD_TEXT[m]).join(', ')}` : null
  }
  /**
   * En fliks innehåll: laddrad medan fliken mängder hämtas, felrutor när någon
   * felat. visaVidFel = innehållet visas ändå under felrutorna (fliken bygger
   * bara delvis på mängderna).
   */
  const flik = (tab: RecordTab, innehall: () => ReactNode, visaVidFel = false) => {
    const mangder = FLIKENS_MANGDER[tab]
    const rutor = felrutor(mangder)
    const laddar = laddarText(mangder)
    if (laddar) {
      return (
        <>
          {rutor}
          <Laddar text={laddar} />
        </>
      )
    }
    if (rutor && !visaVidFel) return rutor
    return (
      <>
        {rutor}
        {innehall()}
      </>
    )
  }
  const planFelruta = upcomingError ? (
    <div className="mb-4">
      <Felruta mangd="kommande fakturor" detalj={upcomingError} onForsokIgen={retryPlan} />
    </div>
  ) : null

  /** Start på avtalets nästa premieperiod som inte gått till Fortnox (planeraren, annars nästa förlängning) */
  const nextPeriodStartFor = (contractId: string): string | null => {
    const e = (upcoming ?? []).find(
      (x) => x.contractId === contractId && (x.kind ?? 'premium') === 'premium' && !!x.planned && !x.existingFortnoxNumber
    )
    if (e?.planned) return e.planned.periodStart
    return beyond.find((b) => b.contract.id === contractId)?.periodStart ?? null
  }
  const handleChanged = async () => {
    setReloadKey((k) => k + 1)
    await onDataChanged?.()
  }

  const select = (sel: Selection) => {
    const norm = normalizeSelection(sel, model)
    setRawUrval(norm.kind === 'kund' ? null : serializeSelection(norm))
  }

  /**
   * Avtalets inställningsgrupp i kundkortet: fliken Inställningar på avtalet
   * med gruppen öppen, framscrollad och markerad.
   */
  const openSettingsGroup = (contractId: string, group: SettingsGroup, focusAnchor = false) => {
    if (!onDataChanged) return
    // jump: gruppen öppnas, scrollas fram och markeras (AvtalsInstallningar)
    setSettingsOpen({ contractId, group, focusAnchor, jump: Date.now() })
    if (model.contracts.length > 1) setRawUrval(`avtal:${contractId}`)
    setActiveTab('installningar')
  }
  /** Besluta tillägg: beslutsrutan här i kundkortet */
  const decideAddons = (contractId: string | null, unitId: string | null) => {
    if (!onDataChanged) return
    setPendingDecide({ contractId, unitId, afterLoad: bricksLoadCount })
    setBricksKey((k) => k + 1)
  }
  /** Besluta valda brickor från inställningspanelen (Innehåll och utrustning) */
  const decideBricks = (contract: RecordContract, bricks: AddonBrick[], zone: 'premium' | 'equipment') => {
    if (bricks.length === 0) return
    setAddonDecision({
      contractId: contract.id,
      contractLabel: contractDisplayName(contract),
      bricks: bricks.map((brick) => {
        const c = customerById.get(brick.unitId)
        return { brick, unitName: c ? customerRowName(c) : 'enhet' }
      }),
      zone,
      annualInForce: contract.annual_value != null ? Number(contract.annual_value) : null,
    })
  }
  const openAddons = () => {
    setActiveTab('utrustning')
    setScrollToAddons(true)
  }

  /** Fliken Anteckningar, valfritt med en anteckning i fokus */
  const openNotes = (noteId?: string) => {
    setActiveTab('anteckningar')
    setFocusNote(noteId ?? null)
  }

  const openTodo = (t: TodoItem) => {
    const w = t.workItem
    if (w?.kind === 'addon_decide') {
      decideAddons(w.contract_id, w.unit_id)
      return
    }
    if (w?.kind === 'anchor_verify' && w.contract_id) {
      openSettingsGroup(w.contract_id, 'fakturering', true)
      return
    }
    if (w?.kind === 'gap_invoice') {
      void fakturaKontroll.open()
      return
    }
    if (w) {
      setOpenWorkItem(w)
      return
    }
    if (t.noteId) {
      openNotes(t.noteId)
      return
    }
    if (t.unitId) select({ kind: 'enhet', contractId: t.contractId, unitId: t.unitId })
  }

  const single = model.contracts.length <= 1
  const customerName = root.company_name
  const selContract = 'contractId' in selection ? findContract(model, selection.contractId) : null
  const selPart = selection.kind === 'del' ? findPart(model, selection.partId)?.part ?? null : null
  const selUnit = selection.kind === 'enhet' ? findUnit(model, selection.unitId, selection.contractId) : null
  const selUnitCustomer = selection.kind === 'enhet' ? customerById.get(selection.unitId) ?? null : null

  // Säg upp avtalet / Ångra uppsägningen vid flikraden. Avtalet följer urvalet
  // i trädet. Är kunden vald med flera avtal väljs avtalet i rutan. Bara admin
  // och koordinator (samma som servern i api/avetablering.ts).
  const terminable = (c: RecordContract) =>
    !c.fromCustomerRow && !c.terminated_at && ((c.status as string) === 'signed' || (c.status as string) === 'active')
  const treeContracts = model.contracts.map((t) => t.contract)
  const knappAvtal = selContract?.contract ?? (treeContracts.length === 1 ? treeContracts[0] : null)
  const uppsagningLage: { kind: 'sag-upp'; contracts: RecordContract[]; initialId: string | null } | { kind: 'angra'; contract: RecordContract } | null =
    !isOffice || !onDataChanged
      ? null
      : knappAvtal
        ? isTerminatedButRunning(knappAvtal)
          ? { kind: 'angra', contract: knappAvtal }
          : terminable(knappAvtal)
            ? { kind: 'sag-upp', contracts: [knappAvtal], initialId: knappAvtal.id }
            : null
        : treeContracts.some(terminable)
          ? { kind: 'sag-upp', contracts: treeContracts.filter(terminable), initialId: null }
          : null
  const uppsagningKnapp = uppsagningLage && (
    <button
      type="button"
      onClick={() => setUppsagningOppen(true)}
      disabled={uppsagningBusy}
      className={`min-h-[44px] inline-flex items-center gap-2 px-3 rounded-lg border text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] disabled:opacity-50 ${
        uppsagningLage.kind === 'sag-upp'
          ? 'border-red-400/45 bg-red-900/25 text-red-200 hover:bg-red-900/40'
          : 'border-slate-600 text-slate-200 hover:bg-slate-800'
      }`}
    >
      <Icon name={uppsagningLage.kind === 'sag-upp' ? 'avtalskarta.sagupp' : 'avtalskarta.angrauppsagning'} size={20} />
      {uppsagningLage.kind === 'sag-upp' ? 'Säg upp avtalet' : 'Ångra uppsägningen'}
    </button>
  )
  const stangUppsagning = () => setUppsagningOppen(false)
  const uppsagningRuta =
    uppsagningOppen && uppsagningLage ? (
      uppsagningLage.kind === 'sag-upp' ? (
        <SagUppAvtaletModal
          contracts={uppsagningLage.contracts}
          initialId={uppsagningLage.initialId}
          busy={uppsagningBusy}
          onClose={stangUppsagning}
          onConfirm={async (contract, reason) => {
            setUppsagningBusy(true)
            try {
              if (await sagUppAvtalet(contract, reason)) {
                stangUppsagning()
                await handleChanged()
              }
            } finally {
              setUppsagningBusy(false)
            }
          }}
        />
      ) : (
        <AngraUppsagningModal
          contract={uppsagningLage.contract}
          busy={uppsagningBusy}
          onClose={stangUppsagning}
          onConfirm={async () => {
            setUppsagningBusy(true)
            try {
              if (await angraUppsagningen(uppsagningLage.contract)) {
                stangUppsagning()
                await handleChanged()
              }
            } finally {
              setUppsagningBusy(false)
            }
          }}
        />
      )
    ) : null

  // Brödsmulor: kunden (ihop med avtalet när det är ensamt), avtal, del eller avrop, enhet
  const crumbs: { label: string; sel: Selection }[] = [
    { label: single && model.contracts[0] ? `${customerName} · ${contractDisplayName(model.contracts[0].contract)}` : customerName, sel: KUND },
  ]
  if (!single && selContract) crumbs.push({ label: contractDisplayName(selContract.contract), sel: { kind: 'avtal', contractId: selContract.contract.id } })
  if (selPart) crumbs.push({ label: partLabel(selPart.part), sel: selection })
  if (selection.kind === 'avrop') crumbs.push({ label: 'Avrop', sel: selection })
  if (selection.kind === 'enhet' && selContract && selUnit) {
    const up = selContract.parts.find((p) => p.part.id === selUnit.partId)
    if (up) crumbs.push({ label: partLabel(up.part), sel: { kind: 'del', contractId: selContract.contract.id, partId: up.part.id } })
    else if (selContract.avrop.some((u) => u.unitId === selUnit.unitId)) crumbs.push({ label: 'Avrop', sel: { kind: 'avrop', contractId: selContract.contract.id } })
  }
  if (selection.kind === 'enhet') {
    crumbs.push({ label: selUnit?.name ?? (selUnitCustomer ? customerRowName(selUnitCustomer) : 'Enhet'), sel: selection })
  }

  const scopeText =
    selection.kind === 'kund'
      ? 'Visar allt för kunden.'
      : selection.kind === 'avtal'
        ? `Visar ${selContract ? contractDisplayName(selContract.contract) : 'avtalet'}.`
        : selection.kind === 'del'
          ? `Visar ${selPart ? partLabel(selPart.part) : 'delen'}.`
          : selection.kind === 'avrop'
            ? 'Visar enheterna på avrop.'
            : `Visar bara ${crumbs[crumbs.length - 1].label}.`

  const { casesF, inspectionsF, schedulesF, invoicesF, billingF, additionsF, workF, contractsF, sitesF, unitsF, accessF, equipmentFamily } = filtered

  /** Var anteckningen sitter, sett från urvalet sel (enhetens namn, delen eller avtalet) */
  const noteWhereFor = (sel: Selection) => (n: CustomerNote) =>
    noteWhere(n, sel, model, root.id, {
      unit: (id) => {
        const c = customerById.get(id)
        return c ? customerRowName(c) : null
      },
      contract: (id) => {
        const tc = findContract(model, id)
        return tc ? contractDisplayName(tc.contract) : 'Avtalet'
      },
    })

  /** Anteckningarna i trädets urval (fliken Anteckningar och fliknamnets antal) */
  const notesInSelection = allNotes ? filterNotes(allNotes, selection, model, root.id) : null

  /**
   * Att göra och den kompakta rutan Anteckningar i högerspalten. notesSel null =
   * bara Att göra (övriga avtal hos en kund med flera). Anteckningarna skrivs i
   * fliken Anteckningar.
   */
  const sideColumn = (todos: TodoItem[], notesSel: Selection | null) => {
    if (!notesSel) return <AttGora items={todos} onOpen={openTodo} />
    const scoped = allNotes ? filterNotes(allNotes, notesSel, model, root.id) : null
    const where = noteWhereFor(notesSel)
    return (
      <div className="flex flex-col gap-8 min-w-0">
        <AttGora items={[...todos, ...(scoped ? noteTodos(scoped, today, where) : [])]} onOpen={openTodo} />
        {isOffice && <AnteckningarKort notes={scoped} where={where} onOpen={openNotes} />}
      </div>
    )
  }

  // Enheter i familjen som inte ligger i något levande avtal
  const looseUnits = (() => {
    const inTree = new Set(model.contracts.flatMap((c) => c.units.map((u) => u.unitId)))
    return units.filter((u) => !inTree.has(u.id)).map((u) => ({ unitId: u.id, name: customerRowName(u) }))
  })()

  /** lead: Läget överst i första avtalets vänsterspalt (kunden vald) */
  const renderAgreement = (contractId: string, unitIds: Set<string> | null, notesSel: Selection | null, lead?: ReactNode) => {
    const tc = findContract(model, contractId)
    if (!tc) return null
    const owner = customerById.get(tc.contract.customer_id ?? '') ?? root
    const fw = tc.contract.framework_id ? frameworks.byId.get(tc.contract.framework_id) : undefined
    const lines = contractLines ? contractLines.get(tc.contract.id) ?? [] : null
    // Delar kräver avtalets bärande § 4-rad (avropsavtal har ingen)
    const canPart = canEdit && !!onDataChanged && !!lines?.some((l) => l.is_premium_carrier)
    const wizard = partWizard?.contractId === tc.contract.id ? partWizard : null
    return (
      <div key={tc.contract.id} className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-10 items-start">
        <div className="flex flex-col gap-10 min-w-0">
        {lead}
        {wizard && (
          <NyDel
            key={`${tc.contract.id}-${wizard.mode}`}
            tc={tc}
            lines={lines}
            premiumEvents={premiumByContract.get(tc.contract.id) ?? []}
            nextPeriodStart={nextPeriodStartFor(tc.contract.id)}
            isAdmin={isAdmin}
            mode={wizard.mode}
            onClose={() => setPartWizard(null)}
            onSaved={() => {
              setPartWizard(null)
              void handleChanged()
            }}
          />
        )}
        <AgreementDocument
          lopTid={
            <AvtalsTidslinje
              contract={tc.contract}
              onAngra={isOffice && onDataChanged && isTerminatedButRunning(tc.contract) ? () => setAngraFranTidslinje(tc.contract) : undefined}
            />
          }
          tc={tc}
          owner={owner}
          frameworkName={fw ? fw.diary_number || fw.name : null}
          premiumEvents={premiumByContract.get(tc.contract.id) ?? []}
          contractSites={data.contractSites}
          lines={lines}
          upcoming={upcoming}
          beyond={beyond}
          adhocGrouping={customer.adhoc_invoice_grouping}
          pendingAddonStations={pendingStationsFor(tc.contract.id, null)}
          regions={regionLookup}
          regionColors={regionColors}
          onSelect={select}
          onTab={setActiveTab}
          onOpenSettings={(g) => openSettingsGroup(tc.contract.id, g)}
          onNewPart={canPart ? () => setPartWizard({ contractId: tc.contract.id, mode: 'ny' }) : undefined}
          onSplit={canPart && tc.parts.length === 0 ? () => setPartWizard({ contractId: tc.contract.id, mode: 'dela' }) : undefined}
          onOpenAddons={openAddons}
          onDecideAddons={() => decideAddons(tc.contract.id, null)}
        />
        </div>
        {sideColumn(buildTodos(tc, workItems, unitIds), notesSel)}
      </div>
    )
  }

  const emptyContracts = (
    <div className="flex flex-col items-center text-center py-10 rounded-2xl border border-dashed border-slate-800">
      <EmptyContractsIllustration className="mb-4" />
      <p className="text-sm text-slate-300 font-medium">Inga aktiva avtal</p>
      <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
        Skapa ett avtal så syns det här med omfattning, pris och löptid.
      </p>
      {onDataChanged && canEdit && (
        <button type="button" onClick={() => setNyttAvtal({ source: null })} className={`mt-3 ${KNAPP_PRIMAR}`}>
          <Icon name="allman.plus" size={16} />
          Skapa avtal
        </button>
      )}
    </div>
  )

  // Historik som inte hör till trädet: avslutade avtal och importrester
  const contractHistory = (
    <>
      {endedContracts.length > 0 && (
        <details className="border border-slate-800 rounded-2xl">
          <summary className="cursor-pointer min-h-[44px] px-4 py-3 text-xs font-semibold text-slate-400 select-none flex items-center gap-2 hover:text-slate-200 transition-colors">
            <Archive className="w-3.5 h-3.5 text-slate-500" />
            Avslutade avtal ({endedContracts.length})
          </summary>
          <div className="px-4 pb-4 space-y-3">{renderContractCards(false, endedContracts)}</div>
          {/* Förnya: avtalswizarden förifylld med det gamla avtalet (bara admin, rutten finns bara där) */}
          {isAdmin && onDataChanged && (
            <div className="px-4 pb-4 flex flex-wrap gap-2">
              {endedContracts.map((c) => (
                <button key={c.id} type="button" onClick={() => void renewContract(c)} className={KNAPP_SEKUNDAR}>
                  Förnya {contractDisplayName(c)}
                </button>
              ))}
            </div>
          )}
        </details>
      )}
      {importLeftovers.length > 0 && (
        <details className="border border-slate-700/50 rounded-2xl">
          <summary className="cursor-pointer min-h-[44px] px-4 py-3 text-xs font-semibold text-slate-400 select-none flex items-center gap-2 hover:text-slate-200 transition-colors">
            <Archive className="w-3.5 h-3.5 text-slate-500" />
            Importrester ({importLeftovers.length})
            <span className="font-normal text-slate-500">behöver konverteras eller städas</span>
          </summary>
          <div className="px-4 pb-4 space-y-3">{renderContractCards(false, importLeftovers)}</div>
          {canEdit && onDataChanged && (
            <div className="px-4 pb-4 flex flex-wrap gap-2">
              {importLeftovers.map((c) => (
                <button key={c.id} type="button" onClick={() => setNyttAvtal({ source: `import:${c.id}` })} className={KNAPP_SEKUNDAR}>
                  Skapa avtal av {contractDisplayName(c)}
                </button>
              ))}
            </div>
          )}
        </details>
      )}
      {/* Redan ersatta importrester bär bara Oneflow-id:t. Raderas de återskapar
          nattsynken dem som aktiva avtal, så de ligger kvar nedtonade. */}
      {replacedLeftovers.length > 0 && (
        <details className="border border-slate-800/60 rounded-2xl">
          <summary className="cursor-pointer min-h-[44px] px-4 py-2.5 text-xs text-slate-500 select-none flex items-center gap-2 hover:text-slate-300 transition-colors">
            <Archive className="w-3 h-3 text-slate-600" />
            Ersatta av nyare avtal ({replacedLeftovers.length})
            <span className="text-slate-600">teknisk koppling till Oneflow, ingen åtgärd behövs</span>
          </summary>
          <div className="px-4 pb-4 space-y-3">{renderContractCards(false, replacedLeftovers)}</div>
        </details>
      )}
    </>
  )

  const renderOverview = () => {
    if (selection.kind === 'kund') {
      // Läget bygger på fakturor, ärenden och kontroller: visas först när de
      // finns. Har någon felat står felrutan överst i Översikt i stället.
      const pulsMangder: Datamangd[] = ['fakturor', 'arenden', 'kontroller']
      const pulsLaddar = laddarText(pulsMangder)
      const pulse = pulsLaddar ? (
        <Laddar text={pulsLaddar} />
      ) : pulsMangder.some((m) => data.lage[m] === 'fel') ? null : (
        <CustomerPulseRow
          contracts={realContracts}
          annualValue={familyAnnualValue}
          cases={data.cases}
          inspections={data.inspections}
          invoices={data.invoices}
        />
      )
      const tidslinjeLaddar = laddarText(['tillagg', 'underlag'])
      return (
        <div className="space-y-10">
          {model.contracts.length === 0 ? (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-10 items-start">
              <div className="flex flex-col gap-10 min-w-0">
                {pulse}
                {emptyContracts}
              </div>
              {sideColumn([], KUND)}
            </div>
          ) : (
            model.contracts.map((tc, i) =>
              i === 0 ? (
                renderAgreement(tc.contract.id, null, KUND, pulse)
              ) : (
                <div key={tc.contract.id} className="pt-10 border-t border-slate-800">
                  {renderAgreement(tc.contract.id, null, null)}
                </div>
              )
            )
          )}
          {model.contracts.length > 0 && (looseUnits.length > 0 || (canEdit && onDataChanged)) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">
                {looseUnits.length > 0
                  ? `${looseUnits.length} ${looseUnits.length === 1 ? 'enhet ligger' : 'enheter ligger'} inte i något avtal.`
                  : ''}
              </p>
              {canEdit && onDataChanged && (
                <button type="button" onClick={() => setNyttAvtal({ source: null })} className={KNAPP_SEKUNDAR}>
                  <Icon name="allman.plus" size={16} />
                  Nytt avtal
                </button>
              )}
            </div>
          )}
          {contractHistory}
          <section aria-label="Tidslinje">
            <SektionsRubrik rubrik="Tidslinje" />
            {planFelruta}
            {upcoming === null && !upcomingError && liveContracts.length > 0 && (
              <p role="status" className="flex items-center gap-2 mb-3 text-sm text-slate-400">
                <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
                Kommande fakturor räknas fram ur avtalen
              </p>
            )}
            {tidslinjeLaddar ? (
              <Laddar text={tidslinjeLaddar} />
            ) : (
              <ContractTimeline events={timelineEvents} emptyText="Inga avtalshändelser ännu." />
            )}
          </section>
        </div>
      )
    }
    if (selection.kind === 'avtal') return renderAgreement(selection.contractId, null, selection)
    if (selection.kind === 'del' && selContract && selPart) {
      const unitIds = new Set(selPart.units.map((u) => u.unitId))
      return (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-10 items-start">
          <PartOverview tc={selContract} tp={selPart} onSelect={select} />
          {sideColumn(buildTodos(selContract, workItems, unitIds), selection)}
        </div>
      )
    }
    if (selection.kind === 'avrop' && selContract) {
      const unitIds = new Set(selContract.avrop.map((u) => u.unitId))
      return (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-10 items-start">
          <AvropOverview tc={selContract} onSelect={select} />
          {sideColumn(buildTodos(selContract, workItems, unitIds), selection)}
        </div>
      )
    }
    if (selection.kind === 'enhet') {
      const unitIds = new Set([selection.unitId])
      // Rubrikens etikett: Region, Enhet eller "Enhet i Centrum" (regionskund)
      const unitRegion = selUnitCustomer && root.is_regional
        ? selUnitCustomer.is_regional
          ? selUnitCustomer
          : selUnitCustomer.region_customer_id
            ? customerById.get(selUnitCustomer.region_customer_id) ?? null
            : null
        : null
      const kind = selUnitCustomer ? regionalKindLabel(selUnitCustomer, root) : null
      const kindLabel =
        kind === 'Enhet' && unitRegion && unitRegion.id !== selUnitCustomer?.id ? `Enhet i ${customerRowName(unitRegion)}` : kind
      const isRegion = selectedRegionId === selection.unitId
      // Regionens enheter som tabell: takt i avtalet, stationer och ärenden
      const regionUnits: RegionUnitRow[] | null = isRegion
        ? unitsInRegion(selection.unitId, units).map((u) => {
            const tu = findUnit(model, u.id)
            const utc = tu ? findContract(model, tu.contractId) : null
            const cs = utc ? data.contractSites.find((x) => x.contract_id === utc.contract.id && x.customer_id === u.id && !x.active_to) : undefined
            return {
              id: u.id,
              name: customerRowName(u),
              address: u.contact_address?.trim() || null,
              takt:
                tu && utc
                  ? taktText(cs?.visit_frequency ?? utc.contract.visit_frequency, cs?.visits_per_year ?? utc.contract.visits_per_year, tu.serviceMode === 'on_demand')
                  : 'inget avtal',
              stations: stationInfo ? stationInfo.total.get(u.id) ?? 0 : null,
              cases: caseCounts[u.id] ?? 0,
              selection: { kind: 'enhet', contractId: tu?.contractId ?? null, unitId: u.id },
            }
          })
        : null
      // Till kundens inställningar (enheterna och Hantera regioner ligger där)
      const toCustomerSettings = onDataChanged
        ? () => {
            select(KUND)
            setActiveTab('installningar')
          }
        : undefined
      const unitCard = (
          <UnitCard
            color={unitRegion ? regionColors.get(unitRegion.id) ?? null : null}
            onManageRegions={isRegion && root.is_regional && root.organization_id ? toCustomerSettings : undefined}
            onEdit={onDataChanged && selContract && selUnit ? () => setActiveTab('installningar') : undefined}
            regionUnits={regionUnits}
            onSelect={select}
            onAddUnit={isRegion ? toCustomerSettings : undefined}
            unit={selUnit}
            unitName={crumbs[crumbs.length - 1].label}
            kindLabel={kindLabel}
            site={selUnitCustomer}
            region={unitRegion}
            hq={root}
            tc={selContract}
            inspections={data.inspections}
            stations={stationInfo}
            lines={selContract && contractLines ? contractLines.get(selContract.contract.id) ?? [] : null}
            pendingAddonStations={pendingStationsFor(selContract?.contract.id ?? null, unitIds)}
          />
      )
      return (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-10 items-start">
          {isRegion && selectedRegionId ? (
            <div className="flex flex-col gap-10 min-w-0">
              {unitCard}
              <RegionMapCard
                regionId={selectedRegionId}
                regionName={crumbs[crumbs.length - 1].label}
                shape={regionShapes === null ? undefined : regionShapes.get(selectedRegionId) ?? null}
                units={regionMapUnits}
                indoorByOwner={stationer.fel && !stationer.rader ? undefined : indoorByOwner}
              />
            </div>
          ) : (
            unitCard
          )}
          {sideColumn(selContract ? buildTodos(selContract, workItems, unitIds) : [], selection)}
        </div>
      )
    }
    return selContract ? <ContractUnitsOverview units={selContract.units} onSelect={select} /> : null
  }

  // Enheterna (UnitsSection) syns för multisite-huvudkontor även utan enheter,
  // så att den första enheten kan läggas till härifrån.
  const showUnitsSection = units.length > 0 || (!!onDataChanged && !!root.is_multisite && root.site_type === 'huvudkontor')

  // Kundens riktiga levande avtal (gamla kartans papper)
  const papers = realContracts.filter((c) => !c.fromCustomerRow && !isEndedContract(c))

  /**
   * Förnya ett avslutat avtal: avtalswizarden förifylld med det gamla
   * avtalets uppgifter (samma som gamla avtalskartan). Det gamla avtalet
   * ligger kvar orört som historik.
   */
  const renewContract = async (contract: RecordContract) => {
    try {
      const prefill = await buildRenewalPrefill(contract.id)
      sessionStorage.setItem('prefill_customer_data', JSON.stringify(prefill))
      if (prefill.templateSource === 'none') toast('Det gamla avtalet saknar Oneflow-mall, välj mall i steg 2.', { duration: 6000 })
      else if (prefill.templateSource === 'derived') toast('Mallen är härledd ur avtalstypen, kontrollera att den stämmer.', { duration: 6000 })
      navigate('/admin/skapa-avtal?prefill=contract')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte förbereda förnyelsen')
    }
  }

  /**
   * Kundkortsavtal (avtalsfält på kundraden utan riktigt avtal): nolla fälten
   * när ett riktigt avtal bär reglerna. Samma fråga som gamla avtalskartan
   * när raden inte står i något avtal.
   */
  const clearRowFields = async (rowContract: RecordContract) => {
    const rowId = rowContract.customer_id ?? ''
    const row = customerById.get(rowId)
    const rowLabel = row ? customerRowName(row) : 'kundraden'
    const covered =
      papers.some((c) => c.customer_id === rowId || c.covers_all_sites) ||
      data.contractSites.some((cs) => cs.customer_id === rowId && !(cs.active_to && cs.active_to < today) && papers.some((c) => c.id === cs.contract_id))
    if (
      !covered &&
      !window.confirm(`${rowLabel} står inte i något avtal ännu. Nolla kundkortets avtalsdatum ändå? Enheten blir "utan avtalstäckning" tills den läggs till i ett avtal.`)
    ) {
      return
    }
    try {
      await ContractScopeService.clearCustomerRowContractFields(rowId)
      toast.success(covered ? `Avtalsfälten på ${rowLabel} nollade. Avtalet i § 1 gäller.` : `Avtalsfälten på ${rowLabel} nollade. Lägg till enheten i ett avtal när den ska täckas.`)
      select(KUND)
      await handleChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte nolla avtalsfälten')
    }
  }

  /** Avtalets inställningar: grupplistan, eller panelen när en grupp är öppen */
  const contractSettingsFor = (tc: (typeof model.contracts)[number]) => {
    const c = tc.contract
    if (c.fromCustomerRow) {
      // Kundkortets avtalsfält: inget riktigt avtal att ställa in ännu
      return (
        <Sektion rubrik="Kundkortets avtal" label="Kundkortets avtal">
          <p className="text-sm text-slate-300">
            Avtalet finns bara som fält på kundkortet. Skapa ett riktigt avtal för att kunna lägga in tjänster, kostnader, omfattning och prislista.
          </p>
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-3">
              <button type="button" onClick={() => setNyttAvtal({ source: `kundrad:${c.id}` })} className={SPARA_KOMPAKT}>
                Skapa avtal
              </button>
              {papers.length > 0 && (
                <button type="button" onClick={() => void clearRowFields(c)} className={SEKUNDAR_KOMPAKT}>
                  Nolla avtalsfält
                </button>
              )}
            </div>
          )}
        </Sektion>
      )
    }
    if (onDataChanged) {
      const open = settingsOpen?.contractId === c.id ? settingsOpen : null
      const bricks = bricksForUnits(addonBricksByCustomer, addonUnitIdsForContract(c, root.id, units.map((u) => u.id), data.contractSites, today))
      const stationIds = addonUnitIdsForContract(c, root.id, units.map((u) => u.id), data.contractSites, today)
      const stationCount = stationIds.reduce(
        (sum, id) => {
          const sc = stationsByCustomer.get(id)
          return sc ? { outdoor: sum.outdoor + sc.outdoor, indoor: sum.indoor + sc.indoor, addon: sum.addon + sc.addon } : sum
        },
        { outdoor: 0, indoor: 0, addon: 0 }
      )
      return (
        <ContractSettings tc={tc} onOpenGroup={(g) => openSettingsGroup(c.id, g)}>
          <AvtalsInstallningar
          key={c.id}
          data={data}
          contract={c}
          group={open?.group ?? null}
          jumpKey={open?.jump}
          onChangeGroup={(g) => setSettingsOpen(g ? { contractId: c.id, group: g, focusAnchor: false } : null)}
          onChanged={handleChanged}
          focusAnchor={open?.focusAnchor ?? false}
          bricks={bricks}
          stationCount={stationCount}
          onDecideBricks={(list, zone) => decideBricks(c, list, zone)}
          onOpenPlan={() => void fakturaKontroll.open()}
          reloadKey={fakturaKontroll.appliedKey + bricksKey}
          onDeleted={() => {
            setSettingsOpen(null)
            select(KUND)
          }}
          />
        </ContractSettings>
      )
    }
    return <ContractSettings tc={tc} onOpenGroup={(g) => openSettingsGroup(c.id, g)} />
  }

  // Kundens inställningar i Översiktens stil: sektioner med rubrik och linje, korta fakta och tabeller
  const adhocRad = <AdhocGroupingRow customerId={customer.id} value={customer.adhoc_invoice_grouping} canEdit={canEdit} onSaved={() => onDataChanged?.()} />
  const customerSettings = (
    <div className="flex flex-col gap-10 min-w-0">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-10">
        <Sektion rubrik="Kunden" label="Kunden" hjalp={KUND_HJALP.kunden}>
          <FaktaLista>
            <Fakta etikett="Kundnummer" hjalp={KUND_HJALP.kundnummer}>
              <span className="tabular-nums">{root.customer_number ?? 'saknas'}</span>
            </Fakta>
            <Fakta etikett="Org.nr" hjalp={KUND_HJALP.orgnr}>
              <span className="tabular-nums">{root.organization_number ?? 'saknas'}</span>
            </Fakta>
            <Fakta etikett="Er referens" hjalp={KUND_HJALP.erReferens}>
              {root.billing_reference ?? 'saknas'}
            </Fakta>
          </FaktaLista>
        </Sektion>
        {onDataChanged ? (
          <KundensAvtalsfakturering
            root={root}
            papers={papers}
            premiumEvents={data.premiumEvents}
            isAdmin={isAdmin}
            canEdit={canEdit}
            onOpenPlan={() => void fakturaKontroll.open()}
            onChanged={handleChanged}
          >
            {adhocRad}
          </KundensAvtalsfakturering>
        ) : (
          <Sektion rubrik="Fakturering" label="Fakturering">
            <FaktaLista>{adhocRad}</FaktaLista>
          </Sektion>
        )}
      </div>
      <InvoiceDeliveryPanel
        variant="sektion"
        customerId={customer.id}
        canEdit={canEdit}
        actorName={profile?.display_name || profile?.email || 'Okänd'}
        onSaved={() => onDataChanged?.()}
      />
      <PaymentBlockSection
        customerId={customer.id}
        customerName={customerRowName(customer)}
        version={paymentBlockVersion}
        onChanged={() => setPaymentBlockVersion((v) => v + 1)}
        basePath={basePath}
      />
      {showUnitsSection && (
        <UnitsSection
          rubrik={`${root.is_regional ? 'Regioner och enheter' : 'Enheter'} (${units.length})`}
          root={root}
          units={units}
          contracts={realContracts}
          contractSites={data.contractSites}
          caseCounts={caseCounts}
          basePath={basePath}
          currentCustomerId={customer.id}
          onChanged={onDataChanged}
        />
      )}
    </div>
  )

  const renderSettings = () => {
    if (selection.kind === 'kund') {
      return (
        <div className="flex flex-col gap-10 min-w-0">
          {single && model.contracts[0] && onDataChanged && contractSettingsFor(model.contracts[0])}
          {customerSettings}
        </div>
      )
    }
    if (selection.kind === 'avtal' && selContract) {
      return onDataChanged ? contractSettingsFor(selContract) : null
    }
    // Underlaget för premien när delens pris eller enhetens del ändras
    const premieFor = (contractId: string) => ({
      lines: contractLines ? contractLines.get(contractId) ?? [] : null,
      premiumEvents: premiumByContract.get(contractId) ?? [],
      nextPeriodStart: nextPeriodStartFor(contractId),
      isAdmin,
    })
    if (selection.kind === 'del' && selContract && selPart) {
      return (
        <PartSettings
          tc={selContract}
          tp={selPart}
          onSite={sumOnSite(stationInfo?.byType ?? null, selPart.units.map((u) => u.unitId))}
          onSaved={() => void handleChanged()}
          premie={premieFor(selContract.contract.id)}
        />
      )
    }
    if (selection.kind === 'avrop' && selContract) return <AvropSettings tc={selContract} />
    if (selection.kind === 'enhet' && selContract && selUnit) {
      const cs = selUnit.contractSiteId ? data.contractSites.find((x) => x.id === selUnit.contractSiteId) : undefined
      return (
        <UnitSettings
          tc={selContract}
          unit={selUnit}
          customer={selUnitCustomer}
          agreedCounts={cs?.agreed_station_counts ?? null}
          onSite={sumOnSite(stationInfo?.byType ?? null, [selUnit.unitId])}
          onSaved={() => void handleChanged()}
          premie={premieFor(selContract.contract.id)}
        />
      )
    }
    return <p className="text-sm text-slate-500">Enheten ligger inte i något avtal. Välj kunden för kundens inställningar.</p>
  }

  return (
    <div>
      {header}

      <PaymentBlockStrip
        customerId={customer.id}
        version={paymentBlockVersion}
        basePath={basePath}
        onOpenBilling={() => {
          select(KUND)
          setActiveTab('installningar')
        }}
      />

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-5 items-start">
        <div className="lg:sticky lg:top-4">
          <ContractTree model={model} customerName={customerName} looseUnits={looseUnits} selection={selection} onSelect={select} noteFlag={noteFlag} unitKind={unitKind} regions={regionLookup} customerId={root.id} />
        </div>

        <main className="min-w-0">
          {/* Brödsmulor, med Säg upp avtalet / Ångra uppsägningen till höger (admin och
              koordinator). Knappen låg förut i flikraden och kapade sista fliken. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-2">
          <nav aria-label="Brödsmulor" className="flex flex-wrap items-center gap-1 min-w-0">
            {crumbs.map((c, i) => {
              const last = i === crumbs.length - 1
              return (
                <span key={`${i}-${c.label}`} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => select(c.sel)}
                    aria-current={last ? 'page' : undefined}
                    className={`min-h-[44px] px-1 text-sm ${last ? 'font-semibold text-slate-50' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    {c.label}
                  </button>
                  {!last && (
                    <span className="text-slate-600">
                      <Icon name="avtalskarta.stangd" size={16} />
                    </span>
                  )}
                </span>
              )
            })}
          </nav>
          {uppsagningKnapp}
          </div>

          {/* Flikrad: alla flikar syns, radbryts på smala skärmar i stället för att kapas */}
          <div className="border-b border-slate-800">
          <div role="tablist" aria-label="Flikar" className="flex flex-wrap items-center gap-x-5">
            {RECORD_TABS.filter((t) => t.id !== 'anteckningar' || isOffice).map((tab) => {
              const active = activeTab === tab.id
              const label =
                tab.id === 'arenden' && data.lage.arenden === 'klar'
                  ? `${tab.label} (${casesF.length})`
                  : tab.id === 'anteckningar' && notesInSelection
                    ? `${tab.label} (${openNoteCount(notesInSelection)})`
                    : tab.label
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[44px] text-sm border-b-2 -mb-px whitespace-nowrap transition-colors tabular-nums ${
                    active ? 'border-[#20c58f] text-slate-50 font-semibold' : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
          </div>

          {/* Flikpaneler: monteras vid första besöket, göms sedan med hidden och
              avmonteras aldrig (utom Utrustning) */}
          {besokta.has('oversikt') && (
            <div hidden={activeTab !== 'oversikt'} className="pt-5">
              {felrutor(['premie', 'omfattning', 'fakturor', 'arenden', 'kontroller', 'scheman', 'tillagg', 'underlag'])}
              {stationer.fel && <div className="mb-4"><Felruta mangd="stationerna" detalj={stationer.fel} onForsokIgen={stationer.lasOm} /></div>}
              {renderOverview()}
            </div>
          )}

          {isOffice && besokta.has('anteckningar') && (
            <div hidden={activeTab !== 'anteckningar'} className="pt-5">
              <Anteckningar
                key={serializeSelection(selection)}
                notes={notesInSelection}
                target={noteTarget(selection, model, root.id)}
                targetLabel={selection.kind === 'kund' ? customerName : crumbs[crumbs.length - 1].label}
                scopeText={scopeText}
                where={noteWhereFor(selection)}
                today={today}
                userId={user?.id ?? null}
                actorName={profile?.display_name || profile?.email || 'Okänd'}
                onChanged={() => setNotesKey((k) => k + 1)}
              />
            </div>
          )}

          {besokta.has('arenden') && (
            <div hidden={activeTab !== 'arenden'} className="pt-5">
              <p className="text-sm text-slate-500 mb-3">{scopeText}</p>
              {flik('arenden', () => (
                <CustomerCasesSection
                  root={root}
                  units={unitsF}
                  cases={casesF}
                  inspections={inspectionsF}
                  schedules={schedulesF}
                  contracts={contractsF}
                  contractSites={sitesF}
                  invoices={invoicesF}
                  onOpenCase={setOpenCase}
                />
              ))}
            </div>
          )}

          {/* Utrustning hör till KUNDEN. På multisite ligger stationerna på
              enheterna, så familjen i urvalet skickas in. Renderas bara när
              fliken är vald: kartan drar in Google Maps-scriptet. */}
          {activeTab === 'utrustning' && (
            <div className="pt-5">
              <p className="text-sm text-slate-500 mb-3">{scopeText}</p>
              {flik('utrustning', () => (
                <>
                  {equipmentFamily ? (
                    <CustomerEquipmentSection
                      key={serializeSelection(selection)}
                      root={equipmentFamily.root}
                      units={equipmentFamily.units}
                      inspections={inspectionsF}
                    />
                  ) : (
                    <p className="text-sm text-slate-500">Inga enheter i urvalet.</p>
                  )}
                  <div className="mt-6">
                    {stationer.fel && !stationer.rader ? (
                      <Felruta mangd="tilläggsstationerna" detalj={stationer.fel} onForsokIgen={stationer.lasOm} />
                    ) : (
                      <TillaggUtfall
                        data={addonData}
                        model={model}
                        scope={scope}
                        unitName={(id) => {
                          const c = customerById.get(id)
                          return c ? customerRowName(c) : 'Okänd enhet'
                        }}
                        nextPeriodStart={nextPeriodStartFor}
                        onDecide={decideAddons}
                      />
                    )}
                  </div>
                </>
              ))}
            </div>
          )}

          {besokta.has('fakturering') && (
            <div hidden={activeTab !== 'fakturering'} className="pt-5">
              <p className="text-sm text-slate-500 mb-3">{scopeText}</p>
              {planFelruta}
              {flik('fakturering', () => (
                <BillingChainSection root={root} units={unitsF} contracts={contractsF} invoices={invoicesF} cases={casesF} billingItems={billingF} sharedUpcoming={sharedUpcoming} />
              ))}
            </div>
          )}

          {besokta.has('intakter') && (
            <div hidden={activeTab !== 'intakter'} className="pt-5">
              <p className="text-sm text-slate-500 mb-3">{scopeText}</p>
              {flik('intakter', () => (
                <RevenueSection
                  root={root}
                  units={unitsF}
                  invoices={invoicesF}
                  additions={additionsF}
                  cases={casesF}
                  billingItems={billingF}
                  workItems={workF}
                />
              ))}
            </div>
          )}

          {besokta.has('installningar') && (
            <div hidden={activeTab !== 'installningar'} className="pt-5">
              {flik('installningar', renderSettings, true)}
            </div>
          )}

          {besokta.has('atkomst') && (
            <div hidden={activeTab !== 'atkomst'} className="pt-5">
              <p className="text-sm text-slate-500 mb-3">{scopeText}</p>
              {flik('atkomst', () => (
                <AccessAccountsSection access={accessF} customerById={customerById} units={unitsF} />
              ))}
            </div>
          )}
        </main>
      </div>

      {openCase && <CaseDetailPanel caseRow={openCase} onClose={() => setOpenCase(null)} />}
      {addonDecision && (
        <AddonDecisionModal
          key={addonDecision.contractId}
          prompt={addonDecision}
          onClose={() => setAddonDecision(null)}
          onDecided={async () => {
            setBricksKey((k) => k + 1)
            refreshWorkItems()
            await handleChanged()
          }}
        />
      )}
      {uppsagningRuta}
      {openWorkItem && (
        <UppgiftModal
          key={`${openWorkItem.kind}|${openWorkItem.contract_id}|${openWorkItem.unit_id}|${openWorkItem.invoice_id}`}
          item={openWorkItem}
          contractLabel={(() => {
            const c = openWorkItem.contract_id ? realContracts.find((x) => x.id === openWorkItem.contract_id) : undefined
            return c ? contractDisplayName(c) : null
          })()}
          canApprove={!!profile?.can_approve_invoices}
          onClose={() => setOpenWorkItem(null)}
          onDone={async () => {
            refreshWorkItems()
            await handleChanged()
          }}
        />
      )}
      {nyttAvtal && (
        <NyttAvtalModal
          root={root}
          units={units}
          contracts={data.contracts}
          initialSource={nyttAvtal.source}
          onClose={() => setNyttAvtal(null)}
          onCreated={async (id) => {
            await handleChanged()
            // Det nya avtalet: Inställningar på Fakturering, där årspremien sätts
            openSettingsGroup(id, 'fakturering')
            setRawUrval(`avtal:${id}`)
          }}
        />
      )}
      {fakturaKontroll.element}
      {angraFranTidslinje && (
        <AngraUppsagningModal
          contract={angraFranTidslinje}
          busy={uppsagningBusy}
          onClose={() => setAngraFranTidslinje(null)}
          onConfirm={async () => {
            setUppsagningBusy(true)
            try {
              if (await angraUppsagningen(angraFranTidslinje)) {
                setAngraFranTidslinje(null)
                await handleChanged()
              }
            } finally {
              setUppsagningBusy(false)
            }
          }}
        />
      )}
    </div>
  )
}
