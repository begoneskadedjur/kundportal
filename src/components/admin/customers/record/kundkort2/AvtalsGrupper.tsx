// src/components/admin/customers/record/kundkort2/AvtalsGrupper.tsx
// Avtalets åtta inställningsgrupper i nya kundkortets stil (3.160.0).
// Utbrutna ur gamla avtalskartans ContractSettingsDrawer: samma fält, samma
// texter och samma skrivningar (AvtalsInstallningar står för dem), men med
// kundkortets Falt, FALT_KOMPAKT och gröna Spara i stället för panelens toner och
// pappret. De delade sektionerna (§ 6 Premie, prisjusteringen, avtalsåret,
// tilläggens täckning och faktureringsgrupper, schemat ur uppföljningen)
// används som de är; § 6 får kundkortets toner via KUNDKORT_INK.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { Icon } from '../../../../icons/Icon'
import {
  VISIT_FREQUENCY_LABEL,
  customerRowName,
  formatDateSv,
  formatKr,
  type CustomerRecordData,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
} from '../../../../../hooks/useCustomerRecord'
import type { CaseBillingItemWithRelations } from '../../../../../types/caseBilling'
import type { AddonBrick } from '../../../../../types/addonStations'
import type { FrameworkAgreement } from '../../../../../services/contractScopeService'
import type { AdhocInvoiceGrouping } from '../../../../../services/customerBillingService'
import type { ContractReviewInfo } from '../../../../../services/contractReviewService'
import ScheduleFromFollowupPanel from '../ScheduleFromFollowupPanel'
import ContractPremiumSection, { type PremiumPlanEntry } from '../ContractPremiumSection'
import { ContractIndexSettingsPanel, ContractPriceCorrection, type useContractIndexStatus } from '../ContractIndexPanels'
import { termWatch } from '../ContractTermSection'
import type { AvropCatalog, AvropService } from '../ContractPriceListSection'
import { billingModelOf, isAddonLabourLine, MODEL_LABEL, siteOf, type BillingModel } from '../ContractEquipmentSection'
import type { ContractContent } from '../ContractContentSection'
import ContractBillingModePanel from '../ContractBillingModePanel'
import TillaggBeslutas from './TillaggBeslutas'
import AddonCoveragePanel from '../AddonCoveragePanel'
import AddonBillingGroupsPanel from '../AddonBillingGroupsPanel'
import type { ContractFollowup, UnitFollowup } from '../contractFollowup'
import DateField from '../../../../ui/DateField'
import { FALT_KOMPAKT, KUNDKORT_INK, LANK, SEKUNDAR_KOMPAKT, SPARA_KOMPAKT, TEXTFALT } from './styles'
import { synligaTjanster } from '../kundkort3/avtal/innehall'
import { Falt, MedTips, StatusPunkt } from './ui'
import { AVTAL_HJALP } from './installningarHjalp'

type RenewalMode = 'rolling' | 'fixed' | 'option'

/** Allt grupperna läser och skriver. Skrivningarna kommer från AvtalsInstallningar. */
export interface GruppData {
  contract: RecordContract
  root: RecordCustomer
  contentReloadKey: number
  // Avtalet
  contractTypes: string[]
  frameworks: FrameworkAgreement[]
  staff: { id: string; name: string; email?: string | null }[]
  oneflowUrl: string | null
  onChangeType: (typeName: string) => void
  onSaveDisplayName: (name: string | null) => Promise<void>
  onEditSignedAt: () => void
  onSetFramework: (frameworkId: string | null) => Promise<void>
  onCreateFramework: (name: string) => Promise<void>
  onSyncFramework: () => Promise<void>
  onSaveSalesPerson: (name: string | null) => Promise<void>
  onSaveAccountManager: (name: string | null, email: string | null) => Promise<void>
  // Omfattning
  scope: RecordContractSite[]
  customerById: Map<string, RecordCustomer>
  isSingleSite: boolean
  isUnitContract: boolean
  onClearCoversAll: () => void
  onEndCoverage: (cs: RecordContractSite) => void
  onAddUnits: () => void
  onSaveAgreementText: (text: string | null) => Promise<void>
  // Prislista
  priceListLabel: string | null
  avrop: { catalog: AvropCatalog; loading: boolean }
  onEditPriceList: () => void
  // Uppföljning
  followup: ContractFollowup
  onEditFrequency: () => void
  onEditSitePlan: (unit: UnitFollowup) => void
  onChanged: () => void | Promise<void>
  // Innehåll och utrustning
  content: ContractContent
  contentLoading: boolean
  bricks: AddonBrick[]
  unitNameOf: (unitId: string) => string
  onEditContent: () => void
  onChangeLineModel: (item: CaseBillingItemWithRelations, model: BillingModel) => Promise<void>
  onChangeLineShare: (item: CaseBillingItemWithRelations, share: number | null) => Promise<void>
  onDecideBricks: (bricks: AddonBrick[], zone: 'premium' | 'equipment') => void
  canApprove: boolean
  onBillingModeChanged: () => void | Promise<void>
  // Fakturering
  premiumEvents: CustomerRecordData['premiumEvents']
  annualInForce: number | null
  invoiceMode: 'per_contract' | 'consolidated'
  planEntries: PremiumPlanEntry[]
  handEditedIds: ReadonlySet<string>
  indexStatus: ReturnType<typeof useContractIndexStatus>
  review: ContractReviewInfo | null
  focusAnchor: boolean
  adhoc: { customerId: string; value: AdhocInvoiceGrouping; canEdit: boolean } | null
  onLinkFortnox: (period: { periodStart: string; periodEnd: string; expectedSubtotal: number | null; kind?: string }) => void
  onSavePremium: (input: { annualValue: number | null; billingFrequency: string | null; billingAnchorMonth: number | null }) => Promise<void>
  onConfirmPremium: () => Promise<void>
  onAddPremiumEvent: (input: { eventType: 'step_up' | 'indexation' | 'adjustment'; effectiveFrom: string; annualValue: number; note: string | null }) => Promise<void>
  onPriceCorrected: () => void | Promise<void>
  onMarkReviewed: () => Promise<void>
  onOpenPlan: () => void
  // Referenser
  coveredLocations: RecordCustomer[]
  onSaveInvoiceReference: (input: { invoiceReference: string | null; diaryNumber: string | null }) => Promise<void>
  onSaveUnitReference: (unit: RecordCustomer, code: string | null) => Promise<void>
  // Löptid
  onSaveTerm: (input: { startDate: string | null; endDate: string | null; noticePeriodMonths: number | null }) => Promise<void>
  onSaveRenewal: (input: { renewalMode: RenewalMode; optionUntil: string | null; optionDecisionDeadline: string | null; reminderDays: number | null }) => Promise<void>
  onExerciseOption: () => Promise<void>
  onTerminate?: () => void
  onReactivate?: () => void
  onDelete?: () => void
  /**
   * Kundkort 3: tilläggsstationer att besluta beslutas under Stationer och
   * tillägg. Innehåll visar då antalet och länken dit i stället för listan.
   */
  onOppnaBeslut?: () => void
}

