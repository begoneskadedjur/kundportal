// src/components/admin/customers/record/kundkort3/avsnitt/Oversikt.tsx
// Avsnittet Översikt (kundkort 3, etapp 5, skissens d_multi_oversikt,
// d_liten_oversikt, k_multi_del_oversikt och k_region_norra_oversikt).
//
// Överst EN Att göra för urvalet (byggAttGora i src/shared/kundkortTal.ts,
// samma rader som menyns siffror). Kunden vald: Läget, avtalet i korthet med
// löptidsstapeln, hur kunden är uppbyggd (delar eller regioner), vanliga
// uppgifter, kunden i korthet och anteckningarna. Del, avrop eller avtal
// vald: dess läge och enheter. Enhet vald: enhetens översikt. Region vald:
// regionens översikt med enhetstabellen och kartan.
//
// Avtalet som papper, tidslinjen, avtalshistoriken och Nytt avtal finns
// under Avtal och innehåll.

import type { ReactNode } from 'react'
import {
  contractDisplayName,
  contractEffectiveAnnualValue,
  customerRowName,
  type RecordContract,
} from '../../../../../../hooks/useCustomerRecord'
import { isTerminatedButRunning } from '../../../../../../utils/contractLifecycle'
import { INVOICE_DELIVERY_LABEL, isInvoiceDeliveryMethod } from '../../../../../../shared/invoiceDelivery'
import {
  arendeBorttaget,
  arendeUtfort,
  avtaletsSistaDag,
  beslutOmOptionSenast,
  datum,
  fakturaLage,
  kvarExMoms,
  sistaUppsagningsdag,
  type AttGoraRad,
} from '../../../../../../shared/kundkortTal'
import { regionalKindLabel, unitsInRegion } from '../../../../../../shared/siteHierarchy'
import { Icon } from '../../../../../icons/Icon'
import { RegionMapCard } from '../../kundkort2/RegionMapCard'
import { antal, kr, partLabel, taktText } from '../../kundkort2/agreement'
import { AvropOverview, ContractUnitsOverview, PartOverview, UnitCard, type RegionUnitRow } from '../../kundkort2/ScopeOverview'
import { AnteckningarKort } from '../../kundkort2/Anteckningar'
import { filterNotes } from '../../kundkort2/notes'
import { KUND, findContract, findUnit, type Selection, type TreeContract, type TreePart } from '../../kundkort2/selection'
import { Fakta, FaktaLista, RadPil, Sektion, Siffra, Siffror, StatusPunkt, TomText } from '../../kundkort2/ui'
import { SEKTION_LANK } from '../../kundkort2/styles'
import { Felruta, Laddar } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { useAvsnittsRubrik } from '../Meny'
import { oppnaHitta } from '../funktioner'
import { oppnaAttGoraRad, useAttGora } from '../useAttGora'
import { Felrutor, TommaAvtal, useLaddarText } from '../delar'
import { AVSNITTETS_MANGDER, type AvsnittId, type FaktureringUnder } from '../avsnitt'

const TVA_SPALTER = 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-x-8 gap-y-10 items-start'

const FAKTURERAS: Record<string, string> = {
  monthly: 'faktureras månadsvis',
  quarterly: 'faktureras kvartalsvis',
  semi_annual: 'faktureras halvårsvis',
  annual: 'faktureras årsvis',
  on_demand: 'faktureras vid avrop',
}

