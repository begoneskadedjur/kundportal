// src/components/admin/customers/record/kundkort3/delar.tsx
// Delar som flera avsnitt använder (kundkort 3, etapp 4): laddrad och
// felrutor per datamängd, avtalsväljaren, avtalets inställningsgrupper i ett
// avsnitt, avtalet som papper, tomma avtal och länkraden "finns under".
// Allt läser kundkortets context.

import { useContext, useEffect, type ReactNode } from 'react'
import { DATAMANGD_TEXT, contractDisplayName, type Datamangd } from '../../../../../hooks/useCustomerRecord'
import { isTerminatedButRunning } from '../../../../../utils/contractLifecycle'
import { addonUnitIdsForContract, bricksForUnits } from '../../../../../hooks/useAddonBricks'
import { Icon } from '../../../../icons/Icon'
import { EmptyContractsIllustration } from '../ContractGlyphs'
import AgreementDocument from '../kundkort2/AgreementDocument'
import AvtalsTidslinje from '../kundkort2/AvtalsTidslinje'
import AvtalsInstallningar from '../kundkort2/AvtalsInstallningar'
import { KNAPP_PRIMAR, SEKUNDAR_KOMPAKT, SPARA_KOMPAKT } from '../kundkort2/styles'
import { Sektion } from '../kundkort2/ui'
import { KUND, findContract, type TreeContract } from '../kundkort2/selection'
import type { SettingsGroup } from '../contractCompleteness'
import { Felruta, Laddar } from './Felruta'
import { useKundkort } from './KundkortContext'
import { AvsnittetsId } from './avsnittetsId'
import { AVSNITT, type AvsnittId, type FaktureringUnder } from './avsnitt'

/** Felrutor för de mängder som inte gick att hämta */
export function Felrutor({ mangder }: { mangder: Datamangd[] }) {
  const k = useKundkort()
  const fel = mangder.filter((m) => k.data.lage[m] === 'fel')
  if (fel.length === 0) return null
  return (
    <div className="flex flex-col gap-2 mb-4">
      {fel.map((m) => (
        <Felruta key={m} mangd={DATAMANGD_TEXT[m]} detalj={k.data.fel[m]} onForsokIgen={k.onRetry ? () => k.onRetry?.(m) : undefined} />
      ))}
    </div>
  )
}

/** "Hämtar fakturor, ärenden" medan någon av mängderna laddar, annars null */
export function useLaddarText(mangder: Datamangd[]): string | null {
  const k = useKundkort()
  const laddar = mangder.filter((m) => k.data.lage[m] === 'laddar')
  return laddar.length > 0 ? `Hämtar ${laddar.map((m) => DATAMANGD_TEXT[m]).join(', ')}` : null
}

/**
 * Innehåll som bygger på datamängder: laddrad medan de hämtas, felrutor när
 * någon felat. visaVidFel = innehållet visas ändå under felrutorna (avsnittet
 * bygger bara delvis på mängderna).
 */
export function Mangder({ mangder, visaVidFel = false, children }: { mangder: Datamangd[]; visaVidFel?: boolean; children: () => ReactNode }) {
  const k = useKundkort()
  const laddar = useLaddarText(mangder)
  const harFel = mangder.some((m) => k.data.lage[m] === 'fel')
  if (laddar) {
    return (
      <>
        <Felrutor mangder={mangder} />
        <Laddar text={laddar} />
      </>
    )
  }
  if (harFel && !visaVidFel) return <Felrutor mangder={mangder} />
  return (
    <>
      <Felrutor mangder={mangder} />
      {children()}
    </>
  )
}

/** Felrutan för fakturaplanen (kommande fakturor) */
export function PlanFelruta() {
  const k = useKundkort()
  if (!k.upcomingError) return null
  return (
    <div className="mb-4">
      <Felruta mangd="kommande fakturor" detalj={k.upcomingError} onForsokIgen={k.retryPlan} />
    </div>
  )
}

/** Raden "Visar bara ..." överst i avsnitt som följer urvalet */
export function Urvalstext() {
  const k = useKundkort()
  if (k.selection.kind === 'kund') return null
  return <p className="text-sm text-slate-500 mb-3">{k.scopeText}</p>
}

/**
 * Länkrad till ett annat avsnitt där en funktion ligger tills avsnittet byggts
 * om: text och en knapp med pil.
 */
