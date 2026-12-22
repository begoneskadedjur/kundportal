// src/components/admin/customers/record/kundkort3/KundkortContext.tsx
// Kundkortets state, data och handlingar (kundkort 3, etapp 4). Allt som
// förut låg i CustomerRecordContent (full-läget) bor här: urvalet, avsnittet,
// rutorna som är öppna, datakrokarna (stationer, arbetslista, anteckningar,
// fakturaplanen) och handlingarna (select, openSection, decideAddons ...).
// Avsnitten i avsnitt/*.tsx läser allt via useKundkort(), så de kan byggas
// om var för sig utan att röra samma fil.
//
// Adressen: ?avsnitt=&urval=&under= (src/shared/kundkortUrl.ts). Byte av
// avsnitt läggs i historiken (pushState) så bakåtknappen går till förra
// avsnittet; urval och underflik ersätter adressen (replaceState).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  contractDisplayName,
  contractEffectiveAnnualValue,
  customerRowName,
  isEndedContract,
  isImportedContract,
  type CustomerRecordData,
  type Datamangd,
  type RecordAddition,
  type RecordBillingItem,
  type RecordCase,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
  type RecordInvoice,
  type RecordPremiumEvent,
} from '../../../../../hooks/useCustomerRecord'
import { buildFamilyTimeline, nextUpcomingEvent } from '../ContractTimelineList'
import { buildUpcomingInvoiceEvents, useUpcomingInvoices } from '../useUpcomingInvoices'
import { useAuth } from '../../../../../contexts/AuthContext'
import { contractState, isTerminatedButRunning, todayKey } from '../../../../../utils/contractLifecycle'
import { fetchContractWorkItems, refreshContractWorkItems } from '../../../../../hooks/useContractWorkItems'
import { addonBricksFromStationer, addonUnitIdsForContract, bricksForUnits } from '../../../../../hooks/useAddonBricks'
import { supabase } from '../../../../../lib/supabase'
import { inomhusPerAgare, stationInfoFran, useStationer } from '../kundkort2/useStationer'
import type { ContractWorkItem } from '../../../../../shared/contractWorkItems'
import type { AddonBrick } from '../../../../../types/addonStations'
import { ContractScopeService } from '../../../../../services/contractScopeService'
import { buildRenewalPrefill } from '../../../../../utils/contractRenewalPrefill'
import type { AddonDecisionPrompt } from '../AddonDecisionCore'
import { useFrameworkAgreements } from '../../../../../hooks/useFrameworkAgreements'
import type { SettingsGroup } from '../contractCompleteness'
import { regionalKindLabel, unitsInRegion } from '../../../../../shared/siteHierarchy'
import { useRegionShapes } from '../kundkort2/useRegionMap'
import { partLabel } from '../kundkort2/agreement'
import { buildRegionLookup } from '../kundkort2/unitGroups'
import type { TodoItem } from '../kundkort2/todos'
import { useAddonData, useContractLines, useContractPartsFor, useCustomerNotes } from '../kundkort2/useKundkortData'
import { filterNotes, isFlagged, noteWhere } from '../kundkort2/notes'
import type { CustomerNote } from '../../../../../types/customerNotes'
import { useFakturaKontroll } from '../kundkort2/useFakturaKontroll'
import {
  KUND,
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
  resolveScope,
  scopedFamily,
  serializeSelection,
  type RecordTab,
  type Selection,
  type TreeContract,
} from '../kundkort2/selection'
import {
  GRUPPENS_AVSNITT,
  UPPGIFTENS_AVSNITT,
  gammalFlikTillAvsnitt,
  kundkortSok,
  readKundkortVy,
  type AvsnittId,
  type FaktureringUnder,
} from '../../../../../shared/kundkortUrl'
import { AVSNITTETS_MANGDER } from './avsnitt'

/** Kortets arbetslista läses om så här ofta även utan realtidshändelse (samma som arbetslistans sida) */
const ARBETSLISTA_INTERVALL_MS = 120000

// ---------------------------------------------------------------------------
// Härledd data (delas med peek-läget i CustomerRecordContent)

