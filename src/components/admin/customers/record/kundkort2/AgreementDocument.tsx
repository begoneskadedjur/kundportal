// src/components/admin/customers/record/kundkort2/AgreementDocument.tsx
// Översikten på kund- och avtalsnivå läser som ett avtal (Avtalskarta 2,
// etapp 3a; sektionsstil som flikarna Ärenden och Utrustning sedan skissen
// skiss-region 2026-12-21): huvud, § 1 Omfattning och pris som tabell,
// § 2 Ingår i premien, § 3 Tillägg utöver avtalet, § 4 Fakturering,
// § 5 Löptid och signaturraden. Varje paragraf länkar till rätt flik eller
// till avtalets inställningar (fliken Inställningar, AvtalsInstallningar).
// Inga skrivningar här.

import { useState, type ReactNode } from 'react'
import { Icon } from '../../../../icons/Icon'
import {
  BILLING_FREQUENCY_LABEL,
  contractDisplayName,
  contractEffectiveAnnualValue,
  contractState,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
  type RecordPremiumEvent,
} from '../../../../../hooks/useCustomerRecord'
import type { BillingPlanEntry } from '../../../../../services/contractInvoiceGenerator'
import type { BeyondPeriod } from '../useUpcomingInvoices'
import type { SettingsGroup } from '../contractCompleteness'
import { addonSummary, antal, includedServices, isoDate, kr, partLabel, taktText } from './agreement'
import type { RecordTab, Selection, TreeContract, TreeUnit } from './selection'
import { expandedRowCount, layoutUnits, type RegionLookup } from './unitGroups'
import type { ContractLine } from './useKundkortData'
import { LANK, SEKTION_LANK, TABELL, TABELL_HUVUD, TABELL_RAD } from './styles'
import { nastaSistaUppsagningsdag } from '../../../../../shared/avtalsTidslinje'
import { avtaletsSistaDag } from '../../../../../shared/kundkortTal'
import { Fakta, FaktaLista, RadPil, Sektion, SektionsRubrik, StatusPunkt, TomText } from './ui'

export interface AgreementDocumentProps {
  tc: TreeContract
  owner: RecordCustomer
  frameworkName: string | null
  premiumEvents: RecordPremiumEvent[]
  contractSites: RecordContractSite[]
  /** Avtalets rader, null medan de hämtas */
  lines: ContractLine[] | null
  upcoming: BillingPlanEntry[] | null
  beyond: BeyondPeriod[]
  adhocGrouping: string | null | undefined
  /** Obeslutade tilläggsstationer i avtalet (ur arbetslistan) */
  pendingAddonStations: number
  /** Regionskundens regioner: § 1 grupperar enheterna per region */
  regions?: RegionLookup | null
  /** Regionernas färg (customer_regions.color) per region-id */
  regionColors?: Map<string, string>
  onSelect: (sel: Selection) => void
  onTab: (tab: RecordTab) => void
  onOpenSettings: (group: SettingsGroup) => void
  /** Ny del i tre steg (saknas = ingen behörighet) */
  onNewPart?: () => void
  /** Dela upp i delar, bara på ett avtal utan delar */
  onSplit?: () => void
  /** Tillägg och utfall (Utrustning-fliken) */
  onOpenAddons: () => void
  /** Besluta tillägg (beslutsrutan i kundkortet, AddonDecisionModal) */
  onDecideAddons: () => void
  /** Löptiden (AvtalsTidslinje) mellan avtalets huvud och § 1 */
  lopTid?: ReactNode
}

const INDEX_SERIES: Record<string, string> = {
  AKI_ARB_N: 'AKI arbetare, näringsgren N',
  AKI_TJM_N: 'AKI tjänstemän, näringsgren N',
}

function indexText(c: RecordContract): { varde: string; not: string } {
  const mode = c.index_mode ?? null
  if (mode === 'aki') {
    const floor = c.index_floor_percent
    const cap = c.index_cap_percent
    const limits = [floor != null ? `lägst ${floor} %` : '', cap != null ? `högst ${cap} %` : ''].filter(Boolean).join(', ')
    return { varde: INDEX_SERIES[c.index_series ?? 'AKI_ARB_N'] ?? 'AKI', not: limits }
  }
  if (mode === 'manual') return { varde: 'Manuell prisjustering', not: '' }
  if (mode === 'none') return { varde: 'Justeras inte', not: '' }
  return { varde: 'Ej bestämt', not: '' }
}

