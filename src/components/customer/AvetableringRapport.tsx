// src/components/customer/AvetableringRapport.tsx
// Avetableringsrapporten i kundportalens ärende (docs/avetablering/PLAN.md):
// sista kontrollen och stationerna som hämtades upp, med datum. Samma plats som
// etableringsrapporten i CaseDetailsModal. Stationerna läses ur kundens egna
// rader (upphämtade eller saknade från avetableringens dag), historiken ligger kvar.

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

interface Props {
  caseRow: {
    id: string
    customer_id: string | null
    scheduled_start?: string | null
    completed_date?: string | null
    primary_technician_name?: string | null
    status?: string | null
  }
}

interface Station {
  id: string
  typ: string
  plats: string
  status: string
  datum: string | null
}

const dag = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }) : null

type TypNamn = { name?: string | null } | { name?: string | null }[] | null | undefined
const typNamn = (t: TypNamn): string | null => (Array.isArray(t) ? t[0]?.name : t?.name) ?? null

export default function AvetableringRapport({ caseRow }: Props) {
  const [stationer, setStationer] = useState<Station[] | null>(null)
  const fran = dag(caseRow.scheduled_start) ?? null

  useEffect(() => {
    if (!caseRow.customer_id || !fran) {
      setStationer([])
      return
    }
    let avbruten = false
    const run = async () => {
      const franIso = `${fran}T00:00:00`
      const ut: Station[] = []
      const { data: eq } = await supabase
        .from('equipment_placements')
        .select('id, equipment_type, serial_number, status, status_updated_at, station_type_data:station_types(name)')
        .eq('customer_id', caseRow.customer_id!)
        .in('status', ['removed', 'missing'])
        .gte('status_updated_at', franIso)
      for (const r of (eq ?? []) as unknown as { id: string; equipment_type: string | null; serial_number: string | null; status: string; status_updated_at: string | null; station_type_data: TypNamn }[]) {
        ut.push({ id: r.id, typ: typNamn(r.station_type_data) ?? 'Station', plats: r.serial_number ? `Utomhus, ${r.serial_number}` : 'Utomhus', status: r.status, datum: dag(r.status_updated_at) })
      }
      const { data: plans } = await supabase.from('floor_plans').select('id, name').eq('customer_id', caseRow.customer_id!)
      const planNamn = new Map(((plans ?? []) as { id: string; name: string | null }[]).map((p) => [p.id, p.name]))
      if (planNamn.size > 0) {
        const { data: ins } = await supabase
          .from('indoor_stations')
          .select('id, station_number, floor_plan_id, status, status_updated_at, station_type_data:station_types(name)')
          .in('floor_plan_id', [...planNamn.keys()])
          .in('status', ['removed', 'missing'])
          .gte('status_updated_at', franIso)
        for (const r of (ins ?? []) as unknown as { id: string; station_number: string | null; floor_plan_id: string; status: string; status_updated_at: string | null; station_type_data: TypNamn }[]) {
          ut.push({
            id: r.id,
            typ: typNamn(r.station_type_data) ?? 'Station',
            plats: [planNamn.get(r.floor_plan_id) || 'Inomhus', r.station_number ? `nr ${r.station_number}` : null].filter(Boolean).join(', '),
            status: r.status,
            datum: dag(r.status_updated_at),
          })
        }
      }
      if (!avbruten) setStationer(ut)
    }
    void run()
    return () => { avbruten = true }
  }, [caseRow.customer_id, fran])

  const klar = (caseRow.status ?? '').toLowerCase().includes('avslutat')
  const upphamtade = (stationer ?? []).filter((s) => s.status === 'removed')
  const saknade = (stationer ?? []).filter((s) => s.status === 'missing')
  const perTyp = upphamtade.reduce<Record<string, number>>((acc, s) => ({ ...acc, [s.typ]: (acc[s.typ] ?? 0) + 1 }), {})

  return (
    <div className="rounded-xl border border-slate-700/60 overflow-hidden">
      <div className="px-4 pt-3 pb-2 border-b border-slate-700/40">
        <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Avetableringsrapport</p>
      </div>
      <div className="px-4 py-3 space-y-3 text-sm">
        <p className="text-slate-300">
          {klar
            ? `Sista kontrollen gjordes ${dag(caseRow.completed_date) ?? fran ?? ''}${caseRow.primary_technician_name ? ` av ${caseRow.primary_technician_name}` : ''}. Åtgång och fångst registrerades på varje station innan den hämtades upp.`
            : `Avetableringen är bokad ${fran ?? ''}. Teknikern gör en sista kontroll och hämtar sedan upp stationerna.`}
        </p>
        {stationer === null ? (
          <p className="text-xs text-slate-500">Hämtar stationerna...</p>
        ) : stationer.length > 0 ? (
          <>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-slate-400" />{upphamtade.length} upphämtade</span>
              {saknade.length > 0 && <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-amber-400" />{saknade.length} saknades på plats</span>}
              {Object.entries(perTyp).map(([typ, n]) => (
                <span key={typ} className="text-slate-400">{n} {typ.toLowerCase()}</span>
              ))}
            </div>
            <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800 text-xs">
              {stationer.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate text-slate-200">{s.typ}<span className="text-slate-500">, {s.plats}</span></span>
                  <span className={`shrink-0 tabular-nums ${s.status === 'missing' ? 'text-amber-300' : 'text-slate-400 line-through decoration-slate-600'}`}>
                    {s.status === 'missing' ? 'Saknades' : 'Borttagen'} {s.datum ?? ''}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : klar ? (
          <p className="text-xs text-slate-500">Inga stationer registrerades som upphämtade i avetableringen.</p>
        ) : null}
      </div>
    </div>
  )
}