// ---------------------------------------------------------------------------
// Småbitar

/** Underrubrik inne i en grupp, med valfri (i) efter */
function Under({ children, hjalp }: { children: ReactNode; hjalp?: string }) {
  const rubrik = <h4 className="text-[10.5px] font-bold uppercase tracking-[.12em] text-slate-500">{children}</h4>
  return (
    <div className="pt-5 pb-1">
      <MedTips hjalp={hjalp} etikett={typeof children === 'string' ? children : undefined}>
        {rubrik}
      </MedTips>
    </div>
  )
}

function Hjalp({ children }: { children: ReactNode }) {
  return <p className="text-xs text-slate-500 pt-1">{children}</p>
}

/** Rad med text till vänster och en åtgärd till höger, kundkortets radhöjd */
function Rad({ children, atgard }: { children: ReactNode; atgard?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 min-h-[44px] py-1.5 border-b border-slate-800/70 last:border-b-0 text-sm">
      <div className="min-w-0 flex-1">{children}</div>
      {atgard && <div className="shrink-0">{atgard}</div>}
    </div>
  )
}

function SparKnapp({ busy, onClick, children = 'Spara', disabled }: { busy: boolean; onClick: () => void; children?: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} className={SPARA_KOMPAKT}>
      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
      {busy ? 'Sparar' : children}
    </button>
  )
}

/**
 * Personalväljare: aldrig fritext (21 namnvarianter hade uppstått i avtalen
 * mot 12 i registret). Tomt val = ärv från kundkortet.
 */
