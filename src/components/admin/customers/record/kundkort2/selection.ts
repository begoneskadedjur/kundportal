// src/components/admin/customers/record/kundkort2/selection.ts
// Kundkortets urval (Avtalskarta 2, etapp 3a). Rena funktioner utan databas:
// trädet (kund, avtal, delar, enheter, avrop), urvalet i URL:en och filtren
// som gör att varje flik bara visar det som hör till urvalet.

import type {
  RecordAccessData,
  RecordAddition,
  RecordBillingItem,
  RecordCase,
  RecordContract,
  RecordContractSite,
  RecordCustomer,
  RecordInspectionSession,
  RecordInvoice,
  RecordSchedule,
  RecordWorkItem,
} from '../../../../../hooks/useCustomerRecord'
import type { ContractPart } from '../../../../../types/contractParts'
import { premiumFor } from '../../../../../utils/contractPartPremium'
import { isWorkItemKind, type WorkItemKind } from '../../../../../shared/contractWorkItems'
import { SETTINGS_GROUPS, type SettingsGroup } from '../contractCompleteness'

// ---------------------------------------------------------------------------
// Urvalet

export type Selection =
  | { kind: 'kund' }
  | { kind: 'avtal'; contractId: string }
  | { kind: 'del'; contractId: string; partId: string }
  | { kind: 'avrop'; contractId: string }
  | { kind: 'enhet'; contractId: string | null; unitId: string }

export type SelectionKind = Selection['kind']

export const KUND: Selection = { kind: 'kund' }

/** Urvalet som text i ?urval=: kund, avtal:<id>, del:<id>, avrop:<avtal>, enhet:<enhet>[:<avtal>] */
export function serializeSelection(sel: Selection): string {
  switch (sel.kind) {
    case 'kund':
      return 'kund'
    case 'avtal':
      return `avtal:${sel.contractId}`
    case 'del':
      return `del:${sel.partId}`
    case 'avrop':
      return `avrop:${sel.contractId}`
    case 'enhet':
      return sel.contractId ? `enhet:${sel.unitId}:${sel.contractId}` : `enhet:${sel.unitId}`
  }
}

/** Läser ?urval= mot trädet. Okänt eller borttaget urval blir kunden. */
export function parseSelection(raw: string | null | undefined, model: TreeModel): Selection {
  if (!raw || raw === 'kund') return KUND
  const [kind, a, b] = raw.split(':')
  if (!a) return KUND
  if (kind === 'avtal') {
    return model.contracts.some((c) => c.contract.id === a) ? normalizeSelection({ kind: 'avtal', contractId: a }, model) : KUND
  }
  if (kind === 'del') {
    for (const c of model.contracts) {
      if (c.parts.some((p) => p.part.id === a)) return { kind: 'del', contractId: c.contract.id, partId: a }
    }
    return KUND
  }
  if (kind === 'avrop') {
    return model.contracts.some((c) => c.contract.id === a) ? { kind: 'avrop', contractId: a } : KUND
  }
  if (kind === 'enhet') {
    const owner = (b && model.contracts.find((c) => c.contract.id === b && c.units.some((u) => u.unitId === a))) ||
      model.contracts.find((c) => c.units.some((u) => u.unitId === a))
    if (owner) return { kind: 'enhet', contractId: owner.contract.id, unitId: a }
    return model.unitIds.has(a) ? { kind: 'enhet', contractId: null, unitId: a } : KUND
  }
  return KUND
}

/** Ett ensamt avtal är ihop med kunden i trädet, så avtalsurvalet blir kunden. */
export function normalizeSelection(sel: Selection, model: TreeModel): Selection {
  if (sel.kind === 'avtal' && model.contracts.length === 1) return KUND
  return sel
}

export function sameSelection(a: Selection, b: Selection): boolean {
  return serializeSelection(a) === serializeSelection(b)
}

// ---------------------------------------------------------------------------
// Trädet

export type UnitTodo = 'tillagg' | 'schema' | 'etablering'

export const UNIT_TODO_TEXT: Record<UnitTodo, string> = {
  tillagg: 'Tillägg att besluta',
  schema: 'Saknar schema',
  etablering: 'Ej etablerad',
}