function statusFor(c: RecordContract): { ton: 'gron' | 'gul' | 'gra'; text: string } {
  const s = contractState(c)
  if (s === 'ended') return { ton: 'gra', text: 'Avslutat' }
  if (s === 'terminated-running') {
    const end = c.effective_end_date ?? c.contract_end_date
    return { ton: 'gul', text: end ? `Uppsagt, gäller till ${isoDate(end)}` : 'Uppsagt' }
  }
  return { ton: 'gron', text: 'Aktivt' }
}

const ADHOC_TEXT: Record<string, string> = {
  per_case: 'per ärende',
  monthly_batch: 'samlat per månad',
}

/** § 1: fler rader än så börjar hopfällda per region */
const OMFATTNING_OPEN_MAX = 10

/** Neutral färg för "Utan region" och regioner utan sparad färg */
const NEUTRAL_GRUPP = '#64748b'

/** § 1-tabellens kolumner: namn, takt, stationer (eller premie) och pilen */
const KOLUMNER = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_110px_90px_22px]'

/** Kolumnrubrikerna i § 1 (inte på mobil) */
function TabellHuvud({ namn, mitt, hoger }: { namn: string; mitt: string; hoger: string }) {
  return (
    <div className={`hidden sm:grid ${KOLUMNER} ${TABELL_HUVUD}`}>
      <span>{namn}</span>
      <span>{mitt}</span>
      <span className="text-right">{hoger}</span>
      <span />
    </div>
  )
}

/**
 * Grupprad i § 1 (region eller Utan region): tunn färgmarkering, namnet,
 * antal enheter och stationerna. Klick på namnet väljer regionen (onSelect)
 * eller fäller ut (Utan region); pilen till höger fäller ut och ihop.
 */
function GruppRad({
  open,
  namn,
  farg,
  antalText,
  takt,
  stationer,
  onToggle,
  onSelect,
}: {
  open: boolean
  namn: string
  farg: string
  antalText: string
  takt: string
  stationer: string
  onToggle: () => void
  onSelect: () => void
}) {
  return (
    <div className="flex items-stretch border-t border-slate-800/70 first:border-t-0 bg-slate-900/60">
      <button
        type="button"
        onClick={onSelect}
        className={`group flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_110px_90px] gap-3 items-center min-h-[44px] pl-4 pr-1 py-2.5 text-left transition-colors hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]`}
      >
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <span aria-hidden="true" className="h-4 w-1 rounded-full flex-shrink-0" style={{ backgroundColor: farg }} />
          <span className="text-[13.5px] font-semibold text-slate-100 break-words">{namn}</span>
          <span className="text-[11px] text-slate-500 whitespace-nowrap">{antalText}</span>
        </span>
        <span className="hidden sm:block text-xs text-slate-500">{takt}</span>
        <span className="text-right text-xs tabular-nums text-slate-200 whitespace-nowrap">{stationer}</span>
      </button>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`${open ? 'Fäll ihop' : 'Fäll ut'} ${namn}`}
        title={open ? 'Fäll ihop' : 'Fäll ut'}
        className="flex-shrink-0 w-11 sm:w-[46px] flex items-center justify-center text-slate-500 hover:bg-slate-800/40 hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
      >
        <Icon name={open ? 'avtalskarta.oppen' : 'avtalskarta.stangd'} size={16} />
      </button>
    </div>
  )
}

