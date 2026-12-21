// src/components/admin/customers/record/UnitsSection.tsx
// Enheter-fliken: listar familjens enheter med adress, kundnummer (eller "via HK"),
// antal avtal, antal ärenden och årsvärde. Klick på namnet navigerar till
// enhetens egen record-sida. Den enhet som just visas markeras med grön kant.
//
// Här skapas, redigeras och avaktiveras enheter (SiteModal). Enheter raderas
// aldrig: avaktivering sätter is_active=false så avtal, ärenden och historik
// finns kvar. Fortnox-numret per enhet visas med statuspunkt bara när enheten
// är ett eget bolag (eget org.nr skilt från huvudkontorets); annars "via HK".

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Loader2, MapPin, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../../../lib/supabase'
import SiteModal from '../../multisite/SiteModal'
import ManageRegionsModal from '../../multisite/ManageRegionsModal'
import { Icon } from '../../../icons/Icon'
import { regionalKindLabel } from '../../../../shared/siteHierarchy'
import ConfirmModal from '../../../ui/ConfirmModal'
import { FortnoxStatusDot } from '../FortnoxNumberField'
import { RadPil, SektionsRubrik } from './kundkort2/ui'
import { SEKTION_LANK, TABELL, TABELL_HUVUD } from './kundkort2/styles'
import { unitFortnoxState } from '../../../../shared/fortnoxCustomerNumbers'
import {
  contractAnnualValue,
  customerRowName,
  formatKr,
  isEndedContract,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
} from '../../../../hooks/useCustomerRecord'
import { avtalForEnhet } from '../../../../shared/kundkortTal'

interface Props {
  root: RecordCustomer
  units: RecordCustomer[]
  contracts: RecordContract[]
  caseCounts: Record<string, number>
  /** T.ex. "/admin/befintliga-kunder" — record-sidan för en enhet blir `${basePath}/<id>` */
  basePath: string
  /** Id för raden som visas just nu (markeras i listan) */
  currentCustomerId: string
  /** Omhämtning efter att en enhet skapats, ändrats eller avaktiverats */
  onChanged?: () => void | Promise<void>
  /** Sektionsrubriken (Regioner och enheter (12)) */
  rubrik?: ReactNode
  /** Omfattningsraderna, så att enheter i ett avtal via contract_sites räknas */
  contractSites?: Pick<RecordContractSite, 'contract_id' | 'customer_id' | 'active_to'>[]
}

function toExistingSite(unit: RecordCustomer) {
  return {
    id: unit.id,
    site_name: unit.site_name ?? '',
    site_code: unit.site_code ?? '',
    region: unit.region ?? '',
    organization_number: unit.organization_number ?? undefined,
    contact_person: unit.contact_person ?? undefined,
    contact_email: unit.contact_email ?? '',
    contact_phone: unit.contact_phone ?? undefined,
    contact_address: unit.contact_address ?? undefined,
    billing_email: unit.billing_email ?? undefined,
    billing_address: unit.billing_address ?? undefined,
    billing_reference: unit.billing_reference ?? undefined,
    customer_number: unit.customer_number ?? null,
    customer_group_id: unit.customer_group_id ?? null,
    is_regional: unit.is_regional ?? null,
    region_customer_id: unit.region_customer_id ?? null,
  }
}

/** Enhet, kundnummer, avtal, ärenden, årsvärde, (åtgärder), pil. Mobil: namn och årsvärde, åtgärder under. */
const KOLUMNER_VISA = 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_3.5rem_4rem_7rem_22px]'
const KOLUMNER_HANTERA = 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_3.5rem_4rem_7rem_auto_22px]'

const actionBtn =
  'text-xs text-slate-400 underline decoration-dotted underline-offset-2 hover:text-white transition-colors disabled:opacity-40'