export interface TreeUnit {
  unitId: string
  name: string
  contractId: string
  /** contract_sites-raden, null när enheten omfattas via täcker-alla eller avtalet på enheten */
  contractSiteId: string | null
  /** Sista dag i avtalet när enheten är uppsagd (contract_sites.active_to), annars null */
  activeTo: string | null
  partId: string | null
  serviceMode: 'inspection' | 'on_demand'
  /** Enhetens egen takt på contract_sites, null = ärvs från delen eller avtalet */
  visitFrequency: string | null
  visitsPerYear: number | null
  /** Aktiva stationer, null innan antalet är hämtat */
  stations: number | null
  reference: string | null
  todos: UnitTodo[]
}

export interface TreePart {
  part: ContractPart
  units: TreeUnit[]
  premium: number
  todo: boolean
}

export interface TreeContract {
  contract: RecordContract
  parts: TreePart[]
  /** Enheter på avrop i ett avtal med delar */
  avrop: TreeUnit[]
  /** Enheter direkt under avtalet: alla i ett avtal utan delar, annars de som saknar del */
  direct: TreeUnit[]
  units: TreeUnit[]
  /** Summan av delarna när avtalet har delar, annars null (premietrappan gäller) */
  partsPremium: number | null
  /** Att göra på avtalet utan enheter (kunden själv är platsen) */
  ownTodos: UnitTodo[]
  todo: boolean
}

export interface TreeModel {
  contracts: TreeContract[]
  /** Alla enheter i familjen (inte huvudkontoret) */
  unitIds: Set<string>
  todo: boolean
}

export interface BuildTreeInput {
  root: RecordCustomer
  units: RecordCustomer[]
  /** Avtalen som visas i trädet (levande avtal i visningsordning) */
  contracts: RecordContract[]
  contractSites: RecordContractSite[]
  partsByContract: Map<string, ContractPart[]>
  /** Aktiva stationer per kundrad, null innan de är hämtade */
  stationsByUnit: Map<string, number> | null
  schedules: RecordSchedule[]
  /** Kundrader med obeslutade tilläggsstationer */
  pendingAddonUnits: Set<string>
  today: string
}

function rowName(c: RecordCustomer): string {
  return c.site_name || c.company_name
}

function siteIsActive(cs: RecordContractSite, today: string): boolean {
  return !cs.active_to || cs.active_to >= today
}

export function sortParts(parts: ContractPart[]): ContractPart[] {
  const posKey = (p: ContractPart) => {
    const n = Number.parseFloat(p.position ?? '')
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY
  }
  return [...parts].sort((a, b) => {
    const pa = posKey(a)
    const pb = posKey(b)
    if (pa !== pb) return pa - pb
    const sa = a.sort_order ?? 0
    const sb = b.sort_order ?? 0
    if (sa !== sb) return sa - sb
    return (a.created_at ?? '').localeCompare(b.created_at ?? '')
  })
}

function unitTodos(
  unitId: string,
  contractId: string,
  serviceMode: 'inspection' | 'on_demand',
  input: BuildTreeInput
): UnitTodo[] {
  const out: UnitTodo[] = []
  if (input.pendingAddonUnits.has(unitId)) out.push('tillagg')
  if (serviceMode === 'on_demand') return out
  // Ett pausat schema finns (till exempel under uppsägningen): det saknas inte
  const hasSchedule = input.schedules.some(
    (s) => s.customer_id === unitId && (s.status === 'active' || s.status === 'paused') && (!s.contract_id || s.contract_id === contractId)
  )
  if (!hasSchedule) out.push('schema')
  if (input.stationsByUnit && (input.stationsByUnit.get(unitId) ?? 0) === 0) out.push('etablering')
  return out
}

function isAvropContract(c: RecordContract): boolean {
  return c.contract_type === 'Avropsavtal' || c.label === 'Avropsavtal' || c.billing_frequency === 'on_demand'
}