/** Länk i en sektionsrubrik med pil */
function RubrikLank({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${SEKTION_LANK} inline-flex items-center gap-1`}>
      {children}
      <Icon name="allman.chevron" size={16} />
    </button>
  )
}

// ---------------------------------------------------------------------------
// Att göra

function AttGoraLista() {
  const k = useKundkort()
  const attGora = useAttGora()
  const n = attGora.rader.length
  return (
    <section id="att-gora" aria-label="Att göra" className="scroll-mt-24 min-w-0">
      <Sektion rubrik={`Att göra (${n})`} hoger={attGora.laddar ? 'räknar fakturaplanen' : undefined}>
        {n === 0 ? (
          <TomText>Inget att göra just nu.</TomText>
        ) : (
          <>
            <p className="text-sm text-slate-400 pb-3 max-w-[72ch]">
              Samma lista som siffrorna i menyn. Likadana uppgifter är hopslagna till en rad, och knappen leder dit uppgiften görs.
            </p>
            <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800/70">
              {attGora.rader.map((r) => (
                <AttGoraRadVy key={r.nyckel} rad={r} onOpen={() => oppnaAttGoraRad(k, r)} />
              ))}
            </ul>
          </>
        )}
      </Sektion>
    </section>
  )
}

function AttGoraRadVy({ rad, onOpen }: { rad: AttGoraRad; onOpen: () => void }) {
  return (
    <li className="flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <span aria-hidden className="mt-1.5 h-2 w-2 rounded-full bg-amber-400 flex-shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-100 break-words">{rad.rubrik}</p>
          <p className="text-sm text-slate-400 break-words">{rad.text}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="self-start sm:self-center ml-5 sm:ml-0 min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-600 bg-slate-900 text-sm font-semibold text-slate-100 whitespace-nowrap hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
      >
        {rad.knapp}
        <Icon name="allman.chevron" size={16} className="text-slate-400" />
      </button>
    </li>
  )
}

// ---------------------------------------------------------------------------
// Kunden vald

function KundensLage() {
  const k = useKundkort()
  const laddar = useLaddarText(['fakturor', 'arenden', 'kontroller'])
  if (laddar) return <Laddar text={laddar} />
  const { casesF, inspectionsF, invoicesF } = k.filtered
  const nu = new Date().toISOString()
  const nastaBesok =
    inspectionsF
      .filter((s) => s.status === 'scheduled' && (s.scheduled_at ?? '') >= nu)
      .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))[0] ?? null
  const nastaFaktura = (k.upcoming ?? []).find((e) => !!e.planned) ?? null
  const oppnaArenden = casesF.filter((c) => !arendeUtfort(c) && !arendeBorttaget(c)).length
  const stationer = k.stationInfo ? [...k.stationInfo.total.values()].reduce((s, n) => s + n, 0) : null
  const tillagg = k.stationInfo ? [...k.stationInfo.addon.values()].reduce((s, n) => s + n, 0) : 0
  const forfallna = invoicesF.filter((i) => fakturaLage(i, k.today) === 'forfallen')
  const forfallet = forfallna.reduce((s, i) => s + (kvarExMoms(i) ?? Number(i.subtotal ?? 0)), 0)
  const avrop = k.familyAnnualValue <= 0 && k.activeContracts.length > 0
  return (
    <Sektion rubrik="Läget" label="Läget">
      <Siffror min={130}>
        <Siffra
          varde={k.familyAnnualValue > 0 ? kr(k.familyAnnualValue) : avrop ? 'Avrop' : '–'}
          etikett="Premie per år"
          not={k.familyAnnualValue > 0 ? 'exklusive moms' : avrop ? 'pris per ärende' : 'inget aktivt avtal'}
          ton={k.familyAnnualValue > 0 || avrop ? 'neutral' : 'tom'}
        />
        <Siffra varde={nastaBesok ? datum(nastaBesok.scheduled_at) : '–'} etikett="Nästa besök" not={nastaBesok?.technician_name ?? 'inget bokat'} ton={nastaBesok ? 'neutral' : 'tom'} />
        <Siffra
          varde={nastaFaktura?.planned ? datum(nastaFaktura.planned.invoiceDate) : k.upcoming === null && !k.upcomingError ? '…' : '–'}
          etikett="Nästa faktura"
          not={nastaFaktura?.planned ? kr(nastaFaktura.planned.subtotal) : k.upcoming === null && !k.upcomingError ? 'räknas' : 'ingen planerad'}
          ton={nastaFaktura ? 'neutral' : 'tom'}
        />
        <Siffra varde={String(oppnaArenden)} etikett="Öppna ärenden" not="bokade och pågående" />
        <Siffra
          varde={stationer == null ? '…' : String(stationer)}
          etikett="Stationer"
          not={stationer == null ? 'hämtas' : antal(tillagg, 'tillägg', 'tillägg')}
          ton={stationer == null ? 'tom' : 'neutral'}
        />
        <Siffra
          varde={kr(forfallet)}
          etikett="Förfallet obetalt"
          not={forfallna.length > 0 ? antal(forfallna.length, 'förfallen faktura', 'förfallna fakturor') : 'inga förfallna'}
          ton={forfallna.length > 0 ? 'rod' : 'neutral'}
        />
      </Siffror>
    </Sektion>
  )
}

/** Löptidsstapeln: start, i dag, sista uppsägningsdag och slutet */
function Loptidsstapel({ c }: { c: RecordContract }) {
  const k = useKundkort()
  const start = datum(c.contract_start_date ?? (c as { start_date?: string | null }).start_date ?? null)
  const slut = avtaletsSistaDag(c)
  const sista = sistaUppsagningsdag(c, k.today)
  const option = beslutOmOptionSenast(c)
  const mitt = sista ?? option
  if (!start) return null
  const dagar = (a: string, b: string) => (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000
  const pos = (d: string) => (slut ? Math.max(0, Math.min(100, (dagar(start, d) / Math.max(1, dagar(start, slut))) * 100)) : 0)
  const idagPos = slut ? pos(k.today) : null
  return (
    <div className="pt-2">
      {idagPos != null && slut && (
        <div className="relative pt-5 pb-1">
          <div className="relative h-2 rounded-full bg-slate-800">
            <div className="absolute inset-y-0 left-0 rounded-full bg-[#20c58f]/70" style={{ width: `${idagPos}%` }} />
            {mitt && <div className="absolute -top-1 h-4 w-0.5 bg-amber-400" style={{ left: `${pos(mitt)}%` }} aria-hidden />}
          </div>
          <div
            className="absolute top-0 text-[11px] font-semibold text-[#20c58f] -translate-x-1/2 whitespace-nowrap"
            style={{ left: `${Math.min(94, Math.max(6, idagPos))}%` }}
          >
            I dag
          </div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
        <span className="flex flex-col">
          <span className="text-slate-200 tabular-nums">{start}</span>
          <span className="text-slate-500">start</span>
        </span>
        <span className="flex flex-col items-center text-center">
          <span className={`tabular-nums ${mitt ? 'text-amber-300' : 'text-slate-200'}`}>{mitt ?? 'ingen'}</span>
          <span className="text-slate-500">{option && !sista ? 'besked om option senast' : 'sista uppsägningsdag'}</span>
        </span>
        <span className="flex flex-col items-end text-right">
          <span className="text-slate-200 tabular-nums">{slut ?? 'tills vidare'}</span>
          <span className="text-slate-500">{slut ? (c.renewal_mode === 'rolling' || !c.renewal_mode ? 'bindningens sista dag' : 'avtalet slutar') : 'ingen slutdag'}</span>
        </span>
      </div>
    </div>
  )
}

function AvtaletIKorthet({ tc }: { tc: TreeContract }) {
  const k = useKundkort()
  const c = tc.contract
  const premie = contractEffectiveAnnualValue(c, k.premiumByContract.get(c.id) ?? [])
  const besok = c.visits_per_year ?? null
  const status = isTerminatedButRunning(c)
    ? { ton: 'gul' as const, text: 'Uppsagt' }
    : c.fromCustomerRow
      ? { ton: 'gra' as const, text: 'Kundkortets avtal' }
      : !c.signed_at
        ? { ton: 'gul' as const, text: 'Utkast' }
        : { ton: 'gron' as const, text: 'Aktivt' }
  const oppnaAvtal = () => {
    if (k.model.contracts.length > 1) k.select({ kind: 'avtal', contractId: c.id })
    k.openSection('avtal')
  }
  const oppnaLoptid = () => {
    if (k.model.contracts.length > 1) k.select({ kind: 'avtal', contractId: c.id })
    k.openSection('loptid')
  }
  const fakt = c.billing_frequency ? FAKTURERAS[c.billing_frequency] : null
  const delar = [premie > 0 ? `${kr(premie)} per år` : 'ingen årspremie', fakt].filter(Boolean).join(', ')
  return (
    <Sektion
      rubrik="Avtalet i korthet"
      label={`Avtalet i korthet, ${contractDisplayName(c)}`}
      hoger={
        <span className="inline-flex flex-wrap gap-x-4">
          <RubrikLank onClick={oppnaAvtal}>Öppna avtalet</RubrikLank>
          <RubrikLank onClick={oppnaLoptid}>Löptid och uppsägning</RubrikLank>
        </span>
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[15px] font-semibold text-slate-100 min-w-0 break-words">{contractDisplayName(c)}</p>
        <StatusPunkt ton={status.ton}>{status.text}</StatusPunkt>
      </div>
      <p className="text-sm text-slate-400">
        {delar}
        {besok ? ` · ${besok} besök per år` : c.visit_frequency ? ` · ${taktText(c.visit_frequency, null)}` : ''}
      </p>
      <Loptidsstapel c={c} />
    </Sektion>
  )
}

/** Delarna, regionerna eller enheterna: en rad per del eller region */
function SaArKundenUppbyggd() {
  const k = useKundkort()
  const rubrik = useAvsnittsRubrik()
  const stationerFor = (ids: string[]) => (k.stationInfo ? ids.reduce((s, id) => s + (k.stationInfo?.total.get(id) ?? 0), 0) : null)
  type Rad = { key: string; ikon: 'avtalskarta.del' | 'avtalskarta.enhet'; namn: string; under: string; status: ReactNode; onClick: () => void }
  const rader: Rad[] = []
  for (const tc of k.model.contracts) {
    for (const tp of tc.parts) {
      const ids = tp.units.map((u) => u.unitId)
      const st = stationerFor(ids)
      const attGora = tp.units.filter((u) => u.todos.length > 0).length
      rader.push({
        key: tp.part.id,
        ikon: 'avtalskarta.del',
        namn: partLabel(tp.part),
        under: [`Del`, antal(tp.units.length, 'enhet', 'enheter'), st == null ? null : antal(st, 'station', 'stationer'), `${kr(tp.premium)} per år`]
          .filter(Boolean)
          .join(' · '),
        status: attGora > 0 ? <StatusPunkt ton="gul">{antal(attGora, 'enhet att se över', 'enheter att se över')}</StatusPunkt> : <StatusPunkt ton="gron">i fas</StatusPunkt>,
        onClick: () => k.select({ kind: 'del', contractId: tc.contract.id, partId: tp.part.id }),
      })
    }
  }
  if (rader.length === 0 && k.root.is_regional) {
    for (const r of k.units.filter((u) => u.is_regional)) {
      const ids = unitsInRegion(r.id, k.units).map((u) => u.id)
      const st = stationerFor(ids)
      rader.push({
        key: r.id,
        ikon: 'avtalskarta.enhet',
        namn: customerRowName(r),
        under: ['Region', antal(ids.length, 'enhet', 'enheter'), st == null ? null : antal(st, 'station', 'stationer')].filter(Boolean).join(' · '),
        status: null,
        onClick: () => k.select({ kind: 'enhet', contractId: null, unitId: r.id }),
      })
    }
  }
  const enheter = k.units.filter((u) => !u.is_regional || !k.root.is_regional).length
  return (
    <Sektion rubrik="Så är kunden uppbyggd" label="Så är kunden uppbyggd" hoger={<RubrikLank onClick={() => k.openSection('enheter')}>Alla enheter som tabell</RubrikLank>}>
      <p className="text-sm text-slate-400 pb-3">
        {rader.length > 0
          ? `Välj en rad för att se bara den. ${k.root.is_regional && !k.model.contracts.some((t) => t.parts.length > 0) ? 'En region samlar enheter i ett område.' : 'En del är en grupp enheter i avtalet med eget pris och egen takt.'}`
          : `${antal(enheter, 'enhet', 'enheter')} under kunden. Välj en enhet i Du tittar på, eller se alla under ${rubrik('enheter')}.`}
      </p>
      <div className="rounded-2xl border border-slate-700 divide-y divide-slate-800/70">
        <div className="flex items-center gap-3 px-4 py-3">
          <Icon name="allman.foretag" size={16} className="text-[#20c58f]" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-100 break-words">{customerRowName(k.root)}</span>
            <span className="block text-xs text-slate-500">Kunden. Här ligger kundnummer, fakturaväg och avtalet.</span>
          </span>
        </div>
        {rader.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={r.onClick}
            className="group w-full flex items-center gap-3 pl-8 pr-4 py-3 min-h-[52px] text-left hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
          >
            <Icon name={r.ikon} size={16} className="text-slate-500" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-slate-100 break-words">{r.namn}</span>
              <span className="block text-xs text-slate-500 break-words">{r.under}</span>
            </span>
            {r.status && <span className="hidden sm:block flex-shrink-0">{r.status}</span>}
            <RadPil />
          </button>
        ))}
      </div>
    </Sektion>
  )
}

function VanligaUppgifter() {
  const k = useKundkort()
  const rubrik = useAvsnittsRubrik()
  const rader: { text: string; avsnitt: AvsnittId; under?: FaktureringUnder }[] = [
    ...(k.showUnitsSection ? [{ text: 'Lägga till en enhet', avsnitt: 'enheter' as const }] : []),
    { text: 'Ändra premien eller prisjusteringen', avsnitt: 'priser' },
    { text: 'Se eller byta prislista', avsnitt: 'priser' },
    { text: 'Förstå varför en faktura ser ut som den gör', avsnitt: 'fakturering', under: 'sa' },
    { text: 'Besluta tilläggsstationer', avsnitt: 'stationer' },
    { text: 'Säga upp avtalet eller en enhet', avsnitt: 'loptid' },
    { text: 'Se vem hos kunden som kan logga in', avsnitt: 'inloggning' },
    { text: 'Ändra kundens kontaktuppgifter', avsnitt: 'kund' },
  ]
  return (
    <Sektion rubrik="Vanliga uppgifter" label="Vanliga uppgifter">
      <ul className="flex flex-col">
        {rader.map((r) => (
          <li key={r.text} className="border-b border-slate-800/70 last:border-b-0">
            <button
              type="button"
              onClick={() => k.openSection(r.avsnitt, r.avsnitt === 'fakturering' ? { under: r.under ?? null } : undefined)}
              className="group w-full flex items-center justify-between gap-3 min-h-[44px] py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-lg"
            >
              <span className="text-sm text-slate-100 group-hover:text-[#20c58f]">{r.text}</span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500 text-right">
                {rubrik(r.avsnitt)}
                <RadPil />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500 pt-2">
        Hittar du inte det du söker:{' '}
        <button type="button" onClick={oppnaHitta} className="text-[#20c58f] hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded">
          Hitta i kundkortet
        </button>{' '}
        söker bland alla funktioner.
      </p>
    </Sektion>
  )
}

function KundenIKorthet() {
  const k = useKundkort()
  const r = k.root
  const vag = (r as { invoice_delivery_method?: string | null }).invoice_delivery_method ?? null
  const kontakt = [r.contact_phone, r.contact_email].filter(Boolean).join(', ')
  const konton = k.data.lage.atkomst === 'klar' ? k.data.access.profiles.length : null
  return (
    <Sektion rubrik="Kunden i korthet" label="Kunden i korthet" hoger={<RubrikLank onClick={() => k.openSection('kund')}>Kunduppgifter</RubrikLank>}>
      <FaktaLista>
        <Fakta etikett="Fakturor skickas" not={vag === 'einvoice' ? r.organization_number ?? null : r.billing_email ?? null}>
          {isInvoiceDeliveryMethod(vag) ? INVOICE_DELIVERY_LABEL[vag] : <span className="text-slate-500">ej angivet</span>}
        </Fakta>
        <Fakta etikett="Kontaktperson" not={kontakt || null}>
          {r.contact_person || <span className="text-slate-500">saknas</span>}
        </Fakta>
        <Fakta etikett="Inloggning">
          <button type="button" onClick={() => k.openSection('inloggning')} className="text-left text-slate-100 hover:text-[#20c58f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded">
            {konton != null ? antal(konton, 'person', 'personer') : 'Se Kundens inloggning'}
          </button>
        </Fakta>
      </FaktaLista>
    </Sektion>
  )
}

function Hogerspalt({ notesSel }: { notesSel: Selection }) {
  const k = useKundkort()
  const scoped = k.allNotes ? filterNotes(k.allNotes, notesSel, k.model, k.root.id) : null
  return (
    <div className="flex flex-col gap-10 min-w-0">
      {notesSel.kind === 'kund' && <KundenIKorthet />}
      {k.isOffice && <AnteckningarKort notes={scoped} where={k.noteWhereFor(notesSel)} onOpen={k.openNotes} />}
    </div>
  )
}

function Kunden() {
  const k = useKundkort()
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <AttGoraLista />
      <KundensLage />
      <div className={TVA_SPALTER}>
        <div className="flex flex-col gap-10 min-w-0">
          {k.model.contracts.length === 0 ? <TommaAvtal /> : k.model.contracts.map((tc) => <AvtaletIKorthet key={tc.contract.id} tc={tc} />)}
          {k.units.length > 0 && <SaArKundenUppbyggd />}
          <VanligaUppgifter />
        </div>
        <Hogerspalt notesSel={KUND} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Del, avrop, avtal, enhet och region

function DelensLage({ tc, tp }: { tc: TreeContract; tp: TreePart }) {
  const k = useKundkort()
  const ids = tp.units.map((u) => u.unitId)
  const stationer = k.stationInfo ? ids.reduce((s, id) => s + (k.stationInfo?.total.get(id) ?? 0), 0) : null
  const tillagg = k.stationInfo ? ids.reduce((s, id) => s + (k.stationInfo?.addon.get(id) ?? 0), 0) : 0
  const part = tp.part
  const egenTakt = !!(part.visit_frequency || part.visits_per_year)
  return (
    <Sektion rubrik="Läget" label="Läget">
      <Siffror min={130}>
        <Siffra varde={String(tp.units.length)} etikett="Enheter" />
        <Siffra varde={stationer == null ? '…' : String(stationer)} etikett="Stationer" not={stationer == null ? 'hämtas' : antal(tillagg, 'tillägg', 'tillägg')} />
        <Siffra
          varde={egenTakt ? taktText(part.visit_frequency, part.visits_per_year) : taktText(tc.contract.visit_frequency, tc.contract.visits_per_year)}
          etikett="Takt"
          not={egenTakt ? 'gäller enheterna i delen' : 'ärvs från avtalet'}
        />
        <Siffra
          varde={kr(tp.premium)}
          etikett="Delens premie per år"
          not={part.pricing_model === 'per_unit' && part.unit_price != null ? `pris per enhet och år, ${kr(part.unit_price)} per enhet` : null}
        />
      </Siffror>
    </Sektion>
  )
}

function Enhet() {
  const k = useKundkort()
  const { selection, selContract, selUnit, selUnitCustomer, root, units, customerById, model, data, stationInfo } = k
  if (selection.kind !== 'enhet') return null
  const unitIds = new Set([selection.unitId])
  // Rubrikens etikett: Region, Enhet eller "Enhet i Centrum" (regionskund)
  const unitRegion =
    selUnitCustomer && root.is_regional
      ? selUnitCustomer.is_regional
        ? selUnitCustomer
        : selUnitCustomer.region_customer_id
          ? customerById.get(selUnitCustomer.region_customer_id) ?? null
          : null
      : null
  const kind = selUnitCustomer ? regionalKindLabel(selUnitCustomer, root) : null
  const kindLabel = kind === 'Enhet' && unitRegion && unitRegion.id !== selUnitCustomer?.id ? `Enhet i ${customerRowName(unitRegion)}` : kind
  const isRegion = k.selectedRegionId === selection.unitId
  // Regionens enheter som tabell: takt i avtalet, stationer och ärenden
  const regionUnits: RegionUnitRow[] | null = isRegion
    ? unitsInRegion(selection.unitId, units).map((u) => {
        const tu = findUnit(model, u.id)
        const utc = tu ? findContract(model, tu.contractId) : null
        const cs = utc ? data.contractSites.find((x) => x.contract_id === utc.contract.id && x.customer_id === u.id && !x.active_to) : undefined
        return {
          id: u.id,
          name: customerRowName(u),
          address: u.contact_address?.trim() || null,
          takt:
            tu && utc
              ? taktText(cs?.visit_frequency ?? utc.contract.visit_frequency, cs?.visits_per_year ?? utc.contract.visits_per_year, tu.serviceMode === 'on_demand')
              : 'inget avtal',
          stations: stationInfo ? stationInfo.total.get(u.id) ?? 0 : null,
          cases: k.caseCounts[u.id] ?? 0,
          selection: { kind: 'enhet', contractId: tu?.contractId ?? null, unitId: u.id },
        }
      })
    : null
  // Enheterna och Hantera regioner ligger under Enheter och regioner
  const toUnits = k.onDataChanged
    ? () => {
        k.select(KUND)
        k.openSection('enheter')
      }
    : undefined
  return (
    <div className={TVA_SPALTER}>
      <div className="flex flex-col gap-10 min-w-0">
        <UnitCard
          color={unitRegion ? k.regionColors.get(unitRegion.id) ?? null : null}
          onManageRegions={isRegion && root.is_regional && root.organization_id ? toUnits : undefined}
          onEdit={k.onDataChanged && selContract && selUnit ? () => k.openSection('enheter') : undefined}
          regionUnits={regionUnits}
          onSelect={k.select}
          onAddUnit={isRegion ? toUnits : undefined}
          unit={selUnit}
          unitName={k.urvalsNamn}
          kindLabel={kindLabel}
          site={selUnitCustomer}
          region={unitRegion}
          hq={root}
          tc={selContract}
          inspections={data.inspections}
          stations={stationInfo}
          lines={selContract && k.contractLines ? k.contractLines.get(selContract.contract.id) ?? [] : null}
          pendingAddonStations={k.pendingStationsFor(selContract?.contract.id ?? null, unitIds)}
        />
        {isRegion && k.selectedRegionId && (
          <RegionMapCard
            regionId={k.selectedRegionId}
            regionName={k.urvalsNamn}
            shape={k.regionShapes === null ? undefined : k.regionShapes.get(k.selectedRegionId) ?? null}
            units={k.regionMapUnits}
            indoorByOwner={k.stationer.fel && !k.stationer.rader ? undefined : k.indoorByOwner}
          />
        )}
      </div>
      <Hogerspalt notesSel={selection} />
    </div>
  )
}

function Urvalet() {
  const k = useKundkort()
  const { selection, selContract, selPart } = k
  if (selection.kind === 'kund') return <Kunden />
  let innehall: ReactNode = null
  if (selection.kind === 'avtal' && selContract) {
    innehall = (
      <div className={TVA_SPALTER}>
        <div className="flex flex-col gap-10 min-w-0">
          <AvtaletIKorthet tc={selContract} />
          {selContract.units.length > 0 && <ContractUnitsOverview units={selContract.units} onSelect={k.select} />}
        </div>
        <Hogerspalt notesSel={selection} />
      </div>
    )
  } else if (selection.kind === 'del' && selContract && selPart) {
    innehall = (
      <div className="flex flex-col gap-10 min-w-0">
        <DelensLage tc={selContract} tp={selPart} />
        <PartOverview tc={selContract} tp={selPart} onSelect={k.select} />
      </div>
    )
  } else if (selection.kind === 'avrop' && selContract) {
    innehall = <AvropOverview tc={selContract} onSelect={k.select} />
  } else if (selection.kind === 'enhet') {
    innehall = <Enhet />
  } else if (selContract) {
    innehall = <ContractUnitsOverview units={selContract.units} onSelect={k.select} />
  }
  return (
    <div className="flex flex-col gap-10 min-w-0">
      <AttGoraLista />
      {innehall}
    </div>
  )
}

export default function Oversikt() {
  const k = useKundkort()
  return (
    <>
      <Felrutor mangder={AVSNITTETS_MANGDER.oversikt} />
      {k.stationer.fel && (
        <div className="mb-4">
          <Felruta mangd="stationerna" detalj={k.stationer.fel} onForsokIgen={k.stationer.lasOm} />
        </div>
      )}
      {k.selection.kind !== 'kund' && <p className="text-sm text-slate-500 mb-4">Läget för {k.urvalsNamn} och enheterna som hör dit.</p>}
      <Urvalet />
    </>
  )
}
