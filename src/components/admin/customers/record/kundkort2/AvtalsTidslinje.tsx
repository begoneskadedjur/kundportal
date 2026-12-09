// src/components/admin/customers/record/kundkort2/AvtalsTidslinje.tsx
// Avtalets tidslinje i nya kundkortets Översikt (Löptid). Godkänd skiss
// 2026-12-09 (Main.dc.html, Lagen.dc.html). Läget och datumen räknas i
// src/shared/avtalsTidslinje.ts (med tester), här bara bilden:
//   linjen med signerat, start, Idag, sista uppsägningsdag (orange),
//   bindningens slut och förlängningsåren (streckade), och en rad fakta under.
// Uppsagt avtal: sista dag, avetablering och tilläggens senare avetablering
// (ärendena med service_type decommission för avtalet) och Ångra uppsägningen.
// Mobil: linjen utan etiketter, datumen står i faktaraden.

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import { Icon, type IconName } from '../../../../icons/Icon'
import { StatusPunkt } from './ui'
import { KORT } from './styles'
import { avtalsTidslinje, dagarMellan, position, type Tidslinje, type TidslinjeAvetablering } from '../../../../../shared/avtalsTidslinje'
import { addDaysIso } from '../../../../../shared/contractPlanner'
import { oneflowContractUrl, type RecordContract } from '../../../../../hooks/useCustomerRecord'

const MANAD = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const idagSv = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
const dagSv = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
const dagOchManad = (iso: string) => `${Number(iso.slice(8, 10))} ${MANAD[Number(iso.slice(5, 7)) - 1]}`
const arText = (n: number) => `${n} år`
const kvarText = (k: { ar: number; dagar: number }) =>
  k.ar > 0 ? `${arText(k.ar)}${k.dagar > 0 ? ` och ${k.dagar} ${k.dagar === 1 ? 'dag' : 'dagar'}` : ''}` : `${k.dagar} ${k.dagar === 1 ? 'dag' : 'dagar'}`
const manaderText = (n: number) => `${n} ${n === 1 ? 'månad' : 'månader'}`

interface Markor {
  id: string
  datum: string
  ikon: IconName | null
  rubrik: string
  /** Tailwind-färg för ikon, streck och datum */
  farg: string
  datumFarg?: string
}

/** Avetableringar för avtalet: ärendena med service_type decommission (inte borttagna) */
function useAvetableringar(contractId: string, uppsagt: boolean): TidslinjeAvetablering[] {
  const [rader, setRader] = useState<TidslinjeAvetablering[]>([])
  useEffect(() => {
    if (!uppsagt) {
      setRader([])
      return
    }
    let avbruten = false
    void supabase
      .from('cases')
      .select('scheduled_start, decommission_scope, status')
      .eq('service_type', 'decommission')
      .filter('decommission_scope->>contract_id', 'eq', contractId)
      .neq('status', 'Borttaget')
      .then(({ data }) => {
        if (avbruten) return
        const ut: TidslinjeAvetablering[] = []
        for (const r of (data ?? []) as { scheduled_start: string | null; decommission_scope: { includes_contract_stations?: boolean } | null }[]) {
          if (r.scheduled_start) ut.push({ datum: dagSv(r.scheduled_start), avtalet: !!r.decommission_scope?.includes_contract_stations })
        }
        setRader(ut)
      })
    return () => {
      avbruten = true
    }
  }, [contractId, uppsagt])
  return rader
}

