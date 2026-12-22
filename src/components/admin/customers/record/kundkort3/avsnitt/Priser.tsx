// src/components/admin/customers/record/kundkort3/avsnitt/Priser.tsx
// Avsnittet Priser och prislista (kundkort 3, etapp 9, skissens d_multi_priser,
// k_region_priser och k_liten_priser).
//
// Avtalsväljaren överst när kunden har flera avtal, förklaringen Tre sorters
// pris och sedan fyra sektioner:
// - Premien: årspremien i dag, per faktura och gäller sedan, premietrappan som
//   tabell, Lägg till steg, Indexjustering och Korrigera pris (bara admin),
//   kontrollerat och premie att bekräfta, och premien per del med delens
//   prismodell och pris när en del är vald.
// - Prisjustering: läge, AKI-serie, gränser, mejla kunden och Indexera alla
//   kundens avtal (bara admin).
// - Prislistan för avrop och tillägg: vilken prislista som gäller (avtalets,
//   delens, enhetens eller kundens, standardlistan, prisguiden), tjänsterna per
//   styck och per timme och övriga tjänster som offereras.
// - Så faktureras premien: en länk till Fakturering och intäkter, Så
//   faktureras kunden, där frekvens, ankarmånad och avtalsår ställs in
//   (etapp 11). Gruppen Fakturering används här bara för att markera Premien.
//
// Grupperna byggs ovanpå AvtalsInstallningar (children) som Avtal och innehåll:
// dess data, skrivningar och rutor används som de är. Ingen beräkning görs här.