export function FinnsUnder({
  text,
  avsnitt,
  under,
  knapp,
  onClick,
}: {
  text: ReactNode
  avsnitt?: AvsnittId
  under?: FaktureringUnder
  /** Knappens text, annars avsnittets rubrik */
  knapp?: string
  /** Egen handling i stället för att bara byta avsnitt */
  onClick?: () => void
}) {
  const k = useKundkort()
  const go = onClick ?? (avsnitt ? () => k.openSection(avsnitt, under ? { under } : undefined) : undefined)
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-slate-800 px-4 py-2.5">
      <p className="text-sm text-slate-400 min-w-0">{text}</p>
      {go && (
        <button
          type="button"
          onClick={go}
          className="min-h-[44px] inline-flex items-center gap-1.5 text-sm text-[#20c58f] hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
        >
          {knapp ?? (avsnitt ? AVSNITT[avsnitt].rubrik : 'Öppna')}
          <Icon name="allman.chevron" size={16} />
        </button>
      )}
    </div>
  )
}

/**
 * Avtalsväljaren i avsnitt som gäller ett avtal: kundens enda avtal eller det
 * valda visas direkt. Har kunden flera och inget är valt väljs det här.
 */
export function MedAvtal({ children, tomText }: { children: (tc: TreeContract) => ReactNode; tomText?: string }) {
  const k = useKundkort()
  if (k.avsnittetsAvtal) return <>{children(k.avsnittetsAvtal)}</>
  if (k.model.contracts.length === 0) {
    return <p className="text-sm text-slate-500">{tomText ?? 'Kunden har inget aktivt avtal.'}</p>
  }
  return (
    <section aria-label="Välj avtal" className="flex flex-col gap-3">
      <p className="text-sm text-slate-300">
        Kunden har {k.model.contracts.length} avtal. Välj vilket du vill se.
      </p>
      <div className="flex flex-col gap-2">
        {k.model.contracts.map((tc) => (
          <button
            key={tc.contract.id}
            type="button"
            onClick={() => k.select({ kind: 'avtal', contractId: tc.contract.id })}
            className="min-h-[48px] flex items-center justify-between gap-3 rounded-xl border border-slate-700 px-4 py-2 text-left hover:bg-slate-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Icon name="kund.avtal" size={16} className="text-slate-500 flex-shrink-0" />
              <span className="text-sm font-medium text-slate-100 truncate">{contractDisplayName(tc.contract)}</span>
            </span>
            <Icon name="allman.chevron" size={16} className="text-slate-500" />
          </button>
        ))}
      </div>
    </section>
  )
}

/**
 * Avtalets inställningsgrupper i ett avsnitt (AvtalsInstallningar med en fast
 * uppsättning grupper). Kundkortets avtalsfält utan riktigt avtal visar
 * Skapa avtal och Nolla avtalsfält i stället.
 */
export function AvtalsGrupperFor({
  tc,
  grupper,
  rubrik,
  utanUppsagning = false,
}: {
  tc: TreeContract
  grupper: (SettingsGroup | 'puls')[]
  rubrik?: string
  /** Säg upp och Ångra uppsägning visas av avsnittet självt (Löptid och uppsägning) */
  utanUppsagning?: boolean
}) {
  const k = useKundkort()
  const egetAvsnitt = useContext(AvsnittetsId)
  const c = tc.contract
  const visas = !egetAvsnitt || k.avsnitt === egetAvsnitt
  // Avtalets historik i grupperna visar avtalshändelserna (lat mängd)
  const begar = k.begar
  useEffect(() => {
    if (visas && !c.fromCustomerRow) begar?.('handelser')
  }, [visas, c.fromCustomerRow, begar])
  if (!visas) return null
  if (c.fromCustomerRow) {
    return (
      <Sektion rubrik="Kundkortets avtal" label="Kundkortets avtal">
        <p className="text-sm text-slate-300">
          Avtalet finns bara som fält på kundkortet. Skapa ett riktigt avtal för att kunna lägga in tjänster, kostnader, omfattning och prislista.
        </p>
        {k.canEdit && k.onDataChanged && (
          <div className="flex flex-wrap gap-2 pt-3">
            <button type="button" onClick={() => k.setNyttAvtal({ source: `kundrad:${c.id}` })} className={SPARA_KOMPAKT}>
              Skapa avtal
            </button>
            {k.papers.length > 0 && (
              <button type="button" onClick={() => void k.clearRowFields(c)} className={SEKUNDAR_KOMPAKT}>
                Nolla avtalsfält
              </button>
            )}
          </div>
        )}
      </Sektion>
    )
  }
  if (!k.onDataChanged) return null
  const open =
    k.settingsOpen && k.settingsOpen.contractId === c.id && (grupper as string[]).includes(k.settingsOpen.group) ? k.settingsOpen : null
  const unitIdList = k.units.map((u) => u.id)
  const stationIds = addonUnitIdsForContract(c, k.root.id, unitIdList, k.data.contractSites, k.today)
  const bricks = bricksForUnits(k.addonBricksByCustomer, stationIds)
  const stationCount = stationIds.reduce(
    (sum, id) => {
      const sc = k.stationsByCustomer.get(id)
      return sc ? { outdoor: sum.outdoor + sc.outdoor, indoor: sum.indoor + sc.indoor, addon: sum.addon + sc.addon } : sum
    },
    { outdoor: 0, indoor: 0, addon: 0 }
  )
  return (
    <AvtalsInstallningar
      key={c.id}
      data={k.data}
      contract={c}
      grupper={grupper}
      rubrik={rubrik}
      utanUppsagning={utanUppsagning}
      group={open?.group ?? null}
      jumpKey={open?.jump}
      onChangeGroup={(g) => k.setSettingsOpen(g ? { contractId: c.id, group: g, focusAnchor: false } : null)}
      onChanged={k.handleChanged}
      focusAnchor={open?.focusAnchor ?? false}
      bricks={bricks}
      stationCount={stationCount}
      onDecideBricks={(list, zone) => k.decideBricks(c, list, zone)}
      onOpenPlan={() => void k.fakturaKontroll.open()}
      reloadKey={k.fakturaKontroll.appliedKey + k.bricksKey}
      onDeleted={() => {
        k.setSettingsOpen(null)
        k.select(KUND)
      }}
    />
  )
}

