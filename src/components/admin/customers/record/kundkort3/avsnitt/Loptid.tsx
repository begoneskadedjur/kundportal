// src/components/admin/customers/record/kundkort3/avsnitt/Loptid.tsx
// Avsnittet Löptid och uppsägning (kundkort 3, etapp 7, skissens
// d_multi_loptid, k_liten_loptid och k_region_enhet_uppsagning).
//
// Avtalsväljaren överst när kunden har flera avtal. Sedan Löptid (stapeln med
// start, i dag, sista uppsägningsdag och slut, faktan och Ändra löptiden som
// öppnar gruppen Löptid), Uppsägning (Säg upp hela avtalet och Säg upp en
// enhet sida vid sida, var och en med Det här händer, arvsstegen för enheten
// och enheter som redan är uppsagda), Avetablering (avgiften, flyttad hit från
// avtalets inställningar) och Radera avtalet.
//
// Sista uppsägningsdag kommer från kundkortTal (samma som huvudet). Rutorna är
// desamma som förut: Säg upp avtalet och Ångra uppsägningen öppnas av
// kundkortets ram (setUppsagningOppen), enhetens ruta är SagUppEnhetModal och
// Radera avtalet ligger i AvtalsInstallningar. Säg upp och Ångra visas bara
// här, en gång (gruppen Löptid får dem inte, och tidslinjen visas utan Ångra).
// Beräkningarna ligger i ../loptid/loptid.ts (testad).

import { useContext, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { contractDisplayName, contractEffectiveAnnualValue, customerRowName } from '../../../../../../hooks/useCustomerRecord'
import { addonUnitIdsForContract, bricksForUnits } from '../../../../../../hooks/useAddonBricks'
import { angraUppsagdEnhet } from '../../../../../../services/avetableringService'
import { ContractScopeService } from '../../../../../../services/contractScopeService'
import { siteDisplayName } from '../../../../../../shared/siteHierarchy'
import SagUppEnhetModal from '../../../SagUppEnhetModal'
import AvtalsTidslinje from '../../kundkort2/AvtalsTidslinje'
import AvtalsInstallningar, { type AvtalsVy } from '../../kundkort2/AvtalsInstallningar'
import { LoptidGrupp } from '../../kundkort2/AvtalsGrupper'
import { AVTAL_HJALP, ENHET_HJALP, GRUPP_HJALP, KUND_HJALP } from '../../kundkort2/installningarHjalp'
import { partLabel } from '../../kundkort2/agreement'
import { KUND, type TreeContract, type TreeUnit } from '../../kundkort2/selection'
import { FALT_KOMPAKT, SPARA_KOMPAKT } from '../../kundkort2/styles'
import { FaltRad, Sektion } from '../../kundkort2/ui'
import { useKundkort } from '../KundkortContext'
import { AvsnittetsId } from '../avsnittetsId'
import { AvtalsGrupperFor, Mangder, TommaAvtal } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'
import { AvtalsValjare, TextLank } from '../avtal/AvtalsDelar'
import {
  avtaletHander,
  enhetenHander,
  enhetensRegel,
  enheterAttSagaUpp,
  forvaldEnhet,
  loptidsVy,
  uppsagdaEnheter,
  uppsagningsStege,
} from '../loptid/loptid'
import { AvtaletsUppsagning, EnhetensUppsagning, LoptidOversikt, RaderaAvtalet, RedanUppsagt } from '../loptid/LoptidDelar'

export default function Loptid() {
  const k = useKundkort()
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.loptid} visaVidFel>
      {() =>
        k.model.contracts.length === 0 ? (
          <TommaAvtal />
        ) : (
          <div className="flex flex-col gap-6 min-w-0">
            <AvtalsValjare
              avtal={k.model.contracts.map((tc) => ({ id: tc.contract.id, namn: contractDisplayName(tc.contract) }))}
              valtId={k.avsnittetsAvtal?.contract.id ?? null}
              onValj={(id) => k.select({ kind: 'avtal', contractId: id })}
            />
            {k.avsnittetsAvtal && <EttAvtal tc={k.avsnittetsAvtal} />}
          </div>
        )
      }
    </Mangder>
  )
}

// ---------------------------------------------------------------------------
// Ett avtal: AvtalsInstallningar äger datan och rutorna, avsnittet ritar