/** Rad i § 1-tabellen: namnet (med not under), takt, stationer och pilen */
function TabellRad({
  namn,
  under,
  takt,
  hoger,
  farg,
  onClick,
}: {
  namn: ReactNode
  under?: ReactNode
  takt: ReactNode
  hoger: ReactNode
  /** Gruppens färg som tunn linje framför en indragen enhet */
  farg?: string
  onClick?: () => void
}) {
  const inner = (
    <>
      <span className={`min-w-0 flex flex-col ${farg ? 'ml-[1.5px] pl-3 border-l-2' : ''}`} style={farg ? { borderLeftColor: farg } : undefined}>
        <span className="text-[13.5px] text-slate-200 break-words">{namn}</span>
        {under && <span className="text-[11.5px] text-slate-500 break-words">{under}</span>}
        <span className="sm:hidden text-[11.5px] text-slate-400">{takt}</span>
      </span>
      <span className="hidden sm:block text-xs text-slate-400">{takt}</span>
      <span className="text-right text-xs tabular-nums text-slate-200 whitespace-nowrap">{hoger}</span>
      <span className="hidden sm:flex justify-end">{onClick && <RadPil />}</span>
    </>
  )
  if (!onClick) return <div className={`grid ${KOLUMNER} gap-3 border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] items-center`}>{inner}</div>
  return (
    <button type="button" onClick={onClick} className={`grid ${KOLUMNER} ${TABELL_RAD}`}>
      {inner}
    </button>
  )
}

/** Sista raden i § 1: Premie per år */
function PremieRad({ varde }: { varde: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-3 border-t border-slate-700 px-4 py-2.5 text-sm">
      <span className="text-slate-400">Premie per år</span>
      <span className="font-semibold text-slate-100 tabular-nums">{varde}</span>
    </div>
  )
}