export function buildTree(input: BuildTreeInput): TreeModel {
  const { root, units, contracts, contractSites, partsByContract, stationsByUnit, today } = input
  const family = new Map<string, RecordCustomer>([[root.id, root], ...units.map((u) => [u.id, u] as const)])
  const unitIds = new Set(units.map((u) => u.id))

  const treeContracts: TreeContract[] = contracts.map((contract) => {
    const parts = sortParts(partsByContract.get(contract.id) ?? [])
    const partIds = new Set(parts.map((p) => p.id))
    const sites = contractSites.filter((cs) => cs.contract_id === contract.id && siteIsActive(cs, today))

    // En rad per enhet: den levande raden vinner (samma som contract_unit_effective)
    const siteByUnit = new Map<string, RecordContractSite>()
    for (const cs of sites) {
      if (!family.has(cs.customer_id)) continue
      const prev = siteByUnit.get(cs.customer_id)
      if (!prev || (!cs.active_to && prev.active_to)) siteByUnit.set(cs.customer_id, cs)
    }

    const defaultMode: 'inspection' | 'on_demand' = isAvropContract(contract) ? 'on_demand' : 'inspection'
    let treeUnits: TreeUnit[]
    if (siteByUnit.size > 0) {
      treeUnits = [...siteByUnit.values()].map((cs) => {
        const cust = family.get(cs.customer_id)!
        const partId = cs.part_id && partIds.has(cs.part_id) ? cs.part_id : null
        const mode = cs.service_mode ?? defaultMode
        return {
          unitId: cs.customer_id,
          name: rowName(cust),
          contractId: contract.id,
          contractSiteId: cs.id,
          activeTo: cs.active_to ?? null,
          partId,
          serviceMode: mode,
          visitFrequency: cs.visit_frequency ?? null,
          visitsPerYear: cs.visits_per_year ?? null,
          stations: stationsByUnit ? (stationsByUnit.get(cs.customer_id) ?? 0) : null,
          reference: cust.billing_reference ?? null,
          todos: unitTodos(cs.customer_id, contract.id, mode, input),
        }
      })
    } else {
      // Utan omfattningsrader: täcker-alla ger hela familjens enheter, ett
      // avtal på en enhet ger enheten. Avtal på huvudkontoret utan enheter
      // har inga enhetsnoder (kunden är platsen).
      const implicit = contract.covers_all_sites
        ? units
        : units.filter((u) => u.id === contract.customer_id)
      treeUnits = implicit.map((u) => ({
        unitId: u.id,
        name: rowName(u),
        contractId: contract.id,
        contractSiteId: null,
        activeTo: null,
        partId: null,
        serviceMode: defaultMode,
        visitFrequency: null,
        visitsPerYear: null,
        stations: stationsByUnit ? (stationsByUnit.get(u.id) ?? 0) : null,
        reference: u.billing_reference ?? null,
        todos: unitTodos(u.id, contract.id, defaultMode, input),
      }))
    }
    treeUnits.sort((a, b) => a.name.localeCompare(b.name, 'sv'))

    const treeParts: TreePart[] = parts.map((part) => {
      const pu = treeUnits.filter((u) => u.partId === part.id)
      return { part, units: pu, premium: premiumFor(part, pu.length), todo: pu.some((u) => u.todos.length > 0) }
    })
    const hasParts = parts.length > 0
    const avrop = hasParts ? treeUnits.filter((u) => !u.partId && u.serviceMode === 'on_demand') : []
    const direct = hasParts ? treeUnits.filter((u) => !u.partId && u.serviceMode !== 'on_demand') : treeUnits

    const ownTodos =
      treeUnits.length === 0 && contract.customer_id
        ? unitTodos(contract.customer_id, contract.id, defaultMode, input)
        : []

    return {
      contract,
      parts: treeParts,
      avrop,
      direct,
      units: treeUnits,
      partsPremium: hasParts ? treeParts.reduce((s, p) => s + p.premium, 0) : null,
      ownTodos,
      todo: treeUnits.some((u) => u.todos.length > 0) || ownTodos.length > 0,
    }
  })

  return { contracts: treeContracts, unitIds, todo: treeContracts.some((c) => c.todo) }
}

export function findContract(model: TreeModel, contractId: string | null | undefined): TreeContract | null {
  if (!contractId) return null
  return model.contracts.find((c) => c.contract.id === contractId) ?? null
}

export function findPart(model: TreeModel, partId: string): { contract: TreeContract; part: TreePart } | null {
  for (const c of model.contracts) {
    const p = c.parts.find((x) => x.part.id === partId)
    if (p) return { contract: c, part: p }
  }
  return null
}

