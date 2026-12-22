// src/components/admin/nyaAvtal/UppgifterForm.tsx
// Högra halvan av Nya avtal: uppgifterna som stäms av mot det signerade avtalet
// och fakturorna de ger. Räknas om för varje ändring.
import { useState } from 'react'
import DateField from '../../ui/DateField'
import { Icon } from '../../icons/Icon'
import { INDEX_MODE_LABEL, type IndexMode } from '../../../shared/contractIndexation'
import { isAvropContractType } from '../../../shared/billingFrequencyDefault'
import { addDaysIso, lastNoticeDay } from '../../../shared/contractPlanner'
import {
  annanSummaIAvtalet,
  bindningText,
  INTERVALL,
  normaltForstaDatum,
  sistaUppsagningsdag,
  slutdatumFor,
  type AvtalsUppgifter,
  type Bindning,
  type Intervall,
  type PlaneradFaktura,
} from '../../../shared/nyaAvtal'
import type { NyttAvtal } from '../../../services/nyaAvtalService'
import { FALT, Falt, kr, Rubrik, Val } from './delar'

interface Props {
  rad: NyttAvtal
  u: AvtalsUppgifter
  onChange: (delar: Partial<AvtalsUppgifter>) => void
  fakturor: PlaneradFaktura[]
  fel: string | null
  idag: string
  last: boolean
  arAdmin: boolean
  prislistor: Array<{ id: string; name: string }>
}

const VISA = 4