export default function AgreementDocument(p: AgreementDocumentProps) {
  const { tc, owner } = p
  const c = tc.contract
  const status = statusFor(c)
  const premium = tc.partsPremium ?? contractEffectiveAnnualValue(c, p.premiumEvents)
  const start = c.contract_start_date ?? c.start_date
  // Avtalstidens sista dag (dagen före periodskiftet), samma som Löptid
  const end = avtaletsSistaDag(c)
  const signed = (c as { signed_at?: string | null }).signed_at ?? null

  const headLine = [
    p.frameworkName ? `Under ramavtal ${p.frameworkName}` : null,
    signed ? `signerat ${isoDate(signed)}` : null,
    start ? `${isoDate(start)} till ${end ? isoDate(end) : 'tills vidare'}` : null,
    c.renewal_mode === 'option' && c.option_until ? `option till ${isoDate(c.option_until)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const partCarrierIds = new Set(tc.parts.map((tp) => tp.part.carrier_item_id).filter((x): x is string => !!x))
  const included = p.lines ? includedServices(p.lines, partCarrierIds) : null
  const addons = p.lines ? addonSummary(p.lines) : null

  const upcomingForContract = (p.upcoming ?? []).filter((e) => e.contractId === c.id && e.planned)
  const nextInvoice = upcomingForContract[0] ?? null
  const beyondForContract = p.beyond.find((b) => b.contract.id === c.id) ?? null
  // Samma sista uppsägningsdag som tidslinjen och uppsägningsrutan (terminationLastDay)
  const notice = nastaSistaUppsagningsdag(
    {
      contract_start_date: start ?? null,
      contract_end_date: c.contract_end_date ?? null,
      notice_period_months: c.notice_period_months ?? null,
      renewal_mode: c.renewal_mode ?? null,
      terminated_at: c.terminated_at ?? null,
      contract_length: (c as { contract_length?: string | null }).contract_length ?? null,
    },
    new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  )
  const index = indexText(c)

  const siteFor = (unitId: string) => p.contractSites.find((cs) => cs.contract_id === c.id && cs.customer_id === unitId && !cs.active_to)

  // § 1: regionskund per region (utfällt när allt ryms på tio rader), annars
  // tre enheter och Visa alla när fler än fem
  const regions = p.regions ?? null
  const [omfToggled, setOmfToggled] = useState<Set<string>>(() => new Set())
  const [omfShowAll, setOmfShowAll] = useState(false)
  const omfDefaultOpen = expandedRowCount(tc.units, regions) <= OMFATTNING_OPEN_MAX
  const omfIsOpen = (key: string) => (omfToggled.has(key) ? !omfDefaultOpen : omfDefaultOpen)
  const omfToggle = (key: string) =>
    setOmfToggled((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const omfRows = layoutUnits(tc.units, { regions, isOpen: omfIsOpen, showAll: omfShowAll })
  const unitRow = (u: TreeUnit, farg?: string) => {
    const cs = siteFor(u.unitId)
    return (
      <TabellRad
        key={u.unitId}
        namn={u.name}
        under={u.reference ? `Er ref. ${u.reference}` : null}
        takt={taktText(cs?.visit_frequency ?? c.visit_frequency, cs?.visits_per_year ?? c.visits_per_year, u.serviceMode === 'on_demand')}
        hoger={u.stations == null ? '' : u.stations.toLocaleString('sv-SE')}
        farg={farg}
        onClick={() => p.onSelect({ kind: 'enhet', contractId: c.id, unitId: u.unitId })}
      />
    )
  }
  // Färgen för gruppen som de indragna enhetsraderna under hör till
  const regionFarg = (regionId: string) => p.regionColors?.get(regionId) ?? NEUTRAL_GRUPP
  let gruppFarg = NEUTRAL_GRUPP

  // Sammanfattningen i § 1:s rubrik
  const regionCount = omfRows.filter((r) => r.type === 'region').length
  const stationSum = tc.units.every((u) => u.stations != null) ? tc.units.reduce((s, u) => s + (u.stations ?? 0), 0) : null
  const omfSumma =
    tc.parts.length > 0
      ? [antal(tc.parts.length, 'del', 'delar'), antal(tc.units.length, 'enhet', 'enheter')].join(' · ')
      : tc.units.length > 0
        ? [
            regionCount > 0 ? antal(regionCount, 'region', 'regioner') : null,
            antal(tc.units.length, 'enhet', 'enheter'),
            stationSum != null ? antal(stationSum, 'station', 'stationer') : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : null

  const partLinks = (
    <>
      {p.onNewPart && (
        <button type="button" className={SEKTION_LANK} onClick={p.onNewPart}>
          Ny del
        </button>
      )}
      {tc.parts.length === 0 && p.onSplit && (
        <button type="button" className={SEKTION_LANK} onClick={p.onSplit}>
          Dela upp i delar
        </button>
      )}
    </>
  )

  return (
    <article aria-label={contractDisplayName(c)} className="flex flex-col gap-10 min-w-0">
      {/* Avtalets huvud i lätt form */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.15em] text-slate-400">
            <Icon name="kund.avtal" size={16} className="text-[#20c58f] flex-shrink-0" />
            <span className="break-words">Avtal mellan BeGone och {owner.company_name}</span>
          </div>
          <h2 className="text-xl font-semibold text-slate-50 mt-1 break-words">{contractDisplayName(c)}</h2>
          {headLine && <p className="text-sm text-slate-400">{headLine}</p>}
        </div>
        <StatusPunkt ton={status.ton}>{status.text}</StatusPunkt>
      </header>

      {p.lopTid}

      {/* § 1 Omfattning och pris */}
      <section aria-label="Omfattning och pris" className="min-w-0">
        <SektionsRubrik nr={1} rubrik="Omfattning och pris">
          {omfSumma && <span className="text-xs text-slate-500">{omfSumma}</span>}
          {tc.parts.length > 0 ? (
            <button type="button" className={SEKTION_LANK} onClick={() => p.onTab('installningar')}>
              Inställningar
            </button>
          ) : (
            <button type="button" className={SEKTION_LANK} onClick={() => p.onOpenSettings('omfattning')}>
              Ändra
            </button>
          )}
          {partLinks}
        </SektionsRubrik>

        {tc.parts.length > 0 ? (
          <div className={TABELL}>
            <TabellHuvud namn="Del" mitt="Takt" hoger="Premie" />
            <div>
              {tc.parts.map((tp) => (
                <TabellRad
                  key={tp.part.id}
                  namn={partLabel(tp.part)}
                  under={antal(tp.units.length, 'enhet', 'enheter')}
                  takt={taktText(tp.part.visit_frequency, tp.part.visits_per_year)}
                  hoger={tp.part.pricing_model === 'none' ? 'ingen egen premie' : kr(tp.premium)}
                  onClick={() => p.onSelect({ kind: 'del', contractId: c.id, partId: tp.part.id })}
                />
              ))}
              {tc.direct.length > 0 && (
                <TabellRad namn="Utan del" under={antal(tc.direct.length, 'enhet', 'enheter')} takt="" hoger="placeras i en del" />
              )}
              <TabellRad
                namn="Avrop"
                under={antal(tc.avrop.length, 'enhet', 'enheter')}
                takt="vid behov"
                hoger="per ärende"
                onClick={() => p.onSelect({ kind: 'avrop', contractId: c.id })}
              />
            </div>
            <PremieRad varde={kr(premium)} />
          </div>
        ) : (
          <div className={TABELL}>
            {tc.units.length > 0 && <TabellHuvud namn={regionCount > 0 ? 'Region och enhet' : 'Enhet'} mitt="Takt" hoger="Stationer" />}
            <div>
              {tc.units.length === 0 && (
                <>
                  <p className="px-4 py-2.5 text-sm text-slate-500">Avtalet gäller {owner.site_name || owner.company_name}.</p>
                  <div className="flex flex-wrap justify-between gap-3 border-t border-slate-800/70 px-4 py-2.5 text-sm">
                    <span className="text-slate-400">Takt</span>
                    <span className="text-slate-200">{taktText(c.visit_frequency, c.visits_per_year, c.billing_frequency === 'on_demand')}</span>
                  </div>
                </>
              )}
              {omfRows.map((r) => {
                if (r.type === 'unit') return unitRow(r.unit, r.indent ? gruppFarg : undefined)
                if (r.type === 'region') {
                  const g = r.group
                  const region = g.region
                  gruppFarg = regionFarg(g.regionId)
                  return (
                    <GruppRad
                      key={r.key}
                      open={r.open}
                      namn={g.name}
                      farg={gruppFarg}
                      antalText={g.units.length === 0 ? 'inga enheter' : antal(g.units.length, 'enhet', 'enheter')}
                      takt="region"
                      stationer={(g.stations ?? 0).toLocaleString('sv-SE')}
                      onToggle={() => omfToggle(r.key)}
                      onSelect={region ? () => p.onSelect({ kind: 'enhet', contractId: c.id, unitId: region.unitId }) : () => omfToggle(r.key)}
                    />
                  )
                }
                if (r.type === 'utan-region') {
                  gruppFarg = NEUTRAL_GRUPP
                  return (
                    <GruppRad
                      key={r.key}
                      open={r.open}
                      namn="Utan region"
                      farg={NEUTRAL_GRUPP}
                      antalText={antal(r.units.length, 'enhet', 'enheter')}
                      takt=""
                      stationer={(r.stations ?? 0).toLocaleString('sv-SE')}
                      onToggle={() => omfToggle(r.key)}
                      onSelect={() => omfToggle(r.key)}
                    />
                  )
                }
                return (
                  <button
                    key={r.key}
                    type="button"
                    aria-expanded={r.showingAll}
                    onClick={() => setOmfShowAll((v) => !v)}
                    className="w-full flex items-center gap-1.5 border-t border-slate-800/70 first:border-t-0 px-4 min-h-[44px] text-sm font-medium text-[#20c58f] hover:text-[#5eead4] hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
                  >
                    <Icon name={r.showingAll ? 'avtalskarta.oppen' : 'avtalskarta.stangd'} size={16} />
                    {r.showingAll ? 'Visa färre' : `Visa alla ${r.total} enheter`}
                  </button>
                )
              })}
            </div>
            <PremieRad varde={premium > 0 ? kr(premium) : 'ingen fast premie'} />
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-10">
        {/* § 2 Ingår i premien */}
        <Sektion nr={2} rubrik="Ingår i premien" lank="Ändra" onLank={() => p.onOpenSettings('innehall')}>
          {included == null ? (
            <TomText>Hämtar avtalets innehåll.</TomText>
          ) : included.length === 0 ? (
            <TomText>Inga tjänster ingår i premien ännu.</TomText>
          ) : (
            <p className="text-sm text-slate-300 leading-relaxed py-1">{included.join(', ')}.</p>
          )}
        </Sektion>

        {/* § 3 Tillägg utöver avtalet. Länken öppnar Tillägg och utfall per del och enhet. */}
        <Sektion nr={3} rubrik="Tillägg utöver avtalet" lank="Tillägg och utfall" onLank={p.onOpenAddons}>
          {addons == null ? (
            <TomText>Hämtar tilläggen.</TomText>
          ) : (
            <FaktaLista>
              <Fakta etikett="Tilläggsstationer" not={`${kr(addons.perYear)}/år`}>
                <span className="tabular-nums">{addons.stations.toLocaleString('sv-SE')}</span> · faktureras per år
              </Fakta>
              {addons.perRoundStations > 0 && <Fakta etikett="Per kontrollrunda">{antal(addons.perRoundStations, 'station', 'stationer')}</Fakta>}
            </FaktaLista>
          )}
          {p.pendingAddonStations > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <StatusPunkt ton="gul">{antal(p.pendingAddonStations, 'tilläggsstation', 'tilläggsstationer')} att besluta</StatusPunkt>
              <button type="button" className={LANK} onClick={p.onDecideAddons}>
                Besluta tillägg
              </button>
            </div>
          )}
        </Sektion>

        {/* § 4 Fakturering */}
        <Sektion nr={4} rubrik="Fakturering" lank="Fakturor" onLank={() => p.onTab('fakturering')}>
          <FaktaLista>
            <Fakta etikett="Årspremie" not={premium > 0 ? kr(premium) : null}>
              {c.billing_frequency ? (
                BILLING_FREQUENCY_LABEL[c.billing_frequency] ?? c.billing_frequency
              ) : (
                <span className="text-amber-300">intervall ej satt</span>
              )}
            </Fakta>
            {addons && addons.stations > 0 && (
              <Fakta etikett="Tillägg" not={`${kr(addons.perYear)}/år`}>
                egen faktura per år
              </Fakta>
            )}
            <Fakta etikett="Ärenden" not="Er referens från enheten">
              {ADHOC_TEXT[p.adhocGrouping ?? 'per_case'] ?? 'per ärende'}
            </Fakta>
            {p.upcoming == null ? (
              <Fakta etikett="Nästa faktura">
                <span role="status" className="inline-flex items-center gap-2 text-slate-400">
                  <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
                  Räknas fram ur avtalet
                </span>
              </Fakta>
            ) : nextInvoice?.planned ? (
              <Fakta etikett="Nästa faktura" not={kr(nextInvoice.existingSubtotal ?? nextInvoice.planned.subtotal)}>
                <span className="tabular-nums">
                  {isoDate(nextInvoice.planned.invoiceDate)}, period från {isoDate(nextInvoice.planned.periodStart)}
                </span>
              </Fakta>
            ) : beyondForContract ? (
              <Fakta etikett="Nästa faktura" not={kr(beyondForContract.amount)}>
                <span className="tabular-nums">
                  {isoDate(beyondForContract.invoiceDate)}, period från {isoDate(beyondForContract.periodStart)}
                </span>
              </Fakta>
            ) : (
              <Fakta etikett="Nästa faktura">ingen planerad</Fakta>
            )}
          </FaktaLista>
        </Sektion>

        {/* § 5 Löptid */}
        <Sektion nr={5} rubrik="Löptid" lank="Ändra" onLank={() => p.onOpenSettings('loptid')}>
          <FaktaLista>
            <Fakta etikett="Avtalstid">
              <span className="tabular-nums">{start ? `${isoDate(start)} till ${end ? isoDate(end) : 'tills vidare'}` : 'startdag saknas'}</span>
            </Fakta>
            {c.renewal_mode === 'option' && (
              <Fakta etikett="Option" not={c.option_decision_deadline ? `besked senast ${isoDate(c.option_decision_deadline)}` : null}>
                <span className="tabular-nums">{c.option_until ? `till ${isoDate(c.option_until)}` : 'option'}</span>
              </Fakta>
            )}
            {c.renewal_mode === 'rolling' && <Fakta etikett="Förlängning">ett år i taget</Fakta>}
            <Fakta etikett="Uppsägning" not={notice ? `senast ${notice}` : null}>
              {c.notice_period_months ? antal(c.notice_period_months, 'månad', 'månader') : 'ej satt'}
            </Fakta>
            <Fakta etikett="Prisjustering" not={index.not || null}>
              {index.varde}
            </Fakta>
          </FaktaLista>
        </Sektion>
      </div>

      <footer className="-mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 text-xs text-slate-500">
        <span>{signed ? `Signerat ${isoDate(signed)}` : 'Signeringsdatum saknas'}</span>
        <button type="button" onClick={() => p.onOpenSettings('avtalet')} className="min-h-[44px] px-2 -mx-2 text-xs text-slate-500 hover:text-slate-300 underline-offset-2 hover:underline">
          Avtalets inställningar
        </button>
      </footer>
    </article>
  )
}