export function findUnit(model: TreeModel, unitId: string, contractId?: string | null): TreeUnit | null {
  const c = findContract(model, contractId)
  if (c) return c.units.find((u) => u.unitId === unitId) ?? null
  for (const tc of model.contracts) {
    const u = tc.units.find((x) => x.unitId === unitId)
    if (u) return u
  }
  return null
}

// ---------------------------------------------------------------------------
// Omfånget och filtren

export interface Scope {
  kind: SelectionKind
  /** null = alla avtal */
  contractIds: Set<string> | null
  /** null = hela familjen */
  unitIds: Set<string> | null
  /** Avtalets egna rader (årspremie, avtalsfaktura) hör till urvalet */
  includeContractLevel: boolean
  /** Alla enheter i avtalet: rader på en annan enhet i avtalet hör inte till en del */
  contractUnitIds: Set<string> | null
}

export const ALL_SCOPE: Scope = { kind: 'kund', contractIds: null, unitIds: null, includeContractLevel: true, contractUnitIds: null }

export function resolveScope(sel: Selection, model: TreeModel): Scope {
  if (sel.kind === 'kund') return ALL_SCOPE
  const tc = findContract(model, sel.contractId)
  const contractIds = sel.contractId ? new Set([sel.contractId]) : null
  const contractUnitIds = new Set((tc?.units ?? []).map((u) => u.unitId))
  if (sel.kind === 'avtal') {
    const ids = new Set(contractUnitIds)
    if (tc?.contract.customer_id) ids.add(tc.contract.customer_id)
    return { kind: 'avtal', contractIds, unitIds: ids, includeContractLevel: true, contractUnitIds }
  }
  if (sel.kind === 'del') {
    const part = tc?.parts.find((p) => p.part.id === sel.partId)
    return { kind: 'del', contractIds, unitIds: new Set((part?.units ?? []).map((u) => u.unitId)), includeContractLevel: true, contractUnitIds }
  }
  if (sel.kind === 'avrop') {
    return { kind: 'avrop', contractIds, unitIds: new Set((tc?.avrop ?? []).map((u) => u.unitId)), includeContractLevel: false, contractUnitIds }
  }
  return { kind: 'enhet', contractIds, unitIds: new Set([sel.unitId]), includeContractLevel: false, contractUnitIds }
}

const inSet = (set: Set<string> | null, id: string | null | undefined) => set == null || (!!id && set.has(id))

/** Ärenden, kontrollbesök och scheman: rätt avtal och en kundrad i urvalet. */
export function filterByUnitAndContract<T extends { customer_id: string | null; contract_id: string | null }>(
  rows: T[],
  scope: Scope
): T[] {
  if (scope.kind === 'kund') return rows
  return rows.filter((r) => {
    if (r.contract_id && scope.contractIds && !scope.contractIds.has(r.contract_id)) return false
    if (inSet(scope.unitIds, r.customer_id)) return true
    // Avtalets egna rader (på huvudkontoret), aldrig en annan enhets rader
    return (
      scope.includeContractLevel &&
      !!r.contract_id &&
      inSet(scope.contractIds, r.contract_id) &&
      !(r.customer_id && scope.contractUnitIds?.has(r.customer_id))
    )
  })
}

export const filterCases = (rows: RecordCase[], scope: Scope) => filterByUnitAndContract(rows, scope)
export const filterInspections = (rows: RecordInspectionSession[], scope: Scope) => filterByUnitAndContract(rows, scope)
export const filterSchedules = (rows: RecordSchedule[], scope: Scope) => filterByUnitAndContract(rows, scope)
export const filterBillingItems = (rows: RecordBillingItem[], scope: Scope) => filterByUnitAndContract(rows, scope)

/**
 * Fakturor: avtalen fakturan bär (fakturans och radernas contract_id) ska
 * höra till urvalet. På avtal och del räcker det; på enhet och avrop måste
 * fakturan dessutom gälla en kundrad i urvalet, direkt eller via radernas
 * stationer. Fakturor utan avtal (ärenden) följer kundraden.
 */