export default function UnitsSection({ root, units, contracts, caseCounts, basePath, currentCustomerId, onChanged, rubrik, contractSites = [] }: Props) {
  const navigate = useNavigate()
  const [siteModal, setSiteModal] = useState<{ site: ReturnType<typeof toExistingSite> | null } | null>(null)
  const [confirmUnit, setConfirmUnit] = useState<RecordCustomer | null>(null)
  const [busy, setBusy] = useState(false)
  const [regionsOpen, setRegionsOpen] = useState(false)

  const canManage = !!onChanged
  const family: RecordCustomer[] = [root, ...units]
  // Regionskund: regioner (gränserna ritas i ManageRegionsModal) och vanliga enheter
  const isRegional = !!root.is_regional
  const unitById = new Map(units.map((u) => [u.id, u]))

  // "Lägg till enhet": uppgradera HK till multisite först om det behövs,
  // annars skriver SiteModal organization_id = null och enheten tappas av
  // organisationsvyerna (samma mönster som Avtalskartan).
  const openAddUnit = async () => {
    if (!root.organization_id) {
      setBusy(true)
      try {
        const { error } = await supabase
          .from('customers')
          .update({ is_multisite: true, site_type: 'huvudkontor', organization_id: crypto.randomUUID() })
          .eq('id', root.id)
        if (error) throw new Error(error.message)
        await onChanged?.()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte förbereda organisationen')
        setBusy(false)
        return
      }
      setBusy(false)
    }
    setSiteModal({ site: null })
  }

  const setActive = async (unit: RecordCustomer, active: boolean) => {
    setBusy(true)
    try {
      const { error } = await supabase.from('customers').update({ is_active: active }).eq('id', unit.id)
      if (error) throw new Error(error.message)
      toast.success(active ? `${customerRowName(unit)} är aktiv igen` : `${customerRowName(unit)} är avaktiverad`)
      setConfirmUnit(null)
      await onChanged?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte ändra enheten')
    } finally {
      setBusy(false)
    }
  }

  const confirmActiveContracts = confirmUnit
    ? contracts.filter((c) => c.customer_id === confirmUnit.id && !isEndedContract(c)).length
    : 0

  const UNIT_KOLUMNER = canManage ? KOLUMNER_HANTERA : KOLUMNER_VISA
  return (
    <section aria-label={typeof rubrik === 'string' ? rubrik : 'Enheter'} className="min-w-0">
      <SektionsRubrik rubrik={rubrik ?? 'Enheter'}>
        {canManage && (
          <button type="button" onClick={openAddUnit} disabled={busy} className={`${SEKTION_LANK} disabled:opacity-50`}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            Lägg till enhet
          </button>
        )}
        {canManage && isRegional && root.organization_id && (
          <button type="button" onClick={() => setRegionsOpen(true)} disabled={busy} className={`${SEKTION_LANK} disabled:opacity-50`}>
            <Icon name="rapport.karta" size={16} />
            Hantera regioner
          </button>
        )}
      </SektionsRubrik>

      {canManage && (
        <p className="text-xs text-slate-500 pb-3">
          {isRegional
            ? 'Enheter skapas och ändras här. Regionernas gränser ritas under Hantera regioner, användarkonton under Användarkonton kund.'
            : 'Enheter skapas och ändras här. Användarkonton och regioner hanteras under Användarkonton kund.'}
        </p>
      )}

      {units.length === 0 ? (
        <p className="text-sm text-slate-500">Inga enheter ännu. Kunden är en enskild kundrad.</p>
      ) : (
        <div className={TABELL}>
          <div className={`hidden md:grid ${UNIT_KOLUMNER} ${TABELL_HUVUD}`}>
            <span>Enhet</span>
            <span>Kundnummer</span>
            <span className="text-right">Avtal</span>
            <span className="text-right">Ärenden</span>
            <span className="text-right">Årsvärde</span>
            {canManage && <span />}
            <span />
          </div>
          <div>
          {units.map((unit) => {
            // Antal avtal: egna, täcker-alla och omfattningsrader (kundkortTal.avtalForEnhet).
            // Årsvärdet är bara enhetens egna avtal; ett täcker-alla-avtals premie hör till avtalets kund.
            const unitContracts = avtalForEnhet(unit, contracts, contractSites)
            const activeContracts = unitContracts.filter((c) => c.customer_id === unit.id && !isEndedContract(c))
            const annual = activeContracts.reduce((sum, c) => sum + contractAnnualValue(c), 0)
            const cases = caseCounts[unit.id] ?? 0
            const isCurrent = unit.id === currentCustomerId
            const inactive = unit.is_active === false
            const fortnox = unitFortnoxState(unit, root.organization_number, family)
            const nummer = fortnox ? (
              <span
                className="inline-flex items-center gap-1.5"
                title={
                  fortnox.number == null
                    ? 'Eget bolag utan Fortnox-kundnummer'
                    : fortnox.sharedWith
                      ? `Delar nummer med ${fortnox.sharedWith}`
                      : fortnox.verified
                        ? 'Verifierad mot Fortnox'
                        : 'Kundnummer ej verifierat mot Fortnox'
                }
              >
                <FortnoxStatusDot state={fortnox.number == null ? 'missing' : fortnox.verified ? 'verified' : 'unverified'} />
                {fortnox.number != null ? <span className="font-mono">#{fortnox.number}</span> : <span className="text-red-400">saknar nr</span>}
              </span>
            ) : unit.customer_number != null ? (
              <span className="font-mono">#{unit.customer_number}</span>
            ) : (
              <span className="text-slate-500">
                via HK{root.customer_number != null && <span className="font-mono"> #{root.customer_number}</span>}
              </span>
            )

            return (
              <div
                key={unit.id}
                className={`group grid ${UNIT_KOLUMNER} gap-x-3 gap-y-1 items-center border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] text-sm transition-colors hover:bg-slate-800/40 ${
                  isCurrent ? 'shadow-[inset_2px_0_0_#20c58f] bg-slate-800/30' : ''
                } ${inactive ? 'opacity-60' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => navigate(`${basePath}/${unit.id}`)}
                  className="min-w-0 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  <span className="flex flex-wrap items-baseline gap-x-2 min-w-0">
                    <span className="text-[13.5px] font-semibold text-slate-200 break-words group-hover:text-slate-50">{customerRowName(unit)}</span>
                    {isRegional && (
                      <span className="text-xs text-slate-400">
                        {regionalKindLabel(unit, root)}
                        {!unit.is_regional && unit.region_customer_id && unitById.get(unit.region_customer_id)
                          ? ` i ${customerRowName(unitById.get(unit.region_customer_id) as RecordCustomer)}`
                          : ''}
                      </span>
                    )}
                    {isCurrent && <span className="text-[10px] uppercase tracking-wide text-[#20c58f]">Visas nu</span>}
                    {inactive && <span className="text-[10px] uppercase tracking-wide text-slate-500">Avaktiverad</span>}
                  </span>
                  {unit.contact_address && (
                    <span className="flex items-center gap-1 text-xs text-slate-500 mt-0.5 min-w-0">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{unit.contact_address}</span>
                    </span>
                  )}
                  {/* Mobil: siffrorna under namnet */}
                  <span className="md:hidden flex flex-wrap gap-x-3 text-xs text-slate-400 mt-0.5 tabular-nums">
                    {nummer}
                    <span>{unitContracts.length} avtal</span>
                    <span>{cases} ärenden</span>
                  </span>
                </button>

                <span className="hidden md:block text-xs text-slate-400 min-w-0">{nummer}</span>
                <span className="hidden md:block text-right text-xs tabular-nums text-slate-300">{unitContracts.length}</span>
                <span className="hidden md:block text-right text-xs tabular-nums text-slate-300">{cases}</span>
                <span className="text-right text-xs tabular-nums text-slate-200 whitespace-nowrap">{annual > 0 ? `${formatKr(annual)}/år` : '–'}</span>

                {canManage && (
                  <div className="col-span-2 md:col-span-1 flex items-center gap-3 md:justify-end">
                    <button type="button" onClick={() => setSiteModal({ site: toExistingSite(unit) })} disabled={busy} className={actionBtn}>
                      Redigera
                    </button>
                    {inactive ? (
                      <button type="button" onClick={() => setActive(unit, true)} disabled={busy} className={actionBtn}>
                        Återaktivera
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUnit(unit)}
                        disabled={busy}
                        className="text-xs text-slate-400 underline decoration-dotted underline-offset-2 hover:text-red-400 transition-colors disabled:opacity-40"
                      >
                        Avaktivera
                      </button>
                    )}
                  </div>
                )}

                <span className="hidden md:flex justify-end">
                  <RadPil />
                </span>
              </div>
            )
          })}
          </div>
        </div>
      )}

      {siteModal && (
        <SiteModal
          isOpen
          onClose={() => setSiteModal(null)}
          onSuccess={() => {
            setSiteModal(null)
            void onChanged?.()
          }}
          organizationId={root.organization_id ?? ''}
          organizationName={root.company_name}
          parentCustomerId={root.id}
          existingSite={siteModal.site}
        />
      )}

      {regionsOpen && (
        <ManageRegionsModal
          organization={{
            id: root.id,
            name: root.company_name,
            customers: [
              { id: root.id, name: root.company_name, site_type: 'huvudkontor', organization_id: root.organization_id },
              ...units.filter((u) => u.is_active !== false).map((u) => ({
                id: u.id,
                name: u.site_name ?? u.company_name,
                site_name: u.site_name,
                region: u.region,
                site_type: 'enhet',
                organization_id: root.organization_id,
              })),
            ],
          }}
          isOpen
          onClose={() => setRegionsOpen(false)}
          onSuccess={() => {
            setRegionsOpen(false)
            void onChanged?.()
          }}
        />
      )}

      <ConfirmModal
        isOpen={!!confirmUnit}
        onClose={() => setConfirmUnit(null)}
        onConfirm={() => confirmUnit && setActive(confirmUnit, false)}
        title="Avaktivera enhet"
        message={
          confirmUnit
            ? `${customerRowName(confirmUnit)} avaktiveras men raderas inte. Avtal, ärenden, utrustning och historik finns kvar och enheten kan återaktiveras.${
                confirmActiveContracts > 0
                  ? ` Enheten har ${confirmActiveContracts} aktiva avtal, säg upp dem separat om de ska upphöra.`
                  : ''
              }`
            : ''
        }
        confirmLabel="Avaktivera"
        variant="danger"
        loading={busy}
      />
    </section>
  )
}