/** Avtalet som papper (§ 1 till § 5 med löptidsstapeln överst) */
export function Avtalspapper({ contractId }: { contractId: string }) {
  const k = useKundkort()
  const tc = findContract(k.model, contractId)
  if (!tc) return null
  const owner = k.customerById.get(tc.contract.customer_id ?? '') ?? k.root
  const fw = tc.contract.framework_id ? k.frameworks.byId.get(tc.contract.framework_id) : undefined
  const lines = k.contractLines ? k.contractLines.get(tc.contract.id) ?? [] : null
  // Delar kräver avtalets bärande § 4-rad (avropsavtal har ingen)
  const canPart = k.canEdit && !!k.onDataChanged && !!lines?.some((l) => l.is_premium_carrier)
  return (
    <AgreementDocument
      lopTid={
        <AvtalsTidslinje
          contract={tc.contract}
          onAngra={k.isOffice && k.onDataChanged && isTerminatedButRunning(tc.contract) ? () => k.setAngraFranTidslinje(tc.contract) : undefined}
        />
      }
      tc={tc}
      owner={owner}
      frameworkName={fw ? fw.diary_number || fw.name : null}
      premiumEvents={k.premiumByContract.get(tc.contract.id) ?? []}
      contractSites={k.data.contractSites}
      lines={lines}
      upcoming={k.upcoming}
      beyond={k.beyond}
      adhocGrouping={k.customer.adhoc_invoice_grouping}
      pendingAddonStations={k.pendingStationsFor(tc.contract.id, null)}
      regions={k.regionLookup}
      regionColors={k.regionColors}
      onSelect={k.select}
      onTab={k.openTab}
      onOpenSettings={(g) => k.openSettingsGroup(tc.contract.id, g)}
      onNewPart={canPart ? () => k.openPartWizard(tc.contract.id, 'ny') : undefined}
      onSplit={canPart && tc.parts.length === 0 ? () => k.openPartWizard(tc.contract.id, 'dela') : undefined}
      onOpenAddons={k.openAddons}
      onDecideAddons={() => k.decideAddons(tc.contract.id, null)}
    />
  )
}

/** Inga aktiva avtal: illustration och Skapa avtal */
export function TommaAvtal() {
  const k = useKundkort()
  return (
    <div className="flex flex-col items-center text-center py-10 rounded-2xl border border-dashed border-slate-800">
      <EmptyContractsIllustration className="mb-4" />
      <p className="text-sm text-slate-300 font-medium">Inga aktiva avtal</p>
      <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">Skapa ett avtal så syns det här med omfattning, pris och löptid.</p>
      {k.onDataChanged && k.canEdit && (
        <button type="button" onClick={() => k.setNyttAvtal({ source: null })} className={`mt-3 ${KNAPP_PRIMAR}`}>
          <Icon name="allman.plus" size={16} />
          Skapa avtal
        </button>
      )}
    </div>
  )
}