function EttAvtal({ tc }: { tc: TreeContract }) {
  const k = useKundkort()
  const egetAvsnitt = useContext(AvsnittetsId)
  const c = tc.contract
  // Monteras bara medan avsnittet visas: ingen dold instans hämtar samma data
  const visas = !egetAvsnitt || k.avsnitt === egetAvsnitt
  const begar = k.begar
  useEffect(() => {
    if (visas && !c.fromCustomerRow) begar?.('handelser')
  }, [visas, c.fromCustomerRow, begar])
  if (!visas) return null

  // Kundkortets avtalsfält: Skapa avtal och Nolla avtalsfält (som förut)
  if (c.fromCustomerRow) return <AvtalsGrupperFor tc={tc} grupper={['loptid']} rubrik="Löptid" utanUppsagning />
  // Utan skrivrätt: bara löptiden
  if (!k.onDataChanged) {
    return (
      <Sektion rubrik="Löptid" label="Löptid" hjalp={GRUPP_HJALP.loptid} hoger="Gäller hela avtalet">
        <LoptidOversikt vy={loptidsVy(c, k.today)} />
      </Sektion>
    )
  }

  const open = k.settingsOpen && k.settingsOpen.contractId === c.id && k.settingsOpen.group === 'loptid' ? k.settingsOpen : null
  const stationIds = addonUnitIdsForContract(c, k.root.id, k.units.map((u) => u.id), k.data.contractSites, k.today)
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
      grupper={['loptid']}
      utanUppsagning
      group={open?.group ?? null}
      jumpKey={open?.jump}
      onChangeGroup={(g) => k.setSettingsOpen(g ? { contractId: c.id, group: g, focusAnchor: false } : null)}
      onChanged={k.handleChanged}
      focusAnchor={false}
      bricks={bricks}
      stationCount={stationCount}
      onDecideBricks={(list, zone) => k.decideBricks(c, list, zone)}
      onOpenPlan={() => void k.fakturaKontroll.open()}
      reloadKey={k.fakturaKontroll.appliedKey + k.bricksKey}
      onDeleted={() => {
        k.setSettingsOpen(null)
        k.select(KUND)
      }}
    >
      {(vy) => <LoptidSektioner tc={tc} vy={vy} stationer={stationCount.outdoor + stationCount.indoor} tillagg={stationCount.addon} />}
    </AvtalsInstallningar>
  )
}

