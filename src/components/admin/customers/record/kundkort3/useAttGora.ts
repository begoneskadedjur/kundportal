// src/components/admin/customers/record/kundkort3/useAttGora.ts
// Kundkortets Att göra (kundkort 3, etapp 5): underlaget ur contexten till
// byggAttGora (src/shared/kundkortTal.ts), knapparnas handlingar och
// länken till listan från andra avsnitt. Översikt visar raderna och menyn
// visar antalet per avsnitt ur samma rader (attGoraPerAvsnitt).
//
// Källorna: arbetslistan och trädet (contract_work_items, enheter utan
// schema eller stationer), avtalets kompletthet (computeCompleteness med
// fakturaplanen från planCombinedShared, samma plan som kommande fakturor),
// kontrollbesök som passerat utan avslut och anteckningar med passerad
// uppföljning. Allt följer urvalet i Du tittar på.

import { useEffect, useMemo, useState } from 'react'
import { ContractInvoiceGenerator, type BillingPlan } from '../../../../../services/contractInvoiceGenerator'
import { addonUnitIdsForContract, bricksForUnits } from '../../../../../hooks/useAddonBricks'
import { contractDisplayName, type Datamangd } from '../../../../../hooks/useCustomerRecord'
import {
  attGoraPerAvsnitt,
  byggAttGora,
  forsenadeKontroller,
  type AttGoraAvtal,
  type AttGoraRad,
} from '../../../../../shared/kundkortTal'
import { unitsInRegion } from '../../../../../shared/siteHierarchy'
import type { AvsnittId } from '../../../../../shared/kundkortUrl'
import { computeCompleteness } from '../contractCompleteness'
import { activeScopeByContractOf, buildContractFollowup, contractLocations, coveredLocationsOf } from '../contractFollowup'
import { buildPlanEntriesByContract, hasPlannedInvoice } from '../contractPlanEntries'
import { filterNotes, noteTodos } from '../kundkort2/notes'
import type { TreeContract } from '../kundkort2/selection'
import { useKundkort, type Kundkort } from './KundkortContext'

/** Mängderna komplettheten bygger på: räknas först när alla finns */
const KOMPLETTHETENS_MANGDER: Datamangd[] = ['premie', 'omfattning', 'arenden', 'kontroller', 'scheman']

export interface AttGora {
  rader: AttGoraRad[]
  /** Antal rader per avsnitt (menyns siffror). Översikt = alla. */
  perAvsnitt: Partial<Record<AvsnittId, number>>
  /** Fakturaplanen räknas ännu: fakturadelarna i komplettheten kan tillkomma */
  laddar: boolean
}

/**
 * Fakturaplanen för komplettheten. Samma delade plan som kundkortets kommande
 * fakturor (planCombinedShared): läses igen när kortet räknat om planen.
 */
function useFakturaplanForKompletthet(k: Kundkort): BillingPlan[] | null {
  const [plans, setPlans] = useState<BillingPlan[] | null>(null)
  const harPapper = k.papers.length > 0
  useEffect(() => {
    if (!harPapper) {
      setPlans([])
      return
    }
    let cancelled = false
    ContractInvoiceGenerator.planCombinedShared(k.root.id)
      .then((p) => {
        if (!cancelled) setPlans(p)
      })
      .catch(() => {
        // Planen syns som felruta i Fakturering; här blir fakturadelarna bara borta
        if (!cancelled) setPlans([])
      })
    return () => {
      cancelled = true
    }
  }, [k.root.id, k.upcoming, harPapper])
  return plans
}

