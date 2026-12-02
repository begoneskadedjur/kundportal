// Statistik i Leads (Webb), offerter och avtal (3.138.0): urvalsraden, nyckeltalsraden, tratten
// sidospår, rutan Offerter och avtal med Var det fakturerade kommer ifrån och rutan Per ansvarig.
// Allt visas bara när huvudbrytaren Visa offerter och avtal är på. Inga piller, växlar som
// understrukna flikar. Talen kommer från RPC:n web_inquiry_dokumentstatistik, exkl. moms.

import { useMemo, useState } from 'react'
import type { DokKategori, DokumentStatistik, StatMatt } from '../../../../services/webLeadStatistikService'
import { kr, tal } from '../../marknad/marknadFormat'
import { Sektion } from '../../marknad/MarknadUi'
import { andelText } from './statistikData'
import { KpiRuta, Vaxel } from './StatistikUi'
import { ansvarigRader, delar, perKategori, summaUrval, type AvtalsLage, type DokUrval } from './dokumentData'

const FARG_SIG = '#7cc4f8'
const FARG_VAN = '#f2c14e'
const FARG_FORF = '#b7a6f2'
const BRAND = '#20c58f'

const AVTAL_VAL: Array<[AvtalsLage, string]> = [
  ['ar1', 'Första året'],
  ['hela', 'Hela avtalstiden'],
]

