// src/components/admin/customers/record/kundkort2/ScopeOverview.tsx
// Översikten när en del, avropet eller en enhet är vald (Avtalskarta 2,
// etapp 3a): delens fakta med enhetslista, avropets enheter och enhetskortet
// (del, takt, nästa kontroll, referens, kontakt, stationer, tillägg, läge).

import type { ReactNode } from 'react'
import type { RecordInspectionSession } from '../../../../../hooks/useCustomerRecord'
import type { EffectiveSource } from '../../../../../types/contractParts'
import { isInternalEmail, resolveSiteMarking, siteDisplayName, type MarkingSource, type SiteHierarchyRow } from '../../../../../shared/siteHierarchy'
import { Icon } from '../../../../icons/Icon'
import { addonSummary, antal, isoDate, kr, partLabel, taktText } from './agreement'
import { UNIT_TODO_TEXT, type Selection, type TreeContract, type TreePart, type TreeUnit } from './selection'
import type { ContractLine, StationInfo } from './useKundkortData'
import { KORT } from './styles'
import { FaktaRad, Paragraf, StatusPunkt, TomText } from './ui'
import { useUnitEffective } from './useUnitEffective'

const PRICING_TEXT = { fixed: 'fast pris per år', per_unit: 'pris per enhet och år', none: 'ingen egen premie' } as const

export function UnitState({ u }: { u: TreeUnit }) {
  if (u.todos.length > 0) return <StatusPunkt ton="gul">{UNIT_TODO_TEXT[u.todos[0]]}</StatusPunkt>
  if (u.serviceMode === 'on_demand') return <StatusPunkt ton="gra">Avrop</StatusPunkt>
  return <StatusPunkt ton="gron">I schema</StatusPunkt>
}

function UnitList({ units, onSelect }: { units: TreeUnit[]; onSelect: (s: Selection) => void }) {
  if (units.length === 0) return <TomText>Inga enheter här ännu.</TomText>
  return (
    <div className="flex flex-col">
      <div className="hidden sm:grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-3 text-xs text-slate-500 pb-1">
        <span>Enhet</span>
        <span>Er referens</span>
        <span>Stationer</span>
        <span>Läge</span>
      </div>
      {units.map((u) => (
        <button
          key={`${u.contractId}:${u.unitId}`}
          type="button"
          onClick={() => onSelect({ kind: 'enhet', contractId: u.contractId, unitId: u.unitId })}
          className="grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-3 gap-y-1 items-center min-h-[44px] py-2 text-sm text-left border-b border-slate-800/70 last:border-b-0 hover:bg-slate-800/40 rounded-lg px-2 -mx-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <span className="text-slate-100 truncate">{u.name}</span>
          <span className="text-slate-400 truncate">{u.reference ?? 'saknas'}</span>
          <span className="text-slate-400 tabular-nums">{u.stations == null ? '' : u.stations}</span>
          <UnitState u={u} />
        </button>
      ))}
    </div>
  )
}

export function PartOverview({ tc, tp, onSelect }: { tc: TreeContract; tp: TreePart; onSelect: (s: Selection) => void }) {
  const part = tp.part
  const counts = part.agreed_station_counts ? Object.values(part.agreed_station_counts).reduce((s, n) => s + Number(n || 0), 0) : null
  return (
    <div className={KORT}>
      <Paragraf rubrik={partLabel(part)}>
        <FaktaRad etikett="Prismodell" varde={PRICING_TEXT[part.pricing_model]} not={part.unit_price != null ? kr(part.unit_price) : ''} />
        <FaktaRad etikett="Premie per år" varde={antal(tp.units.length, 'enhet', 'enheter')} not={kr(tp.premium)} />
        <FaktaRad etikett="Takt" varde={part.visit_frequency || part.visits_per_year ? taktText(part.visit_frequency, part.visits_per_year) : `ärvs från avtalet, ${taktText(tc.contract.visit_frequency, tc.contract.visits_per_year)}`} />
        <FaktaRad etikett="Er referens" varde={part.invoice_reference ?? 'ärvs från avtalet'} />
        <FaktaRad etikett="Kontakt" varde={[part.contact_person, part.contact_email, part.contact_phone].filter(Boolean).join(', ') || 'ärvs från kunden'} />
        <FaktaRad etikett="Avtalat antal stationer" varde={counts != null ? antal(counts, 'station', 'stationer') : 'ej angivet'} />
      </Paragraf>
      <Paragraf rubrik="Enheter i delen">
        <UnitList units={tp.units} onSelect={onSelect} />
      </Paragraf>
    </div>
  )
}

