// Per kampanj (tjänst): sorterbar tabell med kostnad, klick, CTR, CPC, konverteringar, kostnad per
// konvertering, bokat och värde enligt uppladdningen till Google, ROAS och status. Fliken Annonser i
// Försäljning och marknad lägger till portalens utfall per kampanj (fm_annonser_per_kampanj):
// förfrågningar, skräp, bokade, vunna, spårat fakturerat, kronor per bokad och kronor per annonskrona.

import { useMemo, useState } from 'react'
import type { MarknadKampanj } from '../../../../services/marknadService'
import type { AnnonsKampanjUtfall } from '../../../../services/forsaljningMarknadService'
import { KAMPANJSTATUS, KANALTYP, kr, kvot, procent, tal } from '../../marknad/marknadFormat'
import { Punkt, SortRubrik, Tomt, type Riktning } from '../../marknad/MarknadUi'

type Falt =
  | 'namn'
  | 'kostnad'
  | 'klick'
  | 'ctr'
  | 'cpc'
  | 'konv'
  | 'kpk'
  | 'forfragningar'
  | 'skrap'
  | 'bokade'
  | 'vunna'
  | 'fakturerat'
  | 'perBokad'
  | 'perKrona'
  | 'bokat'
  | 'varde'
  | 'roas'
  | 'status'

interface Rad extends MarknadKampanj {
  ctr: number | null
  cpc: number | null
  kpk: number | null
  varde: number
  roas: number | null
  /** Portalens utfall; null när det inte hämtats. */
  p: AnnonsKampanjUtfall | null
  perBokad: number | null
  perKrona: number | null
}

/** "Christian | Sök | Råttor" visas som "Råttor" med resten under. */
function delaNamn(namn: string) {
  const delar = namn.split('|').map((s) => s.trim()).filter(Boolean)
  if (delar.length < 2) return { huvud: namn, under: '' }
  return { huvud: delar[delar.length - 1]!, under: delar.slice(0, -1).join(' | ') }
}

const TALCELL = 'px-2 py-2 text-right tabular-nums whitespace-nowrap'

function Antal({ v, p }: { v: number | undefined; p: boolean }) {
  if (!p) return <td className={`${TALCELL} text-slate-600`}>–</td>
  return <td className={`${TALCELL} ${v ? 'text-slate-200' : 'text-slate-600'}`}>{tal(v ?? 0)}</td>
}

