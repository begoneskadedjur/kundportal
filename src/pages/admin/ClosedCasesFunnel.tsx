// src/pages/admin/ClosedCasesFunnel.tsx
// Avslutade ärenden (/admin/avslutade-arenden och /saljare/avslutade-arenden).
//
// Fliken Borttagna ärenden räknar bara ärenden som en person tagit bort (deleted_at satt),
// privat, företag och avtal. Schemats egna borttagningar av avtalsbesök är inte med.
// Fliken Förlorade affärer visar utgångna/avböjda offerter och avtal samt avslutade
// ärenden utan aktiv faktura. Beräkningarna ligger i borttagnaArendenStatistik.ts.

import { useState, useEffect, useMemo, useCallback, type ReactNode } from 'react'
import { useLocation, Link } from 'react-router-dom'
import { Trash2, RefreshCw, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-react'
import LoadingSpinner from '../../components/shared/LoadingSpinner'
import Select from '../../components/ui/Select'
import OppnaArendeKontor from '../../components/fragor/OppnaArendeKontor'
import { TrendDiagram, FramforhallningDiagram, OrsakForklaring } from '../../components/admin/sales/BorttagnaArendenDiagram'
import { supabase } from '../../lib/supabase'
import { fetchAllRows } from '../../lib/fetchAllRows'
import { formatCurrency } from '../../utils/formatters'
import {
  ARENDETYP_ETIKETT, ORSAK_FARG, FORLUST_ORSAK_ETIKETT,
  periodStart, trendStart, manaderFran, svenskMidnatt, svenskDatum,
  orsakNyckel, orsakEtikett, borttagenAvVisning, vardePerArende, arendeUtanAktivFaktura,
  nyckeltal, trendPerManad, forekommandeOrsaker, framforhallning, orsakPerTyp, personPerOrsak,
  ovrigtOchAnteckningar, forlustGrupper,
  type ArendeTyp, type Period, type BorttagetArende, type OrsakNyckel, type ForlustRad, type Korstabell,
} from '../../services/borttagnaArendenStatistik'

// ─── Konstanter ──────────────────────────────────────────

type TypFilter = 'all' | ArendeTyp
type Flik = 'borttagna' | 'forlorade'

const PERIODS: { key: Period; label: string }[] = [
  { key: '1m', label: '1M' },
  { key: '3m', label: '3M' },
  { key: '6m', label: '6M' },
  { key: '12m', label: '12M' },
  { key: 'ytd', label: 'I år' },
]

const TYP_FILTER: { key: TypFilter; label: string }[] = [
  { key: 'all', label: 'Alla' },
  { key: 'private', label: 'Privat' },
  { key: 'business', label: 'Företag' },
  { key: 'contract', label: 'Avtal' },
]

const ALLA_PERSONER = '__alla__'
// Demo AB är Begones testkund (Christian 2026-12-14): räknas aldrig i statistiken
const DEMO_AB_ID = '8e72048d-6152-4006-b032-baa729617e1e'
const SIDSTORLEK = 20

const procent = (andel: number) => `${Math.round(andel * 100)} %`
const datumSv = (iso: string | null) => (iso ? svenskDatum(iso) : '–')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rad = any

async function hamtaVarden(par: { id: string; typ: ArendeTyp }[]): Promise<Map<string, number>> {
  const rader: Rad[] = []
  const ids = [...new Set(par.map(p => p.id))]
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from('case_billing_items')
      .select('case_id, case_type, total_price, status, covered_by_contract, is_premium_carrier')
      .in('case_id', ids.slice(i, i + 200))
    if (error) throw error
    rader.push(...(data ?? []))
  }
  return vardePerArende(rader)
}

// ─── Sidan ───────────────────────────────────────────────