export function filterInvoices(
  rows: RecordInvoice[],
  scope: Scope,
  stationUnit: Map<string, string> | null
): RecordInvoice[] {
  if (scope.kind === 'kund') return rows
  return rows.filter((inv) => {
    const contractIds = new Set<string>()
    if (inv.contract_id) contractIds.add(inv.contract_id)
    for (const it of inv.items ?? []) if (it.contract_id) contractIds.add(it.contract_id)
    const touchesUnit = () => {
      if (inSet(scope.unitIds, inv.customer_id)) return true
      if (!stationUnit) return false
      for (const it of inv.items ?? []) {
        for (const sid of it.station_ids ?? []) {
          const unit = stationUnit.get(sid)
          if (unit && inSet(scope.unitIds, unit)) return true
        }
      }
      return false
    }
    if (contractIds.size > 0) {
      if (scope.contractIds && ![...contractIds].some((id) => scope.contractIds!.has(id))) return false
      if (touchesUnit()) return true
      // Avtalets egna fakturor (premien), inte en annan enhets ärendefaktura
      return scope.includeContractLevel && !scope.contractUnitIds?.has(inv.customer_id)
    }
    return touchesUnit()
  })
}

export function filterContracts(rows: RecordContract[], scope: Scope): RecordContract[] {
  if (!scope.contractIds) return rows
  return rows.filter((c) => scope.contractIds!.has(c.id))
}

export function filterContractSites(rows: RecordContractSite[], scope: Scope): RecordContractSite[] {
  if (scope.kind === 'kund') return rows
  return rows.filter((r) => inSet(scope.contractIds, r.contract_id) && (scope.kind === 'avtal' || inSet(scope.unitIds, r.customer_id)))
}

export function filterAdditions(rows: RecordAddition[], scope: Scope): RecordAddition[] {
  return scope.unitIds ? rows.filter((r) => scope.unitIds!.has(r.customer_id)) : rows
}

export function filterWorkItems(rows: RecordWorkItem[], scope: Scope): RecordWorkItem[] {
  return scope.unitIds ? rows.filter((r) => scope.unitIds!.has(r.customer_id)) : rows
}

/** Enheterna i urvalet. Huvudkontoret skickas alltid som root till sektionerna. */
export function filterUnits(units: RecordCustomer[], scope: Scope): RecordCustomer[] {
  return scope.unitIds ? units.filter((u) => scope.unitIds!.has(u.id)) : units
}

/**
 * Familjen för sektioner som hämtar egen data per kundrad (Utrustning): utan
 * huvudkontoret när det inte ingår i urvalet, annars skulle dess stationer
 * synas på en enhet.
 */
export function scopedFamily(
  root: RecordCustomer,
  units: RecordCustomer[],
  scope: Scope
): { root: RecordCustomer; units: RecordCustomer[] } | null {
  if (!scope.unitIds) return { root, units }
  const scoped = units.filter((u) => scope.unitIds!.has(u.id))
  if (scope.unitIds.has(root.id)) return { root, units: scoped }
  if (scoped.length === 0) return null
  return { root: scoped[0], units: scoped.slice(1) }
}

export function filterAccess(access: RecordAccessData, scope: Scope): RecordAccessData {
  if (!scope.unitIds) return access
  const ids = scope.unitIds
  return {
    ...access,
    profiles: access.profiles.filter((p) => !!p.customer_id && ids.has(p.customer_id)),
    invitations: access.invitations.filter((i) => ids.has(i.customer_id)),
    // Roller utan platser gäller hela organisationen och syns överallt
    multisiteUsers: access.multisiteUsers.filter((m) => !m.site_ids || m.site_ids.length === 0 || m.site_ids.some((s) => ids.has(s))),
  }
}

// ---------------------------------------------------------------------------
// Gamla länkar

export type RecordTab = 'oversikt' | 'anteckningar' | 'arenden' | 'utrustning' | 'fakturering' | 'intakter' | 'installningar' | 'atkomst'

export const RECORD_TABS: { id: RecordTab; label: string }[] = [
  { id: 'oversikt', label: 'Översikt' },
  { id: 'anteckningar', label: 'Anteckningar' },
  { id: 'arenden', label: 'Ärenden' },
  { id: 'utrustning', label: 'Utrustning' },
  { id: 'fakturering', label: 'Fakturering' },
  { id: 'intakter', label: 'Intäkter' },
  { id: 'installningar', label: 'Inställningar' },
  { id: 'atkomst', label: 'Åtkomst' },
]