export function AvropOverview({ tc, onSelect }: { tc: TreeContract; onSelect: (s: Selection) => void }) {
  return (
    <div className={KORT}>
      <Paragraf rubrik="Avrop">
        <p className="text-sm text-slate-400 pb-2">Enheterna beställer vid behov. Ingen fast premie och ingen fast takt, varje ärende debiteras enligt prislistan.</p>
        <UnitList units={tc.avrop} onSelect={onSelect} />
      </Paragraf>
    </div>
  )
}

export function ContractUnitsOverview({ units, onSelect }: { units: TreeUnit[]; onSelect: (s: Selection) => void }) {
  return (
    <div className={KORT}>
      <Paragraf rubrik="Enheter">
        <UnitList units={units} onSelect={onSelect} />
      </Paragraf>
    </div>
  )
}

/** Nyckeltal i enhetskortet: etikett ovanför, värdet i större ljus text, kort förklaring under */
function Nyckeltal({ etikett, varde, not }: { etikett: string; varde: ReactNode; not?: ReactNode }) {
  return (
    <div className="pt-4 flex flex-col gap-1 min-w-0">
      <span className="text-xs text-slate-400">{etikett}</span>
      <span className="text-base font-semibold tabular-nums text-slate-50 break-words">{varde}</span>
      {not ? <span className="text-xs text-slate-400">{not}</span> : null}
    </div>
  )
}

/** Varifrån ett värde kommer, som diskret undertext under värdet */
function kallaText(source: EffectiveSource | MarkingSource | null | undefined, partName: string | null, regionName: string | null): string {
  if (!source) return ''
  if (source === 'enhet') return 'eget värde'
  if (source === 'region') return `ärvd från regionen${regionName ? ` ${regionName}` : ''}`
  if (source === 'del') return `ärvd från ${partName || 'delen'}`
  if (source === 'avtal') return 'ärvd från avtalet'
  return 'ärvd från huvudkunden'
}

/** Regionsrader har syntetiska adresser (region-…@intern.begone.se) som aldrig visas */
const visibleEmail = (v: string | null | undefined) => (v && !isInternalEmail(v) ? v : null)