function Kryss({ checked, onChange, farg, children }: { checked: boolean; onChange: (v: boolean) => void; farg: string; children: string }) {
  return (
    <label className="inline-flex items-center gap-2.5 min-h-[44px] cursor-pointer text-sm text-slate-200">
      <input type="checkbox" className="w-[18px] h-[18px]" style={{ accentColor: farg }} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

// ---------- Urvalsraden ----------

export function DokumentUrvalRad({ urval, onAndra }: { urval: DokUrval; onAndra: (p: Partial<DokUrval>) => void }) {
  return (
    <div className={`rounded-xl p-4 border ${urval.visa ? 'border-[#20c58f]/60 bg-slate-800/40' : 'border-slate-700 bg-slate-800/40'}`}>
      <label className="inline-flex items-center gap-2.5 min-h-[44px] cursor-pointer text-sm font-semibold text-white">
        <input type="checkbox" className="w-[18px] h-[18px] accent-[#20c58f]" checked={urval.visa} onChange={(e) => onAndra({ visa: e.target.checked })} />
        Visa offerter och avtal
      </label>
      {urval.visa ? (
        <div className="mt-1 space-y-2">
          <div className="flex flex-wrap items-center gap-x-7 gap-y-1">
            <Kryss checked={urval.signerat} onChange={(v) => onAndra({ signerat: v })} farg={FARG_SIG}>
              Signerat, inte fakturerat
            </Kryss>
            <Kryss checked={urval.vantar} onChange={(v) => onAndra({ vantar: v })} farg={FARG_VAN}>
              Väntar svar
            </Kryss>
            <Kryss checked={urval.forfallet} onChange={(v) => onAndra({ forfallet: v })} farg={FARG_FORF}>
              Förfallet utan svar
            </Kryss>
            <div className="flex flex-wrap items-end gap-x-3 gap-y-1 text-sm">
              <span className="text-slate-400 pb-1.5">Avtal räknas med</span>
              <Vaxel etikett="Avtal räknas med" val={AVTAL_VAL} varde={urval.avtal} onVal={(v) => onAndra({ avtal: v })} />
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Fakturerat räknas alltid. Valen lägger till kolumner i tabellen Från förfrågan till affär och styr rutan Värde enligt urvalet.
            Kryssa ur Visa offerter och avtal för att se sidan som förut.
          </p>
        </div>
      ) : (
        <p className="mt-1 text-xs text-slate-400">Avstängt. Sidan visar bara det som fakturerats.</p>
      )}
    </div>
  )
}

// ---------- Nyckeltalsraden ----------

export function DokumentNyckeltal({ dok, summa, urval }: { dok: DokumentStatistik; summa: StatMatt; urval: DokUrval }) {
  const k = perKategori(dok.dokument, urval.avtal)
  const off = sammanslag(k.offert_engang, k.offert_avtalskund)
  const avt = k.avtal
  const uppdelat = (a: number, b: number) => `${tal(a)} ${a === 1 ? 'offert' : 'offerter'}, ${tal(b)} avtal`
  const d = delar(summa, urval.avtal)
  const texter = [`fakturerat ${kr(summa.varde)}`]
  if (urval.signerat) texter.push(`signerat ${kr(d.sig)}`)
  if (urval.vantar) texter.push(`väntar svar ${kr(d.van)}`)
  if (urval.forfallet) texter.push(`förfallet ${kr(d.forf)}`)
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      <KpiRuta etikett="Skickade förslag" varde={tal(k.alla.skickade)} under={<span>{uppdelat(off.skickade, avt.skickade)}</span>} />
      <KpiRuta
        etikett="Signerade"
        varde={tal(k.alla.signerade)}
        under={<span>{k.alla.skickade ? `${andelText(k.alla.signerade, k.alla.skickade)} av skickade` : 'inga skickade'}</span>}
      />
      <KpiRuta etikett="Väntar svar" varde={tal(k.alla.vantar)} under={<span>{uppdelat(off.vantar, avt.vantar)}</span>} />
      <KpiRuta etikett="Förfallna utan svar" varde={tal(k.alla.forfallna)} under={<span>{uppdelat(off.forfallna, avt.forfallna)}</span>} />
      <div className="col-span-2 bg-slate-900/40 border border-[#20c58f]/60 rounded-lg p-3 min-w-0 flex flex-col">
        <div className="text-xs text-slate-400 truncate">Värde enligt urvalet</div>
        <div className="mt-1 text-2xl font-semibold leading-tight truncate text-white">{kr(summaUrval(summa, urval))}</div>
        <div className="mt-0.5 text-xs text-slate-400">{texter.join(' + ')}</div>
      </div>
    </div>
  )
}

function sammanslag(a: ReturnType<typeof perKategori>['alla'], b: ReturnType<typeof perKategori>['alla']) {
  return {
    skickade: a.skickade + b.skickade,
    signerade: a.signerade + b.signerade,
    vantar: a.vantar + b.vantar,
    forfallna: a.forfallna + b.forfallna,
    sigVarde: a.sigVarde + b.sigVarde,
    vanVarde: a.vanVarde + b.vanVarde,
    forfVarde: a.forfVarde + b.forfVarde,
  }
}

// ---------- Tratten ----------

function Smalstapel({ andel, farg }: { andel: number; farg: string }) {
  return (
    <div className="mt-1 h-2.5 w-full bg-slate-700/25 rounded-[4px] overflow-hidden" aria-hidden="true">
      <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(0, Math.min(1, andel)) * 100}%`, background: farg }} />
    </div>
  )
}

/** Sidospåret efter Bokad: förfrågningar som fick ett förslag och som signerade. */
export function TrattSidospar({ dok, m }: { dok: DokumentStatistik; m: StatMatt }) {
  return (
    <div className="mt-3 ml-3 pl-3 border-l-2 border-[#20c58f]/60 space-y-2 text-sm">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-slate-200">Fick offert eller avtalsförslag</span>
          <span className="flex items-baseline gap-2">
            <span className="font-semibold text-white">{tal(dok.med_dokument)}</span>
            <span className="text-xs text-slate-400 tabular-nums">{m.bokade ? `${andelText(dok.med_dokument, m.bokade)} av bokade` : '–'}</span>
          </span>
        </div>
        <Smalstapel andel={m.n ? dok.med_dokument / m.n : 0} farg={FARG_VAN} />
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-slate-200">Signerade</span>
          <span className="flex items-baseline gap-2">
            <span className="font-semibold text-white">{tal(dok.med_signerat)}</span>
            <span className="text-xs text-slate-400 tabular-nums">{dok.med_dokument ? `${andelText(dok.med_signerat, dok.med_dokument)} av dem` : '–'}</span>
          </span>
        </div>
        <Smalstapel andel={m.n ? dok.med_signerat / m.n : 0} farg={FARG_SIG} />
      </div>
    </div>
  )
}

/** Raden under Vunnen. */
export function TrattUnderVunnen({ dok, m }: { dok: DokumentStatistik; m: StatMatt }) {
  if (!m.vunna) return null
  const via = Math.min(dok.vunna_via_dokument, m.vunna)
  return (
    <p className="mt-1 text-xs text-slate-400">
      {tal(m.vunna - via)} direkt utan offert, {tal(via)} via offert eller avtal
    </p>
  )
}

// ---------- Offerter och avtal ----------

const KATEGORIER: Array<[DokKategori, string]> = [
  ['offert_engang', 'Offerter, engångsärenden'],
  ['offert_avtalskund', 'Offerter till avtalskunder'],
  ['avtal', 'Avtal'],
]

function Tal({ v, belopp }: { v: number; belopp?: boolean }) {
  return <td className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap ${v ? 'text-slate-200' : 'text-slate-600'}`}>{belopp ? kr(v) : tal(v)}</td>
}

