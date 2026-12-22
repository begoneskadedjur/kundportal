// src/components/admin/customers/record/kundkort3/avsnitt/Enheter.tsx
// Avsnittet Enheter och regioner (kundkort 3, etapp 8, efter skissen).
//
// Kunden eller avtalet vald: knapparna Lägg till enhet (tre steg), Ny del och
// Dela upp (avtal med § 4-rad), Lägg till region och Regioner på kartan
// (regionskund), sedan enhetslistan med sök, filter (Saknar schema, Saknar
// kod, Uppsagda, Tillägg att besluta), gruppering (per del, per region) och
// kolumnerna Kod, Faktureras på, Takt, Stationer, Ärenden, Avtal och Läge.
// Del vald: delens inställningar och delens enheter. Region vald: regionens
// värden med arvsstegen och regionens enheter. Enhet vald: arvsstegen (var
// värdet kommer ifrån), enhetens uppgifter (ändra, avaktivera) och enhetens
// inställningar. En kund med en plats: platsen och Gör om till multi-site.
//
// Listans rader, filter och arvsstegen räknas i ../enhetslista.ts (testad).
// Regionindelningen ändras bara i ManageRegionsModal. Enhetsrader skapas
// med samma kod i SiteModal och LaggTillEnhet (EnhetsradService).

import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { supabase } from '../../../../../../lib/supabase'
import Icon from '../../../../../icons/Icon'
import SiteModal from '../../../../multisite/SiteModal'
import ManageRegionsModal from '../../../../multisite/ManageRegionsModal'
import ConfirmModal from '../../../../../ui/ConfirmModal'
import NyDel from '../../kundkort2/NyDel'
import { AvropSettings, PartSettings, UnitSettings } from '../../kundkort2/SettingsTab'
import { sumOnSite } from '../../kundkort2/useKundkortData'
import { FALT_KOMPAKT, KNAPP_PRIMAR, KNAPP_SEKUNDAR, SEKUNDAR_KOMPAKT, TABELL, TABELL_HUVUD, filterKnapp } from '../../kundkort2/styles'
import { FaktaRad, Sektion } from '../../kundkort2/ui'
import { partLabel } from '../../kundkort2/agreement'
import { findContract, type TreeContract } from '../../kundkort2/selection'
import { contractDisplayName, customerRowName, isEndedContract, type RecordCustomer } from '../../../../../../hooks/useCustomerRecord'
import { siteDisplayName } from '../../../../../../shared/siteHierarchy'
import { useKundkort } from '../KundkortContext'
import { FinnsUnder, Mangder } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'
import LaggTillEnhet, { DetHarHander } from '../LaggTillEnhet'
import {
  FILTER_ORDNING,
  FILTER_TEXT,
  NIVA_TEXT,
  byggEnhetsrader,
  filtrera,
  forvaldGruppering,
  gruppera,
  kallaText,
  kontaktStege,
  lageText,
  mojligaGrupperingar,
  raknaFilter,
  referensStege,
  saknarKod,
  taktStege,
  type ArvsIndata,
  type ArvsSteg,
  type Enhetsrad,
  type Filter,
  type Gruppering,
  type Niva,
} from '../enhetslista'

// ---------------------------------------------------------------------------
// Hjälpare

/** SiteModals befintliga enhet (samma fält som enhetslistan skickade förut) */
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

