// src/components/admin/customers/record/kundkort2/AgreementDocument.tsx
// Översikten på kund- och avtalsnivå läser som ett avtal (Avtalskarta 2,
// etapp 3a, skissen Kundkort.dc.html): huvud, § 1 Omfattning och pris,
// § 2 Ingår i premien, § 3 Tillägg utöver avtalet, § 4 Fakturering,
// § 5 Löptid och signaturraden. Varje paragraf länkar till rätt flik eller
// till avtalets inställningar (fliken Inställningar, AvtalsInstallningar).
// Inga skrivningar här.

import { useState } from 'react'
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
import { LANK } from './styles'
import { nastaSistaUppsagningsdag } from '../../../../../shared/avtalsTidslinje'
import { FaktaRad, Paragraf, StatusPunkt, TomText } from './ui'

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

/**
 * Grupprubrik i § 1 (region eller Utan region): pil som fäller ut och ihop,
 * färgpunkt, namnet i ljusare text och sammanfattningen till höger. Klick på
 * namnet väljer regionen (onSelect) eller fäller ut (Utan region).
 */
function GruppRad({
  open,
  namn,
  farg,
  summa,
  onToggle,
  onSelect,
}: {
  open: boolean
  namn: string
  farg: string
  summa: string
  onToggle: () => void
  onSelect: () => void
}) {
  return (
    <div className="flex items-stretch gap-1 border-b border-slate-800/70 last:border-b-0 pt-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`${open ? 'Fäll ihop' : 'Fäll ut'} ${namn}`}
        title={open ? 'Fäll ihop' : 'Fäll ut'}
        className="flex-shrink-0 w-8 min-h-[44px] -ml-2 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800/40 hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
      >
        <Icon name={open ? 'avtalskarta.oppen' : 'avtalskarta.stangd'} size={16} />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 min-h-[44px] py-2 px-2 rounded-lg text-left hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
      >
        <span className="flex items-center gap-2.5 min-w-0 flex-1">
          <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: farg }} />
          <span className="text-[15px] font-semibold text-slate-50 break-words">{namn}</span>
        </span>
        <span className="ml-auto text-sm text-slate-400 tabular-nums whitespace-nowrap">{summa}</span>
      </button>
    </div>
  )
}

/** Enhetsrad i § 1: namnet får radbryta, takt i mitten och stationer högerjusterat */
function EnhetRad({ namn, referens, takt, stationer, onClick }: { namn: string; referens: string | null; takt: string; stationer: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_auto] gap-x-4 gap-y-0.5 items-center min-h-[44px] py-2 px-2 -mx-2 text-sm text-left rounded-lg hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      <span className="min-w-0 flex flex-col">
        <span className="text-slate-100 break-words">{namn}</span>
        {referens && <span className="text-xs text-slate-500 break-words">Er ref. {referens}</span>}
      </span>
      <span className="text-slate-300 row-start-2 col-start-1 sm:row-start-auto sm:col-start-auto">{takt}</span>
      <span className="text-slate-300 tabular-nums text-right whitespace-nowrap row-start-1 col-start-2 sm:row-start-auto sm:col-start-auto">{stationer}</span>
    </button>
  )
}

