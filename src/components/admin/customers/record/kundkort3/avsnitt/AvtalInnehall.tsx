// src/components/admin/customers/record/kundkort3/avsnitt/AvtalInnehall.tsx
// Avsnittet Avtal och innehåll (kundkort 3, etapp 6, skissens d_multi_avtal,
// d_liten_avtal och k_region_avtal2).
//
// Avtalsväljaren överst när kunden har flera avtal. Sedan avtalets huvud med
// det som saknas, Så går avtalet (pulsen som fyra siffror), Grundfakta,
// Omfattning, Det här ingår, Besök och takt, Historik och tidslinje och sist
// Fler avtal (Nytt avtal, avslutade avtal med Förnya och importrester).
//
// Grupperna byggs ovanpå AvtalsInstallningar (children): dess GruppData,
// skrivningar och rutor används som de är. Varje sektion har en läsvy och ett
// ändringsläge med samma grupp som förut (AvtaletGrupp, InnehallGrupp,
// UppfoljningGrupp). Fakturaplanen och avtalets data hämtas en gång, av den
// enda AvtalsInstallningar som avsnittet monterar.

import { useContext, useEffect, useState, type ReactNode } from 'react'
import {
  VISIT_FREQUENCY_LABEL,
  contractDisplayName,
  customerRowName,
  oneflowContractUrl,
  type RecordContract,
} from '../../../../../../hooks/useCustomerRecord'
import { contractState } from '../../../../../../utils/contractLifecycle'
import { addonUnitIdsForContract, bricksForUnits } from '../../../../../../hooks/useAddonBricks'
import { avtaletsSistaDag, datum } from '../../../../../../shared/kundkortTal'
import { reviewDateKey } from '../../../../../../shared/contractReview'
import { Icon } from '../../../../../icons/Icon'
import ConfirmModal from '../../../../../ui/ConfirmModal'
import ContractCard from '../../ContractCard'
import ContractTimeline from '../../ContractTimeline'
import { termWatch } from '../../ContractTermSection'
import type { SettingsGroup } from '../../contractCompleteness'
import AvtalsInstallningar, { type AvtalsVy } from '../../kundkort2/AvtalsInstallningar'
import { Avtalsobjekt } from '../../kundkort2/AvtalsGrupper'
import { innehallsRader } from '../avtal/innehall'
import TillaggBeslutas from '../../kundkort2/TillaggBeslutas'
import { AVTAL_HJALP } from '../../kundkort2/installningarHjalp'
import { partLabel } from '../../kundkort2/agreement'
import { KUND, type TreeContract } from '../../kundkort2/selection'
import { KNAPP_SEKUNDAR, SEKUNDAR_KOMPAKT, SPARA_KOMPAKT } from '../../kundkort2/styles'
import { MedTips, Sektion, StatusPunkt } from '../../kundkort2/ui'
import { Laddar } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { AvsnittetsId } from '../avsnittetsId'
import { Avtalspapper, Mangder, PlanFelruta, TommaAvtal, useLaddarText } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'
import {
  AvtalsHuvud,
  AvtalsSektion,
  AvtalsValjare,
  BesokLasvy,
  FlerAvtalLista,
  GrundfaktaLasvy,
  IngarTabell,
  Omfattningstabell,
  RubrikLank,
  TextLank,
  type FlerAvtalRad,
  type OmfattningsRad,
} from '../avtal/AvtalsDelar'

/** Grupperna avsnittet visar (resten ligger under Priser, Löptid och Fakturering) */
const GRUPPER: (SettingsGroup | 'puls')[] = ['avtalet', 'omfattning', 'innehall', 'uppfoljning', 'puls']
/** Så många enheter visas i omfattningen innan länken till Enheter och regioner */
const OMFATTNING_RADER = 5

export default function AvtalInnehall() {
  const k = useKundkort()
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.avtal} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          {k.model.contracts.length === 0 ? (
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
          )}
          <FlerAvtal />
        </div>
      )}
    </Mangder>
  )
}

// ---------------------------------------------------------------------------
// Ett avtal: AvtalsInstallningar äger datan, avsnittet ritar sektionerna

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

  const open = k.settingsOpen && k.settingsOpen.contractId === c.id && (GRUPPER as string[]).includes(k.settingsOpen.group) ? k.settingsOpen : null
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
      grupper={GRUPPER}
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
      onOppnaBeslut={() => k.openSection('stationer')}
    >
      {(vy) => <AvtaletsSektioner tc={tc} vy={vy} />}
    </AvtalsInstallningar>
  )
}