function Punkt({ ton }: { ton: 'gron' | 'gul' | 'gra' }) {
  const cls = ton === 'gron' ? 'bg-[#20c58f]' : ton === 'gul' ? 'bg-amber-400' : 'bg-slate-500'
  return <span className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${cls}`} aria-hidden />
}

function lageTon(rad: Enhetsrad): 'gron' | 'gul' | 'gra' {
  if (rad.lage === 'i-fas') return 'gron'
  if (rad.lage === 'uppsagd' || rad.lage === 'avaktiverad') return 'gra'
  return 'gul'
}

/** Rutor som avsnittet öppnar (Lägg till enhet, Lägg till region, SiteModal, regionerna, avaktivera) */
interface Rutor {
  laggTill: { regionId: string | null } | null
  laggTillRegion: boolean
  siteModal: { site: ReturnType<typeof toExistingSite> | null } | null
  regioner: boolean
  avaktivera: RecordCustomer | null
}

const TOMMA_RUTOR: Rutor = { laggTill: null, laggTillRegion: false, siteModal: null, regioner: false, avaktivera: null }

// ---------------------------------------------------------------------------
// Enhetslistan

const KOLUMNER =
  'lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_4.25rem_4rem_3rem_minmax(0,1.4fr)]'

function KodCell({ rad }: { rad: Enhetsrad }) {
  if (rad.kod && !saknarKod(rad)) {
    return (
      <span className="min-w-0">
        <span className="block font-mono text-slate-200 truncate">{rad.kod}</span>
        {rad.kodKalla === 'region' && <span className="block text-[11px] text-slate-500">från regionen</span>}
      </span>
    )
  }
  return (
    <span className="min-w-0">
      <span className="inline-flex items-center gap-1.5 text-amber-300">
        <Punkt ton="gul" />
        saknas
      </span>
      {rad.kod && <span className="block text-[11px] text-slate-500 truncate">kundens {rad.kod}</span>}
    </span>
  )
}

function Rad({ rad, vald, onClick }: { rad: Enhetsrad; vald: boolean; onClick: () => void }) {
  const faktureras = rad.egetKundnummer != null ? `Eget kundnummer ${rad.egetKundnummer}` : 'Huvudkunden'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={vald ? 'true' : undefined}
      className={`group w-full grid grid-cols-1 ${KOLUMNER} gap-x-3 gap-y-1 items-center border-t border-slate-800/70 px-4 py-2.5 min-h-[48px] text-left text-sm transition-colors hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f] ${
        vald ? 'shadow-[inset_2px_0_0_#20c58f] bg-slate-800/30' : ''
      } ${rad.avaktiverad ? 'opacity-60' : ''}`}
    >
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-slate-100 break-words group-hover:text-white">{rad.namn}</span>
        {rad.adress && <span className="block text-xs text-slate-500 truncate">{rad.adress}</span>}
        {/* Mobil: kolumnerna som en rad under namnet */}
        <span className="lg:hidden flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-slate-400 tabular-nums">
          <span className={saknarKod(rad) ? 'text-amber-300' : ''}>Kod {saknarKod(rad) ? 'saknas' : rad.kod}</span>
          {rad.egetKundnummer != null && <span>{faktureras}</span>}
          {rad.takt && <span>{rad.takt}</span>}
          <span>{rad.stationer ?? '…'} stationer</span>
          <span>{rad.arenden} ärenden</span>
          <span>{rad.avtal} avtal</span>
        </span>
      </span>
      <span className="hidden lg:block min-w-0 text-xs">
        <KodCell rad={rad} />
      </span>
      <span className="hidden lg:block min-w-0 text-xs text-slate-300 truncate">{faktureras}</span>
      <span className="hidden lg:block min-w-0 text-xs">
        <span className="block text-slate-200 truncate">{rad.takt ?? (rad.contractId ? 'saknas' : 'inget avtal')}</span>
        {rad.takt && <span className="block text-[11px] text-slate-500">{rad.taktEgen ? 'eget värde' : 'ärvs'}</span>}
      </span>
      <span className="hidden lg:block text-right text-xs tabular-nums text-slate-300">{rad.stationer ?? '…'}</span>
      <span className="hidden lg:block text-right text-xs tabular-nums text-slate-300">{rad.arenden}</span>
      <span className="hidden lg:block text-right text-xs tabular-nums text-slate-300">{rad.avtal}</span>
      <span className="flex items-center gap-1.5 min-w-0 text-xs">
        <Punkt ton={lageTon(rad)} />
        <span className={`truncate ${lageTon(rad) === 'gul' ? 'text-amber-300' : lageTon(rad) === 'gron' ? 'text-[#20c58f]' : 'text-slate-400'}`}>{lageText(rad)}</span>
      </span>
    </button>
  )
}

const GRUPPERING_TEXT: Record<Gruppering, string> = { ingen: 'Ingen gruppering', del: 'Per del', region: 'Per region' }

/**
 * Enhetslistan. begransa = bara en dels eller en regions enheter (vald del
 * eller region), då döljs grupperingen.
 */
function Enhetslista({ begransa }: { begransa?: { typ: 'del' | 'region'; id: string } }) {
  const k = useKundkort()
  const { root, units, model, regionLookup } = k
  const [sok, setSok] = useState('')
  const [filter, setFilter] = useState<Filter>('alla')
  const grupperingar = useMemo(() => mojligaGrupperingar(model, regionLookup), [model, regionLookup])
  const [valdGruppering, setGruppering] = useState<Gruppering | null>(null)
  const gruppering: Gruppering = begransa
    ? 'ingen'
    : valdGruppering && grupperingar.includes(valdGruppering)
      ? valdGruppering
      : forvaldGruppering(model, regionLookup)

  const alla = useMemo(
    () =>
      byggEnhetsrader({
        root,
        units,
        model,
        contracts: k.realContracts,
        contractSites: k.data.contractSites,
        caseCounts: k.caseCounts,
        stationsByUnit: k.stationInfo?.total ?? null,
        regions: regionLookup,
        avtalId: k.avsnittetsAvtal?.contract.id ?? null,
        today: k.today,
      }),
    [root, units, model, k.realContracts, k.data.contractSites, k.caseCounts, k.stationInfo, regionLookup, k.avsnittetsAvtal, k.today]
  )
  const bas = useMemo(
    () =>
      begransa
        ? alla.filter((r) => (begransa.typ === 'del' ? r.delId === begransa.id : r.regionId === begransa.id))
        : alla,
    [alla, begransa]
  )
  const antal = useMemo(() => raknaFilter(bas), [bas])
  const synliga = useMemo(() => filtrera(bas, filter, sok), [bas, filter, sok])
  const aktivtUrval = filter !== 'alla' || sok.trim() !== ''
  const grupper = useMemo(
    () => gruppera(synliga, gruppering, { model, regions: regionLookup, regionIds: k.regionIds, visaTomma: !aktivtUrval }),
    [synliga, gruppering, model, regionLookup, k.regionIds, aktivtUrval]
  )
  const valdEnhet = k.selection.kind === 'enhet' ? k.selection.unitId : null

  if (units.length === 0) {
    return <p className="text-sm text-slate-500">Inga enheter ännu. Lägg till den första med Lägg till enhet.</p>
  }
  return (
    <section aria-label="Enhetslistan" className="flex flex-col gap-3 min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <label className="relative flex-1 min-w-0 lg:max-w-sm">
          <span className="sr-only">Sök enhet eller kod</span>
          <Icon name="allman.sok" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
          <input
            type="search"
            value={sok}
            onChange={(e) => setSok(e.target.value)}
            placeholder="Sök enhet, kod eller adress"
            className={`${FALT_KOMPAKT} pl-9`}
          />
        </label>
        {!begransa && grupperingar.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <Icon name="allman.lista" size={16} />
            <span className="sr-only">Gruppering</span>
            <select value={gruppering} onChange={(e) => setGruppering(e.target.value as Gruppering)} className={`${FALT_KOMPAKT} w-auto`}>
              {grupperingar.map((g) => (
                <option key={g} value={g}>{GRUPPERING_TEXT[g]}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
        {FILTER_ORDNING.map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={filterKnapp(filter === f)}>
            {FILTER_TEXT[f]}
            <span className="tabular-nums opacity-70">{antal[f]}</span>
          </button>
        ))}
      </div>

      <div className={TABELL}>
        <div className={`hidden lg:grid ${KOLUMNER} ${TABELL_HUVUD}`}>
          <span>Enhet</span>
          <span>Kod</span>
          <span>Faktureras på</span>
          <span>Takt</span>
          <span className="text-right">Stationer</span>
          <span className="text-right">Ärenden</span>
          <span className="text-right">Avtal</span>
          <span>Läge</span>
        </div>
        {synliga.length === 0 && grupper.every((g) => g.rader.length === 0) && (
          <p className="px-4 py-4 text-sm text-slate-500">Inga enheter matchar {aktivtUrval ? 'sökningen och filtret' : 'urvalet'}.</p>
        )}
        {grupper.map((g) => (
          <div key={g.key}>
            {g.slag !== null || g.key === 'utan-del' || g.key === 'utan-region' ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-800/70 bg-slate-800/30 px-4 py-2 text-sm">
                <Icon name={g.slag === 'Region' ? 'rapport.omrade' : 'avtalskarta.del'} size={16} className="text-slate-500" />
                <span className="font-semibold text-slate-100">{g.namn}</span>
                <span className="text-xs text-slate-500">
                  {g.slag ? `${g.slag} · ` : ''}
                  {g.rader.length} {g.rader.length === 1 ? 'enhet' : 'enheter'}
                </span>
                {g.id && (
                  <button
                    type="button"
                    onClick={() =>
                      g.slag === 'Del' && g.contractId
                        ? k.select({ kind: 'del', contractId: g.contractId, partId: g.id as string })
                        : k.select({ kind: 'enhet', contractId: null, unitId: g.id as string })
                    }
                    className="ml-auto text-xs text-[#20c58f] hover:underline underline-offset-4 min-h-[32px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
                  >
                    {g.slag === 'Del' ? 'Visa bara delen' : 'Visa bara regionen'}
                  </button>
                )}
              </div>
            ) : null}
            {g.rader.length === 0 && g.slag === 'Region' && <p className="border-t border-slate-800/70 px-4 py-2.5 text-xs text-slate-500">Inga enheter i regionen.</p>}
            {g.rader.map((r) => (
              <Rad key={r.id} rad={r} vald={r.id === valdEnhet} onClick={() => k.select({ kind: 'enhet', contractId: r.contractId, unitId: r.id })} />
            ))}
          </div>
        ))}
      </div>
      <p className="text-sm text-slate-500">
        Visar {synliga.length} av {bas.length}. Välj en rad för att öppna enheten.
      </p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Knappraden och rutorna

function Verktyg({ rutor, setRutor, tc }: { rutor: Rutor; setRutor: (r: Rutor) => void; tc: TreeContract | null }) {
  const k = useKundkort()
  const kanAndra = k.canEdit && !!k.onDataChanged
  if (!kanAndra) return null
  const lines = tc && k.contractLines ? k.contractLines.get(tc.contract.id) ?? [] : null
  const kanDela = !!tc && !tc.contract.fromCustomerRow && !!lines?.some((l) => l.is_premium_carrier)
  const regionskund = !!k.root.is_regional && !!k.root.organization_id
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setRutor({ ...rutor, laggTill: { regionId: k.selectedRegionId }, laggTillRegion: false })}
        className={KNAPP_PRIMAR}
        aria-expanded={!!rutor.laggTill}
      >
        <Icon name="allman.plus" size={20} />
        Lägg till enhet
      </button>
      {kanDela && tc && (
        <>
          <button type="button" onClick={() => k.openPartWizard(tc.contract.id, 'ny')} className={KNAPP_SEKUNDAR}>
            <Icon name="allman.plus" size={20} />
            Ny del
          </button>
          {tc.parts.length === 0 && (
            <button type="button" onClick={() => k.openPartWizard(tc.contract.id, 'dela')} className={KNAPP_SEKUNDAR}>
              <Icon name="avtalskarta.del" size={20} />
              Dela upp i delar
            </button>
          )}
        </>
      )}
      {regionskund && (
        <>
          <button
            type="button"
            onClick={() => setRutor({ ...rutor, laggTillRegion: true, laggTill: null })}
            className={KNAPP_SEKUNDAR}
            aria-expanded={rutor.laggTillRegion}
          >
            <Icon name="allman.plus" size={20} />
            Lägg till region
          </button>
          <button type="button" onClick={() => setRutor({ ...rutor, regioner: true })} className={KNAPP_SEKUNDAR}>
            <Icon name="rapport.karta" size={20} />
            Regioner på kartan
          </button>
        </>
      )}
    </div>
  )
}

function LaggTillRegion({ onClose, onOppna }: { onClose: () => void; onOppna: () => void }) {
  return (
    <section aria-label="Lägg till region" className="rounded-2xl border border-slate-700 bg-slate-900/40 p-4 sm:p-5 flex flex-col gap-4 min-w-0">
      <div>
        <h3 className="text-base font-semibold text-slate-100">Lägg till region</h3>
        <p className="text-sm text-slate-400 mt-1">
          En region är ett område hos kunden, till exempel en stadsdel. Den har ingen egen adress men kan ha egen kontakt och egen kod. Regionen och dess gräns
          ritas och sparas i regionerna, så att stationerna hamnar i rätt region.
        </p>
      </div>
      <DetHarHander
        punkter={[
          'Regionen syns i urvalet, i listan och i kundens regionvy.',
          'Stationer innanför gränsen flyttas till regionen. Enheter behåller stationer, ärenden och koder.',
          'Inget i avtalet eller på fakturorna ändras.',
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onOppna} className={KNAPP_PRIMAR}>
          <Icon name="rapport.karta" size={20} />
          Rita och spara regionen
        </button>
        <button type="button" onClick={onClose} className={SEKUNDAR_KOMPAKT}>
          Avbryt
        </button>
      </div>
    </section>
  )
}

/** Avaktivera och återaktivera en enhet (is_active, enheter raderas aldrig) */
interface Aktivering {
  busy: boolean
  setActive: (unit: RecordCustomer, active: boolean) => Promise<boolean>
}

function useAktivering(): Aktivering {
  const k = useKundkort()
  const [busy, setBusy] = useState(false)
  const setActive = async (unit: RecordCustomer, active: boolean) => {
    setBusy(true)
    try {
      const { error } = await supabase.from('customers').update({ is_active: active }).eq('id', unit.id)
      if (error) throw new Error(error.message)
      toast.success(active ? `${customerRowName(unit)} är aktiv igen` : `${customerRowName(unit)} är avaktiverad`)
      await k.handleChanged()
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte ändra enheten')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, setActive }
}

/** Rutorna som avsnittet öppnar: Lägg till enhet, Lägg till region, SiteModal, regionerna och avaktiveringen */
function RutorPanel({ rutor, setRutor, aktiv }: { rutor: Rutor; setRutor: (r: Rutor) => void; aktiv: Aktivering }) {
  const k = useKundkort()
  const { root, units } = k
  const { busy, setActive } = aktiv
  const stang = () => setRutor(TOMMA_RUTOR)
  const avaktivera = rutor.avaktivera
  const aktivaAvtal = avaktivera ? k.realContracts.filter((c) => c.customer_id === avaktivera.id && !isEndedContract(c)).length : 0

  return (
    <>
      {rutor.laggTill && (
        <LaggTillEnhet
          key={rutor.laggTill.regionId ?? 'ny'}
          regionId={rutor.laggTill.regionId}
          onClose={stang}
          onEgetBolag={() => setRutor({ ...TOMMA_RUTOR, siteModal: { site: null } })}
        />
      )}
      {rutor.laggTillRegion && <LaggTillRegion onClose={stang} onOppna={() => setRutor({ ...TOMMA_RUTOR, regioner: true })} />}

      {rutor.siteModal && (
        <SiteModal
          isOpen
          onClose={() => setRutor({ ...rutor, siteModal: null })}
          onSuccess={() => {
            setRutor({ ...rutor, siteModal: null })
            void k.handleChanged()
          }}
          organizationId={root.organization_id ?? ''}
          organizationName={root.company_name}
          parentCustomerId={root.id}
          existingSite={rutor.siteModal.site}
        />
      )}

      {rutor.regioner && (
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
          onClose={() => setRutor({ ...rutor, regioner: false })}
          onSuccess={() => {
            setRutor({ ...rutor, regioner: false })
            void k.handleChanged()
          }}
        />
      )}

      <ConfirmModal
        isOpen={!!avaktivera}
        onClose={() => setRutor({ ...rutor, avaktivera: null })}
        onConfirm={() => {
          if (avaktivera) void setActive(avaktivera, false).then((ok) => ok && setRutor({ ...rutor, avaktivera: null }))
        }}
        title="Avaktivera enhet"
        message={
          avaktivera
            ? `${customerRowName(avaktivera)} avaktiveras men raderas inte. Avtal, ärenden, utrustning och historik finns kvar och enheten kan återaktiveras.${
                aktivaAvtal > 0 ? ` Enheten har ${aktivaAvtal} aktiva avtal, säg upp dem separat om de ska upphöra.` : ''
              }`
            : ''
        }
        confirmLabel="Avaktivera"
        variant="danger"
        loading={busy}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Arvsstegen

function Stege({ etikett, stege, egen }: { etikett: string; stege: ArvsSteg[]; egen: Niva }) {
  const galler = stege.find((s) => s.galler)
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)] gap-x-4 gap-y-1 py-2.5 border-b border-slate-800/70 last:border-b-0 min-w-0">
      <div className="min-w-0">
        <span className="block text-sm text-slate-400">{etikett}</span>
        <span className="block text-[11px] text-slate-500">{kallaText(stege, egen)}</span>
      </div>
      <div className="min-w-0">
        <span className={`block text-sm ${galler ? 'text-slate-100' : 'text-amber-300'}`}>{galler?.varde ?? 'saknas högre upp'}</span>
        <ol className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]" aria-label={`Arvsstegen för ${etikett}`}>
          {stege.map((s, i) => (
            <li key={s.niva} className="flex items-center gap-1.5">
              {i > 0 && <Icon name="allman.chevron" size={16} className="text-slate-600" />}
              <span className={s.galler ? 'text-[#20c58f] font-medium' : s.varde ? 'text-slate-400' : 'text-slate-600'}>
                {NIVA_TEXT[s.niva]}
                {s.niva === 'region' || s.niva === 'del' ? ` ${s.namn}` : ''}: {s.varde ?? 'tomt'}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function Arvsstegen({ indata, egen, rubrik }: { indata: ArvsIndata; egen: Niva; rubrik: string }) {
  const visaTakt = egen === 'enhet' || egen === 'del'
  return (
    <Sektion rubrik={rubrik} label={rubrik} hjalp="Ett tomt värde ärvs från nästa steg i stegen. Det gröna steget är det som gäller just nu.">
      <Stege etikett="Er referens (kod)" stege={referensStege(indata)} egen={egen} />
      <Stege etikett="Kontaktperson" stege={kontaktStege(indata)} egen={egen} />
      {visaTakt && <Stege etikett="Takt" stege={taktStege(indata)} egen={egen} />}
    </Sektion>
  )
}

// ---------------------------------------------------------------------------
// Vald enhet, region, del; en plats

function EnhetensUppgifter({ unit, setRutor, rutor, aktiv }: { unit: RecordCustomer; rutor: Rutor; setRutor: (r: Rutor) => void; aktiv: Aktivering }) {
  const k = useKundkort()
  const navigate = useNavigate()
  const kanAndra = k.canEdit && !!k.onDataChanged
  const inaktiv = unit.is_active === false
  const nummer = unit.customer_number != null ? `Eget kundnummer ${unit.customer_number}` : `Huvudkundens${k.root.customer_number != null ? ` ${k.root.customer_number}` : ''}`
  return (
    <Sektion rubrik="Enhetens uppgifter" label="Enhetens uppgifter">
      <FaktaRad etikett="Adress" varde={unit.contact_address || <span className="text-slate-500">saknas</span>} />
      <FaktaRad etikett="Faktureras på" varde={nummer} />
      <FaktaRad etikett="E-post" varde={unit.contact_email || <span className="text-slate-500">saknas</span>} />
      {inaktiv && <FaktaRad etikett="Läge" varde="Avaktiverad" />}
      <div className="flex flex-wrap gap-2 pt-3">
        {kanAndra && (
          <button type="button" onClick={() => setRutor({ ...rutor, siteModal: { site: toExistingSite(unit) } })} className={SEKUNDAR_KOMPAKT}>
            <Icon name="rapport.penna" size={16} />
            Ändra uppgifter
          </button>
        )}
        {kanAndra &&
          (inaktiv ? (
            <button
              type="button"
              onClick={() => void aktiv.setActive(unit, true)}
              disabled={aktiv.busy}
              className={SEKUNDAR_KOMPAKT}
            >
              <Icon name="allman.aterstall" size={16} />
              Återaktivera
            </button>
          ) : (
            <button type="button" onClick={() => setRutor({ ...rutor, avaktivera: unit })} className={SEKUNDAR_KOMPAKT}>
              <Icon name="allman.minus" size={16} />
              Avaktivera
            </button>
          ))}
        <button type="button" onClick={() => navigate(`${k.basePath}/${unit.id}`)} className={SEKUNDAR_KOMPAKT}>
          <Icon name="rapport.oppna" size={16} />
          Öppna enhetens kundkort
        </button>
      </div>
    </Sektion>
  )
}

/** Arvsstegens indata för en kundrad (enhet eller region) i ett avtal */
function useArvsIndata(unitId: string | null, tc: TreeContract | null): ArvsIndata {
  const k = useKundkort()
  const { root, customerById, regionLookup } = k
  return useMemo(() => {
    const unit = unitId ? customerById.get(unitId) ?? null : null
    const arRegion = !!unitId && !!regionLookup?.isRegion(unitId)
    const regionId = unitId ? (arRegion ? unitId : regionLookup?.regionOf(unitId) ?? null) : null
    const region = regionId ? customerById.get(regionId) ?? null : null
    const tu = tc && unitId ? tc.units.find((u) => u.unitId === unitId) ?? null : null
    const part = tu?.partId ? tc?.parts.find((p) => p.part.id === tu.partId)?.part ?? null : null
    return {
      enhet: unit && !arRegion ? { namn: siteDisplayName(unit), billing_reference: unit.billing_reference, contact_person: unit.contact_person } : null,
      region: region ? { namn: siteDisplayName(region), billing_reference: region.billing_reference, contact_person: region.contact_person } : null,
      del: part ? { namn: partLabel(part), invoice_reference: part.invoice_reference, contact_person: part.contact_person, visit_frequency: part.visit_frequency, visits_per_year: part.visits_per_year } : null,
      avtal: tc
        ? {
            namn: contractDisplayName(tc.contract),
            invoice_reference: tc.contract.invoice_reference ?? null,
            visit_frequency: tc.contract.visit_frequency ?? null,
            visits_per_year: tc.contract.visits_per_year ?? null,
          }
        : null,
      kund: { namn: root.company_name, billing_reference: root.billing_reference, contact_person: root.contact_person },
      enhetensTakt: tu ? { value: tu.visitFrequency, visitsPerYear: tu.visitsPerYear } : null,
      vidBehov: tu?.serviceMode === 'on_demand',
    }
  }, [unitId, tc, customerById, regionLookup, root])
}

function premieFor(k: ReturnType<typeof useKundkort>, contractId: string) {
  return {
    lines: k.contractLines ? k.contractLines.get(contractId) ?? [] : null,
    premiumEvents: k.premiumByContract.get(contractId) ?? [],
    nextPeriodStart: k.nextPeriodStartFor(contractId),
    isAdmin: k.isAdmin,
  }
}

function EnhetVald({ unitId, rutor, setRutor, aktiv }: { unitId: string; rutor: Rutor; setRutor: (r: Rutor) => void; aktiv: Aktivering }) {
  const k = useKundkort()
  const { selContract, selUnit, selUnitCustomer, stationInfo } = k
  const indata = useArvsIndata(unitId, selContract)
  const cs = selUnit?.contractSiteId ? k.data.contractSites.find((x) => x.id === selUnit.contractSiteId) : undefined
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Arvsstegen indata={indata} egen="enhet" rubrik="Var värdena kommer ifrån" />
      {selUnitCustomer && <EnhetensUppgifter unit={selUnitCustomer} rutor={rutor} setRutor={setRutor} aktiv={aktiv} />}
      {selContract && selUnit ? (
        <UnitSettings
          tc={selContract}
          unit={selUnit}
          customer={selUnitCustomer}
          agreedCounts={cs?.agreed_station_counts ?? null}
          onSite={sumOnSite(stationInfo?.byType ?? null, [selUnit.unitId])}
          onSaved={() => void k.handleChanged()}
          premie={premieFor(k, selContract.contract.id)}
        />
      ) : (
        <p className="text-sm text-slate-500">Enheten ligger inte i något avtal. Lägg till den i ett avtal under Avtal och innehåll, Omfattning.</p>
      )}
      {selContract && selUnit?.contractSiteId && <FinnsUnder text={selUnit.activeTo ? `${selUnit.name} är uppsagd, sista dag ${selUnit.activeTo}. Ångra uppsägningen under Löptid och uppsägning.` : `Säg upp ${selUnit.name} medan avtalet och övriga enheter löper vidare.`} avsnitt="loptid" />}
    </div>
  )
}

function RegionVald({ regionId, rutor, setRutor }: { regionId: string; rutor: Rutor; setRutor: (r: Rutor) => void }) {
  const k = useKundkort()
  const region = k.customerById.get(regionId) ?? null
  const indata = useArvsIndata(regionId, k.selContract)
  const kanAndra = k.canEdit && !!k.onDataChanged
  if (!region) return null
  const namn = siteDisplayName(region)
  const enheter = k.units.filter((u) => !u.is_regional && u.region_customer_id === regionId).length
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik={`Inställningar för ${namn}`} label={`Inställningar för ${namn}`} hoger={`${enheter} ${enheter === 1 ? 'enhet' : 'enheter'}`}>
        <p className="text-xs text-slate-500 pb-1">Gäller enheterna i regionen som inte har egna värden.</p>
        <Stege etikett="Er referens (kod)" stege={referensStege(indata)} egen="region" />
        <Stege etikett="Kontaktperson" stege={kontaktStege(indata)} egen="region" />
        {kanAndra && (
          <div className="flex flex-wrap gap-2 pt-3">
            <button type="button" onClick={() => setRutor({ ...rutor, siteModal: { site: toExistingSite(region) } })} className={SEKUNDAR_KOMPAKT}>
              <Icon name="rapport.penna" size={16} />
              Ändra regionen
            </button>
            {k.root.organization_id && (
              <button type="button" onClick={() => setRutor({ ...rutor, regioner: true })} className={SEKUNDAR_KOMPAKT}>
                <Icon name="rapport.karta" size={16} />
                Gränsen på kartan
              </button>
            )}
          </div>
        )}
      </Sektion>
      {/* Regionen omfattas av avtalet: avtalets inställningar för raden som förut */}
      {k.selContract && k.selUnit && (
        <UnitSettings
          tc={k.selContract}
          unit={k.selUnit}
          customer={k.selUnitCustomer}
          agreedCounts={(k.selUnit.contractSiteId ? k.data.contractSites.find((x) => x.id === k.selUnit?.contractSiteId)?.agreed_station_counts : null) ?? null}
          onSite={sumOnSite(k.stationInfo?.byType ?? null, [k.selUnit.unitId])}
          onSaved={() => void k.handleChanged()}
          premie={premieFor(k, k.selContract.contract.id)}
        />
      )}
    </div>
  )
}

/** En kund med en plats: platsen och Gör om till multi-site */
function EnPlats({ rutor, setRutor }: { rutor: Rutor; setRutor: (r: Rutor) => void }) {
  const k = useKundkort()
  const { root } = k
  const kanAndra = k.canEdit && !!k.onDataChanged
  const stationer = k.stationInfo ? k.stationInfo.total.get(root.id) ?? 0 : null
  return (
    <div className="flex flex-col gap-8 min-w-0">
      <Sektion rubrik="Platsen" label="Platsen" lank="Ändra adress" onLank={() => k.openSection('kund')}>
        <FaktaRad etikett="Adress" varde={root.contact_address || <span className="text-slate-500">saknas</span>} />
        <FaktaRad etikett="Stationer" varde={stationer ?? '…'} />
        <FaktaRad
          etikett="Kod på fakturan"
          varde={
            root.billing_reference ? (
              root.billing_reference
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <Punkt ton="gul" />
                saknas
              </span>
            )
          }
          not={<span className="text-[11px] text-slate-500">blir Er referens på fakturan</span>}
        />
      </Sektion>
      {kanAndra && !rutor.laggTill && (
        <section aria-label="Gör om till multi-site" className="rounded-2xl border border-slate-700 bg-slate-900/40 p-4 sm:p-5 flex flex-col gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Kunden är inte multi-site</h3>
            <p className="text-sm text-slate-400 mt-1">
              Avtal, priser och fakturering gäller den enda platsen. Får kunden fler adresser som ska ha egna stationer, besök eller koder på fakturan gör du om kunden
              till multi-site.
            </p>
          </div>
          <DetHarHander
            rubrik="Det här händer"
            punkter={[
              'Kunden blir multi-site med kunden som huvudkontor. Kundnummer, fakturaväg, avtal och dagens stationer ligger kvar på huvudkontoret.',
              'Du lägger till den första enheten i tre steg. Kunden blir multi-site först när du trycker Spara enheten.',
              'Avsnittet byter namn till Enheter och får en tabell med sök.',
            ]}
          />
          <div>
            <button type="button" onClick={() => setRutor({ ...TOMMA_RUTOR, laggTill: { regionId: null } })} className={KNAPP_SEKUNDAR}>
              <Icon name="avtalskarta.enhet" size={20} />
              Gör om till multi-site
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

function Guide() {
  const k = useKundkort()
  const wizard = k.partWizard
  const tc = wizard ? findContract(k.model, wizard.contractId) : null
  if (!wizard || !tc) return null
  return (
    <NyDel
      key={`${tc.contract.id}-${wizard.mode}`}
      tc={tc}
      lines={k.contractLines ? k.contractLines.get(tc.contract.id) ?? [] : null}
      premiumEvents={k.premiumByContract.get(tc.contract.id) ?? []}
      nextPeriodStart={k.nextPeriodStartFor(tc.contract.id)}
      isAdmin={k.isAdmin}
      mode={wizard.mode}
      onClose={() => k.setPartWizard(null)}
      onSaved={() => {
        k.setPartWizard(null)
        void k.handleChanged()
      }}
    />
  )
}

function Stack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-6 min-w-0">{children}</div>
}

function Innehall() {
  const k = useKundkort()
  const [rutor, setRutor] = useState<Rutor>(TOMMA_RUTOR)
  const aktiv = useAktivering()
  const { selection, selContract, selPart, stationInfo } = k
  const panel = <RutorPanel rutor={rutor} setRutor={setRutor} aktiv={aktiv} />

  // En plats: ingen enhetslista
  if (!k.showUnitsSection) {
    return (
      <Stack>
        <EnPlats rutor={rutor} setRutor={setRutor} />
        {panel}
      </Stack>
    )
  }

  if (selection.kind === 'del' && selContract && selPart) {
    return (
      <div className="flex flex-col gap-10 min-w-0">
        <PartSettings
          tc={selContract}
          tp={selPart}
          onSite={sumOnSite(stationInfo?.byType ?? null, selPart.units.map((u) => u.unitId))}
          onSaved={() => void k.handleChanged()}
          premie={premieFor(k, selContract.contract.id)}
        />
        <Stack>
          <Verktyg rutor={rutor} setRutor={setRutor} tc={selContract} />
          {panel}
          <Enhetslista begransa={{ typ: 'del', id: selPart.part.id }} />
        </Stack>
      </div>
    )
  }
  if (selection.kind === 'avrop' && selContract) {
    return (
      <div className="flex flex-col gap-10 min-w-0">
        <AvropSettings tc={selContract} />
        <Stack>
          {panel}
          <Enhetslista />
        </Stack>
      </div>
    )
  }
  if (selection.kind === 'enhet' && k.selectedRegionId === selection.unitId) {
    return (
      <Stack>
        <Verktyg rutor={rutor} setRutor={setRutor} tc={k.avsnittetsAvtal} />
        {panel}
        <RegionVald regionId={selection.unitId} rutor={rutor} setRutor={setRutor} />
        <Enhetslista begransa={{ typ: 'region', id: selection.unitId }} />
      </Stack>
    )
  }
  if (selection.kind === 'enhet') {
    return (
      <Stack>
        {panel}
        <EnhetVald unitId={selection.unitId} rutor={rutor} setRutor={setRutor} aktiv={aktiv} />
      </Stack>
    )
  }
  // Kunden eller ett avtal vald
  return (
    <Stack>
      <Verktyg rutor={rutor} setRutor={setRutor} tc={k.avsnittetsAvtal} />
      {panel}
      <Enhetslista />
    </Stack>
  )
}

export default function Enheter() {
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.enheter} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          <Guide />
          <Innehall />
        </div>
      )}
    </Mangder>
  )
}