function Delrad({ farg, text, belopp }: { farg: string; text: string; belopp: number }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2 text-slate-400 min-w-0">
        <span className="inline-block w-2.5 h-2.5 rounded-[2px] flex-none" style={{ background: farg }} aria-hidden="true" />
        {text}
      </span>
      <span className={`tabular-nums whitespace-nowrap ${belopp ? 'text-slate-200' : 'text-slate-500'}`}>{kr(belopp)}</span>
    </div>
  )
}

function Fordelning({
  titel,
  delarna,
  total,
}: {
  titel: string
  delarna: Array<{ farg: string; text: string; belopp: number }>
  total: number
}) {
  const summa = delarna.reduce((s, d) => s + d.belopp, 0)
  return (
    <div className="flex-1 min-w-[240px] space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-white">{titel}</span>
        <span className="flex items-baseline gap-2">
          <span className="text-lg font-semibold text-white tabular-nums">{kr(summa)}</span>
          <span className="text-xs text-slate-400">{total ? andelText(summa, total) : '–'}</span>
        </span>
      </div>
      <div className="h-3 w-full bg-slate-700/25 rounded-[4px] overflow-hidden flex gap-0.5" role="img" aria-label={`${titel}: ${kr(summa)}`}>
        {delarna.map((d) =>
          d.belopp > 0 && total > 0 ? <div key={d.text} className="h-full" style={{ width: `${(d.belopp / total) * 100}%`, background: d.farg }} /> : null,
        )}
      </div>
      {delarna.map((d) => (
        <Delrad key={d.text} {...d} />
      ))}
    </div>
  )
}

