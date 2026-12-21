// src/components/admin/customers/record/kundkort2/ScopeOverview.tsx
// Översikten när en del, avropet eller en enhet är vald (Avtalskarta 2,
// etapp 3a): delens fakta med enhetslista, avropets enheter och enhetskortet
// (del, takt, nästa kontroll, referens, kontakt, stationer, tillägg, läge).
// Sektionsstil som flikarna Ärenden och Utrustning (skiss-region 2026-12-21):
// rubrikrad utan låda, Läget med stora siffror, Kontakt och Fakturering som
// korta fakta och regionens enheter som tabell.

import type { ReactNode } from 'react'
import type { RecordInspectionSession } from '../../../../../hooks/useCustomerRecord'
import type { EffectiveSource } from '../../../../../types/contractParts'
import { isInternalEmail, resolveSiteMarking, siteDisplayName, type MarkingSource, type SiteHierarchyRow } from '../../../../../shared/siteHierarchy'
import { Icon } from '../../../../icons/Icon'
import { addonSummary, antal, isoDate, kr, partLabel, taktText } from './agreement'
import { UNIT_TODO_TEXT, type Selection, type TreeContract, type TreePart, type TreeUnit } from './selection'
import type { ContractLine, StationInfo } from './useKundkortData'
import { Fakta, FaktaLista, RadPil, Sektion, SektionsRubrik, Siffra, Siffror, StatusPunkt, TomText } from './ui'
import { SEKTION_LANK, TABELL, TABELL_HUVUD, TABELL_RAD } from './styles'
import { useUnitEffective } from './useUnitEffective'

const PRICING_TEXT = { fixed: 'fast pris per år', per_unit: 'pris per enhet och år', none: 'ingen egen premie' } as const

export function UnitState({ u }: { u: TreeUnit }) {
  if (u.todos.length > 0) return <StatusPunkt ton="gul">{UNIT_TODO_TEXT[u.todos[0]]}</StatusPunkt>
  if (u.serviceMode === 'on_demand') return <StatusPunkt ton="gra">Avrop</StatusPunkt>
  return <StatusPunkt ton="gron">I schema</StatusPunkt>
}

const UNIT_KOLUMNER = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_70px_minmax(0,1.3fr)_22px]'