export function deriveRecord(data: CustomerRecordData) {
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

  // Premietrappa + omfattning grupperade per avtal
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
  const realContracts = sortedContracts.filter((c) => !isImportedContract(c) && (c.status as string) !== 'trashed')
  // Importrester delas i två: de som väntar på åtgärd, och de som redan
  // ersatts av ett portalskapat avtal. De senare får INTE raderas: de bär de
  // riktiga Oneflow-id:na och nattsynken återskapar annars allt som saknas.
  const allLeftovers = sortedContracts.filter((c) => isImportedContract(c) || (c.status as string) === 'trashed')
  const importLeftovers = allLeftovers.filter((c) => !isEndedContract(c))
  const replacedLeftovers = allLeftovers.filter((c) => isEndedContract(c))

  const activeContracts = realContracts.filter((c) => !isEndedContract(c))
  // Uppsagt men löpande räknas som levande: det faktureras och schemaläggs
  // till sista giltiga dagen.
  const liveContracts = realContracts.filter((c) => contractState(c) !== 'ended')
  const endedContracts = realContracts.filter((c) => contractState(c) === 'ended')
  // Fördelning: var avtalen bor (organisationen eller enheterna)
  const unitIds = new Set(units.map((u) => u.id))
  const contractsOnUnits = activeContracts.filter((c) => unitIds.has(c.customer_id ?? '')).length
  const contractsOnOrg = activeContracts.length - contractsOnUnits
  const contractDistribution =
    units.length > 0 && activeContracts.length > 0
      ? [contractsOnOrg > 0 ? `${contractsOnOrg} på organisationen` : null, contractsOnUnits > 0 ? `${contractsOnUnits} på enheterna` : null]
          .filter(Boolean)
          .join(', ')
      : null
  // AKTUELLT årsvärde: premietrappan styr när events finns, annars annual_value
  const familyAnnualValue = activeContracts.reduce((sum, c) => sum + contractEffectiveAnnualValue(c, premiumByContract.get(c.id) ?? []), 0)

  // realContracts, inte sortedContracts: importresterna är samma avtal i sin
  // gamla form och skulle annars skriva varje händelse två gånger.
  const baseTimelineEvents = buildFamilyTimeline(realContracts, additionsByCustomer, billingByCustomer, nameById, premiumByContract)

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
    caseCounts,
  }
}

/**
 * Fakturaplanen (kommande fakturor) för huvudet och tidslinjen. Planen räknas
 * om när antalet fakturor ändras efter en skrivning; första gången fakturorna
 * kommer (de hämtas efter kärnan) räknas den inte om.
 */
export function useFakturaplan(data: CustomerRecordData, liveContracts: RecordContract[]) {
  const [fakturaBas, setFakturaBas] = useState<RecordInvoice[] | null>(null)
  if (fakturaBas === null && data.lage.fakturor !== 'laddar') setFakturaBas(data.invoices)
  const planTrigger = fakturaBas === null || fakturaBas === data.invoices ? 0 : data.invoices.length + 1
  return useUpcomingInvoices(data.root.id, liveContracts, planTrigger)
}

// ---------------------------------------------------------------------------
// Contexten

export type UppsagningLage =
  | { kind: 'sag-upp'; contracts: RecordContract[]; initialId: string | null }
  | { kind: 'angra'; contract: RecordContract }
  | null

interface ProviderProps {
  data: CustomerRecordData
  basePath: string
  onDataChanged?: () => void | Promise<void>
  onRetry?: (m: Datamangd) => void | Promise<void>
  /** Avsnittet behöver mängden (lata mängder hämtas först då) */
  onBegar?: (m: Datamangd) => void
  children: ReactNode
}