export function DokumentOfferterOchAvtal({ dok, urval, fakturerat }: { dok: DokumentStatistik; urval: DokUrval; fakturerat: number }) {
  const k = perKategori(dok.dokument, urval.avtal)
  const hela = perKategori(dok.dokument, 'hela').avtal
  const f = dok.fakturerat
  return (
    <Sektion titel="Offerter och avtal" under="Vad som skickats till kunder från webben, och vad som hände">
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="text-xs text-slate-400 border-b border-slate-700">
              <th scope="col" className="px-2 py-2 text-left font-medium">
                <span className="sr-only">Slag</span>
              </th>
              {['Skickade', 'Signerade', 'Väntar', 'Förfallna', 'Signerat värde', 'Väntar svar', 'Förfallet'].map((r) => (
                <th key={r} scope="col" className="px-2 py-2 text-right font-medium whitespace-nowrap">
                  {r}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {KATEGORIER.map(([kat, namn]) => {
              const t = k[kat]
              return (
                <tr key={kat} className="border-b border-slate-700/40 last:border-0">
                  <th scope="row" className="px-2 py-2.5 text-left font-medium text-slate-200 whitespace-nowrap">
                    {namn}
                  </th>
                  <Tal v={t.skickade} />
                  <Tal v={t.signerade} />
                  <Tal v={t.vantar} />
                  <Tal v={t.forfallna} />
                  <Tal v={t.sigVarde} belopp />
                  <Tal v={t.vanVarde} belopp />
                  <Tal v={t.forfVarde} belopp />
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-400">
        {urval.avtal === 'hela'
          ? 'Avtal visas med hela avtalstidens värde.'
          : hela.signerade
            ? `Avtal visas med första årets värde. ${hela.signerade === 1 ? 'Det signerade avtalet är' : `De ${tal(hela.signerade)} signerade avtalen är`} värda ${kr(hela.sigVarde)} över avtalstiden.`
            : 'Avtal visas med första årets värde.'}{' '}
        Belopp exklusive moms.
      </p>

      <div className="mt-4 pt-4 border-t border-slate-700 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Var det fakturerade kommer ifrån</h3>
          <p className="text-xs text-slate-400 mt-0.5">Samma {kr(fakturerat)} som i Värde, vunna, uppdelat på engångsärenden och avtal</p>
        </div>
        <div className="flex flex-wrap gap-6">
          <Fordelning
            titel="Engångsärenden"
            total={fakturerat}
            delarna={[
              { farg: BRAND, text: 'Direkt på ärendet, utan offert', belopp: f.direkt },
              { farg: FARG_SIG, text: 'Efter signerad offert', belopp: f.efter_offert },
            ]}
          />
          <Fordelning
            titel="Avtal och avtalskunder"
            total={fakturerat}
            delarna={[
              { farg: FARG_FORF, text: 'Avtalsfakturor', belopp: f.avtal },
              { farg: FARG_VAN, text: 'Offerter och ärenden till avtalskunder', belopp: f.avtalskund },
            ]}
          />
        </div>
        <p className="text-xs text-slate-400">
          En offert räknas till avtalskunder när den är ställd till en kund som har ett signerat eller aktivt avtal. Alla andra offerter
          räknas som engångsärenden.
        </p>
      </div>
    </Sektion>
  )
}

// ---------- Per ansvarig ----------

type Underlag = 'webb' | 'alla'

const UNDERLAG_VAL: Array<[Underlag, string]> = [
  ['webb', 'Webbförfrågningar'],
  ['alla', 'Alla offerter och avtal'],
]

export function DokumentPerAnsvarig({ dok, urval }: { dok: DokumentStatistik; urval: DokUrval }) {
  const [underlag, setUnderlag] = useState<Underlag>('webb')
  const rader = useMemo(() => ansvarigRader(dok.ansvariga, underlag, urval.avtal), [dok, underlag, urval.avtal])
  const antal = rader.reduce((s, r) => s + r.skickade, 0)
  return (
    <Sektion titel="Per ansvarig" under="Vem som står som avsändare på förslaget, och hur det gick">
      <Vaxel etikett="Underlag" val={UNDERLAG_VAL} varde={underlag} onVal={setUnderlag} />
      {rader.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">Inga offerter eller avtal under perioden.</p>
      ) : (
        <div className="mt-3 overflow-x-auto -mx-1">
          <table className="w-full text-sm min-w-[660px]">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-slate-700">
                <th scope="col" className="px-2 py-2 text-left font-medium">
                  Ansvarig
                </th>
                {['Skickade', 'Signerade', 'Andel', 'Väntar', 'Förfallna', 'Signerat värde', 'Förfallet värde'].map((r) => (
                  <th key={r} scope="col" className="px-2 py-2 text-right font-medium whitespace-nowrap">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rader.map((r) => (
                <tr key={r.namn} className="border-b border-slate-700/40 last:border-0">
                  <th scope="row" className={`px-2 py-2.5 text-left font-medium whitespace-nowrap ${r.ovriga ? 'text-slate-400' : 'text-slate-200'}`}>
                    {r.namn}
                  </th>
                  <Tal v={r.skickade} />
                  <Tal v={r.signerade} />
                  <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap text-slate-300">{andelText(r.signerade, r.skickade)}</td>
                  <Tal v={r.vantar} />
                  <Tal v={r.forfallna} />
                  <Tal v={r.sigVarde} belopp />
                  <Tal v={r.forfVarde} belopp />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-400">
        {underlag === 'alla'
          ? `Alla offerter och avtalsförslag skapade under perioden, ${tal(antal)} stycken. Sorterat efter antal skickade.`
          : `Bara förslag till kunder som kom in via webben, ${tal(antal)} stycken.${antal < 30 ? ' Underlaget är litet, byt till Alla offerter och avtal för en säkrare bild.' : ''}`}{' '}
        Utan ansvarig eller med flera namn hamnar förslaget under Övriga. Avtal enligt valet högst upp.
      </p>
    </Sektion>
  )
}