export default function UppgifterForm({ rad, u, onChange, fakturor, fel, idag, last, arAdmin, prislistor }: Props) {
  const [allaRader, setAllaRader] = useState(false)
  const avrop = u.form === 'avrop'
  // En årspremie på ett avtal av typen Avropsavtal skulle inte synas i kundkortet
  const arAvropstyp = rad.steg.length === 0 && [rad.avtal.contract_type, rad.avtal.label].some(isAvropContractType)
  const kundnummer = rad.kund?.customer_number ?? null
  const prisLast = !arAdmin && rad.startpris != null
  const bindningar: Bindning[] = [12, 24, 36, 48, 60]
  if (typeof u.bindning === 'number' && !bindningar.includes(u.bindning)) bindningar.push(u.bindning)
  bindningar.sort((a, b) => Number(a) - Number(b))
  bindningar.push('tillsvidare', 'datum')
  const uppsagningar = [...new Set([1, 2, 3, 6, 12, u.uppsagningManader])].sort((a, b) => a - b)

  const slut = u.start ? slutdatumFor(u) : null
  const sista = slut ? sistaUppsagningsdag(u) : null
  const rullar = (rad.avtal.renewal_mode ?? 'rolling') === 'rolling'
  const forsta = fakturor.find((f) => f.med)
  const normalt = u.start ? normaltForstaDatum(u.start, u.intervall) : ''
  const annanSumma = annanSummaIAvtalet(rad.avtal.selected_products, u.pris)
  const passerade = fakturor.filter((f) => f.passerad)
  const synliga = allaRader ? fakturor : fakturor.slice(0, Math.max(VISA, passerade.length + 1))

  return (
    <fieldset disabled={last} className="flex flex-col gap-6 px-4 sm:px-6 py-5 min-w-0">
      <section role="radiogroup" aria-labelledby="avtalsform">
        <h3 id="avtalsform" className="text-[15px] font-semibold text-white mb-3">Hur betalar kunden?</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <Val namn="avtalsform" vald={!avrop} onVal={() => onChange({ form: 'premie' })} rubrik="Årspremie" sparrad={arAvropstyp}>
            Ett fast pris per år. Fakturorna för avtalet skapas när du godkänner.
          </Val>
          <Val namn="avtalsform" vald={avrop} onVal={() => onChange({ form: 'avrop' })} rubrik="Avropsavtal" sparrad={rad.steg.length > 0}>
            Kunden beställer jobb vid behov och betalar för varje jobb. Ingen årspremie.
          </Val>
        </div>
        {arAvropstyp && <p className="mt-2 text-[13px] text-slate-400">Avtalet är upplagt som avropsavtal. Ska det ha en årspremie byter du avtalstyp i kundkortet först.</p>}
        {rad.steg.length > 0 && <p className="mt-2 text-[13px] text-slate-400">Avtalet har redan en årspremie i portalen och kan därför inte bli ett avropsavtal här.</p>}
      </section>

      <section>
        <Rubrik>Kund</Rubrik>
        <div className="grid sm:grid-cols-2 gap-4">
          <Falt etikett="Kundens namn">
            <input className={FALT} value={u.kundnamn} disabled={last || !!kundnummer} onChange={(e) => onChange({ kundnamn: e.target.value })} autoComplete="off" />
          </Falt>
          <div className="min-w-0">
            <span className="block text-[13px] text-slate-400 mb-1">Kundnummer</span>
            <p className="min-h-[44px] flex items-center text-[15px] text-slate-200 tabular-nums">
              {kundnummer ?? 'Skapas med första fakturan'}
            </p>
          </div>
        </div>
        <p className="mt-2 text-[13px] text-slate-400">
          {kundnummer
            ? 'Kunden finns redan i Fortnox. Namnet ändras där.'
            : 'Kunden är ny och får sitt kundnummer från Fortnox när första fakturan skickas. Du behöver inte göra något.'}
        </p>
      </section>

      <section>
        <Rubrik>Avtalet</Rubrik>
        <div className="grid sm:grid-cols-3 gap-4">
          <Falt etikett="Börjar gälla">
            <DateField value={u.start} onChange={(v) => onChange({ start: v })} disabled={last} className={FALT} aria-label="Börjar gälla" />
          </Falt>
          <Falt etikett="Bindningstid">
            <select
              className={FALT}
              value={String(u.bindning)}
              onChange={(e) => {
                const v = e.target.value
                onChange({ bindning: v === 'tillsvidare' || v === 'datum' ? v : Number(v), ...(v === 'datum' ? { slutdatum: slut ?? '' } : {}) })
              }}
            >
              {bindningar.map((b) => <option key={String(b)} value={String(b)}>{bindningText(b)}</option>)}
            </select>
          </Falt>
          <Falt etikett="Uppsägningstid">
            <select className={FALT} value={u.uppsagningManader} onChange={(e) => onChange({ uppsagningManader: Number(e.target.value) })}>
              {uppsagningar.map((n) => <option key={n} value={n}>{n} {n === 1 ? 'månad' : 'månader'}</option>)}
            </select>
          </Falt>
          {u.bindning === 'datum' && (
            <Falt etikett="Slutdatum">
              <DateField value={u.slutdatum} onChange={(v) => onChange({ slutdatum: v })} disabled={last} className={FALT} aria-label="Slutdatum" />
            </Falt>
          )}
        </div>
        <p className="mt-2 text-[13px] text-slate-400">
          {slut && sista
            ? `Bundet till ${slut}${rullar ? ', sedan ett år i taget' : ''}. Sista dag att säga upp: ${sista}.`
            : u.bindning === 'tillsvidare'
              ? 'Avtalet löper tills det sägs upp.'
              : ''}
          {rad.avtal.notice_period_months == null && ' Uppsägningstiden saknades i portalen, 2 månader är standard. Stäm av den mot avtalet.'}
        </p>
      </section>

      {avrop ? (
        <section>
          <Rubrik>Priser och fakturering</Rubrik>
          <div className="grid sm:grid-cols-2 gap-4">
            <Falt etikett="Prislista">
              <select className={FALT} value={u.prislista ?? ''} onChange={(e) => onChange({ prislista: e.target.value || null })}>
                <option value="">Välj prislista</option>
                {prislistor.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Falt>
            <Falt etikett="Jobben faktureras">
              <select className={FALT} value={u.arendefaktura} onChange={(e) => onChange({ arendefaktura: e.target.value as AvtalsUppgifter['arendefaktura'] })}>
                <option value="per_case">Per ärende</option>
                <option value="monthly_batch">Samlat per månad</option>
              </select>
            </Falt>
          </div>
          <h3 className="text-[15px] font-semibold text-white mt-6 mb-2">Så fungerar det</h3>
          <ol className="list-decimal pl-5 flex flex-col gap-1.5 text-sm text-slate-300 marker:text-slate-500">
            <li>Kunden beställer ett jobb och ni skapar ett ärende.</li>
            <li>Teknikern får priserna från prislistan.</li>
            <li>{u.arendefaktura === 'monthly_batch' ? 'Avslutade ärenden samlas på en faktura per månad under Fakturering.' : 'När ärendet avslutas skapas en faktura under Fakturering.'}</li>
          </ol>
          <p className="mt-2 text-[13px] text-slate-400">Alla stationer som sätts ut räknas som tillägg.</p>
          {fel && <p role="status" className="mt-3 flex gap-2 text-sm text-orange-400"><Icon name="kund.info" size={20} className="flex-shrink-0" />{fel}</p>}
        </section>
      ) : (
      <>
      <section>
        <Rubrik>Pris och fakturering</Rubrik>
        <div className="grid sm:grid-cols-2 gap-4">
          <Falt etikett="Årspremie exkl. moms">
            <input
              className={FALT}
              inputMode="numeric"
              value={u.pris ? u.pris.toLocaleString('sv-SE') : ''}
              disabled={last || prisLast}
              onChange={(e) => onChange({ pris: Number(e.target.value.replace(/\D/g, '')) || null })}
              autoComplete="off"
            />
          </Falt>
          <Falt etikett="Faktureras">
            <select className={FALT} value={u.intervall} onChange={(e) => onChange({ intervall: e.target.value as Intervall })}>
              {INTERVALL.map((i) => <option key={i.varde} value={i.varde}>{i.text}</option>)}
            </select>
          </Falt>
          <Falt etikett="Första fakturan">
            <DateField
              value={u.forsta || forsta?.fakturadatum || ''}
              min={idag}
              onChange={(v) => onChange({ forsta: v })}
              disabled={last || (!forsta && !u.forsta)}
              className={FALT}
              aria-label="Första fakturan"
            />
          </Falt>
          <Falt etikett="Prisjustering">
            <select className={FALT} value={u.prisjustering ?? 'not_set'} onChange={(e) => onChange({ prisjustering: e.target.value === 'not_set' ? null : (e.target.value as IndexMode) })}>
              {(['aki', 'manual', 'none', 'not_set'] as const).map((k) => <option key={k} value={k}>{INDEX_MODE_LABEL[k]}</option>)}
            </select>
          </Falt>
        </div>
        {annanSumma && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-amber-400">
            <span className="py-1">Årspremien: avtalets tabell ger också {kr(annanSumma.belopp)} ({annanSumma.text}). Kontrollera i avtalet vilket som gäller.</span>
            {!prisLast && !last && (
              <button type="button" onClick={() => onChange({ pris: annanSumma.belopp })} className="min-h-[44px] font-semibold text-[#20c58f] hover:underline">
                Använd {kr(annanSumma.belopp)}
              </button>
            )}
          </div>
        )}
        {prisLast && <p className="mt-2 text-[13px] text-slate-400">Bara administratörer kan ändra priset när det redan finns på avtalet.</p>}
        {!fel && forsta && (
          <p className="mt-2 text-[13px] text-slate-400">
            {normalt < idag
              ? `Skulle normalt ha gått ${normalt}. Förslaget är därför i dag.`
              : u.intervall === 'monthly' ? 'Förslaget är dagen avtalet börjar gälla.' : 'Förslaget är 40 dagar före start.'}
          </p>
        )}
      </section>

      <section aria-live="polite">
        {fel ? (
          <p className="flex gap-2 text-sm text-orange-400"><Icon name="kund.info" size={20} className="flex-shrink-0" />{fel}</p>
        ) : fakturor.length === 0 ? (
          <>
            <h3 className="text-[15px] font-semibold text-white mb-2">Fakturorna</h3>
            <p className="text-sm text-slate-300">
              Avtalet löper tills vidare. Första fakturan skapas automatiskt {lastNoticeDay(u.start, u.uppsagningManader)}, sedan en för varje ny period tills avtalet sägs upp.
            </p>
          </>
        ) : (
          <>
            <h3 className="text-[15px] font-semibold text-white mb-2">Fakturorna som skapas</h3>
            <ul className="rounded-xl border border-slate-700 divide-y divide-slate-700/70">
              {synliga.map((f) => (
                <li key={f.periodStart} className="px-3.5 py-2.5">
                  <div className={`flex flex-wrap items-baseline justify-between gap-x-4 tabular-nums ${f.med ? '' : 'opacity-50'}`}>
                    <span className="text-sm text-white">
                      {f.med ? `Fakturadatum ${f.fakturadatum}` : 'Skapas inte'}
                      {f === forsta && <span className="ml-1.5 text-[#20c58f]">första</span>}
                    </span>
                    <b className="text-sm font-semibold text-white">{kr(f.belopp)}</b>
                    <span className="w-full text-[13px] text-slate-400">Period {f.periodStart} till {f.periodSlut}</span>
                  </div>
                  {f.passerad && (
                    <label className="mt-1.5 min-h-[44px] flex items-center gap-2.5 text-[13px] text-amber-400 cursor-pointer">
                      <input
                        type="checkbox"
                        className="w-5 h-5 accent-[#20c58f] flex-shrink-0"
                        checked={f.med}
                        onChange={() => onChange({ hoppaOver: f.med ? [...u.hoppaOver, f.periodStart] : u.hoppaOver.filter((p) => p !== f.periodStart) })}
                      />
                      Perioden har redan börjat. Ta bort bocken om den redan är fakturerad i Fortnox.
                    </label>
                  )}
                </li>
              ))}
            </ul>
            {fakturor.length > synliga.length && (
              <button type="button" onClick={() => setAllaRader(true)} className="mt-1 min-h-[44px] text-[13px] font-semibold text-[#20c58f] hover:underline">
                Visa alla {fakturor.length} fakturor
              </button>
            )}
            <p className="mt-2 text-[13px] text-slate-400">
              Varje faktura godkänns under Fakturering innan den skickas.
              {rullar && (sista ? ` Sägs avtalet inte upp skapas nästa års faktura ${addDaysIso(sista, 1)}.` : ' Kommande perioder skapas automatiskt.')}
              {u.prisjustering === 'aki' && ' Priset räknas om varje år enligt AKI. Stäm av mot avtalet, äldre mallar kan ha ett annat index.'}
            </p>
          </>
        )}
      </section>
      </>
      )}
    </fieldset>
  )
}
