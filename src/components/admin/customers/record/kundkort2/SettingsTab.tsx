// src/components/admin/customers/record/kundkort2/SettingsTab.tsx
// Inställningar per nivå (Avtalskarta 2, etapp 3a). Kundnivån sätts ihop i
// CustomerRecordContent av befintliga paneler. Här: avtalets grupper (öppnar
// panelen AvtalsInstallningar i flödet under fliken), delens fält
// (ContractPartsService.update) och enhetens fält med källa per fält ur
// contract_unit_effective ("ärvd från Pos. 9", "eget värde"). Delens
// prismodell och pris och enhetens del påverkar premien och går samma väg som
// Ny del: konsekvensen visas först och sparandet sker i en transaktion
// (ContractPartWizardService, RPC contract_part_apply_change).

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import { supabase } from '../../../../../lib/supabase'
import { ContractPartsService } from '../../../../../services/contractPartsService'
import { ContractScopeService } from '../../../../../services/contractScopeService'
import { PriceListService } from '../../../../../services/priceListService'
import type { PriceList } from '../../../../../types/articles'
import type { AgreedStationCounts, ContractPart, PricingModel } from '../../../../../types/contractParts'
import {
  VISIT_FREQUENCY_LABEL,
  VISITS_PER_YEAR_BY_FREQUENCY,
  contractDisplayName,
  type RecordCustomer,
  type RecordPremiumEvent,
} from '../../../../../hooks/useCustomerRecord'
import { ContractPartWizardService, NEW_PART_ROW } from '../../../../../services/contractPartWizardService'
import { planPartChange } from '../../../../../utils/contractPartPremium'
import { tolkaAvtalstext } from '../../../../technician/ny/utrustning/avtaletsStationer'
import { SETTINGS_GROUPS, SETTINGS_GROUP_HINT, SETTINGS_GROUP_LABEL, type SettingsGroup } from '../contractCompleteness'
import { partLabel } from './agreement'
import { useUnitEffective } from './useUnitEffective'
import type { ContractLine, OnSiteByType } from './useKundkortData'
import { PremieAndring } from './PremieKonsekvens'
import { carrierRow, medFlytt, premieUnderlag, sparHinder, underlagHinder, useDelSparande } from './premieUnderlag'
import type { TreeContract, TreePart, TreeUnit } from './selection'
import { FALT_KOMPAKT, SEKUNDAR_KOMPAKT, SPARA_KOMPAKT, TABELL, TABELL_HUVUD, TABELL_RAD, kallText } from './styles'
import SagUppEnhetModal from '../../SagUppEnhetModal'
import { angraUppsagdEnhet } from '../../../../../services/avetableringService'
import { siteTerminability } from '../../../../../shared/avetablering'
import { FaltRad, InfoTip, RadPil, Sektion, StatusPunkt, TomText } from './ui'
import { DEL_HJALP, ENHET_HJALP, GRUPP_HJALP, KUND_HJALP } from './installningarHjalp'


// ---------------------------------------------------------------------------
// Delade småbitar