export function useAttGora(): AttGora {
  const k = useKundkort()
  const plans = useFakturaplanForKompletthet(k)
  const { selection, model, data, root, units } = k

  return useMemo(() => {
    const today = k.today
    // ---- Urvalet: avtalen och enheterna ----
    let enheter: Set<string> | null = null
    if (selection.kind === 'del' && k.selContract) {
      const del = k.selContract.parts.find((p) => p.part.id === selection.partId)
      enheter = new Set((del?.units ?? []).map((u) => u.unitId))
    } else if (selection.kind === 'avrop' && k.selContract) {
      enheter = new Set(k.selContract.avrop.map((u) => u.unitId))
    } else if (selection.kind === 'enhet') {
      enheter = k.selectedRegionId
        ? new Set([k.selectedRegionId, ...unitsInRegion(k.selectedRegionId, units).map((u) => u.id)])
        : new Set([selection.unitId])
    }
    const iUrval = (tc: TreeContract) =>
      !enheter || tc.units.some((u) => enheter?.has(u.unitId)) || (!!tc.contract.customer_id && enheter.has(tc.contract.customer_id))
    const avtalen: TreeContract[] =
      selection.kind === 'kund'
        ? model.contracts
        : k.selContract
          ? [k.selContract]
          : model.contracts.filter(iUrval)

    // ---- Komplettheten (bara när hela avtalet visas) ----
    const kompletthetKlar = KOMPLETTHETENS_MANGDER.every((m) => data.lage[m] === 'klar')
    const scopeByContract = activeScopeByContractOf(data.contractSites, today)
    const locations = contractLocations(root, units)
    const locationIds = new Set(locations.map((l) => l.id))
    const unitIdList = units.map((u) => u.id)
    const unitIdSet = new Set(unitIdList)
    const planEntries = plans ? buildPlanEntriesByContract(plans, new Set()) : null
    const papperIds = new Set(k.papers.map((c) => c.id))

    const avtal: AttGoraAvtal[] = avtalen.map((tc) => {
      const c = tc.contract
      let kompletthet: AttGoraAvtal['kompletthet'] = null
      if (!enheter && kompletthetKlar && papperIds.has(c.id) && !c.fromCustomerRow) {
        const entries = planEntries?.get(c.id) ?? []
        const r = computeCompleteness({
          contract: c,
          scope: scopeByContract.get(c.id) ?? [],
          isAvrop: c.contract_type === 'Avropsavtal' || c.label === 'Avropsavtal',
          isUnitContract: units.length > 0 && unitIdSet.has(c.customer_id ?? ''),
          followupUnits: buildContractFollowup(c, {
            activeScopeByContract: scopeByContract,
            cases: data.cases,
            inspections: data.inspections,
            locations,
            locationIds,
            schedules: data.schedules,
            today,
          }).units,
          pendingBricks: bricksForUnits(k.addonBricksByCustomer, addonUnitIdsForContract(c, root.id, unitIdList, data.contractSites, today)).length,
          uncoveredPeriods: entries.filter((e) => e.action === 'uncovered' || e.fortnoxUnlinked).length,
          fortnoxUnlinkedPeriods: entries.filter((e) => e.fortnoxUnlinked).length,
          hasPlannedInvoice: hasPlannedInvoice(entries, today),
          coveredUnits: coveredLocationsOf(c, locations, k.customerById, scopeByContract),
          breakdown: null,
        })
        kompletthet = [...r.missing, ...r.warnings]
          // Fakturadelarna väntar på planen
          .filter((i) => planEntries !== null || (i.key !== 'plan' && i.key !== 'uncovered'))
          .map((i) => ({ key: i.key, label: i.label, hint: i.hint, group: i.group, vital: i.vital }))
      }
      return {
        id: c.id,
        namn: contractDisplayName(c),
        enheter: tc.units.map((u) => ({
          id: u.unitId,
          namn: u.name,
          saknarSchema: u.todos.includes('schema'),
          ejEtablerad: u.todos.includes('etablering'),
        })),
        egen:
          tc.units.length === 0
            ? { id: c.customer_id ?? null, saknarSchema: tc.ownTodos.includes('schema'), ejEtablerad: tc.ownTodos.includes('etablering') }
            : null,
        kompletthet,
      }
    })

    // ---- Kontroller som passerat utan avslut (samma som Kräver handling) ----
    const kontrollerKlara = data.lage.kontroller === 'klar' && data.lage.arenden === 'klar'
    const forsenade = kontrollerKlara
      ? forsenadeKontroller(k.filtered.inspectionsF, new Set(k.filtered.casesF.map((c) => c.id))).map((s) => ({
          id: s.id,
          caseId: s.case_id,
          scheduledAt: s.scheduled_at,
          tekniker: s.technician_name,
        }))
      : []

    // ---- Anteckningar med passerad uppföljning (bara kontoret ser dem) ----
    const anteckningar =
      k.isOffice && k.allNotes
        ? noteTodos(filterNotes(k.allNotes, selection, model, root.id), today, k.noteWhereFor(selection)).map((t) => ({
            id: t.noteId as string,
            rubrik: t.rubrik,
            text: t.text,
          }))
        : []

    const rader = byggAttGora({
      arbetslista: k.workItems,
      avtal,
      helaKunden: selection.kind === 'kund',
      enheter,
      forsenade,
      anteckningar,
      visaAvtal: selection.kind === 'kund' && model.contracts.length > 1,
      idag: today,
    })
    return { rader, perAvsnitt: attGoraPerAvsnitt(rader), laddar: plans === null && enheter === null }
    // k.* som används ovan ändras med datan, urvalet och krokarna nedan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selection,
    model,
    data,
    root,
    units,
    plans,
    k.today,
    k.selContract,
    k.selectedRegionId,
    k.papers,
    k.addonBricksByCustomer,
    k.customerById,
    k.filtered,
    k.isOffice,
    k.allNotes,
    k.workItems,
  ])
}

/** Knappen på en rad i Att göra: rätt ruta eller avsnitt i kundkortet */
export function oppnaAttGoraRad(k: Kundkort, rad: AttGoraRad): void {
  const h = rad.handling
  switch (h.typ) {
    case 'besluta':
      k.openSection('stationer')
      k.decideAddons(h.contractId, h.unitId)
      return
    case 'fakturakontroll':
      void k.fakturaKontroll.open()
      return
    case 'uppgift':
      k.openTodo({ key: rad.nyckel, rubrik: rad.rubrik, text: rad.text, workItem: h.workItem, contractId: h.workItem.contract_id })
      return
    case 'grupp':
      k.openSettingsGroup(h.contractId, h.grupp, h.focusAnchor)
      return
    case 'avsnitt':
      if (h.enhet) k.select({ kind: 'enhet', contractId: h.enhet.contractId, unitId: h.enhet.unitId })
      k.openSection(h.avsnitt, h.under ? { under: h.under } : undefined)
      return
    case 'arende': {
      const c = k.data.cases.find((x) => x.id === h.caseId)
      if (c) k.setOpenCase(c)
      else k.openSection('arenden')
      return
    }
    case 'anteckning':
      k.openNotes(h.noteId)
      return
  }
}

/**
 * Visa Att göra på Översikt från ett annat avsnitt (Kräver handling under
 * Ärenden, avtalets puls). Går via adressen så att komponenter utanför
 * kundkortets context kan länka: kundkortet läser ?avsnitt= vid bakåt och
 * framåt (popstate) och byter avsnitt, urvalet står kvar.
 */
export function visaAttGora(): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('avsnitt', 'oversikt')
  url.searchParams.delete('under')
  window.history.pushState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  window.setTimeout(() => {
    const el = document.getElementById('att-gora')
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else window.scrollTo({ top: 0 })
  }, 80)
}