function UnitList({ units, onSelect }: { units: TreeUnit[]; onSelect: (s: Selection) => void }) {
  if (units.length === 0) return <TomText>Inga enheter här ännu.</TomText>
  return (
    <div className={TABELL}>
      <div className={`hidden sm:grid ${UNIT_KOLUMNER} ${TABELL_HUVUD}`}>
        <span>Enhet</span>
        <span>Er referens</span>
        <span className="text-right">Stationer</span>
        <span>Läge</span>
        <span />
      </div>
      <div>
        {units.map((u) => (
          <button
            key={`${u.contractId}:${u.unitId}`}
            type="button"
            onClick={() => onSelect({ kind: 'enhet', contractId: u.contractId, unitId: u.unitId })}
            className={`grid ${UNIT_KOLUMNER} ${TABELL_RAD}`}
          >
            <span className="min-w-0 flex flex-col">
              <span className="text-[13.5px] font-semibold text-slate-200 break-words">{u.name}</span>
              <span className="sm:hidden text-[11.5px] text-slate-500 break-words">
                Er ref. {u.reference ?? 'saknas'}
                {u.stations == null ? '' : ` · ${antal(u.stations, 'station', 'stationer')}`}
              </span>
            </span>
            <span className="hidden sm:block text-xs text-slate-400 truncate">{u.reference ?? 'saknas'}</span>
            <span className="hidden sm:block text-right text-xs tabular-nums text-slate-200">{u.stations == null ? '' : u.stations}</span>
            <span className="min-w-0">
              <UnitState u={u} />
            </span>
            <span className="hidden sm:flex justify-end">
              <RadPil />
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function PartOverview({ tc, tp, onSelect }: { tc: TreeContract; tp: TreePart; onSelect: (s: Selection) => void }) {
  const part = tp.part
  const counts = part.agreed_station_counts ? Object.values(part.agreed_station_counts).reduce((s, n) => s + Number(n || 0), 0) : null
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik={partLabel(part)} label={partLabel(part)}>
        <FaktaLista>
          <Fakta etikett="Prismodell" bred not={part.unit_price != null ? kr(part.unit_price) : null}>
            {PRICING_TEXT[part.pricing_model]}
          </Fakta>
          <Fakta etikett="Premie per år" bred not={kr(tp.premium)}>
            {antal(tp.units.length, 'enhet', 'enheter')}
          </Fakta>
          <Fakta etikett="Takt" bred>
            {part.visit_frequency || part.visits_per_year
              ? taktText(part.visit_frequency, part.visits_per_year)
              : `ärvs från avtalet, ${taktText(tc.contract.visit_frequency, tc.contract.visits_per_year)}`}
          </Fakta>
          <Fakta etikett="Er referens" bred>
            {part.invoice_reference ?? 'ärvs från avtalet'}
          </Fakta>
          <Fakta etikett="Kontakt" bred>
            {[part.contact_person, part.contact_email, part.contact_phone].filter(Boolean).join(', ') || 'ärvs från kunden'}
          </Fakta>
          <Fakta etikett="Avtalat antal stationer" bred>
            {counts != null ? antal(counts, 'station', 'stationer') : 'ej angivet'}
          </Fakta>
        </FaktaLista>
      </Sektion>
      <Sektion rubrik="Enheter i delen" hoger={antal(tp.units.length, 'enhet', 'enheter')}>
        <UnitList units={tp.units} onSelect={onSelect} />
      </Sektion>
    </div>
  )
}

export function AvropOverview({ tc, onSelect }: { tc: TreeContract; onSelect: (s: Selection) => void }) {
  return (
    <Sektion rubrik="Avrop" label="Avrop" hoger={antal(tc.avrop.length, 'enhet', 'enheter')}>
      <p className="text-sm text-slate-400 pb-3">Enheterna beställer vid behov. Ingen fast premie och ingen fast takt, varje ärende debiteras enligt prislistan.</p>
      <UnitList units={tc.avrop} onSelect={onSelect} />
    </Sektion>
  )
}

export function ContractUnitsOverview({ units, onSelect }: { units: TreeUnit[]; onSelect: (s: Selection) => void }) {
  return (
    <Sektion rubrik="Enheter" label="Enheter" hoger={antal(units.length, 'enhet', 'enheter')}>
      <UnitList units={units} onSelect={onSelect} />
    </Sektion>
  )
}

/** Varifrån ett värde kommer, som diskret text i sektionsrubriken */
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

/** En enhet i regionens tabell (Enheter i regionen) */
export interface RegionUnitRow {
  id: string
  name: string
  address: string | null
  /** Takt i avtalet, "inget avtal" när enheten inte ligger i något */
  takt: string
  stations: number | null
  cases: number
  /** Valet när raden klickas */
  selection: Selection
}

const REGION_KOLUMNER = 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_110px_80px_80px_22px]'

function RegionUnits({ rows, onSelect }: { rows: RegionUnitRow[]; onSelect: (s: Selection) => void }) {
  if (rows.length === 0) return <TomText>Inga enheter i regionen ännu.</TomText>
  return (
    <div className={TABELL}>
      <div className={`hidden md:grid ${REGION_KOLUMNER} ${TABELL_HUVUD}`}>
        <span>Enhet</span>
        <span>Takt</span>
        <span className="text-right">Stationer</span>
        <span className="text-right">Ärenden</span>
        <span />
      </div>
      <div>
        {rows.map((r) => (
          <button key={r.id} type="button" onClick={() => onSelect(r.selection)} className={`grid ${REGION_KOLUMNER} ${TABELL_RAD}`}>
            <span className="min-w-0 flex flex-col">
              <span className="text-[13.5px] font-semibold text-slate-200 break-words">{r.name}</span>
              {r.address && <span className="text-[11.5px] text-slate-500 break-words">{r.address}</span>}
              <span className="md:hidden text-[11.5px] text-slate-400">
                {r.takt} · {antal(r.cases, 'ärende', 'ärenden')}
              </span>
            </span>
            <span className="hidden md:block text-xs text-slate-400">{r.takt}</span>
            <span className="text-right text-xs tabular-nums text-slate-200">{r.stations == null ? '' : r.stations.toLocaleString('sv-SE')}</span>
            <span className="hidden md:block text-right text-xs tabular-nums text-slate-200">{r.cases.toLocaleString('sv-SE')}</span>
            <span className="hidden md:flex justify-end">
              <RadPil />
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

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
  color,
  onManageRegions,
  onEdit,
  regionUnits,
  onSelect,
  onAddUnit,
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
  /** Regionens färg (punkten framför rubriken), saknas för vanliga enheter */
  color?: string | null
  /** Hantera regioner (regionskundens inställningar) */
  onManageRegions?: () => void
  /** Ändra kontakt och fakturamärkning (enhetens inställningar) */
  onEdit?: () => void
  /** Regionens enheter (bara när en region är vald) */
  regionUnits?: RegionUnitRow[] | null
  onSelect?: (s: Selection) => void
  /** Lägg till enhet (kundens enheter i inställningarna) */
  onAddUnit?: () => void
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
  const hqName = hq && hq.id !== site?.id ? siteDisplayName(hq) : null
  const fetching = loading && !eff

  const link = (text: string, onClick?: () => void): ReactNode =>
    onClick ? (
      <button type="button" onClick={onClick} className={SEKTION_LANK}>
        {text}
      </button>
    ) : null

  return (
    <article aria-label={unitName} className="flex flex-col gap-10 min-w-0">
      {/* Rubrikraden utan låda */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.15em] text-slate-400">
            {color && <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />}
            <span className="break-words">
              {kindLabel ?? 'Enhet'}
              {hqName ? ` · ${hqName}` : ''}
            </span>
          </div>
          <h2 className="text-2xl font-semibold text-slate-50 mt-1 break-words">{unitName}</h2>
          {address && <p className="text-sm text-slate-300">{address}</p>}
          <p className="text-sm text-slate-400">{!tc ? 'Ligger inte i något avtal.' : del ? `Ingår i ${del}` : 'Ingår i avtalet'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {unit && <UnitState u={unit} />}
          {onManageRegions && (
            <button type="button" onClick={onManageRegions} className={`${SEKTION_LANK} text-sm`}>
              Hantera regioner
            </button>
          )}
        </div>
      </header>

      <Sektion rubrik="Läget" label="Läget">
        <Siffror>
          <Siffra
            varde={stations ? total.toLocaleString('sv-SE') : 'räknas'}
            ton={stations ? 'neutral' : 'tom'}
            etikett="Stationer"
            not={stations ? `varav ${antal(addonCount, 'tillägg', 'tillägg')}` : null}
          />
          <Siffra
            varde={tc ? (addons ? kr(addons.perYear).replace(/\s*kr$/, '') : '') : 'inget avtal'}
            enhet={tc && addons ? 'kr/år' : undefined}
            ton={tc ? 'neutral' : 'tom'}
            etikett="Tillägg"
            not={tc && addons ? `${antal(addons.stations, 'station', 'stationer')} per år` : null}
          />
          <Siffra
            varde={!tc ? 'inget avtal' : onDemand ? 'vid behov' : taktText(eff?.visit_frequency.value, eff?.visit_frequency.visits_per_year)}
            ton={tc ? 'neutral' : 'tom'}
            etikett="Takt"
            not={tc && !onDemand ? kallaText(eff?.visit_frequency.source, partName, regionName) : null}
          />
          {regionUnits && <Siffra varde={String(regionUnits.length)} etikett="Enheter" />}
          <Siffra varde={next ? isoDate(next.scheduled_at) : '–'} ton={next ? 'neutral' : 'tom'} etikett="Nästa kontroll" not={next?.technician_name ?? (next ? null : 'Ingen bokad')} />
        </Siffror>
        {pendingAddonStations > 0 && (
          <div className="pt-4">
            <StatusPunkt ton="gul">{`${antal(pendingAddonStations, 'tilläggsstation', 'tilläggsstationer')} att besluta`}</StatusPunkt>
          </div>
        )}
      </Sektion>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-10">
        <section aria-label="Kontakt" className="min-w-0">
          <SektionsRubrik rubrik="Kontakt">
            {contactSource && !fetching && <span className="text-xs text-slate-500">{kallaText(contactSource, partName, regionName)}</span>}
            {link('Ändra', onEdit)}
          </SektionsRubrik>
          {fetching ? (
            <p className="text-sm text-slate-400">Hämtar</p>
          ) : !person && !email && !phone ? (
            <p className="text-sm text-slate-300">Saknas</p>
          ) : (
            <FaktaLista>
              {person && <Fakta etikett="Person">{person}</Fakta>}
              {email && (
                <Fakta etikett="E-post">
                  <a
                    href={`mailto:${email}`}
                    className="inline-flex items-center gap-1.5 text-slate-100 hover:text-[#20c58f] break-all rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                  >
                    <Icon name="kontakt.mejl" size={16} className="text-slate-500 flex-shrink-0" />
                    {email}
                  </a>
                </Fakta>
              )}
              {phone && (
                <Fakta etikett="Telefon">
                  <a
                    href={`tel:${phone.replace(/[^+\d]/g, '')}`}
                    className="inline-flex items-center gap-1.5 text-slate-100 hover:text-[#20c58f] tabular-nums rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                  >
                    <Icon name="kontakt.telefon" size={16} className="text-slate-500 flex-shrink-0" />
                    {phone}
                  </a>
                </Fakta>
              )}
            </FaktaLista>
          )}
        </section>

        <section aria-label="Fakturering" className="min-w-0">
          <SektionsRubrik rubrik="Fakturering">
            {ref?.source && !fetching && <span className="text-xs text-slate-500">{kallaText(ref.source, partName, regionName)}</span>}
            {link('Ändra', onEdit)}
          </SektionsRubrik>
          {fetching ? (
            <p className="text-sm text-slate-400">Hämtar</p>
          ) : (
            <FaktaLista>
              <Fakta etikett="Er referens">{ref?.value ?? <span className="text-amber-300">saknas</span>}</Fakta>
            </FaktaLista>
          )}
        </section>
      </div>

      {regionUnits && onSelect && (
        <section aria-label="Enheter i regionen" className="min-w-0">
          <SektionsRubrik rubrik="Enheter i regionen">{link('Lägg till', onAddUnit)}</SektionsRubrik>
          <RegionUnits rows={regionUnits} onSelect={onSelect} />
        </section>
      )}
    </article>
  )
}