function AvtaletsSektioner({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Huvud tc={tc} vy={vy} />
      <AvtalsSektion id="puls" under="Bara läsning. Inget ändras här." sektionRef={vy.gruppRef('puls')} markerad={vy.markerad === 'puls'}>
        {vy.puls({ kompakt: true })}
      </AvtalsSektion>
      <Grundfakta tc={tc} vy={vy} />
      <Omfattning tc={tc} vy={vy} />
      <Ingar vy={vy} />
      <Besok vy={vy} />
      <Historik vy={vy} />
    </div>
  )
}

/** Ändra eller Klar i sektionens rubrik: växlar gruppens ändringsläge */
function AndraLank({ vy, g, text = 'Ändra' }: { vy: AvtalsVy; g: SettingsGroup; text?: string }) {
  return <RubrikLank onClick={() => vy.vaxla(g)}>{vy.redigerar(g) ? 'Klar' : text}</RubrikLank>
}

// ---------------------------------------------------------------------------
// Huvudet

function Huvud({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  const k = useKundkort()
  const [dokument, setDokument] = useState(false)
  const c = tc.contract
  const owner = k.customerById.get(c.customer_id ?? '') ?? k.root
  const fw = c.framework_id ? k.frameworks.byId.get(c.framework_id) : undefined
  const tw = termWatch(c)
  const state = contractState(c)
  const sista = avtaletsSistaDag(c)
  const lage =
    state === 'ended'
      ? { ton: 'gra' as const, text: 'Avslutat' }
      : state === 'terminated-running'
        ? { ton: 'gul' as const, text: sista ? `Uppsagt, löper till ${sista}` : 'Uppsagt' }
        : { ton: 'gron' as const, text: 'Aktivt' }
  const rad = [
    fw ? `Under ramavtal ${fw.diary_number || fw.name}` : null,
    c.signed_at ? `signerat ${datum(c.signed_at)} via ${oneflowContractUrl(c) ? 'Oneflow' : 'Portalen'}` : null,
    tw.start ? `${datum(tw.start)} till ${sista ?? 'tills vidare'}` : null,
    tw.mode === 'option' && c.option_until ? `option till ${datum(c.option_until)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const iAvsnittet = (g: SettingsGroup) => (GRUPPER as string[]).includes(g)
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <AvtalsHuvud
        parter={`Avtal mellan BeGone och ${customerRowName(owner)}`}
        namn={contractDisplayName(c)}
        lage={lage}
        rad={rad}
        saknas={vy.saknas.map((item) => ({
          key: item.key,
          text: item.label,
          vital: item.vital,
          onClick: () => (iAvsnittet(item.group) ? vy.hoppaTill(item.group) : k.openSettingsGroup(c.id, item.group)),
        }))}
        extra={
          <TextLank onClick={() => setDokument((v) => !v)}>
            {dokument ? 'Dölj avtalet som dokument' : 'Visa avtalet som dokument'}
          </TextLank>
        }
      />
      {dokument && <Avtalspapper contractId={c.id} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Grundfakta

function Grundfakta({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  const k = useKundkort()
  const c = tc.contract
  const fw = c.framework_id ? vy.d.frameworks.find((f) => f.id === c.framework_id) ?? k.frameworks.byId.get(c.framework_id) : undefined
  const displayName = (c as { display_name?: string | null }).display_name ?? null
  return (
    <AvtalsSektion id="grundfakta" lankar={<AndraLank vy={vy} g="avtalet" />} sektionRef={vy.gruppRef('avtalet')} markerad={vy.markerad === 'avtalet'}>
      {vy.redigerar('avtalet') ? (
        vy.grupp('avtalet')
      ) : (
        <GrundfaktaLasvy
          v={{
            namn: displayName?.trim() || null,
            avtalstyp: c.label ?? c.contract_type ?? null,
            ramavtal: fw ? fw.name : null,
            signerat: c.signed_at ? `${datum(c.signed_at)}, ${oneflowContractUrl(c) ? 'Oneflow' : 'Portalen'}` : null,
            saljare: { namn: c.begone_employee_name ?? k.root.sales_person ?? null, arvs: !c.begone_employee_name },
            kundansvarig: { namn: c.account_manager_name ?? k.root.assigned_account_manager ?? null, arvs: !c.account_manager_name },
            oneflowUrl: vy.d.oneflowUrl,
          }}
        />
      )}
    </AvtalsSektion>
  )
}

// ---------------------------------------------------------------------------
// Omfattning

function Omfattning({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  const k = useKundkort()
  const [avsluta, setAvsluta] = useState(false)
  const { d } = vy
  const c = tc.contract
  const owner = k.customerById.get(c.customer_id ?? '') ?? k.root
  const fuByUnit = new Map(d.followup.units.map((u) => [u.unitId, u]))
  const partById = new Map(tc.parts.map((p) => [p.part.id, p.part]))
  const avropIds = new Set(tc.avrop.map((u) => u.unitId))
  const gruppRubrik: 'Del' | 'Region' | null = tc.parts.length > 0 ? 'Del' : k.root.is_regional ? 'Region' : null
  const rader: OmfattningsRad[] = d.isSingleSite
    ? []
    : tc.units.map((u) => {
        const cs = d.scope.find((s) => s.customer_id === u.unitId) ?? null
        const unit = k.customerById.get(u.unitId)
        const regionId = unit?.region_customer_id ?? null
        const region = regionId ? k.customerById.get(regionId) : undefined
        const grupp =
          gruppRubrik === 'Del'
            ? u.partId && partById.get(u.partId)
              ? partLabel(partById.get(u.partId)!)
              : avropIds.has(u.unitId)
                ? 'Avrop'
                : null
            : gruppRubrik === 'Region'
              ? region
                ? customerRowName(region)
                : null
              : null
        const tillagg = d.bricks.filter((b) => b.unitId === u.unitId).reduce((s, b) => s + b.count, 0)
        const fu = fuByUnit.get(u.unitId)
        const lage: OmfattningsRad['lage'] =
          u.activeTo
            ? { ton: 'gra', text: `uppsagd, sista dag ${datum(u.activeTo)}` }
            : tillagg > 0
              ? { ton: 'gul', text: `${tillagg} tillägg att besluta` }
              : fu?.serviceMode === 'on_demand' || u.serviceMode === 'on_demand'
                ? { ton: 'gra', text: 'avrop' }
                : fu && !fu.hasSchedule
                  ? { ton: 'gul', text: 'saknar schema' }
                  : fu && fu.expectedSoFar != null && fu.doneThisYear < fu.expectedSoFar
                    ? { ton: 'gul', text: `${fu.doneThisYear} av ${fu.expectedSoFar} kontroller hittills` }
                    : { ton: 'gron', text: 'I fas' }
        return {
          id: u.unitId,
          namn: u.name,
          grupp,
          fran: cs?.active_from ? datum(cs.active_from) : null,
          lage,
          onAvsluta: cs ? () => d.onEndCoverage(cs) : undefined,
        }
      })
  const kanAvsluta = rader.some((r) => r.onAvsluta)
  const n = d.isSingleSite ? 1 : tc.units.length
  const visa = avsluta ? rader.length : OMFATTNING_RADER
  return (
    <AvtalsSektion
      id="omfattning"
      under={d.isUnitContract ? `Gäller bara ${customerRowName(owner)}` : 'Gäller hela avtalet'}
      sektionRef={vy.gruppRef('omfattning')}
      markerad={vy.markerad === 'omfattning'}
    >
      <div className="flex flex-col gap-3 min-w-0">
        {c.covers_all_sites ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <MedTips hjalp={AVTAL_HJALP.tackerAlla} etikett="Täcker hela verksamheten">
              <p className="text-sm text-slate-100">Avtalet täcker hela verksamheten, även framtida enheter.</p>
            </MedTips>
            <TextLank onClick={d.onClearCoversAll} pil={false}>
              Byt till valda enheter
            </TextLank>
          </div>
        ) : (
          <MedTips hjalp={AVTAL_HJALP.enheter} etikett="Enheter i avtalet">
            <p className="text-sm text-slate-100">
              Avtalet gäller {n} {n === 1 ? 'vald enhet' : 'valda enheter'}. En ny enhet omfattas först när den läggs till här.
            </p>
          </MedTips>
        )}
        <Omfattningstabell rader={rader} gruppRubrik={gruppRubrik} visa={visa} avsluta={avsluta} />
        {rader.length > visa && (
          <p className="text-sm text-slate-400">
            Visar {visa} av {rader.length}.{' '}
            <TextLank onClick={() => k.openSection('enheter')}>Alla enheter med sök och filter</TextLank>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-5">
          <TextLank onClick={d.onAddUnits} pil={false}>
            <Icon name="allman.plus" size={16} />
            Lägg till enheter i avtalet
          </TextLank>
          {kanAvsluta && (
            <TextLank onClick={() => setAvsluta((v) => !v)} pil={false}>
              {avsluta ? 'Klar med borttagning' : 'Ta bort en enhet ur avtalet'}
            </TextLank>
          )}
          {!d.isSingleSite && (
            <TextLank onClick={() => k.openSection('enheter')}>Enheter och regioner</TextLank>
          )}
        </div>
        <Avtalsobjekt text={c.agreement_text ?? null} onSave={d.onSaveAgreementText} />
      </div>
    </AvtalsSektion>
  )
}

// ---------------------------------------------------------------------------
// Det här ingår

function Ingar({ vy }: { vy: AvtalsVy }) {
  const k = useKundkort()
  const { d } = vy
  const redigerar = vy.redigerar('innehall')
  const tillagg = d.bricks.reduce((s, b) => s + b.count, 0)
  return (
    <AvtalsSektion
      id="ingar"
      under="Gäller hela avtalet"
      sektionRef={vy.gruppRef('innehall')}
      markerad={vy.markerad === 'innehall'}
      lankar={
        <>
          {redigerar && <RubrikLank onClick={() => vy.vaxla('innehall')}>Klar</RubrikLank>}
          <RubrikLank onClick={d.onEditContent}>Öppna redigeraren</RubrikLank>
          <RubrikLank onClick={() => k.openSection('priser')} pil>
            Priser
          </RubrikLank>
        </>
      }
    >
      {redigerar ? (
        vy.grupp('innehall')
      ) : (
        <div className="flex flex-col gap-3 min-w-0">
          <p className="text-sm text-slate-300">
            Ingår i premien betyder ingen egen debitering. Per styck och år, per månad och per kontrollrunda debiteras utöver premien.
          </p>
          {tillagg > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <StatusPunkt ton="gul">
                {tillagg} {tillagg === 1 ? 'tilläggsstation' : 'tilläggsstationer'} att besluta
              </StatusPunkt>
              <TextLank onClick={() => k.openSection('stationer')}>Besluta under Stationer och tillägg</TextLank>
            </div>
          )}
          <TillaggBeslutas contract={d.contract} canApprove={d.canApprove} onChanged={d.onChanged} />
          {d.contentLoading ? <Laddar text="Hämtar avtalsinnehåll" /> : <IngarTabell rader={innehallsRader(d)} />}
          <div>
            <TextLank onClick={() => vy.vaxla('innehall')}>Interna kostnader, lägen och andelar</TextLank>
          </div>
        </div>
      )}
    </AvtalsSektion>
  )
}

// ---------------------------------------------------------------------------
// Besök och takt

function Besok({ vy }: { vy: AvtalsVy }) {
  const k = useKundkort()
  const { d } = vy
  const c = d.contract
  const redigerar = vy.redigerar('uppfoljning')
  const enheter = d.followup.units
  const en = enheter.length <= 1 ? (enheter[0] ?? null) : null
  const forval = c.visits_per_year
    ? `${c.visits_per_year} besök per år`
    : c.visit_frequency
      ? (VISIT_FREQUENCY_LABEL[c.visit_frequency] ?? c.visit_frequency)
      : null
  return (
    <AvtalsSektion
      id="besok"
      under="Gäller hela avtalet"
      sektionRef={vy.gruppRef('uppfoljning')}
      markerad={vy.markerad === 'uppfoljning'}
      lankar={
        <>
          {redigerar && <RubrikLank onClick={() => vy.vaxla('uppfoljning')}>Klar</RubrikLank>}
          <RubrikLank onClick={d.onEditFrequency}>Ändra takt</RubrikLank>
          <RubrikLank onClick={() => k.openSection('arenden')} pil>
            Kontroller och schema
          </RubrikLank>
        </>
      }
    >
      {redigerar ? (
        vy.grupp('uppfoljning')
      ) : (
        <div className="flex flex-col gap-2 min-w-0">
          <BesokLasvy
            forval={forval}
            egenTakt={en ? null : enheter.filter((u) => !u.inherited).length}
            utanSchema={en ? null : enheter.filter((u) => u.serviceMode === 'inspection' && !u.hasSchedule).length}
            schema={
              en
                ? en.serviceMode === 'on_demand'
                  ? { ton: 'gra', text: 'Avrop, inga planerade besök' }
                  : en.hasSchedule
                    ? { ton: 'gron', text: `Aktivt schema${en.nextVisitAt ? `, nästa besök ${datum(en.nextVisitAt)}` : ''}` }
                    : { ton: 'gul', text: 'Inget schema' }
                : null
            }
          />
          <div>
            <TextLank onClick={() => vy.vaxla('uppfoljning')}>{en ? 'Takt och schema' : 'Takt och schema per enhet'}</TextLank>
          </div>
        </div>
      )}
    </AvtalsSektion>
  )
}

// ---------------------------------------------------------------------------
// Historik och tidslinje

function Historik({ vy }: { vy: AvtalsVy }) {
  const k = useKundkort()
  const [tidslinje, setTidslinje] = useState(false)
  const [fraga, setFraga] = useState(false)
  const [sparar, setSparar] = useState(false)
  const laddar = useLaddarText(['tillagg', 'underlag'])
  const review = vy.review
  const kontrollerat = review?.state === 'ok'
  const vem = review?.reviewedAt
    ? `${reviewDateKey(review.reviewedAt) ?? ''}${review.reviewedByName ? ` av ${review.reviewedByName}` : ''}`
    : null
  const flera = k.model.contracts.length > 1
  const markera = async () => {
    setSparar(true)
    try {
      await vy.markeraKontrollerat()
      setFraga(false)
    } catch {
      // Felet visas som toast av AvtalsInstallningar
    } finally {
      setSparar(false)
    }
  }
  return (
    <AvtalsSektion
      id="historik"
      lankar={
        <>
          <RubrikLank onClick={() => vy.oppnaHistorik('tidslinje')}>Hela historiken med ändringar</RubrikLank>
          {k.canEdit && !kontrollerat && <RubrikLank onClick={() => setFraga(true)}>Markera avtalet som kontrollerat</RubrikLank>}
        </>
      }
    >
      <div className="flex flex-col gap-1 min-w-0">
        <p className="text-sm">
          {kontrollerat ? (
            <StatusPunkt ton="gron">Kontrollerat{vem ? ` ${vem}` : ''}</StatusPunkt>
          ) : review?.state === 'andrad' ? (
            <StatusPunkt ton="gul">Ändrat efter kontrollen{vem ? `, senast kontrollerat ${vem}` : ''}</StatusPunkt>
          ) : (
            <StatusPunkt ton="gra">Inte kontrollerat mot signerat avtal och Fortnox</StatusPunkt>
          )}
        </p>
        {review?.state === 'andrad' && review.changes.length > 0 && (
          <ul className="text-xs text-slate-400 pl-4">
            {review.changes.map((ch) => (
              <li key={ch}>{ch}</li>
            ))}
          </ul>
        )}
        <div>
          <TextLank onClick={() => setTidslinje((v) => !v)}>
            {tidslinje ? 'Dölj händelserna' : flera ? 'Visa händelserna för kundens alla avtal' : 'Visa avtalets händelser'}
          </TextLank>
        </div>
        {tidslinje && (
          <div className="pt-2">
            <PlanFelruta />
            {k.upcoming === null && !k.upcomingError && k.liveContracts.length > 0 && (
              <p role="status" className="flex items-center gap-2 mb-3 text-sm text-slate-400">
                <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
                Kommande fakturor räknas fram ur avtalen
              </p>
            )}
            {laddar ? <Laddar text={laddar} /> : <ContractTimeline events={k.timelineEvents} emptyText="Inga avtalshändelser ännu." />}
          </div>
        )}
      </div>
      <ConfirmModal
        isOpen={fraga}
        onClose={() => setFraga(false)}
        onConfirm={() => void markera()}
        loading={sparar}
        title="Markera avtalet som kontrollerat?"
        message={`Bekräfta att premie, period och kundnummer för ${contractDisplayName(vy.d.contract)} stämmer med det signerade avtalet och Fortnox. Markeringen sparas med ditt namn och dagens datum.`}
        confirmLabel="Markera som kontrollerat"
      />
    </AvtalsSektion>
  )
}

// ---------------------------------------------------------------------------
// Fler avtal

function period(c: RecordContract): string {
  const tw = termWatch(c)
  const slut = avtaletsSistaDag(c) ?? (tw.end ? datum(tw.end) : null)
  return tw.start ? `${datum(tw.start)} till ${slut ?? 'tills vidare'}` : ''
}

function FlerAvtal() {
  const k = useKundkort()
  const kanAndra = k.canEdit && !!k.onDataChanged
  const nyttAvtal = kanAndra && k.model.contracts.length > 0
  const kort = (contract: RecordContract): ReactNode => {
    const owner = k.customerById.get(contract.customer_id ?? '') ?? k.root
    return (
      <ContractCard
        contract={contract}
        owner={owner}
        root={k.root}
        additions={k.additionsByCustomer.get(owner.id) ?? []}
        billingItems={k.billingByCustomer.get(owner.id) ?? []}
        premiumEvents={k.premiumByContract.get(contract.id) ?? []}
        contractSites={k.sitesByContract.get(contract.id) ?? []}
        customerById={k.customerById}
        compact={false}
      />
    )
  }
  const avslutade: FlerAvtalRad[] = k.endedContracts.map((c) => ({
    id: c.id,
    namn: contractDisplayName(c),
    period: period(c),
    // Förnya: avtalswizarden förifylld (bara admin, rutten finns bara där)
    knapp: k.isAdmin && k.onDataChanged ? { text: 'Förnya', onClick: () => void k.renewContract(c) } : undefined,
    detaljer: kort(c),
  }))
  const importrester: FlerAvtalRad[] = k.importLeftovers.map((c) => ({
    id: c.id,
    namn: contractDisplayName(c),
    period: period(c),
    importrest: true,
    knapp: kanAndra ? { text: 'Skapa avtal av importresten', onClick: () => k.setNyttAvtal({ source: `import:${c.id}` }) } : undefined,
    detaljer: kort(c),
  }))
  const losa = k.model.contracts.length > 0 ? k.looseUnits.length : 0
  if (!nyttAvtal && avslutade.length === 0 && importrester.length === 0 && k.replacedLeftovers.length === 0 && losa === 0) return null
  return (
    <AvtalsSektion id="fler">
      {(nyttAvtal || losa > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {nyttAvtal && (
            <button type="button" onClick={() => k.setNyttAvtal({ source: null })} className={KNAPP_SEKUNDAR}>
              <Icon name="allman.plus" size={16} />
              Nytt avtal
            </button>
          )}
          {losa > 0 && (
            <p className="text-sm text-slate-500">
              {losa} {losa === 1 ? 'enhet ligger' : 'enheter ligger'} inte i något avtal.
            </p>
          )}
        </div>
      )}
      <FlerAvtalLista rubrik="Avslutade avtal" rader={avslutade} />
      <FlerAvtalLista rubrik="Importrester" rader={importrester} />
      {/* Redan ersatta importrester bär bara Oneflow-id:t. Raderas de återskapar
          nattsynken dem som aktiva avtal, så de ligger kvar nedtonade. */}
      {k.replacedLeftovers.length > 0 && (
        <details className="group pt-4">
          <summary className="list-none cursor-pointer inline-flex items-center gap-1 min-h-[44px] text-xs text-slate-500 hover:text-slate-300 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] [&::-webkit-details-marker]:hidden">
            <Icon name="allman.chevron" size={16} className="transition-transform group-open:rotate-90" />
            Ersatta av nyare avtal ({k.replacedLeftovers.length}), teknisk koppling till Oneflow, ingen åtgärd behövs
          </summary>
          <div className="pt-2 space-y-3">
            {k.replacedLeftovers.map((c) => (
              <div key={c.id}>{kort(c)}</div>
            ))}
          </div>
        </details>
      )}
    </AvtalsSektion>
  )
}