function markorer(t: Tidslinje): Markor[] {
  const m: Markor[] = []
  if (t.signerat && t.signerat !== t.start) m.push({ id: 'signerat', datum: t.signerat, ikon: 'falt.signera', rubrik: 'Signerat', farg: 'text-slate-400' })
  if (t.start) m.push({ id: 'start', datum: t.start, ikon: 'allman.kalender', rubrik: 'Start', farg: 'text-[#20c58f]' })
  if (t.lage === 'bindning') {
    if (t.sistaUppsagningsdag && t.bindningSlut && t.sistaUppsagningsdag < t.bindningSlut)
      m.push({ id: 'uppsagning', datum: t.sistaUppsagningsdag, ikon: 'allman.klocka', rubrik: 'Sista uppsägningsdag', farg: 'text-amber-500', datumFarg: 'text-amber-300' })
    if (t.bindningSistaDag) m.push({ id: 'slut', datum: t.bindningSistaDag, ikon: 'upphandling.avtalsklocka', rubrik: 'Bindningens sista dag', farg: 'text-slate-200' })
    // Förlängningsåren: etiketten mitt på det streckade året
    t.segment
      .filter((x) => x.typ === 'framtid')
      .forEach((s, i) =>
        m.push({
          id: `f${s.fran}`,
          datum: addDaysIso(s.fran, Math.round(dagarMellan(s.fran, s.till) / 2)),
          ikon: i === 0 ? 'upphandling.forlangning' : null,
          rubrik: s.etikett ?? '',
          farg: 'text-slate-500',
        })
      )
  }
  if (t.lage === 'forlangning') {
    if (t.bindningSistaDag) m.push({ id: 'slut', datum: t.bindningSistaDag, ikon: 'upphandling.avtalsklocka', rubrik: 'Bindningens sista dag', farg: 'text-slate-400' })
    if (t.sistaUppsagningsdag && t.periodSlut && t.sistaUppsagningsdag <= t.periodSlut)
      m.push({ id: 'uppsagning', datum: t.sistaUppsagningsdag, ikon: 'allman.klocka', rubrik: 'Sista uppsägningsdag', farg: 'text-amber-500', datumFarg: 'text-amber-300' })
    if (t.periodSlut) m.push({ id: 'skifte', datum: t.periodSlut, ikon: 'upphandling.forlangning', rubrik: 'Nästa förlängning', farg: 'text-slate-500' })
  }
  if (t.lage === 'uppsagt') {
    if (t.sistaDag) m.push({ id: 'sista', datum: t.sistaDag, ikon: 'kund.uppsagd', rubrik: 'Sista dag', farg: 'text-red-400', datumFarg: 'text-red-200' })
    if (t.avetablering) m.push({ id: 'avet', datum: t.avetablering, ikon: 'bokning.avetablering', rubrik: 'Avetablering', farg: 'text-orange-300', datumFarg: 'text-orange-200' })
    if (t.tillaggAvetablering) m.push({ id: 'avet-t', datum: t.tillaggAvetablering, ikon: 'bokning.avetablering', rubrik: 'Tilläggen', farg: 'text-slate-400' })
  }
  if (t.lage === 'tillsvidare' && t.sistaDagOmIdag)
    m.push({ id: 'om-idag', datum: t.sistaDagOmIdag, ikon: 'allman.klocka', rubrik: 'Sista dag vid uppsägning i dag', farg: 'text-amber-500', datumFarg: 'text-amber-300' })
  return m.sort((a, b) => a.datum.localeCompare(b.datum))
}

/** Etiketterna i rader så att de inte krockar (minsta avstånd i andel av linjen) */
function iRader(ms: Markor[], t: Tidslinje): (Markor & { pos: number; rad: number })[] {
  const sista: number[] = []
  return ms.map((m) => {
    const pos = position(m.datum, t)
    let rad = sista.findIndex((p) => pos - p >= 0.14)
    if (rad === -1) rad = sista.length < 3 ? sista.length : sista.indexOf(Math.min(...sista))
    sista[rad] = pos
    return { ...m, pos, rad }
  })
}

const SEGMENT_KLASS: Record<string, string> = {
  passerat: 'bg-[#20c58f]',
  bindning: 'bg-[#20c58f]/20 border border-[#20c58f]/50',
  forlangt: 'bg-[#20c58f]/45',
  aktuellt: 'bg-slate-900 border border-slate-600',
  framtid: '',
  lopande: '',
}

// Streckade år (förlängning) och tills vidare: mönster som inline-stil
const SEGMENT_MONSTER: Record<string, string | undefined> = {
  framtid: 'repeating-linear-gradient(90deg, rgba(148,163,184,0.35) 0 10px, transparent 10px 16px)',
  lopande: 'repeating-linear-gradient(90deg, rgba(32,197,143,0.55) 0 14px, rgba(32,197,143,0.2) 14px 16px)',
}

