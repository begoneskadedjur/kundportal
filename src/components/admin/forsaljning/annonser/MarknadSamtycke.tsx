// Cookiesamtycke från begone.se (tabellen cookie_consents) i samma uppställning som CookieYes:
// delad stapel godkänt, nekat och delvis för de senaste 7 eller 30 dagarna eller vald period, och
// logg över de senaste 50 valen. Fliken Annonser i Försäljning och marknad (förut sidan Marknad).
// Ingen IP-adress sparas; samtyckes-id är ett anonymt slumpat id per webbläsare.

import { useEffect, useState } from 'react'
import { marknadService, type MarknadSamtycke } from '../../../../services/marknadService'
import { datumNyckel, datumTid, kvot, plusDagar, procent, tal } from '../../marknad/marknadFormat'
import { useSerieFarger } from '../farger'
import { DeladStapel, Teckenforklaring } from '../DeladStapel'
import { Punkt, Tomt } from '../../marknad/MarknadUi'

type Spann = '7' | '30' | 'period'

const HANDELSE: Record<string, string> = { first_choice: 'Första val', changed: 'Ändrat', withdrawn: 'Återkallat' }
const STATUS: Record<string, { text: string; farg: string }> = {
  accepted: { text: 'Godkänt', farg: 'bg-blue-500' },
  rejected: { text: 'Nekat', farg: 'bg-slate-500' },
  partial: { text: 'Delvis', farg: 'bg-amber-400' },
}

export function SamtyckeSektion({ fran, till }: { fran: string; till: string }) {
  const [spann, setSpann] = useState<Spann>('7')
  const [data, setData] = useState<MarknadSamtycke | null>(null)
  const [fel, setFel] = useState<string | null>(null)
  const f = useSerieFarger()

  useEffect(() => {
    let aktiv = true
    // Samtycken räknas till och med i dag (de loggas direkt, till skillnad från Ads)
    const idag = datumNyckel(new Date())
    const p = spann === 'period' ? { fran, till } : { fran: plusDagar(idag, -(Number(spann) - 1)), till: idag }
    marknadService
      .samtycke(p.fran, p.till)
      .then((d) => {
        if (!aktiv) return
        setData(d)
        setFel(null)
      })
      .catch((e: Error) => {
        if (aktiv) setFel(e.message)
      })
    return () => {
      aktiv = false
    }
  }, [spann, fran, till])

  const delar = data
    ? [
        { namn: 'Godkänt', antal: data.godkant, farg: f.samtycke.godkant },
        { namn: 'Nekat', antal: data.nekat, farg: f.samtycke.nekat },
        { namn: 'Delvis', antal: data.delvis, farg: f.samtycke.delvis },
      ]
    : []

  return (
    <div>
      <div role="tablist" aria-label="Period för samtycken" className="flex gap-4 border-b border-slate-700 mb-4 text-sm">
        {(
          [
            ['7', 'Senaste 7 dagarna'],
            ['30', 'Senaste 30 dagarna'],
            ['period', 'Vald period'],
          ] as Array<[Spann, string]>
        ).map(([v, t]) => (
          <button
            key={v}
            role="tab"
            aria-selected={spann === v}
            onClick={() => setSpann(v)}
            className={`pb-2 -mb-px border-b-2 ${spann === v ? 'border-[#20c58f] text-white' : 'border-transparent text-slate-400 hover:text-white'}`}
          >
            {t}
          </button>
        ))}
      </div>

      {fel && <p className="text-sm text-red-400">{fel}</p>}
      {data && !data.totalt && <Tomt>Inga samtyckesval under perioden.</Tomt>}
      {data && data.totalt > 0 && (
        <div className="space-y-5">
          <div className="space-y-3">
            <DeladStapel etikett="Val i cookiebannern" hojd={20} visaTal={false} delar={delar.map((d) => ({ id: d.namn, namn: d.namn, antal: d.antal, farg: d.farg }))} />
            <Teckenforklaring
              poster={delar.map((d) => ({
                id: d.namn,
                namn: d.namn,
                farg: d.farg,
                varde: `${tal(d.antal)}, ${procent(kvot(d.antal, data.totalt), 0)}`,
              }))}
            />
            <p className="text-[13px] text-slate-400">
              {tal(data.totalt)} val, {tal(data.unika)} unika besökare (samtyckes-id).{' '}
              {data.per_land.length > 0 && `Land: ${data.per_land.slice(0, 4).map((l) => `${l.land} ${tal(l.antal)}`).join(', ')}.`}
            </p>
          </div>

          <div className="min-w-0">
            <h3 className="text-xs font-medium text-slate-300 mb-2">Samtyckeslogg, senaste {Math.min(50, data.senaste.length)}</h3>
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="text-xs text-slate-400 border-b border-slate-700 sticky top-0 bg-slate-800">
                  <tr>
                    <th scope="col" className="px-2 py-2 text-left font-medium">Tid</th>
                    <th scope="col" className="px-2 py-2 text-left font-medium">Samtyckes-id</th>
                    <th scope="col" className="px-2 py-2 text-left font-medium">Land</th>
                    <th scope="col" className="px-2 py-2 text-left font-medium">Status</th>
                    <th scope="col" className="px-2 py-2 text-left font-medium">Händelse</th>
                    <th scope="col" className="px-2 py-2 text-left font-medium">Kategorier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/60">
                  {data.senaste.map((r, i) => {
                    const st = STATUS[r.status] ?? { text: r.status, farg: 'bg-slate-500' }
                    const kat = [r.statistik && 'statistik', r.marknadsforing && 'marknadsföring'].filter(Boolean).join(', ')
                    return (
                      <tr key={`${r.samtyckes_id}-${r.tid}-${i}`}>
                        <td className="px-2 py-1.5 tabular-nums whitespace-nowrap text-slate-300">{datumTid(r.tid)}</td>
                        <td className="px-2 py-1.5 font-mono text-xs text-slate-400" title={r.samtyckes_id}>{r.samtyckes_id.slice(0, 8)}</td>
                        <td className="px-2 py-1.5 text-slate-300">{r.land ?? '–'}</td>
                        <td className="px-2 py-1.5">
                          <span className="inline-flex items-center gap-1.5 text-slate-200"><Punkt farg={st.farg} />{st.text}</span>
                        </td>
                        <td className="px-2 py-1.5 text-slate-300">{HANDELSE[r.action] ?? r.action}</td>
                        <td className="px-2 py-1.5 text-xs text-slate-400">{kat ? `nödvändiga, ${kat}` : 'bara nödvändiga'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