export function UnitCard({
  unit,
  unitName,
  kindLabel,
  site,
  region,
  hq,
  tc,
  inspections,
  stations,
  lines,
  pendingAddonStations,
}: {
  unit: TreeUnit | null
  unitName: string
  /** "Region", "Enhet", "Enhet i Centrum" eller null (vanlig kund) */
  kindLabel: string | null
  /** Kundraden för enheten/regionen, regionen den ligger i och huvudkunden (märkningskedjan) */
  site: SiteHierarchyRow | null
  region: SiteHierarchyRow | null
  hq: SiteHierarchyRow | null
  tc: TreeContract | null
  inspections: RecordInspectionSession[]
  stations: StationInfo | null
  lines: ContractLine[] | null
  pendingAddonStations: number
}) {
  const unitId = unit?.unitId ?? site?.id ?? null
  const { value: eff, loading } = useUnitEffective(unitId, tc?.contract.id ?? null)
  const partName = eff?.part_name ? (eff.part_position ? `Pos. ${eff.part_position} ${eff.part_name}` : eff.part_name) : null
  const now = new Date().toISOString()
  const next = inspections
    .filter((i) => i.customer_id === unitId && !i.completed_at && i.scheduled_at && i.scheduled_at >= now)
    .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))[0]
  const addons = lines && unitId ? addonSummary(lines, new Set([unitId])) : null
  const total = unitId ? stations?.total.get(unitId) ?? 0 : 0
  const addonCount = unitId ? stations?.addon.get(unitId) ?? 0 : 0
  const onDemand = unit?.serviceMode === 'on_demand'
  const regionName = region && region.id !== site?.id ? siteDisplayName(region) : null

  // Er referens: enhetens, delens eller avtalets egen (contract_unit_effective),
  // annars kedjan enhet -> region -> huvudkund (resolveSiteMarking)
  const effRef = eff?.billing_reference
  const chain = resolveSiteMarking(site, region && region.id !== site?.id ? region : null, hq)
  const ref =
    effRef?.value && (effRef.source === 'enhet' || effRef.source === 'del' || effRef.source === 'avtal')
      ? { value: effRef.value, source: effRef.source as EffectiveSource | MarkingSource }
      : chain.marking
        ? { value: chain.marking, source: chain.source as EffectiveSource | MarkingSource | null }
        : effRef?.value
          ? { value: effRef.value, source: effRef.source as EffectiveSource | MarkingSource | null }
          : null

  const person = eff?.contact_person.value ?? null
  const email = visibleEmail(eff?.contact_email.value)
  const phone = eff?.contact_phone.value ?? null
  const contactSource = eff?.contact_person.source ?? eff?.contact_email.source ?? eff?.contact_phone.source ?? null
  const address = site?.contact_address?.trim() || null

  const del = !tc ? null : partName ?? (onDemand ? 'Avrop' : tc.parts.length > 0 ? 'Ingen del' : null)

  return (
    <section aria-label={unitName} className={`${KORT} px-5 py-5 sm:px-7 sm:py-6 flex flex-col gap-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs uppercase tracking-wider font-semibold text-[#20c58f]">{kindLabel ?? 'Enhet'}</span>
          <h2 className="text-lg sm:text-xl font-semibold text-slate-50 break-words">{unitName}</h2>
          {address && <p className="text-sm text-slate-300">{address}</p>}
          <p className="text-sm text-slate-400">
            {!tc ? 'Ligger inte i något avtal.' : del ? `Ingår i ${del}` : 'Ingår i avtalet'}
          </p>
        </div>
        {unit && <UnitState u={unit} />}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1 border-t border-slate-800">
        <Nyckeltal
          etikett="Stationer"
          varde={stations ? total.toLocaleString('sv-SE') : 'räknas'}
          not={stations ? `varav ${antal(addonCount, 'tillägg', 'tillägg')}` : null}
        />
        <Nyckeltal
          etikett="Tillägg"
          varde={tc ? (addons ? `${kr(addons.perYear)}/år` : '') : 'inget avtal'}
          not={tc && addons ? `${antal(addons.stations, 'station', 'stationer')} per år` : null}
        />
        <Nyckeltal
          etikett="Takt"
          varde={!tc ? 'inget avtal' : onDemand ? 'vid behov' : taktText(eff?.visit_frequency.value, eff?.visit_frequency.visits_per_year)}
          not={tc && !onDemand ? kallaText(eff?.visit_frequency.source, partName, regionName) : null}
        />
        <Nyckeltal etikett="Nästa kontroll" varde={next ? isoDate(next.scheduled_at) : 'Ingen bokad'} not={next?.technician_name ?? null} />
      </div>

      {pendingAddonStations > 0 && (
        <StatusPunkt ton="gul">{`${antal(pendingAddonStations, 'tilläggsstation', 'tilläggsstationer')} att besluta`}</StatusPunkt>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl bg-slate-950/40 border border-slate-800 px-4 py-3 flex flex-col gap-2 min-w-0">
          <span className="text-xs text-slate-400">Kontakt</span>
          {loading && !eff ? (
            <span className="text-sm text-slate-400">Hämtar</span>
          ) : !person && !email && !phone ? (
            <span className="text-sm text-slate-300">Saknas</span>
          ) : (
            <>
              {person && (
                <span className="flex items-center gap-2 text-sm text-slate-100 min-w-0">
                  <Icon name="kontakt.person" size={16} className="text-slate-400 flex-shrink-0" />
                  <span className="break-words font-medium">{person}</span>
                </span>
              )}
              {email && (
                <a
                  href={`mailto:${email}`}
                  className="flex items-center gap-2 text-sm text-slate-100 hover:text-[#20c58f] min-w-0 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  <Icon name="kontakt.mejl" size={16} className="text-slate-400 flex-shrink-0" />
                  <span className="break-all underline decoration-slate-600 underline-offset-2">{email}</span>
                </a>
              )}
              {phone && (
                <a
                  href={`tel:${phone.replace(/[^+\d]/g, '')}`}
                  className="flex items-center gap-2 text-sm text-slate-100 hover:text-[#20c58f] min-w-0 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  <Icon name="kontakt.telefon" size={16} className="text-slate-400 flex-shrink-0" />
                  <span className="tabular-nums underline decoration-slate-600 underline-offset-2">{phone}</span>
                </a>
              )}
              {contactSource && <span className="text-xs text-slate-500">{kallaText(contactSource, partName, regionName)}</span>}
            </>
          )}
        </div>

        <div className="rounded-xl bg-slate-950/40 border border-slate-800 px-4 py-3 flex flex-col gap-1 min-w-0">
          <span className="text-xs text-slate-400">Er referens (fakturamärkning)</span>
          {loading && !eff ? (
            <span className="text-sm text-slate-400">Hämtar</span>
          ) : (
            <>
              <span className="text-base font-semibold text-slate-50 break-words">{ref?.value ?? 'Saknas'}</span>
              {ref?.source && <span className="text-xs text-slate-500">{kallaText(ref.source, partName, regionName)}</span>}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