export default function AgreementDocument(p: AgreementDocumentProps) {
  const { tc, owner } = p
  const c = tc.contract
  const status = statusFor(c)
  const premium = tc.partsPremium ?? contractEffectiveAnnualValue(c, p.premiumEvents)
  const start = c.contract_start_date ?? c.start_date
  const end = c.contract_end_date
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
  const stationsText = (n: number | null) => (n == null ? '' : antal(n, 'station', 'stationer'))
  const unitFakta = (u: TreeUnit) => {
    const cs = siteFor(u.unitId)
    return (
      <EnhetRad
        key={u.unitId}
        namn={u.name}
        referens={u.reference ?? null}
        takt={taktText(cs?.visit_frequency ?? c.visit_frequency, cs?.visits_per_year ?? c.visits_per_year, u.serviceMode === 'on_demand')}
        stationer={u.stations == null ? '' : antal(u.stations, 'station', 'stationer')}
        onClick={() => p.onSelect({ kind: 'enhet', contractId: c.id, unitId: u.unitId })}
      />
    )
  }
  // Färgen för gruppen som de indragna enhetsraderna under hör till
  const regionFarg = (regionId: string) => p.regionColors?.get(regionId) ?? NEUTRAL_GRUPP
  let gruppFarg = NEUTRAL_GRUPP

  return (
    <article aria-label={contractDisplayName(c)} className="rounded-2xl bg-slate-900 border border-slate-700/60 overflow-hidden">
      <header className="px-5 pt-5 pb-4 border-b border-slate-800 flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-[#20c58f] flex-shrink-0">
              <Icon name="kund.avtal" size={32} />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-slate-50 truncate">{contractDisplayName(c)}</h2>
              <p className="text-sm text-slate-400 truncate">mellan BeGone och {owner.company_name}</p>
            </div>
          </div>
          <StatusPunkt ton={status.ton}>{status.text}</StatusPunkt>
        </div>
        {headLine && <p className="text-sm text-slate-300">{headLine}</p>}
      </header>

      {/* § 1 Omfattning och pris */}
      {tc.parts.length > 0 ? (
        <Paragraf nr={1} rubrik="Omfattning och pris" lank="Inställningar" onLank={() => p.onTab('installningar')}>
          {tc.parts.map((tp) => (
            <FaktaRad
              key={tp.part.id}
              etikett={partLabel(tp.part)}
              varde={`${antal(tp.units.length, 'enhet', 'enheter')} · ${taktText(tp.part.visit_frequency, tp.part.visits_per_year)}`}
              not={tp.part.pricing_model === 'none' ? 'ingen egen premie' : kr(tp.premium)}
              onClick={() => p.onSelect({ kind: 'del', contractId: c.id, partId: tp.part.id })}
            />
          ))}
          {tc.direct.length > 0 && (
            <FaktaRad etikett="Utan del" varde={antal(tc.direct.length, 'enhet', 'enheter')} not="placeras i en del" />
          )}
          <FaktaRad
            etikett="Avrop"
            varde={`${antal(tc.avrop.length, 'enhet', 'enheter')} · vid behov`}
            not="per ärende"
            onClick={() => p.onSelect({ kind: 'avrop', contractId: c.id })}
          />
          <FaktaRad etikett="Premie per år" not={kr(premium)} stark />
          {p.onNewPart && (
            <div className="flex flex-wrap gap-4 pt-2">
              <button type="button" className={LANK} onClick={p.onNewPart}>
                Ny del
              </button>
            </div>
          )}
        </Paragraf>
      ) : (
        <Paragraf nr={1} rubrik="Omfattning och pris" lank="Ändra" onLank={() => p.onOpenSettings('omfattning')}>
          {tc.units.length === 0 && <TomText>Avtalet gäller {owner.site_name || owner.company_name}.</TomText>}
          {omfRows.map((r) => {
            if (r.type === 'unit') {
              if (!r.indent) return <div key={r.key} className="border-b border-slate-800/70 last:border-b-0">{unitFakta(r.unit)}</div>
              // Underordnad enhet: indrag med tunn vänsterlinje i gruppens färg
              return (
                <div key={r.key} className="ml-1 pl-5 border-l-2" style={{ borderLeftColor: gruppFarg }}>
                  <div className="border-b border-slate-800/70">{unitFakta(r.unit)}</div>
                </div>
              )
            }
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
                  summa={[antal(g.units.length, 'enhet', 'enheter'), stationsText(g.stations ?? 0)].join(' · ')}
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
                  summa={[antal(r.units.length, 'enhet', 'enheter'), stationsText(r.stations ?? 0)].join(' · ')}
                  onToggle={() => omfToggle(r.key)}
                  onSelect={() => omfToggle(r.key)}
                />
              )
            }
            return (
              <div key={r.key} className="border-b border-slate-800/70 last:border-b-0">
                <button type="button" className={`${LANK} gap-1.5`} aria-expanded={r.showingAll} onClick={() => setOmfShowAll((v) => !v)}>
                  <Icon name={r.showingAll ? 'avtalskarta.oppen' : 'avtalskarta.stangd'} size={16} />
                  {r.showingAll ? 'Visa färre' : `Visa alla ${r.total} enheter`}
                </button>
              </div>
            )
          })}
          {tc.units.length === 0 && (
            <FaktaRad etikett="Takt" varde={taktText(c.visit_frequency, c.visits_per_year, c.billing_frequency === 'on_demand')} />
          )}
          <FaktaRad etikett="Premie per år" not={premium > 0 ? kr(premium) : 'ingen fast premie'} stark />
          {(p.onNewPart || p.onSplit) && (
            <div className="flex flex-wrap gap-4 pt-2">
              {p.onNewPart && (
                <button type="button" className={LANK} onClick={p.onNewPart}>
                  Ny del
                </button>
              )}
              {p.onSplit && (
                <button type="button" className={LANK} onClick={p.onSplit}>
                  Dela upp i delar
                </button>
              )}
            </div>
          )}
        </Paragraf>
      )}

      {/* § 2 Ingår i premien */}
      <Paragraf nr={2} rubrik="Ingår i premien" lank="Ändra" onLank={() => p.onOpenSettings('innehall')}>
        {included == null ? (
          <TomText>Hämtar avtalets innehåll.</TomText>
        ) : included.length === 0 ? (
          <TomText>Inga tjänster ingår i premien ännu.</TomText>
        ) : (
          <p className="text-sm text-slate-300 leading-relaxed py-1">{included.join(', ')}.</p>
        )}
      </Paragraf>

      {/* § 3 Tillägg utöver avtalet. Länken öppnar Tillägg och utfall per del och enhet. */}
      <Paragraf nr={3} rubrik="Tillägg utöver avtalet" lank="Tillägg och utfall" onLank={p.onOpenAddons}>
        {addons == null ? (
          <TomText>Hämtar tilläggen.</TomText>
        ) : (
          <>
            <FaktaRad
              etikett={antal(addons.stations, 'tilläggsstation', 'tilläggsstationer')}
              varde="faktureras per år"
              not={`${kr(addons.perYear)}/år`}
            />
            {addons.perRoundStations > 0 && (
              <FaktaRad etikett={antal(addons.perRoundStations, 'station', 'stationer')} varde="per kontrollrunda" />
            )}
          </>
        )}
        {p.pendingAddonStations > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <StatusPunkt ton="gul">{antal(p.pendingAddonStations, 'tilläggsstation', 'tilläggsstationer')} att besluta</StatusPunkt>
            <button type="button" className={LANK} onClick={p.onDecideAddons}>
              Besluta tillägg
            </button>
          </div>
        )}
      </Paragraf>

      {/* § 4 Fakturering */}
      <Paragraf nr={4} rubrik="Fakturering" lank="Fakturor" onLank={() => p.onTab('fakturering')}>
        <FaktaRad
          etikett="Årspremie"
          varde={c.billing_frequency ? BILLING_FREQUENCY_LABEL[c.billing_frequency] ?? c.billing_frequency : 'intervall ej satt'}
          not={premium > 0 ? kr(premium) : ''}
        />
        {addons && addons.stations > 0 && <FaktaRad etikett="Tillägg" varde="egen faktura per år" not={`${kr(addons.perYear)}/år`} />}
        <FaktaRad etikett="Ärenden" varde={ADHOC_TEXT[p.adhocGrouping ?? 'per_case'] ?? 'per ärende'} not="Er referens från enheten" />
        {p.upcoming == null ? (
          <FaktaRad
            etikett="Nästa faktura"
            varde={
              <span role="status" className="inline-flex items-center gap-2 text-slate-400">
                <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
                Räknas fram ur avtalet
              </span>
            }
          />
        ) : nextInvoice?.planned ? (
          <FaktaRad
            etikett="Nästa faktura"
            varde={`${isoDate(nextInvoice.planned.invoiceDate)}, period från ${isoDate(nextInvoice.planned.periodStart)}`}
            not={kr(nextInvoice.existingSubtotal ?? nextInvoice.planned.subtotal)}
          />
        ) : beyondForContract ? (
          <FaktaRad
            etikett="Nästa faktura"
            varde={`${isoDate(beyondForContract.invoiceDate)}, period från ${isoDate(beyondForContract.periodStart)}`}
            not={kr(beyondForContract.amount)}
          />
        ) : (
          <FaktaRad etikett="Nästa faktura" varde="ingen planerad" />
        )}
      </Paragraf>

      {/* § 5 Löptid */}
      <Paragraf nr={5} rubrik="Löptid" lank="Ändra" onLank={() => p.onOpenSettings('loptid')}>
        <FaktaRad etikett="Avtalstid" varde={start ? `${isoDate(start)} till ${end ? isoDate(end) : 'tills vidare'}` : 'startdag saknas'} />
        {c.renewal_mode === 'option' && (
          <FaktaRad
            etikett="Option"
            varde={c.option_until ? `till ${isoDate(c.option_until)}` : 'option'}
            not={c.option_decision_deadline ? `besked senast ${isoDate(c.option_decision_deadline)}` : ''}
          />
        )}
        {c.renewal_mode === 'rolling' && <FaktaRad etikett="Förlängning" varde="ett år i taget" />}
        <FaktaRad
          etikett="Uppsägning"
          varde={c.notice_period_months ? antal(c.notice_period_months, 'månad', 'månader') : 'ej satt'}
          not={notice ? `senast ${notice}` : ''}
        />
        <FaktaRad etikett="Prisjustering" varde={index.varde} not={index.not} />
      </Paragraf>

      <footer className="px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span>{signed ? `Signerat ${isoDate(signed)}` : 'Signeringsdatum saknas'}</span>
        <button type="button" onClick={() => p.onOpenSettings('avtalet')} className="min-h-[44px] px-2 -mx-2 text-xs text-slate-500 hover:text-slate-300 underline-offset-2 hover:underline">
          Avtalets inställningar
        </button>
      </footer>
    </article>
  )
}