function useKundkortVarde({ data, basePath, onDataChanged, onRetry, onBegar }: Omit<ProviderProps, 'children'>) {
  // Adressen öppnar rätt avsnitt och urval direkt. Gamla länkar (?tab=,
  // ?panel=, ?todo= från notiser, kundlistan och fakturorna) leder till rätt
  // avsnitt (readKundkortVy).
  const [initialView] = useState(() => readKundkortVy(typeof window !== 'undefined' ? window.location.search : ''))
  const [avsnitt, setAvsnitt] = useState<AvsnittId>(initialView.avsnitt)
  const [under, setUnder] = useState<FaktureringUnder | null>(initialView.under)
  // Avsnitten monteras vid första besöket och göms sedan med hidden
  // (avmonteras aldrig)
  const [besokta, setBesokta] = useState<ReadonlySet<AvsnittId>>(() => new Set([initialView.avsnitt]))
  if (!besokta.has(avsnitt)) setBesokta(new Set([...besokta, avsnitt]))
  const navigate = useNavigate()
  /** Avtalets inställningsgrupp som är öppen (contractId null = första avtalet) */
  const [settingsOpen, setSettingsOpen] = useState<{ contractId: string | null; group: SettingsGroup; focusAnchor: boolean; jump?: number } | null>(
    () => (onDataChanged ? initialView.settings : null)
  )
  /** Arbetslistans uppgift från länken, och uppgiften vars ruta är öppen */
  const [pendingWorkItem, setPendingWorkItem] = useState(() => (onDataChanged ? initialView.workItem : null))
  const [openWorkItem, setOpenWorkItem] = useState<ContractWorkItem | null>(null)
  /** Nytt avtal, valfritt med förvald utgångspunkt (kundrad:<id>, import:<id>) */
  const [nyttAvtal, setNyttAvtal] = useState<{ source: string | null } | null>(null)
  // Säg upp avtalet / Ångra uppsägningen (knappen under Löptid och uppsägning)
  const [uppsagningOppen, setUppsagningOppen] = useState(false)
  const [uppsagningBusy, setUppsagningBusy] = useState(false)
  // Ångra uppsägningen från löptidsstapeln (samma bekräftelseruta)
  const [angraFranTidslinje, setAngraFranTidslinje] = useState<RecordContract | null>(null)
  const [rawUrval, setRawUrval] = useState<string | null>(() =>
    initialView.urval ?? (data.customer.id !== data.root.id ? `enhet:${data.customer.id}` : null)
  )
  /** Bumpas efter skrivningar i kundkortet så delar och avtalsrader läses om */
  const [reloadKey, setReloadKey] = useState(0)
  const [notesKey, setNotesKey] = useState(0)
  /** Anteckningen att skrolla till när Anteckningar öppnas från Att göra eller Översikt */
  const [focusNote, setFocusNote] = useState<string | null>(null)
  /** Ny del eller Dela upp i delar, öppen för ett avtal (visas under Enheter och regioner) */
  const [partWizard, setPartWizard] = useState<{ contractId: string; mode: 'ny' | 'dela' } | null>(null)
  /** Skrolla till Tillägg och utfall när Stationer och tillägg öppnats från § 3 */
  const [scrollToAddons, setScrollToAddons] = useState(false)
  // Ärendet visas i en läsvy som hämtar sin egen data
  const [openCase, setOpenCase] = useState<RecordCase | null>(null)
  // Betalningsspärren: räknare som läser om raden och sektionen efter en åtgärd
  const [paymentBlockVersion, setPaymentBlockVersion] = useState(0)
  // Besluta tillägg: beslutet som ska öppnas (länken eller knappen), och rutan
  // som är öppen. afterLoad: rutan öppnas först när brickorna lästs om.
  const [pendingDecide, setPendingDecide] = useState<{ contractId: string | null; unitId: string | null; afterLoad: number } | null>(
    () => (onDataChanged && initialView.addonDecide ? { ...initialView.addonDecide, afterLoad: 0 } : null)
  )
  const [addonDecision, setAddonDecision] = useState<AddonDecisionPrompt | null>(null)
  const [bricksKey, setBricksKey] = useState(0)

  const derived = useMemo(() => deriveRecord(data), [data])
  const { customer, root, units, access } = data
  const { profile, user } = useAuth()
  const { customerById, realContracts, liveContracts, baseTimelineEvents } = derived

  // Kommande fakturor ur planeraren: samma källa som Fakturerings Kommande
  const { upcoming, error: upcomingError, beyond, retry: retryPlan } = useFakturaplan(data, liveContracts)
  const sharedUpcoming = useMemo(() => ({ upcoming, error: upcomingError }), [upcoming, upcomingError])
  const timelineEvents = useMemo(
    () => [...baseTimelineEvents, ...buildUpcomingInvoiceEvents(upcoming, beyond, liveContracts)],
    [baseTimelineEvents, upcoming, beyond, liveContracts]
  )
  const nextEvent = useMemo(() => nextUpcomingEvent(timelineEvents), [timelineEvents])

  // ---- Urvalet, trädet och filtren ----
  const treeContractIds = useMemo(() => liveContracts.map((c) => c.id), [liveContracts])
  const familyIds = useMemo(() => [root.id, ...units.map((u) => u.id)], [root.id, units])
  // Regionskund: "Region" eller "Enhet" per kundrad i väljaren
  const unitKind = useMemo(() => {
    if (!root.is_regional) return undefined
    const byId = new Map(units.map((u) => [u.id, u]))
    return (unitId: string) => {
      const u = byId.get(unitId)
      return u ? regionalKindLabel(u, root) : null
    }
  }, [root, units])
  const partsByContract = useContractPartsFor(treeContractIds, reloadKey)
  // Stationerna läses EN gång (useStationer): väljarens antal, Tillägg och
  // utfall, Besluta tillägg och regionkartan.
  const stationer = useStationer(familyIds, `${reloadKey}|${bricksKey}`, true)
  const stationInfo = useMemo(() => (stationer.rader ? stationInfoFran(stationer.rader) : null), [stationer.rader])
  const indoorByOwner = useMemo(() => (stationer.rader ? inomhusPerAgare(stationer.rader) : null), [stationer.rader])
  const regionLookup = useMemo(() => buildRegionLookup(root, units, stationInfo?.total ?? null), [root, units, stationInfo])
  const contractLines = useContractLines(treeContractIds, reloadKey)
  const addonData = useAddonData(familyIds, treeContractIds, avsnitt === 'stationer', reloadKey, stationer.rader)
  const frameworks = useFrameworkAgreements(root.id, liveContracts.map((c) => c.framework_id ?? null))
  const { addonBricksByCustomer, stationsByCustomer, loadCount: bricksLoadCount } = useMemo(
    () => addonBricksFromStationer(stationer),
    [stationer.rader, stationer.laddningar] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const refreshRecord = useCallback(async () => {
    setReloadKey((k) => k + 1)
    await onDataChanged?.()
  }, [onDataChanged])
  const fakturaKontroll = useFakturaKontroll(root.id, refreshRecord)
  const openPlanCheck = fakturaKontroll.open
  // Uppgiften från länken (?todo=): läses ur arbetslistan för kunden och
  // öppnas som ruta. Faktura att skapa blir Kontrollera fakturorna.
  useEffect(() => {
    if (!pendingWorkItem) return
    const want = pendingWorkItem
    setPendingWorkItem(null)
    fetchContractWorkItems(root.id)
      .then((items) => {
        const hit =
          items.find(
            (w) =>
              w.kind === want.kind && (!want.contractId || w.contract_id === want.contractId) && (!want.unitId || w.unit_id === want.unitId)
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
  // Arbetslistan för just den här kunden. Bara faktureringsansvariga får
  // uppgifter. Läses om vid ändringar i stationstabellerna, efter skrivningar
  // i kortet och med intervall som reserv.
  const workAllowed = !!profile?.can_approve_invoices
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
    const interval = setInterval(() => {
      if (!document.hidden) las()
    }, ARBETSLISTA_INTERVALL_MS)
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
  // öppnas. Rutans innehåll fryses när den öppnas.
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

  // Gruppen från länken utan avtal (?panel= utan ?contract=): kundens första avtal
  useEffect(() => {
    if (!settingsOpen || settingsOpen.contractId) return
    const first = model.contracts.find((t) => !t.contract.fromCustomerRow)
    if (!first) return
    setSettingsOpen({ ...settingsOpen, contractId: first.contract.id })
    if (model.contracts.length > 1 && !rawUrval) setRawUrval(`avtal:${first.contract.id}`)
  }, [settingsOpen, model, rawUrval])

  const selection = useMemo(() => parseSelection(rawUrval, model), [rawUrval, model])
  const scope = useMemo(() => resolveScope(selection, model), [selection, model])

  // Regionskund: regionernas färg och gräns, och regionens enheter till kartan
  const regionIds = useMemo(() => (root.is_regional ? units.filter((u) => u.is_regional).map((u) => u.id) : []), [root.is_regional, units])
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
  const isOffice = profile?.role === 'admin' || profile?.role === 'koordinator' || !!profile?.is_admin || !!profile?.is_koordinator
  const allNotes = useCustomerNotes(familyIds, isOffice, notesKey)
  const today = todayKey()
  /** Orange punkt i väljaren när urvalet har en viktig anteckning eller förfallen uppföljning */
  const noteFlag = useCallback(
    (sel: Selection) => !!allNotes && filterNotes(allNotes, sel, model, root.id).some((n) => isFlagged(n, today)),
    [allNotes, model, root.id, today]
  )

  // Filtrerade underlag till sektionerna (samma referens tills urvalet eller datan ändras)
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

  // ---- Adressen ----
  // Avsnittsbyte läggs i historiken; urval och underflik ersätter adressen.
  const pushNext = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const sok = kundkortSok(url.search, { avsnitt, urval: rawUrval, under })
    const next = `${url.pathname}?${sok}${url.hash}`
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next === current) {
      pushNext.current = false
      return
    }
    if (pushNext.current) window.history.pushState(window.history.state, '', next)
    else window.history.replaceState(window.history.state, '', next)
    pushNext.current = false
  }, [avsnitt, rawUrval, under])
  // Bakåt och framåt i webbläsaren: avsnitt, urval och underflik från adressen
  useEffect(() => {
    const onPop = () => {
      const v = readKundkortVy(window.location.search)
      setAvsnitt(v.avsnitt)
      setUnder(v.under)
      setRawUrval(v.urval)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // En länk inom appen till samma kund (betalningsspärrens remsa, notisklockan)
  // byter bara adressens sökdel: läs den som om sidan öppnats med den
  const routerSok = useLocation().search
  const senasteRouterSok = useRef(routerSok)
  useEffect(() => {
    if (routerSok === senasteRouterSok.current) return
    senasteRouterSok.current = routerSok
    const v = readKundkortVy(routerSok)
    setAvsnitt(v.avsnitt)
    setUnder(v.under)
    if (v.urval !== null) setRawUrval(v.urval)
    if (!onDataChanged) return
    if (v.settings) setSettingsOpen({ ...v.settings, jump: Date.now() })
    if (v.workItem) setPendingWorkItem(v.workItem)
    if (v.addonDecide) setPendingDecide({ ...v.addonDecide, afterLoad: 0 })
  }, [routerSok, onDataChanged])

  // Datamängderna avsnittet (och underfliken) visar hämtas när det öppnas.
  // Lata mängder (avtalshändelser, arbetsrader, inloggningar) hämtas bara då.
  useEffect(() => {
    if (!onBegar) return
    const mangder = [...AVSNITTETS_MANGDER[avsnitt], ...(avsnitt === 'fakturering' ? AVSNITTETS_MANGDER[`fakturering.${under ?? 'sa'}`] : [])]
    for (const m of mangder) onBegar(m)
  }, [avsnitt, under, onBegar])

  /** Byt avsnitt (ett steg i historiken). under = underflik i Fakturering och intäkter. */
  const avsnittNu = useRef(avsnitt)
  useEffect(() => {
    avsnittNu.current = avsnitt
  }, [avsnitt])
  const openSection = useCallback((id: AvsnittId, opts?: { under?: FaktureringUnder | null }) => {
    if (avsnittNu.current !== id) pushNext.current = true
    avsnittNu.current = id
    setAvsnitt(id)
    if (opts && 'under' in opts) setUnder(opts.under ?? null)
    else if (id !== 'fakturering') setUnder(null)
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => {
    if (!scrollToAddons || avsnitt !== 'stationer') return
    const t = window.setTimeout(() => {
      document.getElementById('tillagg-och-utfall')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setScrollToAddons(false)
    }, 200)
    return () => window.clearTimeout(t)
  }, [scrollToAddons, avsnitt, addonData])

  // Anteckningar finns bara för admin och koordinator
  useEffect(() => {
    if (avsnitt === 'anteckningar' && profile && !isOffice) setAvsnitt('oversikt')
  }, [avsnitt, profile, isOffice])

  // Skrolla till anteckningen som öppnades från Att göra eller rutan i Översikt
  useEffect(() => {
    if (!focusNote || avsnitt !== 'anteckningar' || !allNotes) return
    const t = window.setTimeout(() => {
      const el = document.getElementById(`anteckning-${focusNote}`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus({ preventScroll: true })
      setFocusNote(null)
    }, 100)
    return () => window.clearTimeout(t)
  }, [focusNote, avsnitt, allNotes])

  // ---- Behörighet ----
  const canEdit = profile?.role === 'admin' || profile?.role === 'koordinator' || !!profile?.is_admin
  const isAdmin = profile?.role === 'admin' || !!profile?.is_admin

  /** Start på avtalets nästa premieperiod som inte gått till Fortnox (planeraren, annars nästa förlängning) */
  const nextPeriodStartFor = (contractId: string): string | null => {
    const e = (upcoming ?? []).find((x) => x.contractId === contractId && (x.kind ?? 'premium') === 'premium' && !!x.planned && !x.existingFortnoxNumber)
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
   * Avtalets inställningsgrupp: avsnittet där gruppen ligger, med gruppen
   * öppen, framscrollad och markerad.
   */
  const openSettingsGroup = (contractId: string, group: SettingsGroup, focusAnchor = false) => {
    if (!onDataChanged) return
    setSettingsOpen({ contractId, group, focusAnchor, jump: Date.now() })
    if (model.contracts.length > 1) setRawUrval(`avtal:${contractId}`)
    // Avtalsdag att kontrollera: Så faktureras kunden (BYGGPLAN 3.2), där
    // gruppen Fakturering visas med kontrollformuläret öppet
    const plats = group === 'fakturering' && focusAnchor ? UPPGIFTENS_AVSNITT.anchor_verify : GRUPPENS_AVSNITT[group]
    openSection(plats.avsnitt, plats.under ? { under: plats.under } : undefined)
  }
  /** Gammal flik (avtalsdokumentets länkar) till avsnitt */
  const openTab = (tab: RecordTab) => {
    // § 1 Inställningar (avtal med delar): delarna ställs in under Enheter
    if (tab === 'installningar') {
      openSection('enheter')
      return
    }
    const plats = gammalFlikTillAvsnitt(tab, rawUrval)
    openSection(plats.avsnitt, plats.under ? { under: plats.under } : undefined)
  }
  /** Besluta tillägg: beslutsrutan här i kundkortet */
  const decideAddons = (contractId: string | null, unitId: string | null) => {
    if (!onDataChanged) return
    setPendingDecide({ contractId, unitId, afterLoad: bricksLoadCount })
    setBricksKey((k) => k + 1)
  }
  /** Besluta valda brickor från inställningsgruppen Innehåll och utrustning */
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
    openSection('stationer')
    setScrollToAddons(true)
  }
  /** Anteckningar, valfritt med en anteckning i fokus */
  const openNotes = (noteId?: string) => {
    openSection('anteckningar')
    setFocusNote(noteId ?? null)
  }
  /** Ny del eller Dela upp i delar: rutan visas överst under Enheter och regioner */
  const openPartWizard = (contractId: string, mode: 'ny' | 'dela') => {
    setPartWizard({ contractId, mode })
    openSection('enheter')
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
  /** Avtalet som avtalets avsnitt visar: det valda, eller kundens enda */
  const avsnittetsAvtal: TreeContract | null = selContract ?? (model.contracts.length === 1 ? model.contracts[0] : null)

  // Säg upp avtalet / Ångra uppsägningen (Löptid och uppsägning). Avtalet
  // följer urvalet. Är kunden vald med flera avtal väljs avtalet i rutan.
  // Bara admin och koordinator (samma som servern i api/avetablering.ts).
  const terminable = (c: RecordContract) =>
    !c.fromCustomerRow && !c.terminated_at && ((c.status as string) === 'signed' || (c.status as string) === 'active')
  const treeContracts = model.contracts.map((t) => t.contract)
  const knappAvtal = selContract?.contract ?? (treeContracts.length === 1 ? treeContracts[0] : null)
  const uppsagningLage: UppsagningLage =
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

  // Vägen till urvalet: kunden (ihop med avtalet när det är ensamt), avtal, del eller avrop, enhet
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
  const urvalsNamn = crumbs[crumbs.length - 1].label

  const scopeText =
    selection.kind === 'kund'
      ? 'Visar allt för kunden.'
      : selection.kind === 'avtal'
        ? `Visar ${selContract ? contractDisplayName(selContract.contract) : 'avtalet'}.`
        : selection.kind === 'del'
          ? `Visar ${selPart ? partLabel(selPart.part) : 'delen'}.`
          : selection.kind === 'avrop'
            ? 'Visar enheterna på avrop.'
            : `Visar bara ${urvalsNamn}.`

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
  /** Anteckningarna i urvalet (Anteckningar och menyns antal) */
  const notesInSelection = allNotes ? filterNotes(allNotes, selection, model, root.id) : null

  // Enheter i familjen som inte ligger i något levande avtal
  const looseUnits = useMemo(() => {
    const inTree = new Set(model.contracts.flatMap((c) => c.units.map((u) => u.unitId)))
    return units.filter((u) => !inTree.has(u.id)).map((u) => ({ unitId: u.id, name: customerRowName(u) }))
  }, [model, units])

  // Enheterna (UnitsSection) syns för multisite-huvudkontor även utan enheter,
  // så att den första enheten kan läggas till härifrån.
  const showUnitsSection = units.length > 0 || (!!onDataChanged && !!root.is_multisite && root.site_type === 'huvudkontor')
  // Kundens riktiga levande avtal (gamla kartans papper)
  const papers = realContracts.filter((c) => !c.fromCustomerRow && !isEndedContract(c))
  /**
   * Liten kund: en kundrad, högst ett avtal och avtalet inte i delar. Ingen
   * urvalsrad. Ett avtal i delar behöver raden för att en del ska gå att välja.
   */
  const litenKund = units.length === 0 && model.contracts.length <= 1 && (model.contracts[0]?.parts.length ?? 0) <= 1

  /**
   * Förnya ett avslutat avtal: avtalswizarden förifylld med det gamla
   * avtalets uppgifter. Det gamla avtalet ligger kvar orört som historik.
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
   * när ett riktigt avtal bär reglerna.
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
      toast.success(
        covered ? `Avtalsfälten på ${rowLabel} nollade. Avtalet i § 1 gäller.` : `Avtalsfälten på ${rowLabel} nollade. Lägg till enheten i ett avtal när den ska täckas.`
      )
      select(KUND)
      await handleChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte nolla avtalsfälten')
    }
  }

  return {
    // indata
    data,
    basePath,
    onDataChanged,
    onRetry,
    /** Avsnittet behöver mängden (no-op när mängden redan hämtas) */
    begar: onBegar,
    customer,
    root,
    units,
    ...derived,
    // fakturaplanen och tidslinjen
    upcoming,
    upcomingError,
    beyond,
    retryPlan,
    sharedUpcoming,
    timelineEvents,
    nextEvent,
    // urvalet
    model,
    selection,
    scope,
    filtered,
    selContract,
    selPart,
    selUnit,
    selUnitCustomer,
    avsnittetsAvtal,
    single,
    customerName,
    crumbs,
    urvalsNamn,
    scopeText,
    looseUnits,
    litenKund,
    unitKind,
    regionLookup,
    regionIds,
    regionShapes,
    regionColors,
    selectedRegionId,
    regionMapUnits,
    showUnitsSection,
    papers,
    // data ur krokarna
    contractLines,
    stationer,
    stationInfo,
    indoorByOwner,
    addonData,
    frameworks,
    addonBricksByCustomer,
    stationsByCustomer,
    fakturaKontroll,
    workItems,
    pendingStationsFor,
    allNotes,
    noteFlag,
    notesInSelection,
    noteWhereFor,
    today,
    // behörighet
    profile,
    user,
    isOffice,
    canEdit,
    isAdmin,
    // avsnittet
    avsnitt,
    besokta,
    under,
    setUnder,
    openSection,
    openTab,
    // state och rutor
    settingsOpen,
    setSettingsOpen,
    partWizard,
    setPartWizard,
    openPartWizard,
    paymentBlockVersion,
    bumpPaymentBlock: () => setPaymentBlockVersion((v) => v + 1),
    bricksKey,
    bumpBricks: () => setBricksKey((k) => k + 1),
    bumpNotes: () => setNotesKey((k) => k + 1),
    openCase,
    setOpenCase,
    addonDecision,
    setAddonDecision,
    openWorkItem,
    setOpenWorkItem,
    nyttAvtal,
    setNyttAvtal,
    angraFranTidslinje,
    setAngraFranTidslinje,
    uppsagningOppen,
    setUppsagningOppen,
    uppsagningBusy,
    setUppsagningBusy,
    uppsagningLage,
    // handlingar
    select,
    setRawUrval,
    handleChanged,
    refreshWorkItems,
    nextPeriodStartFor,
    openSettingsGroup,
    decideAddons,
    decideBricks,
    openAddons,
    openNotes,
    openTodo,
    renewContract,
    clearRowFields,
  }
}

export type Kundkort = ReturnType<typeof useKundkortVarde>

const KundkortCtx = createContext<Kundkort | null>(null)

export function KundkortProvider({ children, ...props }: ProviderProps) {
  const value = useKundkortVarde(props)
  return <KundkortCtx.Provider value={value}>{children}</KundkortCtx.Provider>
}

export function useKundkort(): Kundkort {
  const v = useContext(KundkortCtx)
  if (!v) throw new Error('useKundkort används utanför KundkortProvider')
  return v
}