function LoptidSektioner({ tc, vy, stationer, tillagg }: { tc: TreeContract; vy: AvtalsVy; stationer: number; tillagg: number }) {
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <LoptidSektion tc={tc} vy={vy} />
      <Uppsagning tc={tc} vy={vy} stationer={stationer} tillagg={tillagg} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-10 min-w-0">
        <AvetableringsAvgift tc={tc} />
        <Sektion rubrik="Radera avtalet" label="Radera avtalet" hjalp={AVTAL_HJALP.avsluta}>
          <RaderaAvtalet onRadera={vy.d.onDelete ?? null} />
        </Sektion>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Löptid

function LoptidSektion({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  const k = useKundkort()
  const [tidslinje, setTidslinje] = useState(false)
  const c = tc.contract
  const redigerar = vy.redigerar('loptid')
  // Gruppen Löptid utan Avsluta: Säg upp, Ångra och Radera finns i egna sektioner nedan
  const d = { ...vy.d, onTerminate: undefined, onReactivate: undefined, onDelete: undefined }
  return (
    <section
      ref={vy.gruppRef('loptid')}
      aria-label="Löptid"
      className={`scroll-mt-24 min-w-0 rounded-xl transition-shadow ${vy.markerad === 'loptid' ? 'ring-2 ring-[#20c58f]/60 ring-offset-8 ring-offset-slate-950' : ''}`}
    >
      <Sektion
        rubrik="Löptid"
        label="Löptid"
        hjalp={GRUPP_HJALP.loptid}
        hoger="Gäller hela avtalet"
        lank={redigerar ? 'Klar' : 'Ändra löptiden'}
        onLank={() => vy.vaxla('loptid')}
      >
        <div className="flex flex-col gap-4 min-w-0">
          <LoptidOversikt vy={loptidsVy(c, k.today)} />
          {redigerar && (
            <div className="rounded-xl border border-slate-700 p-4">
              <LoptidGrupp d={d} />
            </div>
          )}
          <div>
            <TextLank onClick={() => setTidslinje((v) => !v)}>
              {tidslinje ? 'Dölj tidslinjen' : 'Visa tidslinjen med signering, förlängningsår och avetablering'}
            </TextLank>
          </div>
          {tidslinje && <AvtalsTidslinje contract={c} />}
        </div>
      </Sektion>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Uppsägning: hela avtalet och en enhet sida vid sida

function Uppsagning({ tc, vy, stationer, tillagg }: { tc: TreeContract; vy: AvtalsVy; stationer: number; tillagg: number }) {
  const k = useKundkort()
  const c = tc.contract
  const lopt = loptidsVy(c, k.today)
  const enPlats = vy.d.isSingleSite || tc.units.length === 0
  const uppsagt = !!c.terminated_at

  // Hela avtalet: samma läge som kundkortets ram använder för rutorna
  const lage = k.uppsagningLage
  const avtalsLage: 'sag-upp' | 'angra' | null =
    lage?.kind === 'angra' && lage.contract.id === c.id ? 'angra' : lage?.kind === 'sag-upp' && lage.contracts.some((x) => x.id === c.id) ? 'sag-upp' : null
  const orsak = !k.isOffice
    ? 'Bara admin och koordinator kan säga upp avtal.'
    : uppsagt
      ? 'Avtalet är redan avslutat.'
      : 'Avtalet kan sägas upp när det är signerat. Ett osignerat avtal ändras eller raderas i stället.'
  const harPremie = contractEffectiveAnnualValue(c, k.premiumByContract.get(c.id) ?? []) > 0

  const avtalsRuta = (
    <AvtaletsUppsagning
      lage={avtalsLage}
      enheter={enPlats ? 0 : tc.units.length}
      rader={avtaletHander({ sistaDag: lopt.sistaDagOmIdag, stationer, tillagg, avgift: Number(c.decommission_fee ?? 0) || 0, harPremie })}
      sistaDag={lopt.sistaDag}
      orsak={orsak}
      busy={k.uppsagningBusy}
      onSagUpp={() => k.setUppsagningOppen(true)}
      onAngra={() => k.setUppsagningOppen(true)}
    />
  )

  return (
    <Sektion rubrik="Uppsägning" label="Uppsägning" hjalp={AVTAL_HJALP.avsluta}>
      <div className="flex flex-col gap-4 min-w-0">
        <p className="text-sm text-slate-300 max-w-3xl">
          {enPlats
            ? 'Inget händer förrän du bekräftar i en ruta som visar samma uppgifter.'
            : 'Två olika saker. Välj rätt: hela avtalet eller bara en enhet. Inget händer förrän du bekräftar i en ruta som visar samma uppgifter.'}
        </p>
        {enPlats ? (
          <>
            {avtalsRuta}
            <p className="text-sm text-slate-400">Kunden har en enhet, så en uppsägning gäller alltid hela avtalet.</p>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start min-w-0">
              {avtalsRuta}
              {uppsagt ? (
                <section aria-label="Säg upp en enhet" className="min-w-0 rounded-2xl border border-slate-700 p-4 sm:p-5">
                  <h4 className="text-[15px] font-semibold text-slate-100">Säg upp en enhet</h4>
                  <p className="text-sm text-slate-400 mt-1">Avtalet är uppsagt, så alla enheter slutar samma dag som avtalet.</p>
                </section>
              ) : (
                <EnEnhet tc={tc} sistaDag={lopt.sistaDagOmIdag} />
              )}
            </div>
            <Uppsagda tc={tc} />
          </>
        )}
      </div>
    </Sektion>
  )
}

function EnEnhet({ tc, sistaDag }: { tc: TreeContract; sistaDag: string | null }) {
  const k = useKundkort()
  const c = tc.contract
  // Del vald i urvalet: bara delens enheter. Enhet vald: den förväljs.
  const delId = k.selection.kind === 'del' ? k.selection.partId : null
  const lista = enheterAttSagaUpp(delId ? tc.units.filter((u) => u.partId === delId) : tc.units)
  const forval = forvaldEnhet(lista, k.selection.kind === 'enhet' ? k.selection.unitId : null)
  const [valtId, setValtId] = useState<string | null>(null)
  const [oppen, setOppen] = useState<TreeUnit | null>(null)
  const unit = (valtId ? lista.find((u) => u.unitId === valtId) : null) ?? forval.unit
  const kalla = unit && valtId && unit.unitId === valtId && valtId !== forval.unit?.unitId ? null : forval.kalla

  let rader = enhetenHander({
    sistaDag,
    stationer: 0,
    tillagg: 0,
    regel: { allowed: false, reason: null, premiumChangePerYear: 0, endsPart: false },
    delNamn: null,
    vidBehov: false,
  })
  let stege = uppsagningsStege({
    enhet: null,
    region: null,
    del: null,
    avtal: { namn: contractDisplayName(c), uppsagt: !!c.terminated_at, uppsagtSistaDag: null, notice: c.notice_period_months ?? null },
    kund: { namn: k.root.company_name, notice: k.root.notice_period_months ?? null },
  })
  let regel = null as ReturnType<typeof enhetensRegel> | null
  if (unit) {
    regel = enhetensRegel(tc, unit)
    const sc = k.stationsByCustomer.get(unit.unitId)
    const del = unit.partId ? tc.parts.find((p) => p.part.id === unit.partId)?.part ?? null : null
    const regionId = k.regionLookup?.isRegion(unit.unitId) ? null : k.regionLookup?.regionOf(unit.unitId) ?? null
    const region = regionId ? k.customerById.get(regionId) ?? null : null
    rader = enhetenHander({
      sistaDag,
      stationer: sc ? sc.outdoor + sc.indoor : 0,
      tillagg: sc?.addon ?? 0,
      regel,
      delNamn: del ? partLabel(del) : null,
      vidBehov: unit.serviceMode === 'on_demand',
    })
    stege = uppsagningsStege({
      enhet: { namn: unit.name, activeTo: unit.activeTo },
      region: region ? { namn: siteDisplayName(region) } : null,
      del: del ? { namn: partLabel(del) } : null,
      avtal: { namn: contractDisplayName(c), uppsagt: !!c.terminated_at, uppsagtSistaDag: null, notice: c.notice_period_months ?? null },
      kund: { namn: customerRowName(k.root), notice: k.root.notice_period_months ?? null },
    })
  }

  return (
    <>
      <div className="min-w-0 flex flex-col">
        <EnhetensUppsagning
          enheter={lista.map((u) => ({ id: u.unitId, namn: u.name }))}
          valtId={unit?.unitId ?? null}
          kalla={kalla}
          onValj={setValtId}
          rader={rader}
          stege={stege}
          tillaten={!!regel?.allowed}
          orsak={regel?.reason ?? null}
          onSagUpp={k.isOffice && unit ? () => setOppen(unit) : null}
          hjalp={ENHET_HJALP.uppsagning}
        />
      </div>
      {oppen && (
        <SagUppEnhetModal
          isOpen
          contractId={c.id}
          contractName={contractDisplayName(c)}
          siteCustomerId={oppen.unitId}
          unitName={oppen.name}
          onClose={() => setOppen(null)}
          onDone={() => k.handleChanged()}
        />
      )}
    </>
  )
}

function Uppsagda({ tc }: { tc: TreeContract }) {
  const k = useKundkort()
  const [angrar, setAngrar] = useState<string | null>(null)
  const lista = uppsagdaEnheter(tc.units)
  const angra = async (id: string) => {
    const unit = lista.find((u) => u.unitId === id)
    if (!unit) return
    setAngrar(id)
    try {
      const res = await angraUppsagdEnhet(tc.contract.id, unit.unitId, unit.name)
      if (!res.found) {
        toast.error('Uppsägningen gjordes före avetableringen och kan inte ångras här. Öppna enheten i avtalskartan.')
        return
      }
      if (res.premiumError) toast.error(`Uppsägningen är ångrad men premien kunde inte återställas (${res.premiumError}).`, { duration: 10000 })
      toast.success(`Uppsägningen av ${unit.name} är ångrad`)
      await k.handleChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte ångra uppsägningen')
    } finally {
      setAngrar(null)
    }
  }
  return (
    <RedanUppsagt
      rader={lista.map((u) => ({ id: u.unitId, namn: u.name, sistaDag: u.activeTo ?? '', kanAngra: !!u.activeTo && u.activeTo >= k.today }))}
      angrar={angrar}
      onAngra={k.isOffice ? (id) => void angra(id) : null}
    />
  )
}

// ---------------------------------------------------------------------------
// Avetablering (flyttad från avtalets inställningar, SettingsTab)

/**
 * Avetableringsavgift (docs/avetablering/PLAN.md, beslut 10). Anges för hand,
 * 0 kr som standard. Tas som tjänst 133 på avetableringen när avtalet sägs upp;
 * priset kan ändras i ärendet som vanligt.
 */
function AvetableringsAvgift({ tc }: { tc: TreeContract }) {
  const nu = Number(tc.contract.decommission_fee ?? 0) || 0
  const [varde, setVarde] = useState(String(nu))
  const [sparar, setSparar] = useState(false)
  const [sparat, setSparat] = useState(nu)
  useEffect(() => {
    setVarde(String(nu))
    setSparat(nu)
  }, [nu])
  const tal = Number(varde.replace(/\s/g, '').replace(',', '.'))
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
    <Sektion rubrik="Avetablering" label="Avetablering" hoger={sparat > 0 ? 'enligt avtalet' : 'gratis'}>
      <FaltRad etikett="Avetableringsavgift (kr)" htmlFor={id} hjalp={KUND_HJALP.avetablering}>
        <div className="flex gap-2 sm:max-w-xs">
          <input
            id={id}
            inputMode="decimal"
            className={`${FALT_KOMPAKT} tabular-nums`}
            value={varde}
            onChange={(e) => setVarde(e.target.value)}
          />
          <button type="button" onClick={() => void spara()} disabled={!giltigt || sparar || tal === sparat} className={SPARA_KOMPAKT}>
            {sparar ? 'Sparar' : 'Spara'}
          </button>
        </div>
        <p className="text-xs text-slate-500 pt-1">Står en summa i avtalet anges den här, annars 0 kr. Beloppet läggs på avetableringsärendet när det skapas.</p>
      </FaltRad>
    </Sektion>
  )
}