export default function ClosedCasesFunnel() {
  const location = useLocation()
  const prefix = location.pathname.startsWith('/saljare') ? '/saljare' : '/admin'

  const [flik, setFlik] = useState<Flik>('borttagna')
  const [period, setPeriod] = useState<Period>('6m')
  const [typFilter, setTypFilter] = useState<TypFilter>('all')
  const [person, setPerson] = useState<string>(ALLA_PERSONER)
  const [valdOrsak, setValdOrsak] = useState<OrsakNyckel | null>(null)
  const [oppet, setOppet] = useState<{ id: string; typ: ArendeTyp } | null>(null)

  const [laddar, setLaddar] = useState(true)
  const [fel, setFel] = useState<string | null>(null)
  const [arenden, setArenden] = useState<BorttagetArende[]>([])

  const periodStartDatum = useMemo(() => periodStart(period), [period])
  const trendStartDatum = useMemo(() => trendStart(periodStartDatum), [periodStartDatum])

  // ─── Hämta borttagna ärenden (från trendens start, som är periodens start eller tidigare)

  const hamta = useCallback(async () => {
    setLaddar(true)
    setFel(null)
    const fran = svenskMidnatt(trendStartDatum < periodStartDatum ? trendStartDatum : periodStartDatum)
    const gemensamma = 'id, case_number, title, deleted_at, close_reason, close_reason_notes, deleted_by_technician_name, deleted_by_name'
    try {
      const [privata, foretag, avtal] = await Promise.all([
        fetchAllRows<Rad>((a, b) => supabase.from('private_cases')
          .select(`${gemensamma}, kontaktperson, start_date`)
          .is('legacy_archived_at', null).not('deleted_at', 'is', null).gte('deleted_at', fran)
          .order('deleted_at').order('id').range(a, b)),
        fetchAllRows<Rad>((a, b) => supabase.from('business_cases')
          .select(`${gemensamma}, kontaktperson, company_name, start_date`)
          .is('legacy_archived_at', null).not('deleted_at', 'is', null).gte('deleted_at', fran)
          .order('deleted_at').order('id').range(a, b)),
        fetchAllRows<Rad>((a, b) => supabase.from('cases')
          .select(`${gemensamma}, contact_person, scheduled_start, customer:customers(company_name)`)
          .not('deleted_at', 'is', null).gte('deleted_at', fran)
          .or(`customer_id.is.null,customer_id.neq.${DEMO_AB_ID}`)
          .order('deleted_at').order('id').range(a, b)),
      ])

      const grund = [
        ...privata.map(r => ({ r, typ: 'private' as const, kund: r.kontaktperson, start: r.start_date })),
        ...foretag.map(r => ({ r, typ: 'business' as const, kund: r.company_name || r.kontaktperson, start: r.start_date })),
        ...avtal.map(r => ({ r, typ: 'contract' as const, kund: r.customer?.company_name || r.contact_person, start: r.scheduled_start })),
      ]
      const varden = await hamtaVarden(grund.map(g => ({ id: g.r.id, typ: g.typ })))

      setArenden(grund.map(({ r, typ, kund, start }) => ({
        id: r.id,
        typ,
        arendenummer: r.case_number ?? null,
        titel: r.title || 'Utan titel',
        kund: kund || 'Okänd kund',
        deletedAt: r.deleted_at,
        planeradStart: start ?? null,
        closeReason: r.close_reason ?? null,
        anteckning: r.close_reason_notes ?? null,
        borttagenAv: borttagenAvVisning(r.deleted_by_name, r.deleted_by_technician_name),
        varde: varden.has(`${typ}:${r.id}`) ? varden.get(`${typ}:${r.id}`)! : null,
      })))
    } catch (e) {
      console.error('Avslutade ärenden:', e)
      setFel('Kunde inte hämta borttagna ärenden.')
      setArenden([])
    } finally {
      setLaddar(false)
    }
  }, [periodStartDatum, trendStartDatum])

  useEffect(() => { hamta() }, [hamta])

  // ─── Filter

  const personer = useMemo(
    () => [...new Set(arenden.map(a => a.borttagenAv))].sort((a, b) => a.localeCompare(b, 'sv')),
    [arenden]
  )

  /** Typ och person, men hela trendfönstret */
  const filtreradeAllaManader = useMemo(() => arenden.filter(a =>
    (typFilter === 'all' || a.typ === typFilter) &&
    (person === ALLA_PERSONER || a.borttagenAv === person)
  ), [arenden, typFilter, person])

  const periodensStart = useMemo(() => new Date(svenskMidnatt(periodStartDatum)).getTime(), [periodStartDatum])
  const iPerioden = useMemo(
    () => filtreradeAllaManader.filter(a => new Date(a.deletedAt).getTime() >= periodensStart),
    [filtreradeAllaManader, periodensStart]
  )

  const kpi = useMemo(() => nyckeltal(iPerioden), [iPerioden])
  const manader = useMemo(() => manaderFran(trendStartDatum), [trendStartDatum])
  const trendOrsaker = useMemo(() => forekommandeOrsaker(filtreradeAllaManader), [filtreradeAllaManader])
  const trend = useMemo(() => trendPerManad(filtreradeAllaManader, manader), [filtreradeAllaManader, manader])
  const framfor = useMemo(() => framforhallning(iPerioden), [iPerioden])
  const orsakTyp = useMemo(() => orsakPerTyp(iPerioden), [iPerioden])
  const personOrsak = useMemo(() => personPerOrsak(iPerioden), [iPerioden])
  const ovrigt = useMemo(() => ovrigtOchAnteckningar(iPerioden), [iPerioden])
  const detalj = useMemo(
    () => (valdOrsak ? iPerioden.filter(a => orsakNyckel(a.closeReason) === valdOrsak) : iPerioden),
    [iPerioden, valdOrsak]
  )

  const nollstallVal = () => setValdOrsak(null)

  // ─── Render

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4">
      {/* Rubrik */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Trash2 className="w-5 h-5 text-[#20c58f]" />
            Avslutade ärenden
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">Ärenden som tagits bort, varför och hur långt i förväg, och affärer som inte blev av</p>
        </div>
        <button
          onClick={hamta}
          disabled={laddar}
          title="Läs om"
          className="self-start sm:self-auto p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800/50 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${laddar ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Flikar */}
      <div className="flex gap-6 border-b border-slate-700">
        {([['borttagna', 'Borttagna ärenden'], ['forlorade', 'Förlorade affärer']] as [Flik, string][]).map(([k, l]) => (
          <button
            key={k}
            onClick={() => setFlik(k)}
            className={`pb-2 -mb-px text-sm font-medium border-b-2 transition-colors ${
              flik === k ? 'border-[#20c58f] text-white' : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {/* Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <Segment alternativ={PERIODS} varde={period} onChange={p => { setPeriod(p); nollstallVal() }} />
        <Segment alternativ={TYP_FILTER} varde={typFilter} onChange={t => { setTypFilter(t); nollstallVal() }} />
        {flik === 'borttagna' && (
          <div className="w-56">
            <Select
              value={person}
              onChange={v => { setPerson(v); nollstallVal() }}
              options={[{ value: ALLA_PERSONER, label: 'Borttaget av: alla' }, ...personer.map(p => ({ value: p, label: p }))]}
            />
          </div>
        )}
        <span className="text-xs text-slate-500">Från {periodStartDatum}</span>
      </div>

      {flik === 'forlorade' ? (
        <ForloradeAffarer
          periodStartDatum={periodStartDatum}
          typFilter={typFilter}
          prefix={prefix}
          onOppna={setOppet}
        />
      ) : laddar ? (
        <div className="flex flex-col items-center justify-center py-20">
          <LoadingSpinner />
          <p className="text-slate-400 mt-4">Laddar borttagna ärenden...</p>
        </div>
      ) : fel ? (
        <p className="text-sm text-red-400 py-10 text-center">{fel}</p>
      ) : (
        <>
          {/* Nyckeltal */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Nyckeltal etikett="Borttagna ärenden" varde={String(kpi.antal)}
              under={`${iPerioden.filter(a => a.typ === 'contract').length} av dem avtalsärenden`} />
            <Nyckeltal etikett="Tappat värde" varde={formatCurrency(kpi.tappatVarde)}
              under={`${kpi.utanPris} utan pris`} />
            <Nyckeltal etikett="Vanligaste orsak"
              varde={kpi.vanligasteOrsak ? orsakEtikett(kpi.vanligasteOrsak.nyckel) : '–'}
              under={kpi.vanligasteOrsak
                ? `${kpi.vanligasteOrsak.antal} st, ${procent(kpi.vanligasteOrsak.andel)}${kpi.vanligasteOrsak.inklOvrigt ? '' : ', Övrigt ej medräknat'}`
                : undefined}
              liten />
            <Nyckeltal etikett="Andel med angiven orsak" varde={procent(kpi.andelMedOrsak)}
              under={`${iPerioden.filter(a => orsakNyckel(a.closeReason) === 'ingen').length} utan orsak`} />
          </div>

          {kpi.antal === 0 && filtreradeAllaManader.length === 0 ? (
            <div className="text-center py-16">
              <Trash2 className="w-12 h-12 text-slate-600 mx-auto mb-3" />
              <p className="text-white font-medium">Inga borttagna ärenden i vald period</p>
              <p className="text-slate-400 text-sm mt-1">Prova att ändra period, typ eller person</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-5 gap-3">
                <Sektion titel="Borttagna per månad och orsak"
                  underrubrik="Följer perioden men visar alltid minst sex månader"
                  className="xl:col-span-3">
                  <div className="mb-3"><OrsakForklaring orsaker={trendOrsaker} /></div>
                  <TrendDiagram data={trend} orsaker={trendOrsaker} />
                </Sektion>
                <Sektion titel="Framförhållning"
                  underrubrik="Hur långt före den bokade tiden ärendet togs bort (svensk tid)"
                  className="xl:col-span-2">
                  <FramforhallningDiagram rader={framfor} />
                </Sektion>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                <Sektion titel="Orsak per ärendetyp" underrubrik="Klicka på en orsak för att lista ärendena">
                  <Korstabellen
                    tabell={orsakTyp}
                    radRubrik="Orsak"
                    radFarg={k => ORSAK_FARG[k as OrsakNyckel]}
                    valdRad={valdOrsak}
                    onValjRad={k => setValdOrsak(prev => prev === k ? null : k as OrsakNyckel)}
                  />
                </Sektion>
                <Sektion titel="Borttaget av"
                  underrubrik="Äldre rader visar teknikerns namn när det finns, annars Okänd">
                  <Korstabellen
                    tabell={personOrsak}
                    radRubrik="Person"
                    kolumnFarg={k => ORSAK_FARG[k as OrsakNyckel]}
                    onValjRad={p => { setPerson(p); nollstallVal() }}
                  />
                </Sektion>
              </div>

              <Sektion titel="Övrigt och anteckningar"
                underrubrik={`${ovrigt.length} ärenden med orsak Övrigt eller en anteckning`}>
                <ArendeLista arenden={ovrigt} visaAnteckning onOppna={setOppet} />
              </Sektion>

              <Sektion
                titel={valdOrsak ? `Ärenden: ${orsakEtikett(valdOrsak)}` : 'Alla borttagna ärenden'}
                underrubrik={`${detalj.length} ärenden`}
                hoger={valdOrsak ? (
                  <button onClick={nollstallVal} className="text-xs text-slate-400 hover:text-white">Visa alla</button>
                ) : undefined}
              >
                <ArendeLista arenden={detalj} onOppna={setOppet} />
              </Sektion>
            </>
          )}
        </>
      )}

      <OppnaArendeKontor arende={oppet} onClose={() => setOppet(null)} />
    </div>
  )
}

// ─── Små byggstenar ──────────────────────────────────────

function Segment<T extends string>({ alternativ, varde, onChange }: { alternativ: { key: T; label: string }[]; varde: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 bg-slate-800/30 p-1 rounded-lg">
      {alternativ.map(a => (
        <button
          key={a.key}
          onClick={() => onChange(a.key)}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            varde === a.key ? 'bg-[#20c58f] text-[#fff]' : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
          }`}
        >
          {a.label}
        </button>
      ))}
    </div>
  )
}