export interface InitialView {
  tab: RecordTab
  /** Urvalet ur URL:en, råtext (läses mot trädet när det finns) */
  urval: string | null
  /**
   * Öppna Besluta tillägg i kundkortet (arbetslistans, notisens och
   * kundlistans länkar). contractId/unitId null = första avtalet med tillägg.
   */
  addonDecide: { contractId: string | null; unitId: string | null } | null
  /**
   * Arbetslistans uppgift (?todo=) som öppnas i kundkortet: Makulerad
   * faktura, Dubbel täckning och Station utan ärende som ruta, Faktura att
   * skapa som Kontrollera fakturorna.
   */
  workItem: { kind: WorkItemKind; contractId: string | null; unitId: string | null } | null
  /**
   * Avtalets inställningsgrupp (?panel=) under fliken Inställningar.
   * contractId null = kundens första avtal. focusAnchor = Avtalsdag att
   * kontrollera (kontrollformuläret öppet direkt under Fakturering).
   */
  settings: { contractId: string | null; group: SettingsGroup; focusAnchor: boolean } | null
}

const isSettingsGroup = (v: string | null): v is SettingsGroup => !!v && (SETTINGS_GROUPS as string[]).includes(v)

/**
 * Läser ?tab= och ?urval=, och gamla länkar till avtalskartan. Gamla
 * avtalskartan öppnas aldrig (3.159.0); varje länk leder till rätt ställe i
 * kundkortet:
 * - Tillägg att besluta (?todo=addon_decide, även gamla ?tab=avtalskarta
 *   och kundlistans gamla ?tab=avtalskarta&panel=innehall): Översikt med
 *   beslutsrutan öppen.
 * - Avtalsdag att kontrollera (?todo=anchor_verify): Inställningar på
 *   avtalet, gruppen Fakturering med kontrollformuläret öppet.
 * - Övriga uppgifter (?todo=coverage_cancelled m.fl.): Översikt på avtalet
 *   med uppgiften öppen.
 * - ?panel=<grupp> (gamla kartans inställningspanel, eller nya länkar med
 *   ?tab=installningar): Inställningar på avtalet med gruppen öppen.
 * - ?tab=avtalskarta i övrigt: Översikt, på avtalet när ?contract= finns.
 * Övriga gamla flikar: avtal blir Översikt, enheter Inställningar.
 */
export function readInitialView(search: string): InitialView {
  const q = new URLSearchParams(search)
  const tab = q.get('tab')
  const urval = q.get('urval')
  const todo = q.get('todo')
  const contract = q.get('contract') || null
  const unit = q.get('unit') || null
  const panel = q.get('panel')
  const onContract = urval ?? (contract ? `avtal:${contract}` : null)
  const none = { addonDecide: null, workItem: null, settings: null }
  const addonLink = todo === 'addon_decide' || (tab === 'avtalskarta' && panel === 'innehall' && !todo && !contract && !unit)
  if (addonLink) {
    return { ...none, tab: 'oversikt', urval: onContract, addonDecide: { contractId: contract, unitId: unit } }
  }
  if (todo === 'anchor_verify') {
    return { ...none, tab: 'installningar', urval: onContract, settings: { contractId: contract, group: 'fakturering', focusAnchor: true } }
  }
  if (isWorkItemKind(todo)) {
    return { ...none, tab: 'oversikt', urval: onContract, workItem: { kind: todo, contractId: contract, unitId: unit } }
  }
  if ((tab === 'avtalskarta' || tab === 'installningar') && isSettingsGroup(panel)) {
    return { ...none, tab: 'installningar', urval: onContract, settings: { contractId: contract, group: panel, focusAnchor: false } }
  }
  if (tab === 'avtalskarta') return { ...none, tab: 'oversikt', urval: onContract }
  if (tab === 'avtal') return { ...none, tab: 'oversikt', urval }
  if (tab === 'enheter') return { ...none, tab: 'installningar', urval }
  const known = RECORD_TABS.some((t) => t.id === tab)
  return { ...none, tab: known ? (tab as RecordTab) : 'oversikt', urval }
}