function StaffSelect({
  id,
  value,
  fallback,
  staff,
  onSave,
}: {
  id: string
  value: string | null
  fallback: string | null
  staff: { id: string; name: string }[]
  onSave: (name: string | null) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const names = staff.map((s) => s.name)
  // Ett namn som inte längre finns i registret måste ändå gå att visa
  const options = value && !names.includes(value) ? [value, ...names] : names
  const change = async (next: string) => {
    setSaving(true)
    try {
      await onSave(next || null)
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <select id={id} value={value ?? ''} onChange={(e) => void change(e.target.value)} disabled={saving} className={`${FALT_KOMPAKT} disabled:opacity-60`}>
        <option value="">{fallback ? `Som kundkortet: ${fallback}` : 'Inte angett'}</option>
        {options.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      {!value && fallback && <Hjalp>Ärvs från kundkortet tills avtalet får ett eget namn.</Hjalp>}
    </>
  )
}

// ---------------------------------------------------------------------------
// Avtalet

export function AvtaletGrupp({ d }: { d: GruppData }) {
  const c = d.contract
  const displayName = (c as { display_name?: string | null }).display_name ?? null
  const [nameDraft, setNameDraft] = useState(displayName ?? '')
  useEffect(() => {
    setNameDraft(displayName ?? '')
  }, [c.id, displayName])
  const id = `avtalet-${c.id}`
  return (
    <div>
      <Falt etikett="Avtalets namn" htmlFor={`${id}-namn`} hjalp={AVTAL_HJALP.namn}>
        <input
          id={`${id}-namn`}
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={() => {
            const clean = nameDraft.trim() || null
            if (clean !== displayName) void d.onSaveDisplayName(clean)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          placeholder={c.label ?? c.contract_type ?? 'Skadedjursavtal generell'}
          className={FALT_KOMPAKT}
        />
        <Hjalp>Visas i kundlistan, i rubriken och på fakturaraden. Tomt ger avtalstypen.</Hjalp>
      </Falt>

      {/* Ramavtal: § 2, referens och § 8 skrivs en gång och ärvs.
          Avvikelser lagras uttryckligen (framework_overrides). */}
      <Falt etikett="Ramavtal" htmlFor={`${id}-ram`} hjalp={AVTAL_HJALP.ramavtal}>
        <select id={`${id}-ram`} value={c.framework_id ?? ''} onChange={(e) => void d.onSetFramework(e.target.value || null)} className={FALT_KOMPAKT}>
          <option value="">Inget ramavtal, egna värden</option>
          {d.frameworks.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
              {f.diary_number && f.diary_number !== f.name ? ` · ${f.diary_number}` : ''}
            </option>
          ))}
        </select>
        {c.framework_id ? (
          <Hjalp>
            Prislista, löptid, option, referens och rytm ärvs.
            {(c.framework_overrides ?? []).length > 0
              ? ` ${c.framework_overrides!.length} fält avviker: ${c.framework_overrides!.join(', ')}.`
              : ' Inga avvikelser.'}{' '}
            <button type="button" onClick={() => void d.onSyncFramework()} className="text-[#20c58f] hover:text-[#5eead4] underline decoration-dotted">
              skriv avtalets värden till ramavtalet
            </button>
            , så följer de andra avtalen.
          </Hjalp>
        ) : (
          <Hjalp>
            Flera avtal på samma upphandling?{' '}
            <button
              type="button"
              onClick={() => {
                const name = window.prompt('Ramavtalets namn', c.diary_number ?? '')
                if (name != null && name.trim()) void d.onCreateFramework(name.trim())
              }}
              className="text-[#20c58f] hover:text-[#5eead4] underline decoration-dotted"
            >
              skapa ramavtal ur det här avtalet
            </button>
          </Hjalp>
        )}
      </Falt>

      <Falt etikett="Avtalstyp" htmlFor={`${id}-typ`} hjalp={AVTAL_HJALP.avtalstyp}>
        <select
          id={`${id}-typ`}
          value={d.contractTypes.includes(c.label ?? '') ? (c.label as string) : ''}
          onChange={(e) => e.target.value && d.onChangeType(e.target.value)}
          className={FALT_KOMPAKT}
        >
          <option value="">Välj avtalstyp</option>
          {d.contractTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </Falt>

      <Falt etikett="Signerat" hjalp={AVTAL_HJALP.signerat}>
        <div className="flex items-center justify-between gap-3 min-h-[44px] text-sm">
          {c.signed_at ? <span className="text-slate-100 tabular-nums">{formatDateSv(c.signed_at)}</span> : <StatusPunkt ton="gul">inte angett</StatusPunkt>}
          <button type="button" onClick={d.onEditSignedAt} className={LANK}>
            {c.signed_at ? 'Ändra' : 'Ange datum'}
          </button>
        </div>
      </Falt>

      <Falt etikett="Säljare, den som skrivit under för BeGone" htmlFor={`${id}-saljare`} hjalp={AVTAL_HJALP.saljare}>
        <StaffSelect id={`${id}-saljare`} value={c.begone_employee_name ?? null} fallback={d.root.sales_person ?? null} staff={d.staff} onSave={d.onSaveSalesPerson} />
      </Falt>

      <Falt etikett="Kundansvarig" htmlFor={`${id}-ansvarig`} hjalp={AVTAL_HJALP.kundansvarig}>
        <StaffSelect
          id={`${id}-ansvarig`}
          value={c.account_manager_name ?? null}
          fallback={d.root.assigned_account_manager ?? null}
          staff={d.staff}
          onSave={(name) => d.onSaveAccountManager(name, name ? d.staff.find((s) => s.name === name)?.email ?? null : null)}
        />
      </Falt>

      {d.oneflowUrl && (
        <Falt etikett="Oneflow">
          <a href={d.oneflowUrl} target="_blank" rel="noreferrer" className={LANK}>
            Öppna det signerade avtalet
          </a>
        </Falt>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Omfattning

/** Avtalsobjektet (agreement_text): vad som ingår och vad som är installerat */
export function Avtalsobjekt({ text, onSave }: { text: string | null; onSave: (text: string | null) => Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(text ?? '')
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const trimmed = (text ?? '').trim()
  const isLong = trimmed.length > 280
  // Radbrytningar bär strukturen (en rad per anläggning i Oneflow-mallen)
  const shown = expanded || !isLong ? trimmed : trimmed.slice(0, 280).trimEnd() + '…'
  const save = async () => {
    setSaving(true)
    try {
      await onSave(draft)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <Under hjalp={AVTAL_HJALP.avtalsobjekt}>Avtalsobjekt</Under>
        {!editing && (
          <span className="flex items-center gap-3 pt-3">
            {isLong && (
              <button type="button" onClick={() => setExpanded((v) => !v)} className={LANK}>
                {expanded ? 'Visa mindre' : 'Visa hela'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setDraft(text ?? '')
                setEditing(true)
              }}
              className={LANK}
            >
              {trimmed ? 'Redigera' : 'Lägg till'}
            </button>
          </span>
        )}
      </div>
      {editing ? (
        <div className="pt-1">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={7}
            autoFocus
            aria-label="Avtalsobjekt"
            placeholder={
              'Beskriv vad som ingår, t.ex.\n\nAnläggning A, 5 st Aurocon digital fälla, 10 st betade lådor utvändigt, 8 st invändiga kontrollstationer\nAnläggning B, 2 st Aurocon, 4 st utv betade lådor'
            }
            className={TEXTFALT}
          />
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <SparKnapp busy={saving} onClick={() => void save()} />
            <button type="button" onClick={() => setEditing(false)} className={SEKUNDAR_KOMPAKT}>
              Avbryt
            </button>
            <span className="text-xs text-slate-500">En rad per anläggning håller strukturen</span>
          </div>
        </div>
      ) : trimmed ? (
        <p className="text-sm text-slate-300 leading-relaxed pt-1 whitespace-pre-line">{shown}</p>
      ) : (
        <p className="text-sm text-slate-500 pt-1">Inget avtalsobjekt registrerat. Beskriv vad som ingår och vad som är installerat.</p>
      )}
    </div>
  )
}

export function OmfattningGrupp({ d }: { d: GruppData }) {
  const c = d.contract
  return (
    <div>
      {c.covers_all_sites ? (
        <Rad
          atgard={
            <button type="button" onClick={d.onClearCoversAll} className={LANK}>
              Byt till valda enheter
            </button>
          }
        >
          <MedTips hjalp={AVTAL_HJALP.tackerAlla} etikett="Täcker hela verksamheten">
            <span className="text-slate-100">Täcker hela verksamheten, även framtida enheter</span>
          </MedTips>
        </Rad>
      ) : (
        <div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 text-xs text-slate-500 pb-1">
            <MedTips hjalp={AVTAL_HJALP.enheter} etikett="Enheter i avtalet">
              <span>Enhet</span>
            </MedTips>
            <span>Gäller från</span>
            <span />
          </div>
          {d.isUnitContract && (
            <Rad>
              <span className="text-slate-100">{customerRowName(d.customerById.get(c.customer_id ?? '') ?? d.root)}</span>
              <span className="text-slate-500"> · avtalet bor på enheten</span>
            </Rad>
          )}
          {d.scope.map((cs) => {
            const unit = d.customerById.get(cs.customer_id)
            return (
              <div key={cs.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 items-center min-h-[44px] py-1.5 border-b border-slate-800/70 text-sm">
                <span className="text-slate-100 truncate">{unit ? (d.isSingleSite ? unit.company_name : customerRowName(unit)) : 'Okänd enhet'}</span>
                <span className="text-slate-400 tabular-nums">{cs.active_from ?? ''}</span>
                <button type="button" onClick={() => d.onEndCoverage(cs)} className="inline-flex items-center min-h-[44px] px-2 -mx-2 rounded-lg text-sm text-slate-400 hover:text-red-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]">
                  Avsluta täckning
                </button>
              </div>
            )
          })}
          {d.scope.length === 0 && !d.isUnitContract && <p className="text-sm text-slate-500 py-2">Inga enheter ännu.</p>}
        </div>
      )}
      <div className="pt-3">
        <button type="button" onClick={d.onAddUnits} className={SEKUNDAR_KOMPAKT}>
          <Icon name="allman.plus" size={16} />
          Lägg till enheter
        </button>
      </div>
      <Avtalsobjekt text={c.agreement_text ?? null} onSave={d.onSaveAgreementText} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Prislista

function byGroup(services: AvropService[]): [string, AvropService[]][] {
  const map = new Map<string, AvropService[]>()
  for (const s of services) {
    const list = map.get(s.groupName) ?? []
    list.push(s)
    map.set(s.groupName, list)
  }
  return Array.from(map.entries())
}

export function PrislistaGrupp({ d }: { d: GruppData }) {
  const [showQuoted, setShowQuoted] = useState(false)
  const { catalog, loading } = d.avrop
  const { priced, quoted } = catalog
  return (
    <div>
      <Rad
        atgard={
          <button type="button" onClick={d.onEditPriceList} className={LANK}>
            {d.priceListLabel ? 'Byt prislista' : 'Välj prislista'}
          </button>
        }
      >
        <span className="text-slate-100">{d.priceListLabel ?? 'Ingen egen prislista'}</span>
      </Rad>
      <Hjalp>
        {d.priceListLabel
          ? 'Gäller avrop och tillägg per ärende och följer med till fakturan.'
          : 'Utan egen prislista gäller kundens lista eller prisguiden för avrop på avtalets enheter.'}
      </Hjalp>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500 py-3">
          <Loader2 className="w-4 h-4 animate-spin" />
          Hämtar avropspriser
        </p>
      ) : priced.length === 0 && quoted.length === 0 ? (
        <p className="text-sm text-slate-500 py-3">Inga tjänster i listan ännu.</p>
      ) : (
        <>
          {byGroup(priced).map(([group, services]) => (
            <div key={group}>
              <Under>{group}</Under>
              {services.map((s) => (
                <div key={s.serviceId} className="flex items-center justify-between gap-3 min-h-[40px] py-1.5 border-b border-slate-800/70 last:border-b-0 text-sm">
                  <span className="text-slate-200 min-w-0 truncate">{s.name}</span>
                  {(s.price as number) <= 0 ? (
                    <span className="text-slate-500 whitespace-nowrap tabular-nums">ingår · 0 kr</span>
                  ) : (
                    <span className="text-slate-100 font-semibold whitespace-nowrap tabular-nums">{formatKr(s.price as number)}{s.unit === 'timme' ? '/timme' : ''}</span>
                  )}
                </div>
              ))}
            </div>
          ))}
          {priced.length === 0 && d.priceListLabel && <p className="text-sm text-slate-500 py-2">Prislistan har inga tjänstepriser ännu.</p>}

          {/* Övriga tjänster offereras per ärende. Hopfälld: listan är lång. */}
          {quoted.length > 0 && (
            <div className="pt-3 mt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowQuoted((v) => !v)}
                aria-expanded={showQuoted}
                className="w-full flex items-center gap-2 min-h-[44px] text-left text-sm text-slate-300 hover:text-white rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
              >
                <Icon name="allman.chevron" size={16} className={`shrink-0 transition-transform ${showQuoted ? 'rotate-90' : ''}`} />
                <span className="flex-1">Övriga {quoted.length} tjänster, separat offert</span>
                <span className="text-xs text-slate-500">{showQuoted ? 'Dölj' : 'Visa'}</span>
              </button>
              {!showQuoted ? (
                <Hjalp>Prissätts via prisguiden i ärendet och offereras till kunden innan arbetet utförs.</Hjalp>
              ) : (
                <div className="pl-6 pb-1 space-y-2">
                  {byGroup(quoted).map(([group, services]) => (
                    <div key={group}>
                      <div className="text-xs text-slate-500">{group}</div>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                        {services.map((s) => (
                          <span key={s.serviceId} className="text-sm text-slate-400">
                            {s.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Uppföljning

export function UppfoljningGrupp({ d }: { d: GruppData }) {
  const c = d.contract
  return (
    <div>
      <Falt etikett="Förval för avtalet" hjalp={AVTAL_HJALP.forval}>
        <div className="flex items-center justify-between gap-3 min-h-[44px] text-sm">
          {c.visits_per_year ? (
            <span className="text-slate-100">{c.visits_per_year} besök per år</span>
          ) : c.visit_frequency ? (
            <span className="text-slate-100">{VISIT_FREQUENCY_LABEL[c.visit_frequency] ?? c.visit_frequency}</span>
          ) : (
            <StatusPunkt ton="gul">inte angett</StatusPunkt>
          )}
          <button type="button" onClick={d.onEditFrequency} className={LANK}>
            Ändra
          </button>
        </div>
      </Falt>
      {/* Avtalet spawnar besöken: schema per enhet ur rytm och startmånad */}
      <ScheduleFromFollowupPanel contract={c} units={d.followup.units} staff={d.staff} onCreated={d.onChanged} />
      <Under hjalp={AVTAL_HJALP.perEnhet}>Per enhet</Under>
      <div>
        {d.followup.units.map((u) => {
          const unit = d.customerById.get(u.unitId)
          const takt =
            u.serviceMode === 'on_demand'
              ? 'Avrop, inga planerade besök'
              : `Stationskontroll${u.frequency ? ` · ${VISIT_FREQUENCY_LABEL[u.frequency] ?? u.frequency}` : u.visitsPerYear ? ` · ${u.visitsPerYear}/år` : ''}`
          return (
            <Rad
              key={u.unitId}
              atgard={
                <button type="button" onClick={() => d.onEditSitePlan(u)} className={LANK}>
                  Ändra
                </button>
              }
            >
              <div className="text-slate-100 truncate">{unit ? customerRowName(unit) : 'Enhet'}</div>
              <div className="text-xs text-slate-400">
                {takt}
                {u.inherited && <span className="text-slate-500"> · avtalets förval</span>}
              </div>
            </Rad>
          )
        })}
        {d.followup.units.length === 0 && <p className="text-sm text-slate-500 py-2">Inga enheter i omfattningen ännu.</p>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Innehåll och utrustning

const brickKeyOf = (b: AddonBrick) => `${b.unitId}|${b.stationTypeId ?? ''}|${b.model}`

/** Tilläggsstationer som väntar på beslut, med flerval (aldrig förkryssat) */
function AttBesluta({ d, preselectUnitId }: { d: GruppData; preselectUnitId?: string | null }) {
  const { bricks } = d
  // Nollställs när avtalet byts, så ett "Välj alla" aldrig följer med till fel avtal
  const [selected, setSelected] = useState<Set<string>>(new Set())
  useEffect(() => {
    setSelected(new Set())
  }, [d.contract.id])
  const preselectDone = useRef<string | null>(null)
  useEffect(() => {
    if (!preselectUnitId || bricks.length < 2) return
    const key = `${d.contract.id}|${preselectUnitId}`
    if (preselectDone.current === key) return
    const keys = bricks.filter((br) => br.unitId === preselectUnitId).map(brickKeyOf)
    if (keys.length === 0) return
    preselectDone.current = key
    setSelected(new Set(keys))
  }, [d.contract.id, preselectUnitId, bricks])

  if (bricks.length === 0) return null
  const multi = bricks.length > 1
  const chosen = bricks.filter((br) => selected.has(brickKeyOf(br)))
  const stations = chosen.reduce((s, br) => s + br.count, 0)
  return (
    <div className="pb-2">
      <div className="flex items-center justify-between gap-3">
        <StatusPunkt ton="gul">Att besluta · {bricks.length}</StatusPunkt>
        {multi && (
          <button
            type="button"
            onClick={() => setSelected(selected.size === bricks.length ? new Set() : new Set(bricks.map(brickKeyOf)))}
            className={LANK}
          >
            {selected.size === bricks.length ? 'Avmarkera alla' : `Välj alla ${bricks.length}`}
          </button>
        )}
      </div>
      {bricks.map((br) => (
        <div key={brickKeyOf(br)} className="py-2 border-b border-slate-800/70 last:border-b-0">
          <label className="flex items-start gap-2.5 text-sm text-slate-100 cursor-pointer min-h-[32px]">
            {multi && (
              <input
                type="checkbox"
                checked={selected.has(brickKeyOf(br))}
                onChange={(e) => {
                  const next = new Set(selected)
                  if (e.target.checked) next.add(brickKeyOf(br))
                  else next.delete(brickKeyOf(br))
                  setSelected(next)
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 text-[#20c58f] focus:ring-[#20c58f]"
                aria-label={`Välj ${br.count} st ${br.stationTypeName} på ${d.unitNameOf(br.unitId)}`}
              />
            )}
            <span>
              {br.count} st {br.stationTypeName} · {d.unitNameOf(br.unitId)} · {br.model === 'per_month' ? 'per månad' : 'per år'}
            </span>
          </label>
          <div className="flex flex-wrap gap-2 pt-1.5">
            <button type="button" onClick={() => d.onDecideBricks([br], 'premium')} className={SEKUNDAR_KOMPAKT}>
              Lägg till i avtalet
            </button>
            <button type="button" onClick={() => d.onDecideBricks([br], 'equipment')} className={SPARA_KOMPAKT}>
              Tillägg utöver avtalet
            </button>
          </div>
        </div>
      ))}
      {/* Åtgärdsrad för de kryssade: samma två knappar, antal i texten */}
      {multi && selected.size > 0 && (
        <div className="pt-3 mt-1 border-t border-slate-700 flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-300 tabular-nums mr-auto">
            {chosen.length} {chosen.length === 1 ? 'bricka' : 'brickor'} · {stations} stationer
          </span>
          <button type="button" onClick={() => d.onDecideBricks(chosen, 'premium')} className={SEKUNDAR_KOMPAKT}>
            Lägg till i avtalet
          </button>
          <button type="button" onClick={() => d.onDecideBricks(chosen, 'equipment')} className={SPARA_KOMPAKT}>
            Tillägg utöver avtalet
          </button>
        </div>
      )}
    </div>
  )
}

function Andel({ item, onSave }: { item: CaseBillingItemWithRelations; onSave: (item: CaseBillingItemWithRelations, share: number | null) => Promise<void> }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        type="number"
        min={0}
        max={100}
        step={1}
        inputMode="numeric"
        defaultValue={item.premium_share != null ? Math.round(Number(item.premium_share) * 100) : ''}
        placeholder="0"
        onBlur={(e) => {
          const v = e.target.value.trim()
          const pct = v === '' ? null : Number(v)
          const next = pct == null || Number.isNaN(pct) || pct <= 0 ? null : Math.min(100, pct) / 100
          if ((next ?? null) !== (item.premium_share ?? null)) void onSave(item, next)
        }}
        className={`${FALT_KOMPAKT} w-20 text-right tabular-nums`}
        aria-label={`Andel av premien för ${item.service_name ?? item.article_name}`}
      />
      <span className="text-slate-500 text-sm">%</span>
    </span>
  )
}

/** Antalet tilläggsstationer att besluta och länken till där de beslutas */
function BeslutasUnderStationer({ d }: { d: GruppData }) {
  if (d.bricks.length === 0 || !d.onOppnaBeslut) return null
  const stationer = d.bricks.reduce((s, br) => s + br.count, 0)
  return (
    <Rad
      atgard={
        <button type="button" onClick={d.onOppnaBeslut} className={`${LANK} gap-1`}>
          Besluta under Stationer och tillägg
          <Icon name="allman.chevron" size={16} />
        </button>
      }
    >
      <StatusPunkt ton="gul">
        {stationer} {stationer === 1 ? 'tilläggsstation' : 'tilläggsstationer'} att besluta
      </StatusPunkt>
    </Rad>
  )
}

export function InnehallGrupp({ d, preselectUnitId }: { d: GruppData; preselectUnitId?: string | null }) {
  const c = d.contract
  const services = d.content.services
  const articles = d.content.articles
  return (
    <div>
      {d.onOppnaBeslut ? <BeslutasUnderStationer d={d} /> : <AttBesluta d={d} preselectUnitId={preselectUnitId} />}
      <TillaggBeslutas contract={c} canApprove={d.canApprove} onChanged={d.onChanged} />
      {d.contentLoading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500 py-3">
          <Loader2 className="w-4 h-4 animate-spin" />
          Hämtar avtalsinnehåll
        </p>
      ) : (
        <>
          <Under hjalp={AVTAL_HJALP.tjanster}>Tjänster</Under>
          <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_4rem_7rem_10rem] gap-3 text-xs text-slate-500 py-1">
            <span>Rad</span>
            <span className="text-right">Antal</span>
            <span className="flex justify-end">
              <MedTips hjalp={AVTAL_HJALP.pris} etikett="Pris och andel av premien">
                <span>Pris</span>
              </MedTips>
            </span>
            <MedTips hjalp={AVTAL_HJALP.lage} etikett="Läge">
              <span>Läge</span>
            </MedTips>
          </div>
          {synligaTjanster(services).map((s) => {
            const model = billingModelOf(s)
            const site = siteOf(s)
            const isCarrier = !!s.is_premium_carrier
            const isPremiumRow = model === 'premium'
            // Arbetstiden för tilläggen beslutas i "Besluta tillägg", inte här
            const isLabour = isAddonLabourLine(s)
            return (
              <div
                key={s.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_4rem_7rem_10rem] gap-x-3 gap-y-1 items-center min-h-[44px] py-1.5 border-b border-slate-800/70 text-sm"
              >
                <span className="text-slate-100 col-span-2 sm:col-span-1 min-w-0">
                  {isLabour ? `Arbetstid för att hantera tilläggen · ${Number(s.addon_labour_hours ?? 0).toLocaleString('sv-SE')} h` : s.service_name ?? s.article_name}
                  {isCarrier && <span className="text-slate-500"> · avtalstypen</span>}
                  {site && <span className="text-slate-500"> · {d.unitNameOf(site)}</span>}
                </span>
                <span className="text-slate-400 tabular-nums sm:text-right">
                  <span className="sm:hidden text-slate-500">Antal </span>
                  {isCarrier ? 1 : Number(s.quantity ?? 1)}
                </span>
                <span className="text-slate-300 tabular-nums text-right">
                  {/* § 4-rader bär andel av premien, aldrig belopp. Bärande raden är resten. */}
                  {isCarrier ? (
                    <span className="text-slate-500 text-xs">följer § 6.1</span>
                  ) : isPremiumRow ? (
                    <Andel item={s} onSave={d.onChangeLineShare} />
                  ) : (
                    formatKr(Number(s.unit_price ?? 0))
                  )}
                </span>
                <span className="col-span-2 sm:col-span-1">
                  {isCarrier ? (
                    <span className="text-slate-500 text-xs">Ingår i premien</span>
                  ) : isLabour ? (
                    <span className="text-slate-400 text-xs">per år</span>
                  ) : (
                    <select
                      value={model}
                      onChange={(e) => void d.onChangeLineModel(s, e.target.value as BillingModel)}
                      className={FALT_KOMPAKT}
                      aria-label={`Läge för ${s.service_name ?? s.article_name}`}
                    >
                      {(Object.keys(MODEL_LABEL) as BillingModel[]).map((m) => (
                        <option key={m} value={m}>
                          {MODEL_LABEL[m]}
                        </option>
                      ))}
                    </select>
                  )}
                </span>
              </div>
            )
          })}
          {services.length === 0 && <p className="text-sm text-slate-500 py-2">Inga tjänster ännu. Öppna redigeraren.</p>}

          <Under hjalp={AVTAL_HJALP.internKostnad}>Intern kostnad</Under>
          {articles.map((a) => (
            <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 items-center min-h-[44px] py-1.5 border-b border-slate-800/70 text-sm">
              <span className="text-slate-100 min-w-0">
                {a.article_name}
                {siteOf(a) && <span className="text-slate-500"> · {d.unitNameOf(siteOf(a) as string)}</span>}
                {a.article?.is_durable && <span className="text-slate-500"> · varaktig</span>}
              </span>
              <span className="text-slate-400 tabular-nums text-right">
                {Number(a.quantity ?? 1)} {a.article?.category === 'Arbetstid' ? 'h' : 'st'}
              </span>
              <span className="text-slate-300 tabular-nums text-right">{formatKr(Number(a.total_price ?? 0))}</span>
            </div>
          ))}
          {articles.length === 0 && <p className="text-sm text-slate-500 py-2">Inga interna kostnader. Lägg in årets arbetstid så marginalen säger något.</p>}
          <div className="pt-3">
            <button type="button" onClick={d.onEditContent} className={SEKUNDAR_KOMPAKT}>
              Öppna redigeraren för tjänster och kostnader
            </button>
          </div>
        </>
      )}
      <AddonCoveragePanel
        contractId={c.id}
        unitIds={Array.from(new Set([...(c.customer_id ? [c.customer_id] : []), ...d.followup.units.map((u) => u.unitId)]))}
        unitNameOf={d.unitNameOf}
        canApprove={d.canApprove}
        archived={false}
        reloadKey={d.contentReloadKey}
        onChanged={d.onBillingModeChanged}
      />
      <Under hjalp={AVTAL_HJALP.tillaggenFaktureras}>Tilläggen faktureras</Under>
      <p className="text-sm text-slate-300 pt-1">
        {c.addon_rules === 'v2'
          ? 'Med premiens perioder, en faktura per enhetens referenskod. Utan premie årsvis på avtalsdagen. Tilläggen löper med avtalet och slutar när avtalet slutar.'
          : 'Egen faktura i samband med avtalets årsfaktura. Tilläggen löper med avtalet och slutar när avtalet slutar.'}
      </p>
      {/* Faktureringsgrupper: bara nya tilläggsregler */}
      {c.addon_rules === 'v2' && (
        <AddonBillingGroupsPanel contract={c} archived={false} unitNameOf={d.unitNameOf} reloadKey={d.contentReloadKey} onChanged={d.onBillingModeChanged} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fakturering

export function FaktureringGrupp({ d }: { d: GruppData }) {
  const c = d.contract
  return (
    <div>
      {/* Korrigera pris (bara admin, med bekräftelse) när avtalet har en premietrappa.
          Utan trappa sätts första startpriset i formuläret nedan, som förut. */}
      {d.premiumEvents.length > 0 && (
        <div className="pb-3 mb-3 border-b border-slate-800">
          <ContractPriceCorrection contract={c} premiumEvents={d.premiumEvents} annualInForce={d.annualInForce} archived={false} onCorrected={d.onPriceCorrected} />
        </div>
      )}
      <div className="pb-3 mb-3 border-b border-slate-800">
        <ContractIndexSettingsPanel contract={c} status={d.indexStatus} archived={false} onSaved={d.onBillingModeChanged} />
      </div>
      <ContractPremiumSection
        contract={c}
        premiumEvents={d.premiumEvents}
        annualInForce={d.annualInForce}
        ink={KUNDKORT_INK}
        inputClass={FALT_KOMPAKT}
        archived={false}
        mode="settings"
        invoiceMode={d.invoiceMode}
        planEntries={d.planEntries}
        handEditedIds={d.handEditedIds}
        onLinkFortnox={d.onLinkFortnox}
        onSavePremium={d.onSavePremium}
        onConfirmPremium={d.onConfirmPremium}
        onAddPremiumEvent={d.onAddPremiumEvent}
        review={d.review}
        onMarkReviewed={d.onMarkReviewed}
      />
      <p className="mt-4 pt-3 border-t border-slate-800 text-sm text-slate-400">
        Faktureras {d.invoiceMode === 'consolidated' ? 'på kundens samlingsfaktura, som egen rad' : 'på egen faktura'}. Samlingsfakturan väljs i kundens inställningar.
      </p>
      <ContractBillingModePanel
        contract={c}
        archived={false}
        canApprove={d.canApprove}
        oneflowUrl={d.oneflowUrl}
        adhoc={d.adhoc}
        focusAnchor={d.focusAnchor}
        onChanged={d.onBillingModeChanged}
        onOpenPlan={d.onOpenPlan}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Referenser

export function ReferenserGrupp({ d }: { d: GruppData }) {
  const c = d.contract
  const [refInput, setRefInput] = useState(c.invoice_reference ?? '')
  const [diaryInput, setDiaryInput] = useState(c.diary_number ?? '')
  const [codeDrafts, setCodeDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const saveContract = async () => {
    setSaving('avtal')
    try {
      await d.onSaveInvoiceReference({ invoiceReference: refInput.trim() || null, diaryNumber: diaryInput.trim() || null })
    } finally {
      setSaving(null)
    }
  }
  const saveUnit = async (unit: RecordCustomer) => {
    const value = codeDrafts[unit.id] ?? unit.billing_reference ?? ''
    setSaving(unit.id)
    try {
      await d.onSaveUnitReference(unit, value.trim() || null)
    } finally {
      setSaving(null)
    }
  }
  const id = `ref-${c.id}`
  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <Falt etikett="Er referens" htmlFor={`${id}-ref`} hjalp={AVTAL_HJALP.erReferens}>
          <input id={`${id}-ref`} className={FALT_KOMPAKT} value={refInput} onChange={(e) => setRefInput(e.target.value)} placeholder="Referenskod från beställaren" />
        </Falt>
        <Falt etikett="Diarienummer" htmlFor={`${id}-diarie`} hjalp={AVTAL_HJALP.diarienummer}>
          <input id={`${id}-diarie`} className={FALT_KOMPAKT} value={diaryInput} onChange={(e) => setDiaryInput(e.target.value)} placeholder="t.ex. GNU 2026/60" />
        </Falt>
      </div>
      <div className="pt-1">
        <SparKnapp busy={saving === 'avtal'} disabled={saving != null} onClick={() => void saveContract()} />
      </div>

      <Under hjalp={AVTAL_HJALP.enheternasReferens}>Enheternas referens</Under>
      {d.coveredLocations.length === 0 ? (
        <p className="text-sm text-slate-500 py-2">Inga enheter i § 1 ännu.</p>
      ) : (
        d.coveredLocations.map((unit) => (
          <Falt key={unit.id} etikett={customerRowName(unit)} htmlFor={`${id}-enhet-${unit.id}`} kalla={unit.billing_reference ? undefined : 'saknas'}>
            <div className="flex gap-2">
              <input
                id={`${id}-enhet-${unit.id}`}
                className={FALT_KOMPAKT}
                value={codeDrafts[unit.id] ?? unit.billing_reference ?? ''}
                onChange={(e) => setCodeDrafts((dr) => ({ ...dr, [unit.id]: e.target.value }))}
                placeholder="t.ex. YX301"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void saveUnit(unit)
                }}
              />
              <SparKnapp busy={saving === unit.id} disabled={saving != null} onClick={() => void saveUnit(unit)} />
            </div>
          </Falt>
        ))
      )}
      <Hjalp>
        Koden är enhetens fält Märkning faktura och förifylls på alla ärenden mot enheten, oavsett avtal. Saknar enheten kod hämtas Er referens från
        ärendet, där beställaren anger sin kod.
      </Hjalp>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Löptid

export function LoptidGrupp({ d }: { d: GruppData }) {
  const c = d.contract
  const w = termWatch(c)
  const { start, end, notice, lastDay, mode, reminderDays, decisionDate, decisionKind, remindDate, daysLeft, urgent, optionExhausted } = w
  const [startInput, setStartInput] = useState(start ?? '')
  const [endInput, setEndInput] = useState(end ?? '')
  const [noticeInput, setNoticeInput] = useState(notice ? String(notice) : '')
  const [modeInput, setModeInput] = useState<RenewalMode>(mode)
  const [optionUntilInput, setOptionUntilInput] = useState(c.option_until ?? '')
  const [deadlineInput, setDeadlineInput] = useState(c.option_decision_deadline ?? (lastDay ?? ''))
  const [reminderInput, setReminderInput] = useState(String(reminderDays))
  const [saving, setSaving] = useState<string | null>(null)

  const runSave = async (key: string, fn: () => Promise<void>) => {
    setSaving(key)
    try {
      await fn()
    } finally {
      setSaving(null)
    }
  }
  const id = `loptid-${c.id}`
  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
        <Falt etikett="Startdatum" htmlFor={`${id}-start`} hjalp={AVTAL_HJALP.startdatum}>
          <DateField id={`${id}-start`} className={FALT_KOMPAKT} value={startInput} onChange={setStartInput} />
        </Falt>
        <Falt etikett="Slutdatum" htmlFor={`${id}-slut`} hjalp={AVTAL_HJALP.slutdatum}>
          <DateField id={`${id}-slut`} className={FALT_KOMPAKT} value={endInput} onChange={setEndInput} clearable />
        </Falt>
        <Falt etikett="Uppsägningstid (mån)" htmlFor={`${id}-uppsagning`} hjalp={AVTAL_HJALP.uppsagningstid}>
          <input id={`${id}-uppsagning`} className={FALT_KOMPAKT} inputMode="numeric" value={noticeInput} onChange={(e) => setNoticeInput(e.target.value)} placeholder="t.ex. 6" />
        </Falt>
      </div>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SparKnapp
          busy={saving === 'term'}
          disabled={saving != null}
          onClick={() =>
            void runSave('term', () =>
              d.onSaveTerm({ startDate: startInput || null, endDate: endInput || null, noticePeriodMonths: noticeInput ? Number(noticeInput) : null })
            )
          }
        />
        <span className="text-xs text-slate-500">Tomt slutdatum = tills vidare.</span>
      </div>

      <Under>Förlängning</Under>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <Falt etikett="Förlängning" htmlFor={`${id}-lage`} hjalp={AVTAL_HJALP.forlangning}>
          <select id={`${id}-lage`} className={FALT_KOMPAKT} value={modeInput} onChange={(e) => setModeInput(e.target.value as RenewalMode)}>
            <option value="rolling">Rullar vidare tills uppsägning</option>
            <option value="fixed">Fast slutdatum (påminnelse före slutet)</option>
            <option value="option">Option på förlängning</option>
          </select>
        </Falt>
        {modeInput !== 'rolling' && (
          <Falt etikett="Påminn dagar före" htmlFor={`${id}-paminn`} hjalp={AVTAL_HJALP.paminnDagar}>
            <input id={`${id}-paminn`} className={FALT_KOMPAKT} inputMode="numeric" value={reminderInput} onChange={(e) => setReminderInput(e.target.value)} />
          </Falt>
        )}
        {modeInput === 'option' && (
          <>
            <Falt etikett="Längst till" htmlFor={`${id}-langst`} hjalp={AVTAL_HJALP.langstTill}>
              <DateField id={`${id}-langst`} className={FALT_KOMPAKT} value={optionUntilInput} onChange={setOptionUntilInput} clearable />
            </Falt>
            <Falt etikett="Beslut senast" htmlFor={`${id}-beslut`} hjalp={AVTAL_HJALP.beslutSenast}>
              <DateField id={`${id}-beslut`} className={FALT_KOMPAKT} value={deadlineInput} onChange={setDeadlineInput} clearable />
            </Falt>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <SparKnapp
          busy={saving === 'renewal'}
          disabled={saving != null}
          onClick={() =>
            void runSave('renewal', () =>
              d.onSaveRenewal({
                renewalMode: modeInput,
                optionUntil: optionUntilInput || null,
                optionDecisionDeadline: deadlineInput || null,
                reminderDays: reminderInput ? Number(reminderInput) : null,
              })
            )
          }
        />
        <span className="text-xs text-slate-500">Avtalet stoppas aldrig automatiskt; läget styr påminnelsen.</span>
      </div>

      {/* Bevakningen: vilket datum kräver beslut och när kundansvarig påminns */}
      {decisionDate && (
        <div className="flex items-center gap-3 mt-3 py-2 border-t border-slate-800 text-sm">
          <span className="flex-1 text-slate-300">
            {urgent ? <StatusPunkt ton="gul">{decisionKind}</StatusPunkt> : decisionKind} <b className="tabular-nums text-slate-100">{formatDateSv(decisionDate)}</b>.
            {remindDate ? ` Påminnelse till kundansvarig ${formatDateSv(remindDate)}.` : ''}
            {mode === 'option' ? ' Bokningar och fakturor fortsätter tills avtalet sägs upp.' : ''}
          </span>
          {daysLeft !== null && (
            <span className="shrink-0 text-right">
              <b className={`block text-lg tabular-nums leading-none ${urgent ? 'text-amber-300' : 'text-slate-100'}`}>
                {daysLeft < 0 ? 'passerat' : daysLeft === 0 ? 'Idag' : daysLeft}
              </b>
              {daysLeft > 0 && <span className="block text-xs text-slate-500">dagar kvar</span>}
            </span>
          )}
        </div>
      )}

      {mode !== 'rolling' && (
        <div className="flex gap-2 flex-wrap pt-2">
          {mode === 'option' && !optionExhausted && (
            <button
              type="button"
              onClick={() => void runSave('option', d.onExerciseOption)}
              disabled={saving != null}
              className={SEKUNDAR_KOMPAKT}
              title="Flytta slutdatumet ett år framåt inom optionen"
            >
              Nyttja option
            </button>
          )}
          <button
            type="button"
            onClick={() => void d.onSaveRenewal({ renewalMode: 'rolling', optionUntil: null, optionDecisionDeadline: null, reminderDays })}
            disabled={saving != null}
            className={SEKUNDAR_KOMPAKT}
            title="Avtalet löper vidare tills det sägs upp, utan optionsbevakning"
          >
            Förläng tills vidare
          </button>
        </div>
      )}

      {(d.onTerminate || d.onReactivate || d.onDelete) && (
        <div className="mt-4 pt-3 border-t border-red-500/30">
          <div className="pb-2">
            <MedTips hjalp={AVTAL_HJALP.avsluta} etikett="Avsluta">
              <h4 className="text-[10.5px] font-bold uppercase tracking-[.12em] text-red-300">Avsluta</h4>
            </MedTips>
          </div>
          <div className="flex gap-2 flex-wrap">
            {d.onTerminate && (
              <button
                type="button"
                onClick={d.onTerminate}
                disabled={saving != null}
                className="h-11 sm:h-9 px-3.5 inline-flex items-center rounded-lg border border-red-500/50 text-red-300 text-sm font-semibold hover:bg-red-500/10 disabled:opacity-50"
                title="Säg upp avtalet, det bevaras som historik"
              >
                Säg upp avtalet
              </button>
            )}
            {d.onReactivate && (
              <button type="button" onClick={d.onReactivate} disabled={saving != null} className={SEKUNDAR_KOMPAKT} title="Ångra uppsägningen">
                Ångra uppsägning
              </button>
            )}
            {d.onDelete && (
              <button
                type="button"
                onClick={d.onDelete}
                disabled={saving != null}
                className="h-11 sm:h-9 px-3.5 inline-flex items-center rounded-lg border border-red-500/40 text-red-300 text-sm hover:bg-red-500/10 disabled:opacity-50"
                title="Radera avtalet"
              >
                Radera avtalet
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