function usePriceLists() {
  const [lists, setLists] = useState<PriceList[]>([])
  useEffect(() => {
    let cancelled = false
    PriceListService.getActivePriceLists()
      .then((l) => {
        if (!cancelled) setLists(l)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return lists
}

interface StationTypeRow {
  id: string
  code: string
  name: string
  is_active: boolean | null
}

let stationTypesCache: Promise<StationTypeRow[]> | null = null
/** Alla stationstyper (även inaktiva, för stationer som redan står ute). Redigeringen visar bara aktiva. */
function useStationTypes() {
  const [types, setTypes] = useState<StationTypeRow[]>([])
  useEffect(() => {
    if (!stationTypesCache) {
      stationTypesCache = (async () => {
        const { data, error } = await supabase.from('station_types').select('id, code, name, is_active, sort_order').order('sort_order')
        if (error) throw error
        return ((data ?? []) as StationTypeRow[]).filter((t) => !!t.code)
      })()
      stationTypesCache.catch(() => {
        stationTypesCache = null
      })
    }
    let cancelled = false
    stationTypesCache.then((t) => {
      if (!cancelled) setTypes(t)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return types
}

/** Förifyllning ur Oneflow-texten (bara rader som går att knyta till en stationstyp). */
function countsFromText(text: string | null | undefined): AgreedStationCounts {
  const out: AgreedStationCounts = {}
  for (const r of tolkaAvtalstext(text)) if (r.kod) out[r.kod] = (out[r.kod] ?? 0) + r.antal
  return out
}

function AgreedCountsEditor({
  value,
  onChange,
  idPrefix,
}: {
  value: AgreedStationCounts
  onChange: (v: AgreedStationCounts) => void
  idPrefix: string
}) {
  const types = useStationTypes().filter((t) => t.is_active !== false || value[t.code] != null)
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8">
      {types.map((t) => (
        <div key={t.code} className="flex items-center justify-between gap-3 min-h-[44px] sm:min-h-[40px] py-0.5 border-b border-slate-800/70">
          <label htmlFor={`${idPrefix}-${t.code}`} className="text-sm text-slate-300 truncate">
            {t.name}
          </label>
          <input
            id={`${idPrefix}-${t.code}`}
            type="number"
            min={0}
            inputMode="numeric"
            value={value[t.code] ?? ''}
            onChange={(e) => {
              const n = e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value)))
              const next = { ...value }
              if (n == null || !Number.isFinite(n) || n === 0) delete next[t.code]
              else next[t.code] = n
              onChange(next)
            }}
            className={`${FALT_KOMPAKT} !w-24 text-right tabular-nums`}
          />
        </div>
      ))}
    </div>
  )
}

/**
 * Avtalat antal mot aktiva stationer på plats per typ. Bara information:
 * ingenting ändras automatiskt.
 */
function AvtalatMotPaPlats({ agreed, onSite }: { agreed: AgreedStationCounts; onSite: OnSiteByType | null }) {
  const types = useStationTypes()
  if (!onSite) return <p className="text-xs text-slate-500 pt-2">Räknar stationerna på plats.</p>
  const byId = new Map(types.map((t) => [t.id, t]))
  const byCode = new Map(types.map((t) => [t.code, t]))
  const plats = new Map<string, number>()
  let utanTyp = 0
  for (const [k, n] of onSite) {
    const code = k.startsWith('kod:') ? k.slice(4) : byId.get(k)?.code ?? null
    if (!code) utanTyp += n
    else plats.set(code, (plats.get(code) ?? 0) + n)
  }
  const codes = [...new Set([...Object.keys(agreed), ...plats.keys()])].sort((a, b) =>
    (byCode.get(a)?.name ?? a).localeCompare(byCode.get(b)?.name ?? b, 'sv')
  )
  if (codes.length === 0 && utanTyp === 0) return <p className="text-xs text-slate-500 pt-2">Inga stationer på plats och inget avtalat antal.</p>
  const sumAvtalat = Object.values(agreed).reduce((s, n) => s + Number(n || 0), 0)
  const sumPlats = [...plats.values()].reduce((s, n) => s + n, 0) + utanTyp
  return (
    <div className="pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pb-2">
        <span className="inline-flex items-center gap-1.5">
          <h4 className="text-[13px] font-semibold text-slate-200">Avtalat mot på plats</h4>
          <InfoTip text={DEL_HJALP.motPaPlats} etikett="Avtalat mot på plats" />
        </span>
        <span className="text-xs text-slate-500">Bara information. Inget ändras automatiskt.</span>
      </div>
      <div className={TABELL}>
      <div className={`grid ${ANTAL_KOLUMNER} ${TABELL_HUVUD}`}>
        <span>Typ</span>
        <span className="text-right">Avtalat</span>
        <span className="text-right">På plats</span>
        <span>Läge</span>
      </div>
      <div>
      {codes.map((code) => {
        const a = agreed[code]
        const n = plats.get(code) ?? 0
        const diff = a == null ? null : n - a
        return (
          <div key={code} className={ANTAL_RAD}>
            <span className="text-slate-200 truncate">{byCode.get(code)?.name ?? code}</span>
            <span className="text-right tabular-nums text-slate-300">{a ?? 'ej angivet'}</span>
            <span className="text-right tabular-nums text-slate-100">{n}</span>
            {diff == null ? (
              <StatusPunkt ton="gra">inget avtalat antal</StatusPunkt>
            ) : diff === 0 ? (
              <StatusPunkt ton="gron">stämmer</StatusPunkt>
            ) : (
              <StatusPunkt ton="gul">{diff > 0 ? `${diff} fler på plats` : `${-diff} färre på plats`}</StatusPunkt>
            )}
          </div>
        )
      })}
      {utanTyp > 0 && (
        <div className={ANTAL_RAD}>
          <span className="text-slate-400">Utan stationstyp</span>
          <span />
          <span className="text-right tabular-nums text-slate-100">{utanTyp}</span>
          <span />
        </div>
      )}
      <div className={`${ANTAL_RAD} font-semibold !border-slate-700`}>
        <span className="text-slate-100">Totalt</span>
        <span className="text-right tabular-nums text-slate-100">{sumAvtalat}</span>
        <span className="text-right tabular-nums text-slate-100">{sumPlats}</span>
        <span />
      </div>
      </div>
      </div>
    </div>
  )
}

const ANTAL_KOLUMNER = 'grid-cols-[minmax(0,1.6fr)_3.5rem_3.5rem_minmax(0,1.4fr)] sm:grid-cols-[minmax(0,1.6fr)_4.5rem_4.5rem_minmax(0,1.4fr)]'
const ANTAL_RAD = `grid ${ANTAL_KOLUMNER} gap-3 items-center min-h-[40px] px-4 py-1.5 text-sm border-t border-slate-800/70 first:border-t-0`

const FREQ_OPTIONS = Object.keys(VISITS_PER_YEAR_BY_FREQUENCY)

// ---------------------------------------------------------------------------
// Avtal

/**
 * Avtalets inställningar. Med children (nya kundkortet, 3.160.0) är det
 * grupperna i AvtalsInstallningar, i kundkortets stil i samma kort. Utan
 * children en ren grupplista (kundkortet utan skrivrätt).
 */
export function ContractSettings({ tc, onOpenGroup, children }: { tc: TreeContract; onOpenGroup: (g: SettingsGroup) => void; children?: ReactNode }) {
  if (children) {
    return (
      <div className="flex flex-col gap-10 min-w-0">
        {children}
        <AvetableringsAvgift tc={tc} />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik={`Inställningar för ${contractDisplayName(tc.contract)}`} hoger="Öppnas i panelen till höger">
        <div className={TABELL}>
          <div className={`grid grid-cols-[minmax(0,1fr)_auto] ${TABELL_HUVUD}`}>
            <span>Grupp</span>
            <span />
          </div>
          <div>
            {/* Raden är en knapp över hela ytan; (i)-ikonen ligger ovanpå och öppnar aldrig gruppen */}
            {SETTINGS_GROUPS.map((g) => (
              <div key={g} className={`relative grid grid-cols-[minmax(0,1fr)_auto] ${TABELL_RAD}`}>
                <button
                  type="button"
                  onClick={() => onOpenGroup(g)}
                  aria-label={`Öppna ${SETTINGS_GROUP_LABEL[g]}`}
                  className="absolute inset-0 w-full h-full rounded-[inherit] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
                />
                <span className="relative flex flex-col min-w-0 pointer-events-none">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span className="text-[13.5px] font-semibold text-slate-200">{SETTINGS_GROUP_LABEL[g]}</span>
                    <span className="pointer-events-auto inline-flex">
                      <InfoTip text={GRUPP_HJALP[g]} etikett={SETTINGS_GROUP_LABEL[g]} />
                    </span>
                  </span>
                  <span className="text-xs text-slate-500 truncate">{SETTINGS_GROUP_HINT[g]}</span>
                </span>
                <span className="relative flex items-center gap-2 text-xs text-[#20c58f] pointer-events-none">
                  Öppna
                  <RadPil />
                </span>
              </div>
            ))}
          </div>
        </div>
      </Sektion>
      <AvetableringsAvgift tc={tc} />
    </div>
  )
}

/**
 * Avetableringsavgift (docs/avetablering/PLAN.md, beslut 10). Anges för hand,
 * 0 kr som standard. Tas som tjänst 133 på avetableringen när avtalet sägs upp;
 * priset kan ändras i ärendet som vanligt.
 */
export function AvetableringsAvgift({ tc }: { tc: TreeContract }) {
  const nu = Number(tc.contract.decommission_fee ?? 0) || 0
  const [varde, setVarde] = useState(String(nu))
  const [sparar, setSparar] = useState(false)
  const [sparat, setSparat] = useState(nu)
  useEffect(() => {
    setVarde(String(nu))
    setSparat(nu)
  }, [nu])
  const tal = Number(varde.replace(/s/g, '').replace(',', '.'))
  const giltigt = varde.trim() !== '' && Number.isFinite(tal) && tal >= 0
  const spara = async () => {
    if (!giltigt) return
    setSparar(true)
    try {
      await ContractScopeService.setDecommissionFee(tc.contract.id, tal)
      setSparat(tal)
      toast.success('Avetableringsavgiften sparad')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara')
    } finally {
      setSparar(false)
    }
  }
  const id = `avgift-${tc.contract.id}`
  return (
    <Sektion rubrik="Avetablering" hoger={sparat > 0 ? 'enligt avtalet' : 'gratis'}>
      <FaltRad etikett="Avetableringsavgift (kr)" htmlFor={id} hjalp={KUND_HJALP.avetablering}>
        <div className="flex gap-2 sm:max-w-xs">
          <input id={id} inputMode="decimal" className={`${FALT_KOMPAKT} tabular-nums`} value={varde} onChange={(e) => setVarde(e.target.value)} />
          <button type="button" onClick={() => void spara()} disabled={!giltigt || sparar || tal === sparat} className={SPARA_KOMPAKT}>
            {sparar ? 'Sparar' : 'Spara'}
          </button>
        </div>
        <p className="text-xs text-slate-500 pt-1">Står en summa i avtalet anges den här, annars 0 kr. Läggs på avetableringen när avtalet sägs upp.</p>
      </FaltRad>
    </Sektion>
  )
}

// ---------------------------------------------------------------------------
// Del

interface PartDraft {
  name: string
  position: string
  pricing_model: PricingModel
  unit_price: string
  visit_frequency: string
  visits_per_year: string
  price_list_id: string
  invoice_reference: string
  contact_person: string
  contact_email: string
  contact_phone: string
  agreed_station_counts: AgreedStationCounts
}

function draftFromPart(p: ContractPart, fallbackText: string | null | undefined): PartDraft {
  return {
    name: p.name ?? '',
    position: p.position ?? '',
    pricing_model: p.pricing_model,
    unit_price: p.unit_price == null ? '' : String(p.unit_price),
    visit_frequency: p.visit_frequency ?? '',
    visits_per_year: p.visits_per_year == null ? '' : String(p.visits_per_year),
    price_list_id: p.price_list_id ?? '',
    invoice_reference: p.invoice_reference ?? '',
    contact_person: p.contact_person ?? '',
    contact_email: p.contact_email ?? '',
    contact_phone: p.contact_phone ?? '',
    agreed_station_counts: p.agreed_station_counts ?? countsFromText(fallbackText),
  }
}

/** Underlaget för premien: avtalets rader, premietrappan, nästa period och rollen. */
export interface PremieProps {
  lines: ContractLine[] | null
  premiumEvents: RecordPremiumEvent[]
  /** Start på nästa premieperiod som inte gått till Fortnox */
  nextPeriodStart: string | null
  isAdmin: boolean
}

function parsePrice(v: string): number | null {
  const t = v.replace(/\s/g, '').replace(',', '.')
  return t === '' ? null : Number(t)
}

export function PartSettings({
  tc,
  tp,
  onSite,
  onSaved,
  premie,
}: {
  tc: TreeContract
  tp: TreePart
  /** Aktiva stationer per typ på delens enheter, null innan de är räknade */
  onSite: OnSiteByType | null
  onSaved: () => void
  premie: PremieProps
}) {
  const part = tp.part
  const priceLists = usePriceLists()
  const [draft, setDraft] = useState<PartDraft>(() => draftFromPart(part, tc.contract.agreement_text))
  const [busy, setBusy] = useState(false)
  const [visaPremie, setVisaPremie] = useState(false)
  const sparande = useDelSparande(() => {
    setVisaPremie(false)
    onSaved()
  })
  useEffect(() => {
    setDraft(draftFromPart(part, tc.contract.agreement_text))
  }, [part, tc.contract.agreement_text])
  const prefilled = !part.agreed_station_counts && Object.keys(draft.agreed_station_counts).length > 0
  const set = <K extends keyof PartDraft>(k: K, v: PartDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  // Prismodell och pris påverkar premien: samma konsekvens och väg som Ny del
  const price = parsePrice(draft.unit_price)
  const newPrice = draft.pricing_model === 'none' ? null : price
  const oldPrice = part.pricing_model === 'none' || part.unit_price == null ? null : Number(part.unit_price)
  const premiumChanged = draft.pricing_model !== part.pricing_model || newPrice !== oldPrice
  const underlag = premieUnderlag({ tc, lines: premie.lines, premiumEvents: premie.premiumEvents, nextPeriodStart: premie.nextPeriodStart })
  const createRow = draft.pricing_model !== 'none' && !part.carrier_item_id
  const plan =
    premiumChanged && (newPrice == null || Number.isFinite(newPrice))
      ? planPartChange({
          premiumBefore: underlag.premiumBefore,
          rows: underlag.premiumRows,
          partsBefore: underlag.partsBefore,
          partsAfter: underlag.partsBefore.map((pp) =>
            pp.id === part.id
              ? { ...pp, pricing_model: draft.pricing_model, unit_price: newPrice, carrier_item_id: pp.carrier_item_id ?? (createRow ? NEW_PART_ROW : null) }
              : pp
          ),
        })
      : null
  const premieHinder = [...underlagHinder(underlag, premie.lines), ...sparHinder(plan, premie.isAdmin, underlag.effectiveFrom)]

  const ovrigaFalt = () => ({
    name: draft.name.trim(),
    position: draft.position.trim() || null,
    visit_frequency: draft.visit_frequency || null,
    visits_per_year: draft.visits_per_year ? Number(draft.visits_per_year) : draft.visit_frequency ? VISITS_PER_YEAR_BY_FREQUENCY[draft.visit_frequency] ?? null : null,
    price_list_id: draft.price_list_id || null,
    invoice_reference: draft.invoice_reference.trim() || null,
    contact_person: draft.contact_person.trim() || null,
    contact_email: draft.contact_email.trim() || null,
    contact_phone: draft.contact_phone.trim() || null,
    agreed_station_counts: Object.keys(draft.agreed_station_counts).length > 0 ? draft.agreed_station_counts : null,
  })

  const sparaPremie = () => {
    if (!plan || !underlag.carrier) return
    const requestId = ContractPartWizardService.newRequestId()
    const falt = ovrigaFalt()
    const input = {
      contractId: tc.contract.id,
      carrier: carrierRow(underlag.carrier),
      partId: part.id,
      label: partLabel({ position: falt.position, name: falt.name }),
      createRow,
      pricing_model: draft.pricing_model,
      unit_price: newPrice,
      plan,
      effectiveFrom: underlag.effectiveFrom,
    }
    return sparande.kor(async () => {
      await ContractPartsService.update(part.id, falt)
      PriceListService.clearPartPriceListCache()
      await ContractPartWizardService.changePartPrice(requestId, input)
    }, 'Delen sparad')
  }

  const save = async () => {
    if (!draft.name.trim()) {
      toast.error('Delen behöver ett namn')
      return
    }
    if (price != null && !Number.isFinite(price)) {
      toast.error('Priset måste vara ett tal')
      return
    }
    if (premiumChanged) {
      setVisaPremie(true)
      return
    }
    setBusy(true)
    try {
      // Prismodell och pris sparas bara via sparaPremie (samma väg som Ny del)
      await ContractPartsService.update(part.id, ovrigaFalt())
      PriceListService.clearPartPriceListCache()
      toast.success('Delen sparad')
      onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara delen')
    } finally {
      setBusy(false)
    }
  }

  const id = `del-${part.id}`
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik={`Inställningar för ${partLabel(part)}`}>
        <p className="text-xs text-slate-500 pb-1">Ett tomt fält ärvs från avtalet. Enheterna i delen ärver från delen.</p>
        <div>
          <FaltRad etikett="Position" htmlFor={`${id}-pos`} hjalp={DEL_HJALP.position}>
            <input id={`${id}-pos`} className={FALT_KOMPAKT} value={draft.position} onChange={(e) => set('position', e.target.value)} />
          </FaltRad>
          <FaltRad etikett="Namn" htmlFor={`${id}-namn`} hjalp={DEL_HJALP.namn}>
            <input id={`${id}-namn`} className={FALT_KOMPAKT} value={draft.name} onChange={(e) => set('name', e.target.value)} />
          </FaltRad>
          <FaltRad etikett="Prismodell" htmlFor={`${id}-modell`} hjalp={DEL_HJALP.prismodell}>
            <select id={`${id}-modell`} className={FALT_KOMPAKT} value={draft.pricing_model} onChange={(e) => set('pricing_model', e.target.value as PricingModel)}>
              <option value="fixed">Fast pris per år</option>
              <option value="per_unit">Pris per enhet och år</option>
              <option value="none">Ingen egen premie</option>
            </select>
          </FaltRad>
          <FaltRad etikett={draft.pricing_model === 'per_unit' ? 'Pris per enhet och år (kr)' : 'Pris per år (kr)'} htmlFor={`${id}-pris`} hjalp={DEL_HJALP.pris}>
            <input
              id={`${id}-pris`}
              className={`${FALT_KOMPAKT} tabular-nums`}
              inputMode="decimal"
              disabled={draft.pricing_model === 'none'}
              value={draft.unit_price}
              onChange={(e) => set('unit_price', e.target.value)}
            />
          </FaltRad>
          <FaltRad etikett="Takt" kalla={draft.visit_frequency ? 'eget värde' : 'ärvd från avtalet'} htmlFor={`${id}-takt`} hjalp={DEL_HJALP.takt}>
            <select
              id={`${id}-takt`}
              className={FALT_KOMPAKT}
              value={draft.visit_frequency}
              onChange={(e) => setDraft((d) => ({ ...d, visit_frequency: e.target.value, visits_per_year: '' }))}
            >
              <option value="">Som avtalet</option>
              {FREQ_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {VISIT_FREQUENCY_LABEL[f]}
                </option>
              ))}
            </select>
          </FaltRad>
          <FaltRad etikett="Prislista" kalla={draft.price_list_id ? 'eget värde' : 'ärvd från avtalet'} htmlFor={`${id}-lista`} hjalp={DEL_HJALP.prislista}>
            <select id={`${id}-lista`} className={FALT_KOMPAKT} value={draft.price_list_id} onChange={(e) => set('price_list_id', e.target.value)}>
              <option value="">Som avtalet</option>
              {priceLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </FaltRad>
          <FaltRad etikett="Er referens" kalla={draft.invoice_reference ? 'eget värde' : 'ärvd från avtalet'} htmlFor={`${id}-ref`} hjalp={DEL_HJALP.erReferens}>
            <input id={`${id}-ref`} className={FALT_KOMPAKT} value={draft.invoice_reference} onChange={(e) => set('invoice_reference', e.target.value)} />
          </FaltRad>
          <FaltRad etikett="Kontaktperson" kalla={draft.contact_person ? 'eget värde' : 'ärvd från kunden'} htmlFor={`${id}-kontakt`} hjalp={DEL_HJALP.kontakt}>
            <input id={`${id}-kontakt`} className={FALT_KOMPAKT} value={draft.contact_person} onChange={(e) => set('contact_person', e.target.value)} />
          </FaltRad>
          <FaltRad etikett="E-post" htmlFor={`${id}-epost`} hjalp={DEL_HJALP.epost}>
            <input id={`${id}-epost`} type="email" className={FALT_KOMPAKT} value={draft.contact_email} onChange={(e) => set('contact_email', e.target.value)} />
          </FaltRad>
          <FaltRad etikett="Telefon" htmlFor={`${id}-tel`} hjalp={DEL_HJALP.telefon}>
            <input id={`${id}-tel`} type="tel" className={FALT_KOMPAKT} value={draft.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} />
          </FaltRad>
        </div>
      </Sektion>
      <Sektion rubrik="Avtalat antal stationer" hjalp={DEL_HJALP.avtalatAntal}>
        {prefilled && <p className="text-xs text-amber-400 pb-1">Förifyllt ur avtalstexten. Kontrollera och spara.</p>}
        <AgreedCountsEditor idPrefix={`${id}-antal`} value={draft.agreed_station_counts} onChange={(v) => set('agreed_station_counts', v)} />
        <AvtalatMotPaPlats agreed={draft.agreed_station_counts} onSite={onSite} />
      </Sektion>
      <div className="-mt-4">
        {visaPremie && premiumChanged ? (
          <PremieAndring
            rubrik="Priset ändrar premien"
            plan={plan}
            effectiveFrom={underlag.effectiveFrom}
            hinder={premieHinder}
            busy={sparande.busy}
            stegTvaFel={sparande.stegTva?.fel ?? null}
            onAvbryt={() => {
              if (sparande.stegTva) onSaved()
              sparande.nollstall()
              setVisaPremie(false)
            }}
            onSpara={() => void sparaPremie()}
            onForsokIgen={() => void sparande.forsokIgen()}
          />
        ) : (
          <button type="button" disabled={busy} onClick={() => void save()} className={`${SPARA_KOMPAKT} w-full sm:w-auto px-5`}>
            {busy ? 'Sparar' : premiumChanged ? 'Visa vad som ändras' : 'Spara delen'}
          </button>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Enhet

export function UnitSettings({
  tc,
  unit,
  customer,
  agreedCounts,
  onSite,
  onSaved,
  premie,
}: {
  tc: TreeContract
  unit: TreeUnit
  premie: PremieProps
  customer: RecordCustomer | null
  /** contract_sites.agreed_station_counts för enhetens rad */
  agreedCounts: AgreedStationCounts | null
  /** Aktiva stationer per typ på enheten, null innan de är räknade */
  onSite: OnSiteByType | null
  onSaved: () => void
}) {
  const [reloadKey, setReloadKey] = useState(0)
  const { value: eff } = useUnitEffective(unit.unitId, tc.contract.id, reloadKey)
  const priceLists = usePriceLists()
  const listName = useMemo(() => new Map(priceLists.map((l) => [l.id, l.name])), [priceLists])
  const partName = eff?.part_name ? (eff.part_position ? `Pos. ${eff.part_position}` : eff.part_name) : null
  const hasParent = !!customer?.parent_customer_id

  const [partId, setPartId] = useState(unit.partId ?? '')
  const [mode, setMode] = useState<'inspection' | 'on_demand'>(unit.serviceMode)
  const [freq, setFreq] = useState(unit.visitFrequency ?? '')
  const [ref, setRef] = useState(customer?.billing_reference ?? '')
  const [priceList, setPriceList] = useState(customer?.price_list_id ?? '')
  const [counts, setCounts] = useState<AgreedStationCounts>(() => agreedCounts ?? countsFromText(customer?.agreement_text))
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    setPartId(unit.partId ?? '')
    setMode(unit.serviceMode)
    setFreq(unit.visitFrequency ?? '')
  }, [unit])
  useEffect(() => {
    setRef(customer?.billing_reference ?? '')
    setPriceList(customer?.price_list_id ?? '')
  }, [customer])
  useEffect(() => {
    setCounts(agreedCounts ?? countsFromText(customer?.agreement_text))
  }, [agreedCounts, customer?.agreement_text])

  const siteId = unit.contractSiteId

  // Byte av del påverkar premie och andelar: samma konsekvens och väg som Ny del
  const [visaFlytt, setVisaFlytt] = useState(false)
  const flyttSparande = useDelSparande(() => {
    setVisaFlytt(false)
    PriceListService.clearPartPriceListCache()
    setReloadKey((k) => k + 1)
    onSaved()
  })
  const flyttas = partId !== (unit.partId ?? '')
  const underlag = premieUnderlag({ tc, lines: premie.lines, premiumEvents: premie.premiumEvents, nextPeriodStart: premie.nextPeriodStart })
  const flyttPlan = flyttas
    ? planPartChange({
        premiumBefore: underlag.premiumBefore,
        rows: underlag.premiumRows,
        partsBefore: underlag.partsBefore,
        partsAfter: medFlytt(underlag.partsBefore, unit.partId, partId || null),
      })
    : null
  const flyttHinder = [...underlagHinder(underlag, premie.lines), ...sparHinder(flyttPlan, premie.isAdmin, underlag.effectiveFrom)]
  const tillNamn = (() => {
    const tp = tc.parts.find((x) => x.part.id === partId)
    return tp ? partLabel(tp.part) : 'avrop'
  })()
  const sparaFlytt = () => {
    if (!flyttPlan || !siteId) return
    const requestId = ContractPartWizardService.newRequestId()
    const input = {
      contractId: tc.contract.id,
      contractSiteId: siteId,
      toPartId: partId || null,
      unitName: unit.name,
      toLabel: tillNamn,
      plan: flyttPlan,
      effectiveFrom: underlag.effectiveFrom,
    }
    return flyttSparande.kor(() => ContractPartWizardService.moveUnit(requestId, input), 'Enheten flyttad')
  }

  const run = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key)
    try {
      await fn()
      PriceListService.clearPartPriceListCache()
      toast.success(ok)
      setReloadKey((k) => k + 1)
      onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara')
    } finally {
      setBusy(null)
    }
  }

  const id = `enhet-${unit.unitId}`
  const sparaKnapp = (key: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy != null}
      className={SPARA_KOMPAKT}
    >
      {busy === key ? 'Sparar' : 'Spara'}
    </button>
  )

  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik={`Inställningar för ${unit.name}`}>
        <p className="text-xs text-slate-500 pb-1">Ett tomt fält ärvs i ordningen enhet, del, avtal, kund.</p>
        {!siteId && (
          <TomText>Enheten omfattas av avtalet utan egen omfattningsrad. Del, takt och avtalat antal sätts när enheten läggs in i avtalets omfattning.</TomText>
        )}

        {siteId && tc.parts.length > 0 && (
          <FaltRad etikett="Del" kalla={unit.partId ? 'eget värde' : 'avrop'} htmlFor={`${id}-del`} hjalp={ENHET_HJALP.del}>
            <div className="flex gap-2">
              <select
                id={`${id}-del`}
                className={FALT_KOMPAKT}
                value={partId}
                disabled={flyttSparande.busy || !!flyttSparande.stegTva}
                onChange={(e) => {
                  setPartId(e.target.value)
                  setVisaFlytt(false)
                }}
              >
                {tc.parts.map((p) => (
                  <option key={p.part.id} value={p.part.id}>
                    {partLabel(p.part)}
                  </option>
                ))}
                <option value="">Avrop</option>
              </select>
              {!visaFlytt && (
                <button
                  type="button"
                  onClick={() => setVisaFlytt(true)}
                  disabled={!flyttas || busy != null}
                  className={SPARA_KOMPAKT}
                >
                  Flytta
                </button>
              )}
            </div>
            {visaFlytt && flyttas && (
              <PremieAndring
                rubrik={`${unit.name} flyttas till ${tillNamn}`}
                plan={flyttPlan}
                effectiveFrom={underlag.effectiveFrom}
                hinder={flyttHinder}
                busy={flyttSparande.busy}
                stegTvaFel={flyttSparande.stegTva?.fel ?? null}
                onAvbryt={() => {
                  if (flyttSparande.stegTva) onSaved()
                  flyttSparande.nollstall()
                  setVisaFlytt(false)
                  setPartId(unit.partId ?? '')
                }}
                onSpara={() => void sparaFlytt()}
                onForsokIgen={() => void flyttSparande.forsokIgen()}
              />
            )}
          </FaltRad>
        )}

        {siteId && (
          <FaltRad etikett="Takt" kalla={kallText(eff?.visit_frequency.source, 'enhet', partName)} htmlFor={`${id}-takt`} hjalp={ENHET_HJALP.takt}>
            <div className="flex flex-col sm:flex-row gap-2">
              <select id={`${id}-lage`} aria-label="Läge" className={FALT_KOMPAKT} value={mode} onChange={(e) => setMode(e.target.value as 'inspection' | 'on_demand')}>
                <option value="inspection">Kontroller enligt takt</option>
                <option value="on_demand">Vid behov (avrop)</option>
              </select>
              <select id={`${id}-takt`} className={FALT_KOMPAKT} disabled={mode === 'on_demand'} value={freq} onChange={(e) => setFreq(e.target.value)}>
                <option value="">Ärvs</option>
                {FREQ_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {VISIT_FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </select>
              {sparaKnapp('takt', () =>
                void run(
                  'takt',
                  () =>
                    ContractScopeService.setSiteVisitPlan(
                      tc.contract.id,
                      siteId,
                      { serviceMode: mode, frequency: freq || null, visitsPerYear: freq ? VISITS_PER_YEAR_BY_FREQUENCY[freq] ?? null : null },
                      unit.name
                    ),
                  'Takten sparad'
                )
              )}
            </div>
          </FaltRad>
        )}

        <FaltRad etikett="Er referens" kalla={kallText(eff?.billing_reference.source, 'enhet', partName)} htmlFor={`${id}-ref`} hjalp={ENHET_HJALP.erReferens}>
          <div className="flex gap-2">
            <input
              id={`${id}-ref`}
              className={FALT_KOMPAKT}
              value={ref}
              placeholder={eff?.billing_reference.source && eff.billing_reference.source !== 'enhet' ? eff.billing_reference.value ?? '' : ''}
              onChange={(e) => setRef(e.target.value)}
            />
            {sparaKnapp('ref', () =>
              void run(
                'ref',
                () => ContractScopeService.setUnitBillingReference(unit.unitId, ref, { contractId: tc.contract.id, unitName: unit.name }),
                'Referensen sparad'
              )
            )}
          </div>
        </FaltRad>

        <FaltRad etikett="Kontakt" kalla={kallText(eff?.contact_person.source, 'enhet', partName)} hjalp={ENHET_HJALP.kontakt}>
          <p className="text-sm text-slate-200 min-h-[44px] sm:min-h-[36px] flex items-center">
            {[eff?.contact_person.value, eff?.contact_email.value, eff?.contact_phone.value].filter(Boolean).join(', ') || 'saknas'}
          </p>
        </FaltRad>

        {hasParent ? (
          <FaltRad etikett="Prislista" kalla={kallText(eff?.price_list_id.source, 'enhet', partName)} htmlFor={`${id}-lista`} hjalp={ENHET_HJALP.prislista}>
            <div className="flex gap-2">
              <select id={`${id}-lista`} className={FALT_KOMPAKT} value={priceList} onChange={(e) => setPriceList(e.target.value)}>
                <option value="">Ärvs</option>
                {priceLists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              {sparaKnapp('lista', () =>
                void run(
                  'lista',
                  async () => {
                    const { error } = await supabase.from('customers').update({ price_list_id: priceList || null }).eq('id', unit.unitId)
                    if (error) throw new Error(`Kunde inte spara prislistan: ${error.message}`)
                  },
                  'Prislistan sparad'
                )
              )}
            </div>
            {eff?.price_list_id.source && ['avtal', 'del'].includes(eff.price_list_id.source) && (
              <p className="text-xs text-slate-500 pt-1">
                Gäller nu: {listName.get(eff.price_list_id.value ?? '') ?? 'prislistan'} ({kallText(eff.price_list_id.source, 'enhet', partName)}). Avtalets och delens lista går före enhetens.
              </p>
            )}
          </FaltRad>
        ) : (
          <FaltRad etikett="Prislista" kalla={kallText(eff?.price_list_id.source, 'enhet', partName)} hjalp={ENHET_HJALP.prislista}>
            <p className="text-sm text-slate-200 min-h-[44px] sm:min-h-[36px] flex items-center">{listName.get(eff?.price_list_id.value ?? '') ?? 'ingen'}</p>
          </FaltRad>
        )}
      </Sektion>

      {siteId && (
        <>
          <Sektion rubrik="Avtalat antal stationer" hjalp={ENHET_HJALP.avtalatAntal}>
            <p className="text-xs text-slate-500 pb-1">
              {agreedCounts ? 'eget värde' : eff?.agreed_station_counts.source === 'del' ? `ärvs från ${partName ?? 'delen'} tills du sparar` : 'Förifyllt ur avtalstexten när den anger antal. Kontrollera och spara.'}
            </p>
            <AgreedCountsEditor idPrefix={`${id}-antal`} value={counts} onChange={setCounts} />
            <AvtalatMotPaPlats agreed={counts} onSite={onSite} />
          </Sektion>
          <div className="-mt-4">
            <button
              type="button"
              disabled={busy != null}
              onClick={() =>
                void run(
                  'antal',
                  async () => {
                    const { error } = await supabase
                      .from('contract_sites')
                      .update({ agreed_station_counts: Object.keys(counts).length > 0 ? counts : null } as never)
                      .eq('id', siteId)
                    if (error) throw new Error(`Kunde inte spara avtalat antal: ${error.message}`)
                  },
                  'Avtalat antal sparat'
                )
              }
              className={`${SPARA_KOMPAKT} w-full sm:w-auto px-5`}
            >
              {busy === 'antal' ? 'Sparar' : 'Spara avtalat antal'}
            </button>
          </div>
        </>
      )}

      {siteId && !tc.contract.terminated_at && (
        <EnhetUppsagning tc={tc} unit={unit} onSaved={() => { setReloadKey((k) => k + 1); onSaved() }} />
      )}
    </div>
  )
}

/**
 * Uppsägning av en enskild enhet (docs/avetablering/PLAN.md). Knappen är
 * gråad när enheten ingår i en fast premie med flera enheter. Konsekvensen
 * visas i rutan före bekräftelsen.
 */
function EnhetUppsagning({ tc, unit, onSaved }: { tc: TreeContract; unit: TreeUnit; onSaved: () => void }) {
  const [oppen, setOppen] = useState(false)
  const [angrar, setAngrar] = useState(false)
  const del = unit.partId ? tc.parts.find((p) => p.part.id === unit.partId) ?? null : null
  const iSammaDel = (del ? del.units : tc.units.filter((u) => !u.partId)).filter((u) => !u.activeTo && u.serviceMode !== 'on_demand').length
  const regel = siteTerminability({
    part: del ? { id: del.part.id, pricing_model: del.part.pricing_model, unit_price: del.part.unit_price } : null,
    serviceMode: unit.serviceMode,
    sitesInPart: Math.max(1, iSammaDel),
  })

  const angra = async () => {
    setAngrar(true)
    try {
      const res = await angraUppsagdEnhet(tc.contract.id, unit.unitId, unit.name)
      if (!res.found) {
        toast.error('Uppsägningen gjordes före avetableringen och kan inte ångras här. Öppna enheten i avtalskartan.')
        return
      }
      if (res.premiumError) toast.error(`Uppsägningen är ångrad men premien kunde inte återställas (${res.premiumError}).`, { duration: 10000 })
      toast.success(`Uppsägningen av ${unit.name} är ångrad`)
      onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte ångra uppsägningen')
    } finally {
      setAngrar(false)
    }
  }

  return (
    <Sektion rubrik="Uppsägning" hjalp={ENHET_HJALP.uppsagning}>
      {unit.activeTo ? (
        <>
          <p className="text-sm text-slate-200"><StatusPunkt ton="gul">Uppsagd, ingår i avtalet till och med {unit.activeTo}</StatusPunkt></p>
          <div className="pt-2">
            <button type="button" onClick={() => void angra()} disabled={angrar} className={`${SEKUNDAR_KOMPAKT} w-full sm:w-auto`}>
              {angrar ? 'Ångrar' : 'Ångra uppsägningen'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-slate-500 pb-1">
            Sista dagen räknas fram ur avtalets bindnings- och uppsägningstid. Besök efter den tas bort och avetableringen bokas. Avtalet och övriga enheter löper vidare.
          </p>
          <button
            type="button"
            onClick={() => setOppen(true)}
            disabled={!regel.allowed}
            className={`${SEKUNDAR_KOMPAKT} w-full sm:w-auto`}
          >
            Säg upp enheten
          </button>
          {!regel.allowed && regel.reason && <p className="text-xs text-slate-400 pt-1">{regel.reason}</p>}
          {oppen && (
            <SagUppEnhetModal
              isOpen
              contractId={tc.contract.id}
              contractName={contractDisplayName(tc.contract)}
              siteCustomerId={unit.unitId}
              unitName={unit.name}
              onClose={() => setOppen(false)}
              onDone={onSaved}
            />
          )}
        </>
      )}
    </Sektion>
  )
}

export function AvropSettings({ tc }: { tc: TreeContract }) {
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik="Avrop">
        <p className="text-sm text-slate-400">
          Avropet har inga egna inställningar. Enheterna på avrop följer avtalets prislista och referens, och ändras per enhet. {tc.avrop.length > 0 ? 'Välj en enhet i trädet.' : ''}
        </p>
      </Sektion>
    </div>
  )
}