export function KampanjTabell({ kampanjer, utfall }: { kampanjer: MarknadKampanj[]; utfall?: AnnonsKampanjUtfall[] | null }) {
  const [falt, setFalt] = useState<Falt>('kostnad')
  const [riktning, setRiktning] = useState<Riktning>('desc')
  const [visaBorttagna, setVisaBorttagna] = useState(true)
  const medPortal = !!utfall

  const perId = useMemo(() => new Map((utfall ?? []).filter((u) => u.campaign_id).map((u) => [u.campaign_id as string, u])), [utfall])
  // Förfrågningar utan kampanj-id, eller med en kampanj som saknar annonsdata i perioden, samlas i foten
  const utanKampanj = useMemo(() => {
    const kanda = new Set(kampanjer.map((k) => k.campaign_id))
    const ovriga = (utfall ?? []).filter((u) => (!u.campaign_id || !kanda.has(u.campaign_id)) && u.forfragningar > 0)
    if (!ovriga.length) return null
    return ovriga.reduce(
      (s, u) => ({
        forfragningar: s.forfragningar + u.forfragningar,
        skrap: s.skrap + u.skrap,
        bokade: s.bokade + u.bokade,
        vunna: s.vunna + u.vunna,
        fakturerat: s.fakturerat + u.fakturerat,
      }),
      { forfragningar: 0, skrap: 0, bokade: 0, vunna: 0, fakturerat: 0 },
    )
  }, [kampanjer, utfall])

  const rader = useMemo<Rad[]>(() => {
    const r = kampanjer
      .filter((k) => visaBorttagna || k.status !== 'REMOVED')
      .map((k) => {
        const varde = k.genomfort_varde || k.bokat_varde
        const p = medPortal ? (perId.get(k.campaign_id) ?? { campaign_id: k.campaign_id, namn: k.namn, status: k.status, tjanst: '', kostnad: k.kostnad, forfragningar: 0, skrap: 0, bokade: 0, vunna: 0, fakturerat: 0 }) : null
        return {
          ...k,
          ctr: kvot(k.klick, k.visningar),
          cpc: kvot(k.kostnad, k.klick),
          kpk: k.konverteringar ? k.kostnad / k.konverteringar : null,
          varde,
          roas: varde ? kvot(varde, k.kostnad) : null,
          p,
          perBokad: p && p.bokade ? k.kostnad / p.bokade : null,
          perKrona: p && k.kostnad ? p.fakturerat / k.kostnad : null,
        }
      })
    const val = (x: Rad): number | string => {
      switch (falt) {
        case 'namn': return x.namn.toLowerCase()
        case 'status': return x.status ?? ''
        case 'konv': return x.konverteringar
        case 'bokat': return x.bokat
        case 'forfragningar':
        case 'skrap':
        case 'bokade':
        case 'vunna':
        case 'fakturerat':
          return x.p ? x.p[falt] : -1
        default: return (x[falt] as number | null) ?? -1
      }
    }
    return [...r].sort((a, b) => {
      const va = val(a)
      const vb = val(b)
      const c = typeof va === 'string' ? va.localeCompare(vb as string, 'sv') : va - (vb as number)
      return riktning === 'asc' ? c : -c
    })
  }, [kampanjer, falt, riktning, visaBorttagna, perId, medPortal])

  const sortera = (f: Falt) => {
    if (f === falt) setRiktning(riktning === 'asc' ? 'desc' : 'asc')
    else {
      setFalt(f)
      setRiktning(f === 'namn' || f === 'status' || f === 'kpk' || f === 'cpc' || f === 'perBokad' ? 'asc' : 'desc')
    }
  }

  const antalBorttagna = kampanjer.filter((k) => k.status === 'REMOVED').length
  const sp = { aktiv: falt, riktning, onSort: sortera }

  if (!kampanjer.length) return <Tomt>Ingen kampanjdata för perioden.</Tomt>

  return (
    <div>
      {antalBorttagna > 0 && (
        <label className="inline-flex items-center gap-2 text-xs text-slate-400 mb-3 cursor-pointer">
          <input type="checkbox" className="accent-[#20c58f]" checked={visaBorttagna} onChange={(e) => setVisaBorttagna(e.target.checked)} />
          Visa borttagna kampanjer ({antalBorttagna})
        </label>
      )}
      <div className="overflow-x-auto -mx-4 sm:mx-0">
        <table className={`w-full text-sm ${medPortal ? 'min-w-[1500px]' : 'min-w-[880px]'}`}>
          <thead className="text-xs text-slate-400 border-b border-slate-700">
            <tr>
              <SortRubrik falt="namn" hoger={false} {...sp}>Kampanj</SortRubrik>
              <SortRubrik falt="kostnad" {...sp}>Annonskostnad</SortRubrik>
              <SortRubrik falt="klick" {...sp}>Klick</SortRubrik>
              <SortRubrik falt="ctr" {...sp}>CTR</SortRubrik>
              <SortRubrik falt="cpc" {...sp}>CPC</SortRubrik>
              <SortRubrik falt="konv" {...sp}>Google-konv.</SortRubrik>
              <SortRubrik falt="kpk" {...sp}>Kostnad/konv.</SortRubrik>
              {medPortal && (
                <>
                  <SortRubrik falt="forfragningar" {...sp}>Förfrågningar</SortRubrik>
                  <SortRubrik falt="skrap" {...sp}>Skräp</SortRubrik>
                  <SortRubrik falt="bokade" {...sp}>Bokade</SortRubrik>
                  <SortRubrik falt="vunna" {...sp}>Vunna</SortRubrik>
                  <SortRubrik falt="fakturerat" {...sp}>Fakturerat</SortRubrik>
                  <SortRubrik falt="perBokad" {...sp}>Kr per bokad</SortRubrik>
                  <SortRubrik falt="perKrona" {...sp}>Kronor per annonskrona</SortRubrik>
                </>
              )}
              <SortRubrik falt="bokat" {...sp}>Bokat i Google</SortRubrik>
              <SortRubrik falt="varde" {...sp}>Värde i Google</SortRubrik>
              <SortRubrik falt="roas" {...sp}>ROAS</SortRubrik>
              <SortRubrik falt="status" hoger={false} {...sp}>Status</SortRubrik>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/60">
            {rader.map((r) => {
              const n = delaNamn(r.namn)
              const st = KAMPANJSTATUS[r.status ?? ''] ?? { text: r.status ?? '–', farg: 'bg-slate-500' }
              return (
                <tr key={r.campaign_id} className={`hover:bg-slate-800/60 ${r.status === 'REMOVED' ? 'opacity-70' : ''}`}>
                  <td className="px-2 py-2 max-w-[280px]">
                    <div className="text-white truncate" title={r.namn}>{n.huvud}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {[n.under, KANALTYP[r.kanaltyp ?? ''] ?? r.kanaltyp].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className={`${TALCELL} text-white`}>{kr(r.kostnad)}</td>
                  <td className={TALCELL}>{tal(r.klick)}</td>
                  <td className={TALCELL}>{procent(r.ctr)}</td>
                  <td className={TALCELL}>{kr(r.cpc, 2)}</td>
                  <td className={TALCELL} title={`Formulär ${tal(r.formular)}, samtal annons ${tal(r.samtal_annons)}, samtal webbplats ${tal(r.samtal_webb)}`}>
                    {tal(r.konverteringar, r.konverteringar % 1 ? 1 : 0)}
                  </td>
                  <td className={TALCELL}>{kr(r.kpk)}</td>
                  {medPortal && (
                    <>
                      <Antal v={r.p?.forfragningar} p={!!r.p} />
                      <Antal v={r.p?.skrap} p={!!r.p} />
                      <Antal v={r.p?.bokade} p={!!r.p} />
                      <Antal v={r.p?.vunna} p={!!r.p} />
                      <td className={`${TALCELL} ${r.p?.fakturerat ? 'text-slate-200' : 'text-slate-600'}`}>{r.p?.fakturerat ? kr(r.p.fakturerat) : '–'}</td>
                      <td className={`${TALCELL} ${r.perBokad != null ? 'text-slate-200' : 'text-slate-500'}`}>{r.perBokad != null ? kr(r.perBokad) : 'ingen bokad'}</td>
                      <td className={`${TALCELL} font-medium text-white`}>{r.perKrona != null ? tal(r.perKrona, 2) : '–'}</td>
                    </>
                  )}
                  <td className={TALCELL}>{r.bokat ? tal(r.bokat) : '–'}</td>
                  <td className={TALCELL}>{r.varde ? kr(r.varde) : '–'}</td>
                  <td className={TALCELL}>{r.roas != null ? tal(r.roas, 1) : '–'}</td>
                  <td className="px-2 py-2">
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap">
                      <Punkt farg={st.farg} />
                      {st.text}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
          {utanKampanj && (
            <tfoot>
              <tr className="border-t border-slate-600 text-slate-300">
                <td className="px-2 py-2">
                  <div>Utan känd kampanj</div>
                  <div className="text-xs text-slate-500">förfrågningar från Google Ads utan kampanj-id eller kampanjdata i perioden</div>
                </td>
                <td colSpan={6} />
                <Antal v={utanKampanj.forfragningar} p />
                <Antal v={utanKampanj.skrap} p />
                <Antal v={utanKampanj.bokade} p />
                <Antal v={utanKampanj.vunna} p />
                <td className={`${TALCELL} ${utanKampanj.fakturerat ? 'text-slate-200' : 'text-slate-600'}`}>{utanKampanj.fakturerat ? kr(utanKampanj.fakturerat) : '–'}</td>
                <td colSpan={6} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}