function Nyckeltal({ etikett, varde, under, liten }: { etikett: string; varde: string; under?: string; liten?: boolean }) {
  return (
    <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl min-w-0">
      <p className="text-xs text-slate-400">{etikett}</p>
      <p className={`${liten ? 'text-base' : 'text-xl'} font-bold text-white mt-0.5 truncate`} title={varde}>{varde}</p>
      {under && <p className="text-xs text-slate-500 mt-0.5 truncate" title={under}>{under}</p>}
    </div>
  )
}

function Sektion({ titel, underrubrik, hoger, className = '', children }: { titel: string; underrubrik?: string; hoger?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`p-4 bg-slate-800/30 border border-slate-700 rounded-xl min-w-0 ${className}`}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">{titel}</h2>
          {underrubrik && <p className="text-xs text-slate-500 mt-0.5">{underrubrik}</p>}
        </div>
        {hoger}
      </div>
      {children}
    </section>
  )
}

function Korstabellen({ tabell, radRubrik, radFarg, kolumnFarg, valdRad, onValjRad }: {
  tabell: Korstabell<string>
  radRubrik: string
  radFarg?: (k: string) => string
  kolumnFarg?: (k: string) => string
  valdRad?: string | null
  onValjRad?: (k: string) => void
}) {
  if (tabell.rader.length === 0) return <p className="text-sm text-slate-500 py-4 text-center">Inga ärenden</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-slate-500 border-b border-slate-700">
            <th className="text-left font-medium py-1.5 pr-3">{radRubrik}</th>
            {tabell.kolumner.map(k => (
              <th key={k.nyckel} className="text-right font-medium py-1.5 px-2 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  {kolumnFarg && <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: kolumnFarg(k.nyckel) }} />}
                  {k.etikett}
                </span>
              </th>
            ))}
            <th className="text-right font-medium py-1.5 pl-2">Totalt</th>
          </tr>
        </thead>
        <tbody>
          {tabell.rader.map(r => (
            <tr
              key={r.nyckel}
              onClick={onValjRad ? () => onValjRad(r.nyckel) : undefined}
              className={`border-b border-slate-800 ${onValjRad ? 'cursor-pointer hover:bg-slate-800/40' : ''} ${valdRad === r.nyckel ? 'bg-slate-800/60' : ''}`}
            >
              <td className="py-1.5 pr-3 text-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  {radFarg && <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: radFarg(r.nyckel) }} />}
                  {r.etikett}
                </span>
              </td>
              {tabell.kolumner.map(k => (
                <td key={k.nyckel} className={`py-1.5 px-2 text-right tabular-nums ${r.celler[k.nyckel] ? 'text-white' : 'text-slate-600'}`}>
                  {r.celler[k.nyckel] || '–'}
                </td>
              ))}
              <td className="py-1.5 pl-2 text-right tabular-nums text-white font-medium">{r.totalt}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="text-slate-400">
            <td className="py-1.5 pr-3 font-medium">Totalt</td>
            {tabell.kolumner.map(k => (
              <td key={k.nyckel} className="py-1.5 px-2 text-right tabular-nums">{k.totalt}</td>
            ))}
            <td className="py-1.5 pl-2 text-right tabular-nums font-medium text-white">{tabell.totalt}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function ArendeLista({ arenden, visaAnteckning, onOppna }: { arenden: BorttagetArende[]; visaAnteckning?: boolean; onOppna: (a: { id: string; typ: ArendeTyp }) => void }) {
  const [sida, setSida] = useState(0)
  const [sortering, setSortering] = useState<'datum' | 'varde'>('datum')
  useEffect(() => { setSida(0) }, [arenden])

  const sorterade = useMemo(() => {
    const l = [...arenden]
    if (sortering === 'varde') l.sort((a, b) => (b.varde ?? 0) - (a.varde ?? 0))
    else l.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
    return l
  }, [arenden, sortering])

  if (arenden.length === 0) return <p className="text-sm text-slate-500 py-4 text-center">Inga ärenden</p>
  const sidor = Math.ceil(sorterade.length / SIDSTORLEK)
  const visade = sorterade.slice(sida * SIDSTORLEK, (sida + 1) * SIDSTORLEK)

  return (
    <div>
      <div className="flex gap-3 mb-2 text-xs">
        {([['datum', 'Senast borttagna'], ['varde', 'Högst värde']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setSortering(k)}
            className={`pb-0.5 border-b ${sortering === k ? 'border-[#20c58f] text-white' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500 border-b border-slate-700">
              <th className="text-left font-medium py-1.5 pr-3">Borttaget</th>
              <th className="text-left font-medium py-1.5 pr-3">Kund och ärende</th>
              <th className="text-left font-medium py-1.5 pr-3">Typ</th>
              <th className="text-left font-medium py-1.5 pr-3">Orsak</th>
              <th className="text-left font-medium py-1.5 pr-3">Borttaget av</th>
              {visaAnteckning && <th className="text-left font-medium py-1.5 pr-3">Anteckning</th>}
              <th className="text-right font-medium py-1.5">Värde</th>
            </tr>
          </thead>
          <tbody>
            {visade.map(a => {
              const k = orsakNyckel(a.closeReason)
              return (
                <tr key={`${a.typ}:${a.id}`} onClick={() => onOppna({ id: a.id, typ: a.typ })}
                  className="border-b border-slate-800 cursor-pointer hover:bg-slate-800/40 align-top">
                  <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap tabular-nums">{datumSv(a.deletedAt)}</td>
                  <td className="py-1.5 pr-3 min-w-[12rem]">
                    <span className="text-white">{a.kund}</span>
                    <span className="block text-slate-500 truncate max-w-[22rem]">
                      {a.arendenummer && <span className="font-mono mr-1.5">{a.arendenummer}</span>}
                      {a.titel}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-slate-300">{ARENDETYP_ETIKETT[a.typ]}</td>
                  <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ORSAK_FARG[k] }} />
                      {k === 'okand' ? a.closeReason : orsakEtikett(k)}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap">{a.borttagenAv}</td>
                  {visaAnteckning && <td className="py-1.5 pr-3 text-slate-400 min-w-[14rem] whitespace-pre-line">{a.anteckning?.trim() || '–'}</td>}
                  <td className="py-1.5 text-right tabular-nums text-slate-300 whitespace-nowrap">{a.varde ? formatCurrency(a.varde) : '–'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {sidor > 1 && <Bladdring sida={sida} sidor={sidor} onChange={setSida} />}
    </div>
  )
}

function Bladdring({ sida, sidor, onChange }: { sida: number; sidor: number; onChange: (s: number) => void }) {
  return (
    <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-700/50">
      <button onClick={() => onChange(Math.max(0, sida - 1))} disabled={sida === 0} title="Föregående"
        className="p-1.5 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed rounded">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <span className="text-xs text-slate-500">Sida {sida + 1} av {sidor}</span>
      <button onClick={() => onChange(Math.min(sidor - 1, sida + 1))} disabled={sida >= sidor - 1} title="Nästa"
        className="p-1.5 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed rounded">
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  )
}

// ─── Förlorade affärer ───────────────────────────────────

function ForloradeAffarer({ periodStartDatum, typFilter, prefix, onOppna }: {
  periodStartDatum: string
  typFilter: TypFilter
  prefix: string
  onOppna: (a: { id: string; typ: ArendeTyp }) => void
}) {
  const [laddar, setLaddar] = useState(true)
  const [fel, setFel] = useState<string | null>(null)
  const [rader, setRader] = useState<ForlustRad[]>([])
  const [vald, setVald] = useState<string | null>(null)
  const [sida, setSida] = useState(0)

  useEffect(() => {
    let avbruten = false
    setLaddar(true)
    setFel(null)
    const fran = svenskMidnatt(periodStartDatum)
    ;(async () => {
      try {
        // Offerter och avtal som gått förlorade (statusdatum inom perioden, ej arkiverade ClickUp-dokument)
        const dokument = await fetchAllRows<Rad>((a, b) => supabase.from('contracts')
          .select('id, type, status, status_updated_at, updated_at, company_name, contact_person, total_value, oneflow_contract_id')
          .is('legacy_archived_at', null)
          .or('and(type.eq.offer,status.in.(overdue,declined,trashed)),and(type.eq.contract,status.in.(declined,trashed))')
          .or(`customer_id.is.null,customer_id.neq.${DEMO_AB_ID}`)
          .gte('status_updated_at', fran)
          .order('status_updated_at').order('id').range(a, b))

        // Avslutade ärenden: billing_status skip, eller bara makulerade fakturor
        const tabeller = [['private', 'private_cases'], ['business', 'business_cases']] as const
        const arendeRader: ForlustRad[] = []
        const makuleradeFakturor = await fetchAllRows<Rad>((a, b) => supabase.from('invoices')
          .select('case_id, case_type').eq('status', 'cancelled').in('case_type', ['private', 'business'])
          .not('case_id', 'is', null).order('id').range(a, b))
        const kandidater = [...new Set(makuleradeFakturor.map(f => f.case_id as string))]
        const fakturorPerArende = new Map<string, string[]>()
        for (let i = 0; i < kandidater.length; i += 200) {
          const { data, error } = await supabase.from('invoices').select('case_id, status').in('case_id', kandidater.slice(i, i + 200))
          if (error) throw error
          for (const f of data ?? []) fakturorPerArende.set(f.case_id, [...(fakturorPerArende.get(f.case_id) ?? []), f.status])
        }
        const allaMakulerade = kandidater.filter(id => arendeUtanAktivFaktura(null, fakturorPerArende.get(id) ?? []) === 'makulerad')

        for (const [typ, tabell] of tabeller) {
          const falt = `id, case_number, title, kontaktperson, completed_date, billing_status, pris${typ === 'business' ? ', company_name' : ''}`
          const skip = await fetchAllRows<Rad>((a, b) => supabase.from(tabell).select(falt)
            .eq('status', 'Avslutat').is('deleted_at', null).is('legacy_archived_at', null)
            .eq('billing_status', 'skip').gte('completed_date', fran)
            .order('completed_date').order('id').range(a, b))
          const makulerade: Rad[] = []
          for (let i = 0; i < allaMakulerade.length; i += 200) {
            const { data, error } = await supabase.from(tabell).select(falt)
              .eq('status', 'Avslutat').is('deleted_at', null).is('legacy_archived_at', null)
              .or('billing_status.is.null,billing_status.neq.skip').gte('completed_date', fran)
              .in('id', allaMakulerade.slice(i, i + 200))
            if (error) throw error
            makulerade.push(...(data ?? []))
          }
          const alla = [...skip, ...makulerade]
          const varden = await hamtaVarden(alla.map(r => ({ id: r.id, typ })))
          for (const r of alla) {
            const v = varden.get(`${typ}:${r.id}`)
            arendeRader.push({
              id: r.id,
              kalla: 'arende',
              orsak: arendeUtanAktivFaktura(r.billing_status, fakturorPerArende.get(r.id) ?? []) ?? 'skip',
              datum: r.completed_date,
              namn: (typ === 'business' ? r.company_name : null) || r.kontaktperson || r.title || 'Okänd kund',
              varde: v || (r.pris ? Number(r.pris) : null),
              arendeTyp: typ,
              arendenummer: r.case_number ?? null,
            })
          }
        }

        if (avbruten) return
        setRader([
          ...dokument.map(d => ({
            id: d.id,
            kalla: (d.type === 'offer' ? 'offert' : 'avtal') as ForlustRad['kalla'],
            orsak: d.status,
            datum: d.status_updated_at || d.updated_at,
            namn: d.company_name || d.contact_person || 'Okänd kund',
            varde: d.total_value != null ? Number(d.total_value) : null,
            oneflowId: d.oneflow_contract_id ?? null,
          })),
          ...arendeRader,
        ])
      } catch (e) {
        console.error('Förlorade affärer:', e)
        if (!avbruten) { setFel('Kunde inte hämta förlorade affärer.'); setRader([]) }
      } finally {
        if (!avbruten) setLaddar(false)
      }
    })()
    return () => { avbruten = true }
  }, [periodStartDatum])

  // Typfiltret gäller ärendena; offerter och avtal visas vid Alla och Avtal
  const filtrerade = useMemo(() => rader.filter(r =>
    typFilter === 'all' ||
    (r.kalla === 'arende' ? r.arendeTyp === typFilter : typFilter === 'contract')
  ), [rader, typFilter])
  const grupper = useMemo(() => forlustGrupper(filtrerade), [filtrerade])
  const lista = useMemo(() => filtrerade
    .filter(r => !vald || `${r.kalla}:${r.orsak}` === vald)
    .sort((a, b) => (b.datum || '').localeCompare(a.datum || '')), [filtrerade, vald])
  useEffect(() => { setSida(0) }, [vald, typFilter, periodStartDatum])

  if (laddar) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <LoadingSpinner />
        <p className="text-slate-400 mt-4">Laddar förlorade affärer...</p>
      </div>
    )
  }
  if (fel) return <p className="text-sm text-red-400 py-10 text-center">{fel}</p>

  const totaltVarde = filtrerade.reduce((s, r) => s + (r.varde ?? 0), 0)
  const sidor = Math.ceil(lista.length / SIDSTORLEK)
  const visade = lista.slice(sida * SIDSTORLEK, (sida + 1) * SIDSTORLEK)

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Nyckeltal etikett="Förlorade affärer" varde={String(filtrerade.length)} under="Utan borttagning" />
        <Nyckeltal etikett="Värde" varde={formatCurrency(totaltVarde)} under={`${filtrerade.filter(r => !r.varde).length} utan värde`} />
        <Nyckeltal etikett="Offerter som inte signerades" varde={String(filtrerade.filter(r => r.kalla === 'offert').length)}
          under={formatCurrency(filtrerade.filter(r => r.kalla === 'offert').reduce((s, r) => s + (r.varde ?? 0), 0))} />
        <Nyckeltal etikett="Avslutade utan aktiv faktura" varde={String(filtrerade.filter(r => r.kalla === 'arende').length)}
          under={formatCurrency(filtrerade.filter(r => r.kalla === 'arende').reduce((s, r) => s + (r.varde ?? 0), 0))} />
      </div>

      <Sektion titel="Per typ och status"
        underrubrik="Offerter och avtal räknas på statusdatum, ärenden på avslutsdatum. Typfiltret gäller ärendena; offerter och avtal visas vid Alla och Avtal. Klicka för att lista.">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-700">
                <th className="text-left font-medium py-1.5 pr-3">Typ och status</th>
                <th className="text-right font-medium py-1.5 px-2">Antal</th>
                <th className="text-right font-medium py-1.5 px-2">Värde</th>
                <th className="text-right font-medium py-1.5 pl-2">Utan värde</th>
              </tr>
            </thead>
            <tbody>
              {grupper.map(g => {
                const nyckel = `${g.kalla}:${g.orsak}`
                return (
                  <tr key={nyckel} onClick={() => setVald(v => v === nyckel ? null : nyckel)}
                    className={`border-b border-slate-800 cursor-pointer hover:bg-slate-800/40 ${vald === nyckel ? 'bg-slate-800/60' : ''}`}>
                    <td className="py-1.5 pr-3 text-slate-200">{g.etikett}</td>
                    <td className={`py-1.5 px-2 text-right tabular-nums ${g.antal ? 'text-white' : 'text-slate-600'}`}>{g.antal || '–'}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums text-slate-300">{g.varde ? formatCurrency(g.varde) : '–'}</td>
                    <td className="py-1.5 pl-2 text-right tabular-nums text-slate-500">{g.utanVarde || '–'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Sektion>

      <Sektion titel="Lista" underrubrik={`${lista.length} rader`}
        hoger={vald ? <button onClick={() => setVald(null)} className="text-xs text-slate-400 hover:text-white">Visa alla</button> : undefined}>
        {lista.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">Inga förlorade affärer i vald period</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-700">
                    <th className="text-left font-medium py-1.5 pr-3">Datum</th>
                    <th className="text-left font-medium py-1.5 pr-3">Kund</th>
                    <th className="text-left font-medium py-1.5 pr-3">Vad</th>
                    <th className="text-left font-medium py-1.5 pr-3">Status</th>
                    <th className="text-right font-medium py-1.5 pr-3">Värde</th>
                    <th className="py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {visade.map(r => (
                    <tr key={`${r.kalla}:${r.id}`}
                      onClick={r.kalla === 'arende' && r.arendeTyp ? () => onOppna({ id: r.id, typ: r.arendeTyp! }) : undefined}
                      className={`border-b border-slate-800 ${r.kalla === 'arende' ? 'cursor-pointer hover:bg-slate-800/40' : ''}`}>
                      <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap tabular-nums">{datumSv(r.datum)}</td>
                      <td className="py-1.5 pr-3 text-white">{r.namn}</td>
                      <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap">
                        {r.kalla === 'offert' ? 'Offert' : r.kalla === 'avtal' ? 'Avtal' : r.arendeTyp === 'business' ? 'Företagsärende' : 'Privatärende'}
                        {r.arendenummer && <span className="font-mono text-slate-500 ml-1.5">{r.arendenummer}</span>}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap">{FORLUST_ORSAK_ETIKETT[r.orsak] ?? r.orsak}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums text-slate-300 whitespace-nowrap">{r.varde ? formatCurrency(r.varde) : '–'}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">
                        {r.kalla !== 'arende' && (
                          <span className="inline-flex items-center gap-2">
                            <Link to={`${prefix}/forsaljningspipeline`} onClick={e => e.stopPropagation()}
                              className="text-slate-400 hover:text-white">Pipeline</Link>
                            {r.oneflowId && (
                              <a href={`https://app.oneflow.com/contracts/${r.oneflowId}`} target="_blank" rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()} title="Öppna i Oneflow" className="text-slate-400 hover:text-white">
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sidor > 1 && <Bladdring sida={sida} sidor={sidor} onChange={setSida} />}
          </>
        )}
      </Sektion>
    </>
  )
}