/** Ett datum radbryts aldrig ("2026-01-" / "01" på mobil) */
const DATUM = /^\d{4}-\d{2}-\d{2}$/

function Fakta({ etikett, varde, not, varnande }: { etikett: string; varde: string; not?: string | null; varnande?: 'gul' | 'rod' }) {
  return (
    <div className="pt-4 flex flex-col gap-1 min-w-0">
      <span className="text-xs text-slate-400">{etikett}</span>
      <span className={`text-base font-semibold tabular-nums ${DATUM.test(varde) ? 'whitespace-nowrap' : ''} ${varnande === 'gul' ? 'text-amber-300' : varnande === 'rod' ? 'text-red-200' : 'text-slate-50'}`}>{varde}</span>
      {not && <span className="text-xs text-slate-400">{not}</span>}
    </div>
  )
}

export default function AvtalsTidslinje({ contract, onAngra }: { contract: RecordContract; onAngra?: () => void }) {
  const today = idagSv()
  const uppsagt = !!contract.terminated_at
  const avetableringar = useAvetableringar(contract.id, uppsagt)
  const signedAt = (contract as { signed_at?: string | null }).signed_at ?? null
  const t = useMemo(
    () =>
      avtalsTidslinje(
        {
          // Som uppsägningen på servern (lastDayFor): avtalets startdag, annars start_date
          contract_start_date: contract.contract_start_date ?? (contract as { start_date?: string | null }).start_date ?? null,
          contract_end_date: contract.contract_end_date ?? null,
          notice_period_months: contract.notice_period_months ?? null,
          renewal_mode: contract.renewal_mode ?? null,
          terminated_at: contract.terminated_at ?? null,
          effective_end_date: contract.effective_end_date ?? null,
          signed_at: signedAt,
          contract_length: (contract as { contract_length?: string | null }).contract_length ?? null,
        },
        today,
        avetableringar
      ),
    [contract, signedAt, today, avetableringar]
  )
  const placerade = iRader(markorer(t), t)
  const radHojd = 46
  const etikettHojd = Math.max(1, Math.max(0, ...placerade.map((p) => p.rad)) + 1) * radHojd
  const idagPos = position(today, t)
  const oneflow = !!oneflowContractUrl(contract)
  const notice = contract.notice_period_months ?? 2
  const avtalsTyp = contract.renewal_mode === 'option' ? 'option' : contract.renewal_mode === 'fixed' ? 'fast' : 'rullande'

  const rubrik =
    t.lage === 'bindning'
      ? t.bindningAr
        ? `Bindningstid, år ${t.avtalsAr ?? 1} av ${t.bindningAr}`
        : 'Bindningstid'
      : t.lage === 'forlangning'
        ? `Förlängningsår ${t.forlangningsAr}`
        : t.lage === 'uppsagt'
          ? `Uppsagt, gäller till och med ${t.sistaDag ?? 'okänt datum'}`
          : 'Tills vidare utan bindningstid'
  const ingress =
    t.lage === 'bindning'
      ? avtalsTyp === 'option'
        ? 'Avtalet gäller till slutdatumet. Förlängs bara om optionen nyttjas.'
        : avtalsTyp === 'fast'
          ? 'Avtalet gäller till slutdatumet och förlängs inte.'
          : 'En uppsägning gäller tidigast från bindningstidens slut. Utan uppsägning löper avtalet vidare ett år i taget.'
      : t.lage === 'forlangning'
        ? `Bindningstiden har löpt ut och avtalet förlängs ett år i taget. ${manaderText(t.manaderIn ?? 0)} in i året.`
        : t.lage === 'uppsagt'
          ? `Uppsagt ${t.uppsagd}. Avtalet gäller och faktureras till och med sista dagen.`
          : `Löpande sedan ${t.start ?? 'okänt datum'} med ${manaderText(notice)} uppsägningstid.`

  const signeratFakta = (
    <Fakta etikett="Signerat" varde={t.signerat ?? 'Saknas'} not={t.signerat ? (oneflow ? 'Oneflow' : 'Portalen') : 'Signeringsdatum saknas'} />
  )
  const startFakta = <Fakta etikett="Startade" varde={t.start ?? 'Saknas'} not={t.start ? `Avtalsåret börjar ${dagOchManad(t.start)}` : null} />

  return (
    <section aria-label="Löptid" className={`${KORT} px-5 py-5 sm:px-7 sm:py-6 flex flex-col gap-5`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs uppercase tracking-wider font-semibold text-[#20c58f]">Löptid</span>
          <h2 className="text-lg sm:text-xl font-semibold text-slate-50">{rubrik}</h2>
          <p className="text-sm text-slate-400">{ingress}</p>
        </div>
        {t.lage === 'uppsagt' ? <StatusPunkt ton="rod">Uppsagt</StatusPunkt> : <StatusPunkt ton="gron">Aktivt</StatusPunkt>}
      </div>

      {/* Linjen. Markörer med ikon och streck ovanför, etiketter under (från sm) */}
      <div className="relative" style={{ height: 56 }}>
        <div className="absolute inset-x-0 top-[38px] h-2.5 rounded-full bg-slate-800/70" />
        {t.segment.map((s) => {
          const fran = position(s.fran, t)
          const till = position(s.till, t)
          return (
            <div
              key={`${s.typ}-${s.fran}`}
              title={s.etikett}
              className={`absolute top-[38px] h-2.5 rounded-full box-border ${SEGMENT_KLASS[s.typ]}`}
              style={{ left: `${fran * 100}%`, width: `${Math.max(0.5, (till - fran) * 100)}%`, backgroundImage: SEGMENT_MONSTER[s.typ] }}
            >
              {s.typ === 'aktuellt' && t.andel != null && (
                <div className="absolute inset-y-0 left-0 rounded-full bg-[#20c58f]" style={{ width: `${t.andel * 100}%` }} />
              )}
            </div>
          )
        })}
        {/* Idag */}
        <div className="absolute top-0 flex flex-col items-center -translate-x-1/2" style={{ left: `${idagPos * 100}%` }}>
          <span className="text-xs font-bold text-[#20c58f] leading-none">Idag</span>
          <span className="mt-1 w-0.5 h-[34px] bg-[#20c58f]" />
        </div>
        {placerade
          .filter((p) => p.ikon)
          .map((p) => (
            <div key={p.id} className={`absolute top-[14px] flex flex-col items-center -translate-x-1/2 ${p.farg}`} style={{ left: `${p.pos * 100}%` }}>
              <Icon name={p.ikon as IconName} size={20} title={`${p.rubrik} ${p.datum}`} />
            </div>
          ))}
      </div>

      {/* Etiketterna (inte på mobil, där står datumen i faktaraden) */}
      <div className="relative hidden sm:block -mt-3" style={{ height: etikettHojd }} aria-hidden="true">
        {placerade.map((p) => (
          <div
            key={p.id}
            className="absolute flex flex-col items-center text-center -translate-x-1/2 w-32"
            style={{ left: `${Math.min(94, Math.max(6, p.pos * 100))}%`, top: p.rad * radHojd }}
          >
            <span className="text-xs text-slate-400 leading-tight">{p.rubrik}</span>
            {p.ikon && <span className={`text-xs tabular-nums whitespace-nowrap ${p.datumFarg ?? 'text-slate-200'}`}>{p.datum}</span>}
          </div>
        ))}
      </div>

      {/* Fakta */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-x-4 gap-y-1 border-t border-slate-800">
        {t.lage === 'bindning' && (
          <>
            {signeratFakta}
            {startFakta}
            <Fakta etikett="Bindningstid" varde={t.bindningAr ? arText(t.bindningAr) : 'Okänd'} not={t.bindningSistaDag ? `Sista dag ${t.bindningSistaDag}` : null} />
            {t.sistaUppsagningsdag ? (
              <Fakta etikett="Sista uppsägningsdag" varde={t.sistaUppsagningsdag} not={`Uppsägningstid ${manaderText(notice)}`} varnande="gul" />
            ) : (
              <Fakta etikett="Sista uppsägningsdag" varde="Ingen" not={avtalsTyp === 'option' ? 'Option, förlängs inte av sig själv' : 'Förlängs inte'} />
            )}
            <Fakta etikett="Kvar i bindningstiden" varde={t.kvar ? kvarText(t.kvar) : '0 dagar'} not={t.nastaAvtalsar ? `Nästa avtalsår ${t.nastaAvtalsar}` : null} />
          </>
        )}
        {t.lage === 'forlangning' && (
          <>
            {signeratFakta}
            {startFakta}
            <Fakta etikett="Bindningstid" varde={t.bindningAr ? arText(t.bindningAr) : 'Okänd'} not={t.bindningSistaDag ? `Sista dag var ${t.bindningSistaDag}` : null} />
            <Fakta
              etikett="Sista uppsägningsdag"
              varde={t.sistaUppsagningsdag ?? 'Okänd'}
              not={t.omMissasLoperTill ? `Missas den löper avtalet till och med ${t.omMissasLoperTill}` : null}
              varnande="gul"
            />
            <Fakta
              etikett="Förlängningsår"
              varde={`${t.forlangningsAr}, ${manaderText(t.manaderIn ?? 0)} in`}
              not={t.periodSlut ? `Nästa avtalsår ${t.periodSlut}` : null}
            />
          </>
        )}
        {t.lage === 'uppsagt' && (
          <>
            {signeratFakta}
            {startFakta}
            <Fakta etikett="Uppsagt" varde={t.uppsagd ?? 'Okänt'} not={null} />
            <Fakta etikett="Sista dag" varde={t.sistaDag ?? 'Okänd'} not={t.kvar && t.dagarKvar ? `${kvarText(t.kvar)} kvar` : null} varnande="rod" />
            <Fakta
              etikett="Avetablering"
              varde={t.avetablering ?? 'Ingen bokad'}
              not={t.tillaggAvetablering ? `Tilläggen ${t.tillaggAvetablering}` : t.avetablering ? 'Stationerna hämtas' : 'Inga avtalsstationer att hämta'}
            />
          </>
        )}
        {t.lage === 'tillsvidare' && (
          <>
            {signeratFakta}
            {startFakta}
            <Fakta etikett="Bindningstid" varde="Ingen" not="Tills vidare" />
            <Fakta etikett="Uppsägningstid" varde={manaderText(notice)} not={t.nastaAvtalsar ? `Nästa avtalsår ${t.nastaAvtalsar}` : null} />
            <Fakta etikett="Sägs upp i dag" varde={t.sistaDagOmIdag ?? 'Okänt'} not="Sista dagen" varnande="gul" />
          </>
        )}
      </div>

      {t.lage === 'forlangning' && t.sistaUppsagningsdag && t.omMissasLoperTill && (
        <p className="text-sm text-slate-300">
          Nästa sista uppsägningsdag <span className="text-amber-300 tabular-nums whitespace-nowrap">{t.sistaUppsagningsdag}</span>. Missas den löper avtalet till och med{' '}
          <span className="tabular-nums whitespace-nowrap">{t.omMissasLoperTill}</span>.
        </p>
      )}

      {/* Samma sista dag som uppsägningsrutan (terminationLastDay) */}
      {(t.lage === 'bindning' || t.lage === 'forlangning') && t.sistaDagOmIdag && (
        <p className="text-sm text-slate-400">
          Sägs avtalet upp i dag är sista dagen <span className="text-slate-200 tabular-nums whitespace-nowrap">{t.sistaDagOmIdag}</span>.
        </p>
      )}

      {t.lage === 'uppsagt' && onAngra && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onAngra}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg border border-slate-600 bg-slate-900 text-sm font-semibold text-slate-200 hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
          >
            <Icon name="avtalskarta.angrauppsagning" size={20} />
            Ångra uppsägningen
          </button>
        </div>
      )}
    </section>
  )
}