import { useContext, useEffect, useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import {
  BILLING_FREQUENCY_LABEL,
  contractDisplayName,
  customerRowName,
  formatKr,
} from '../../../../../../hooks/useCustomerRecord'
import { todayKey } from '../../../../../../utils/contractLifecycle'
import { monthText } from '../../../../../../shared/contractIndexation'
import { PriceListService } from '../../../../../../services/priceListService'
import type { PriceList } from '../../../../../../types/articles'
import { periodAmount } from '../../ContractPremiumSection'
import { useAvropCatalog } from '../../ContractPriceListSection'
import type { SettingsGroup } from '../../contractCompleteness'
import AvtalsInstallningar, { type AvtalsVy } from '../../kundkort2/AvtalsInstallningar'
import { PremieGrupp, PrisjusteringGrupp, type StegBegaran } from '../../kundkort2/PremieGrupp'
import { IndexeraAllaAvtal } from '../../kundkort2/KundensAvtalsfakturering'
import { PartSettings, UnitSettings } from '../../kundkort2/SettingsTab'
import { AVTAL_HJALP, DEL_HJALP, GRUPP_HJALP } from '../../kundkort2/installningarHjalp'
import { partLabel } from '../../kundkort2/agreement'
import { KUND, type TreeContract } from '../../kundkort2/selection'
import { SEKUNDAR_KOMPAKT, SEKTION_LANK, SPARA_KOMPAKT } from '../../kundkort2/styles'
import { Sektion } from '../../kundkort2/ui'
import { Icon } from '../../../../../icons/Icon'
import { Laddar } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { AvsnittetsId } from '../avsnittetsId'
import { FinnsUnder, Mangder, TommaAvtal, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'
import { AvtalsValjare, RubrikLank, TextLank } from '../avtal/AvtalsDelar'
import {
  DebiteringsForklaring,
  OvrigaTjanster,
  PremieKnappar,
  PremiePerDel,
  PremieSiffror,
  Premietrappa,
  Prislistesteg,
  PrislistaTabell,
  PrisSektion,
  TreSorterPris,
  Underrubrik,
  type DelRad,
} from '../priser/PrisDelar'
import { debiteringsExempel, gallandeRad, perGrupp, prislistaSteg, trappRader, type KommandeIndexering } from '../priser/priser'

/** Grupperna avsnittet visar: premien och faktureringen (Fakturering) och prislistan */
const GRUPPER: SettingsGroup[] = ['fakturering', 'prislista']
const FORKLARING_NYCKEL = 'kundkort.priser.dolj-forklaring'

function lasDold(): boolean {
  try {
    return window.localStorage.getItem(FORKLARING_NYCKEL) === '1'
  } catch {
    return false
  }
}

function sparaDold(dold: boolean) {
  try {
    if (dold) window.localStorage.setItem(FORKLARING_NYCKEL, '1')
    else window.localStorage.removeItem(FORKLARING_NYCKEL)
  } catch {
    // Utan lagring visas förklaringen igen nästa gång
  }
}

export default function Priser() {
  const k = useKundkort()
  const [dold, setDold] = useState(lasDold)
  const utanPremie = !!k.avsnittetsAvtal && !k.avsnittetsAvtal.contract.annual_value && (k.premiumByContract.get(k.avsnittetsAvtal.contract.id) ?? []).length === 0
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.priser} visaVidFel>
      {() => (
        <div className="flex flex-col gap-6 min-w-0">
          {k.model.contracts.length === 0 ? (
            <TommaAvtal />
          ) : (
            <>
              <AvtalsValjare
                avtal={k.model.contracts.map((tc) => ({ id: tc.contract.id, namn: contractDisplayName(tc.contract) }))}
                valtId={k.avsnittetsAvtal?.contract.id ?? null}
                onValj={(id) => k.select({ kind: 'avtal', contractId: id })}
              />
              <Urvalstext />
              {dold ? (
                <div>
                  <TextLank
                    onClick={() => {
                      setDold(false)
                      sparaDold(false)
                    }}
                  >
                    Visa förklaringen Tre sorters pris
                  </TextLank>
                </div>
              ) : (
                <TreSorterPris
                  utanPremie={utanPremie}
                  onDolj={() => {
                    setDold(true)
                    sparaDold(true)
                  }}
                />
              )}
              {k.avsnittetsAvtal && <EttAvtal tc={k.avsnittetsAvtal} />}
            </>
          )}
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
          Avtalet finns bara som fält på kundkortet. Skapa ett riktigt avtal för att kunna lägga in premietrappa, prisjustering och prislista.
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
      bricks={[]}
      stationCount={null}
      onDecideBricks={(list, zone) => k.decideBricks(c, list, zone)}
      onOpenPlan={() => void k.fakturaKontroll.open()}
      reloadKey={k.fakturaKontroll.appliedKey + k.bricksKey}
      onDeleted={() => {
        k.setSettingsOpen(null)
        k.select(KUND)
      }}
      onOppnaBeslut={() => k.openSection('stationer')}
    >
      {(vy) => <PrisSektioner tc={tc} vy={vy} />}
    </AvtalsInstallningar>
  )
}

function PrisSektioner({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  const k = useKundkort()
  const tillFakturering = () => k.openSection('fakturering', { under: 'sa' })
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Premien tc={tc} vy={vy} onFakturering={tillFakturering} />
      <Prisjustering vy={vy} />
      <Prislistan tc={tc} vy={vy} />
      <PrisSektion id="fakturering" rubrik="Så faktureras premien" hjalp={GRUPP_HJALP.fakturering} under="Frekvens, ankarmånad, avtalsår och tilläggsregler.">
        <FinnsUnder
          text="Hur och när premien faktureras, och varför, står under Fakturering och intäkter."
          knapp="Så faktureras kunden"
          onClick={tillFakturering}
        />
      </PrisSektion>
    </div>
  )
}

/** Premieunderlaget för delens pris (samma som under Enheter och regioner) */
function usePremieFor(contractId: string) {
  const k = useKundkort()
  return {
    lines: k.contractLines ? k.contractLines.get(contractId) ?? [] : null,
    premiumEvents: k.premiumByContract.get(contractId) ?? [],
    nextPeriodStart: k.nextPeriodStartFor(contractId),
    isAdmin: k.isAdmin,
  }
}

// ---------------------------------------------------------------------------
// Premien

const PRISMODELL: Record<string, string> = {
  fixed: 'Fast pris per år',
  per_unit: 'Pris per enhet och år',
  none: 'Ingen egen premie',
}

function Premien({ tc, vy, onFakturering }: { tc: TreeContract; vy: AvtalsVy; onFakturering: () => void }) {
  const k = useKundkort()
  const { d } = vy
  const c = d.contract
  const premie = usePremieFor(c.id)
  const [aktiv, setAktiv] = useState<'steg' | 'index' | 'korrigera' | null>(null)
  const [steg, setSteg] = useState<StegBegaran | null>(null)
  const [laggIn, setLaggIn] = useState(false)
  const idag = todayKey()

  const next = d.indexStatus?.settings.index_mode === 'aki' ? d.indexStatus.next : null
  const kommande: KommandeIndexering | null =
    next && (next.state === 'apply' || next.state === 'waiting_for_index')
      ? {
          datum: next.contractDay,
          pris: next.state === 'apply' ? next.priceAfter : null,
          procent: next.state === 'apply' ? next.percent : null,
          vantarText: `räknas ut när AKI för ${monthText(next.toValue == null ? next.toMonth : next.fromMonth)} finns`,
        }
      : null
  const rader = trappRader(d.premiumEvents, idag, kommande)
  const nu = gallandeRad(rader)
  const frekvens = c.billing_frequency && c.billing_frequency !== 'on_demand' ? c.billing_frequency : null
  const utanPremie = d.annualInForce == null && d.premiumEvents.length === 0
  const owner = k.customerById.get(c.customer_id ?? '') ?? k.root

  const delRader: DelRad[] = tc.parts.map((tp) => ({
    id: tp.part.id,
    namn: partLabel(tp.part),
    prismodell: PRISMODELL[tp.part.pricing_model] ?? tp.part.pricing_model,
    not: tp.part.pricing_model === 'per_unit' && tp.part.unit_price != null ? `${formatKr(Number(tp.part.unit_price))} per enhet` : null,
    enheter: tp.units.length,
    perAr: tp.premium,
    vald: k.selPart?.part.id === tp.part.id,
  }))
  const valdDel = k.selPart && tc.parts.some((tp) => tp.part.id === k.selPart?.part.id) ? k.selPart : null

  const styrd = { korrigera: aktiv === 'korrigera', steg: aktiv === 'steg' || aktiv === 'index' ? steg : null }
  return (
    <PrisSektion
      id="premie"
      rubrik="Premien"
      hjalp={AVTAL_HJALP.arspremie}
      under={d.isUnitContract ? `Gäller bara ${customerRowName(owner)}` : 'Gäller hela avtalet'}
      sektionRef={vy.gruppRef('fakturering')}
      markerad={vy.markerad === 'fakturering'}
      lankar={
        <RubrikLank onClick={onFakturering} pil>
          När och hur premien faktureras
        </RubrikLank>
      }
    >
      {utanPremie && !laggIn ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-slate-200">Avtalet har ingen premie. Allt debiteras per ärende enligt prislistan nedan.</p>
          {k.canEdit && (
            <div>
              <TextLank onClick={() => setLaggIn(true)}>Lägg in en årspremie</TextLank>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col min-w-0">
          {!utanPremie && (
            <>
              <PremieSiffror
                arspremie={d.annualInForce}
                perFaktura={d.annualInForce != null && frekvens ? periodAmount(d.annualInForce, frekvens) : null}
                frekvens={frekvens ? (BILLING_FREQUENCY_LABEL[frekvens] ?? frekvens) : null}
                gallerSedan={nu?.datum ?? null}
                gallerSedanNot={nu?.vad ?? null}
              />
              <Underrubrik hjalp={AVTAL_HJALP.premietrappa}>Premietrappa: prisets historik och kommande ändringar</Underrubrik>
              <Premietrappa rader={rader} />
              <PremieKnappar
                isAdmin={k.isAdmin}
                harTrappa={d.premiumEvents.length > 0}
                aktiv={aktiv}
                onSteg={() => {
                  setAktiv('steg')
                  setSteg((s) => ({ typ: 'step_up', nyckel: (s?.nyckel ?? 0) + 1 }))
                }}
                onIndex={() => {
                  setAktiv('index')
                  setSteg((s) => ({ typ: 'indexation', nyckel: (s?.nyckel ?? 0) + 1 }))
                }}
                onKorrigera={() => setAktiv((a) => (a === 'korrigera' ? null : 'korrigera'))}
              />
            </>
          )}
          <div className="pt-3">
            <PremieGrupp d={d} styrd={styrd} />
          </div>
        </div>
      )}

      {tc.parts.length > 0 && (
        <>
          <Underrubrik hjalp={DEL_HJALP.prismodell}>Premien per del</Underrubrik>
          <PremiePerDel
            rader={delRader}
            summa={tc.partsPremium}
            onValj={(partId) => k.select({ kind: 'del', contractId: c.id, partId })}
          />
          {valdDel ? (
            <div className="pt-4">
              <Underrubrik hjalp={DEL_HJALP.pris}>{`Prismodell, pris och prislista för ${partLabel(valdDel.part)}`}</Underrubrik>
              <PartSettings tc={tc} tp={valdDel} onSite={null} onSaved={() => void k.handleChanged()} premie={premie} bara="pris" />
            </div>
          ) : (
            <p className="pt-1 text-xs text-slate-500">Välj en del för att ändra dess prismodell, pris eller prislista.</p>
          )}
        </>
      )}
    </PrisSektion>
  )
}

// ---------------------------------------------------------------------------
// Prisjustering

function Prisjustering({ vy }: { vy: AvtalsVy }) {
  const k = useKundkort()
  return (
    <PrisSektion id="prisjustering" rubrik="Prisjustering" hjalp={AVTAL_HJALP.prisjustering} under="Gäller hela avtalet">
      <PrisjusteringGrupp
        d={vy.d}
        kundkort
        knappar={
          <>
            <IndexeraAllaAvtal
              papers={k.papers}
              premiumEvents={k.data.premiumEvents}
              isAdmin={k.isAdmin}
              onChanged={k.handleChanged}
              knappKlass={SEKUNDAR_KOMPAKT}
            >
              Indexera alla kundens avtal
            </IndexeraAllaAvtal>
            {k.papers.length > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Icon name="allman.las" size={16} />
                Bara administratörer
              </span>
            )}
          </>
        }
      />
    </PrisSektion>
  )
}

// ---------------------------------------------------------------------------
// Prislistan

function useAktivaPrislistor(): PriceList[] {
  const [listor, setListor] = useState<PriceList[]>([])
  useEffect(() => {
    let avbruten = false
    PriceListService.getActivePriceLists()
      .then((l) => {
        if (!avbruten) setListor(l)
      })
      .catch(() => {
        if (!avbruten) setListor([])
      })
    return () => {
      avbruten = true
    }
  }, [])
  return listor
}

function Prislistan({ tc, vy }: { tc: TreeContract; vy: AvtalsVy }) {
  const k = useKundkort()
  const { d } = vy
  const c = d.contract
  const listor = useAktivaPrislistor()
  const [ovriga, setOvriga] = useState(false)
  const namn = useMemo(() => {
    const m = new Map(listor.map((l) => [l.id, l.name]))
    return (id: string) => m.get(id) ?? null
  }, [listor])

  // Urvalet: en del, en enhet i avtalet eller hela avtalet
  const valdDel = k.selPart && tc.parts.some((tp) => tp.part.id === k.selPart?.part.id) ? k.selPart : null
  const valdEnhet = k.selection.kind === 'enhet' && k.selUnit && k.selUnit.contractId === c.id ? k.selUnit : null
  const enhetensDel = valdEnhet?.partId ? tc.parts.find((tp) => tp.part.id === valdEnhet.partId) ?? null : null
  const enhetKund = valdEnhet ? k.customerById.get(valdEnhet.unitId) ?? null : null
  const enhetArRoten = !!valdEnhet && valdEnhet.unitId === k.root.id

  const { steg, gallandeId } = prislistaSteg({
    avtal: c.price_list_id ?? null,
    del: valdDel ? (valdDel.part.price_list_id ?? null) : enhetensDel ? (enhetensDel.part.price_list_id ?? null) : undefined,
    enhet: valdEnhet && !enhetArRoten ? (enhetKund?.price_list_id ?? null) : undefined,
    kund: valdEnhet && !enhetArRoten ? undefined : (k.root.price_list_id ?? null),
    standard: listor.find((l) => l.is_default)?.id ?? null,
    namn,
  })
  const inneharAvtalet = d.content.services.map((s) => s.service_id).filter((id): id is string => !!id)
  const { catalog, loading } = useAvropCatalog(gallandeId, inneharAvtalet)
  const prissatta = perGrupp(catalog.priced)
  const exempel = debiteringsExempel(catalog.priced)

  const egnaDelar = tc.parts.filter((tp) => !!tp.part.price_list_id).length
  // Kundens egen rad räknas inte som enhet (dess prislista är steget Kundens prislista)
  const egnaEnheter = tc.units.filter((u) => u.unitId !== k.root.id && !!k.customerById.get(u.unitId)?.price_list_id).length
  const urvalNamn = valdEnhet ? valdEnhet.name : valdDel ? partLabel(valdDel.part) : null
  const listNamn = gallandeId ? (namn(gallandeId) ?? 'Prislista') : 'Ingen prislista, prisguiden gäller'

  return (
    <PrisSektion
      id="prislista"
      rubrik="Prislistan för avrop och tillägg"
      hjalp={GRUPP_HJALP.prislista}
      under={urvalNamn ? `Visar det som gäller för ${urvalNamn}` : 'Gäller avtalets enheter som inte har egen prislista'}
      sektionRef={vy.gruppRef('prislista')}
      markerad={vy.markerad === 'prislista'}
    >
      <div className="flex flex-col gap-4 min-w-0">
        <Prislistesteg fraga={urvalNamn ? `Vilken prislista gäller för ${urvalNamn}?` : 'Vilken prislista gäller?'} steg={steg} />
        {!urvalNamn && !k.litenKund && (egnaDelar > 0 || egnaEnheter > 0) && (
          <p className="text-sm text-slate-400">
            {[egnaDelar > 0 ? `${egnaDelar} ${egnaDelar === 1 ? 'del' : 'delar'}` : null, egnaEnheter > 0 ? `${egnaEnheter} ${egnaEnheter === 1 ? 'enhet' : 'enheter'}` : null]
              .filter(Boolean)
              .join(' och ')}{' '}
            har egen prislista. Välj en i Du tittar på för att se vad som gäller där.
          </p>
        )}
        {valdEnhet && !enhetArRoten && (
          <UnitSettings
            tc={tc}
            unit={valdEnhet}
            customer={enhetKund}
            agreedCounts={null}
            onSite={null}
            onSaved={() => void k.handleChanged()}
            premie={{ lines: null, premiumEvents: [], nextPeriodStart: null, isAdmin: k.isAdmin }}
            bara="pris"
          />
        )}
        {valdDel && <p className="text-xs text-slate-500">Delens prislista ändras under Premien per del ovan.</p>}

        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-2">
          <h4 className="text-[15px] font-semibold text-slate-100">{listNamn}</h4>
          <span className="inline-flex flex-wrap items-baseline gap-x-4">
            {k.canEdit && (
              <button type="button" onClick={d.onEditPriceList} className={SEKTION_LANK}>
                {c.price_list_id ? 'Byt avtalets prislista' : 'Välj prislista för avtalet'}
              </button>
            )}
            {k.isAdmin && (
              <a href="/admin/prislistor" target="_blank" rel="noopener noreferrer" className={SEKTION_LANK}>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                Ändra priser i Prislistor
              </a>
            )}
          </span>
        </div>

        {loading ? (
          <Laddar text="Hämtar prislistan" />
        ) : prissatta.length === 0 ? (
          <p className="text-sm text-slate-500">
            {gallandeId ? 'Prislistan har inga tjänstepriser ännu.' : 'Ingen prislista gäller. Allt prissätts via prisguiden i ärendet.'}
          </p>
        ) : (
          <>
            <PrislistaTabell grupper={prissatta} />
            <DebiteringsForklaring styck={exempel.styck} timme={exempel.timme} />
          </>
        )}
        <OvrigaTjanster grupper={perGrupp(catalog.quoted)} antal={catalog.quoted.length} oppen={ovriga} onVaxla={() => setOvriga((v) => !v)} />
      </div>
    </PrisSektion>
  )
}
