// src/components/admin/customers/record/kundkort3/avsnitt/Stationer.tsx
// Avsnittet Stationer och tillägg (kundkort 3, etapp 10, skissen
// d_multi_stationer.png och k_multi_besluta.png).
//   Att besluta        överst: tilläggsstationer som väntar på kontorets
//                      beslut, en rad per enhet med stationstyperna. Det enda
//                      stället där tillägg beslutas; Översikt (Att göra) och
//                      avtalets grupp Innehåll länkar hit. Besluta öppnar
//                      beslutsrutan (AddonDecisionCore, oförändrad).
//   Beståndet          talen och, för kunder med flera enheter, en tabell per
//                      enhet (stationer, tillägg, avtalat mot på plats, läge).
//                      Kartan och stationslistan (CustomerEquipmentSection)
//                      visas för en vald enhet och för kund med en enhet. För
//                      hela kunden eller en del monteras den först när man
//                      ber om kontrolläget per enhet: den läser alla
//                      stationers kontroller och drar in kartan.
//   Tillägg och utfall som förut (TillaggUtfall).
// Rader och tal räknas ur kundkortets stationsrader (useStationer) och
// arbetslistan, ingen egen läsning.

import { useMemo, useState } from 'react'
import { customerRowName } from '../../../../../../hooks/useCustomerRecord'
import { addonUnitIdsForContract, bricksForUnits } from '../../../../../../hooks/useAddonBricks'
import { ADDON_DECISION_LABEL, effectiveAddonDecisionMode } from '../../../../../../shared/addonAutoDecision'
import { Icon } from '../../../../../icons/Icon'
import CustomerEquipmentSection from '../../CustomerEquipmentSection'
import TillaggUtfall from '../../kundkort2/TillaggUtfall'
import TillaggBeslutas from '../../kundkort2/TillaggBeslutas'
import { KNAPP_PRIMAR, KNAPP_SEKUNDAR, SEKTION_LANK, TABELL, TABELL_HUVUD, TABELL_RAD } from '../../kundkort2/styles'
import { Sektion, Siffra, Siffror, StatusPunkt } from '../../kundkort2/ui'
import { serializeSelection, type TreeContract } from '../../kundkort2/selection'
import { Felruta } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { FinnsUnder, Mangder, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'
import { attBeslutaRader, bestandsRader, typerText, type AttBeslutaRad } from '../stationerRader'

export default function Stationer() {
  return (
    <>
      <Urvalstext />
      <Mangder mangder={AVSNITTETS_MANGDER.stationer}>
        {() => (
          <div className="flex flex-col gap-9 min-w-0">
            <AttBesluta />
            <Bestandet />
            <TillaggOchUtfall />
          </div>
        )}
      </Mangder>
    </>
  )
}

// ---------------------------------------------------------------------------
// Att besluta

function useAttBesluta(): AttBeslutaRad[] {
  const k = useKundkort()
  const { model, root, units, data, today, addonBricksByCustomer, workItems, scope } = k
  return useMemo(() => {
    const unitIdList = units.map((u) => u.id)
    const avtal = model.contracts
      .filter((tc) => !tc.contract.fromCustomerRow)
      .map((tc) => ({
        contractId: tc.contract.id,
        bricks: bricksForUnits(addonBricksByCustomer, addonUnitIdsForContract(tc.contract, root.id, unitIdList, data.contractSites, today)),
      }))
    return attBeslutaRader({
      avtal,
      workItems,
      scope,
      unitName: (id) => {
        const c = id === root.id ? root : units.find((u) => u.id === id)
        return c ? customerRowName(c) : 'Okänd enhet'
      },
    })
  }, [model, root, units, data.contractSites, today, addonBricksByCustomer, workItems, scope])
}

/** Avtalet vars beslutsläge visas i rubriken: det valda, annars kundens enda */
function beslutsAvtal(contracts: TreeContract[], vald: TreeContract | null): TreeContract | null {
  if (vald && !vald.contract.fromCustomerRow) return vald
  const riktiga = contracts.filter((tc) => !tc.contract.fromCustomerRow)
  return riktiga.length === 1 ? riktiga[0] : null
}

function AttBesluta() {
  const k = useKundkort()
  const rader = useAttBesluta()
  const [andra, setAndra] = useState(false)
  if (!k.onDataChanged || k.model.contracts.length === 0) return null
  const antal = rader.reduce((s, r) => s + r.antal, 0)
  const tc = beslutsAvtal(k.model.contracts, k.avsnittetsAvtal)
  const lage = tc ? effectiveAddonDecisionMode(tc.contract as { annual_value: number | null; addon_decision_mode?: string | null }) : null
  const laddar = !k.stationer.rader && !k.stationer.fel
  return (
    <div id="att-besluta">
      <Sektion
        rubrik={`Att besluta (${antal})`}
        label="Att besluta"
        hoger={
          tc && lage ? (
            <span className="inline-flex flex-wrap items-baseline gap-x-3">
              <span>Beslutas: {ADDON_DECISION_LABEL[lage].toLowerCase()}</span>
              <button type="button" onClick={() => setAndra((v) => !v)} className={SEKTION_LANK} aria-expanded={andra}>
                {andra ? 'Stäng' : 'Ändra'}
              </button>
            </span>
          ) : null
        }
      >
        {tc && andra && (
          <div className="mb-4 max-w-xl rounded-xl border border-slate-800 px-4 py-3">
            <TillaggBeslutas contract={tc.contract} canApprove={!!k.profile?.can_approve_invoices} onChanged={k.handleChanged} />
          </div>
        )}
        <p className="text-sm text-slate-400 max-w-3xl">
          När teknikern sätter ut stationer utöver avtalet hamnar de här. Kontoret väljer om de ska faktureras som tillägg eller läggas in i avtalet.
        </p>
        {k.stationer.fel && !k.stationer.rader ? (
          <div className="mt-3">
            <Felruta mangd="stationerna" detalj={k.stationer.fel} onForsokIgen={k.stationer.lasOm} />
          </div>
        ) : laddar ? (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-400">
            <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
            Hämtar stationerna
          </p>
        ) : rader.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Inga tilläggsstationer väntar på beslut.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-800">
            {rader.map((r) => (
              <li key={r.nyckel} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-100">
                    {typerText(r.typer)} på {r.enhet}
                  </p>
                  {(r.sedan || r.arenden.length > 0) && (
                    <p className="text-xs text-slate-500">
                      {r.sedan ? `Väntar sedan ${r.sedan}` : ''}
                      {r.sedan && r.arenden.length > 0 ? ', ' : ''}
                      {r.arenden.length > 0 ? `${r.arenden.length === 1 ? 'ärende' : 'ärenden'} ${r.arenden.join(', ')}` : ''}
                    </p>
                  )}
                </div>
                <button type="button" onClick={() => k.decideAddons(r.contractId, r.unitId)} className={KNAPP_PRIMAR}>
                  <Icon name="kund.beslut" size={16} />
                  Besluta
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sektion>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Beståndet

function Bestandet() {
  const k = useKundkort()
  const { equipmentFamily, inspectionsF } = k.filtered
  const [visaAlla, setVisaAlla] = useState(false)
  const [visaKontrollage, setVisaKontrollage] = useState(false)
  const enhet = k.selection.kind === 'enhet'
  // Kund med en enhet eller vald enhet: kartan direkt. Annars tabellen per enhet.
  const tabell = !enhet && k.units.length > 0
  const attBesluta = useAttBesluta()
  const rader = useMemo(() => {
    if (!tabell) return []
    const ids = [
      ...(!k.scope.unitIds || k.scope.unitIds.has(k.root.id) ? [k.root.id] : []),
      ...k.filtered.unitsF.map((u) => u.id),
    ]
    const vantar = new Map<string, number>()
    for (const r of attBesluta) vantar.set(r.unitId, (vantar.get(r.unitId) ?? 0) + r.antal)
    return bestandsRader({
      unitIds: ids,
      rootId: k.root.id,
      model: k.model,
      contractSites: k.data.contractSites,
      stationer: k.stationInfo,
      vantar,
      namn: (id) => {
        const c = k.customerById.get(id)
        return c ? customerRowName(c) : 'Okänd enhet'
      },
    })
  }, [tabell, k.scope, k.root.id, k.filtered.unitsF, attBesluta, k.model, k.data.contractSites, k.stationInfo, k.customerById])

  const ids = k.scope.unitIds
  const summa = (m: Map<string, number> | undefined) => {
    if (!m) return null
    let s = 0
    for (const [id, n] of m) if (!ids || ids.has(id)) s += n
    return s
  }
  const stationer = summa(k.stationInfo?.total)
  const tillagg = summa(k.stationInfo?.addon)
  const senaste = inspectionsF
    .map((s) => s.completed_at)
    .filter((d): d is string => !!d)
    .sort()
    .pop()
  const vantarTotalt = attBesluta.reduce((s, r) => s + r.antal, 0)
  const galler = k.selection.kind === 'kund' ? 'Hela kunden' : k.urvalsNamn

  const visade = visaAlla ? rader : rader.slice(0, 8)
  return (
    <Sektion rubrik="Beståndet" label="Beståndet" hoger={galler}>
      <Siffror>
        <Siffra varde={stationer == null ? '…' : String(stationer)} etikett="Stationer" not="aktiva" />
        <Siffra varde={tillagg == null ? '…' : String(tillagg)} etikett="Varav tillägg" not="utöver avtalet" />
        <Siffra varde={senaste ? senaste.slice(0, 10) : 'ingen'} etikett="Senaste kontroll" ton={senaste ? 'neutral' : 'tom'} liten={!senaste} />
        <Siffra varde={String(vantarTotalt)} etikett="Att besluta" not="tilläggsstationer" ton={vantarTotalt > 0 ? 'gul' : 'tom'} />
      </Siffror>

      {tabell && (
        <div className="mt-5">
          {rader.length === 0 ? (
            <p className="text-sm text-slate-500">Inga enheter i urvalet.</p>
          ) : (
            <div className={TABELL}>
              <div className={`grid grid-cols-[minmax(0,1fr)_72px_64px_minmax(0,170px)_minmax(0,170px)] ${TABELL_HUVUD} max-md:hidden`}>
                <span>Enhet</span>
                <span className="text-right">Stationer</span>
                <span className="text-right">Tillägg</span>
                <span>Avtalat mot på plats</span>
                <span>Läge</span>
              </div>
              {visade.map((r) => (
                <button
                  key={r.unitId}
                  type="button"
                  onClick={() => k.select({ kind: 'enhet', contractId: r.contractId, unitId: r.unitId })}
                  className={`grid grid-cols-[minmax(0,1fr)_72px_64px_minmax(0,170px)_minmax(0,170px)] max-md:grid-cols-[minmax(0,1fr)_auto] ${TABELL_RAD}`}
                  title="Visa enhetens stationer och karta"
                >
                  <span className="truncate text-sm text-slate-100">{r.namn}</span>
                  <span className="text-right text-sm tabular-nums text-slate-200 max-md:hidden">{r.stationer ?? '…'}</span>
                  <span className="text-right text-sm tabular-nums text-slate-200 max-md:hidden">{r.tillagg ?? '…'}</span>
                  <span className="min-w-0 max-md:hidden">
                    <StatusPunkt ton={r.motPaPlats.ton}>{r.motPaPlats.text}</StatusPunkt>
                  </span>
                  <span className="min-w-0 justify-self-start">
                    <StatusPunkt ton={r.lage.ton}>{r.lage.text}</StatusPunkt>
                  </span>
                </button>
              ))}
            </div>
          )}
          <p className="mt-2 text-sm text-slate-400">
            Det som behöver åtgärdas ligger överst. Välj en enhet för att se kartan och stationerna.{' '}
            {rader.length > 8 && !visaAlla && (
              <button type="button" onClick={() => setVisaAlla(true)} className="text-[#20c58f] hover:underline underline-offset-4">
                Visa alla {rader.length}
              </button>
            )}
          </p>
          <div className="mt-4">
            {visaKontrollage ? (
              equipmentFamily && (
                <CustomerEquipmentSection
                  key={serializeSelection(k.selection)}
                  root={equipmentFamily.root}
                  units={equipmentFamily.units}
                  inspections={inspectionsF}
                />
              )
            ) : (
              <button type="button" onClick={() => setVisaKontrollage(true)} className={KNAPP_SEKUNDAR}>
                <Icon name="sok.stationer" size={16} />
                Visa kontrolläget per enhet
              </button>
            )}
          </div>
        </div>
      )}

      {!tabell && (
        <div className="mt-5">
          {equipmentFamily ? (
            <CustomerEquipmentSection
              key={serializeSelection(k.selection)}
              root={equipmentFamily.root}
              units={equipmentFamily.units}
              inspections={inspectionsF}
            />
          ) : (
            <p className="text-sm text-slate-500">Inga enheter i urvalet.</p>
          )}
        </div>
      )}
    </Sektion>
  )
}

// ---------------------------------------------------------------------------
// Tillägg och utfall

function TillaggOchUtfall() {
  const k = useKundkort()
  const tc = k.avsnittetsAvtal
  return (
    <div className="flex flex-col gap-4">
      {k.stationer.fel && !k.stationer.rader ? (
        <Felruta mangd="tilläggsstationerna" detalj={k.stationer.fel} onForsokIgen={k.stationer.lasOm} />
      ) : (
        <TillaggUtfall
          data={k.addonData}
          model={k.model}
          scope={k.scope}
          unitName={(id) => {
            const c = k.customerById.get(id)
            return c ? customerRowName(c) : 'Okänd enhet'
          }}
          nextPeriodStart={k.nextPeriodStartFor}
          onDecide={k.decideAddons}
        />
      )}
      {k.onDataChanged && tc && !tc.contract.fromCustomerRow && (
        <FinnsUnder
          text="Tilläggsregler och faktureringsgrupper finns i avtalets grupp Innehåll och utrustning."
          knapp="Innehåll och utrustning"
          onClick={() => k.openSettingsGroup(tc.contract.id, 'innehall')}
        />
      )}
      {k.units.length > 0 && (
        <FinnsUnder text="Avtalat antal stationer per enhet eller del ställs in i enhetens eller delens inställningar under Enheter och regioner." avsnitt="enheter" />
      )}
    </div>
  )
}

