// src/components/technician/ny/utrustning/AvetableringPanel.tsx
// Avetableringsläget i ärendet (docs/avetablering/PLAN.md, Teknikern).
// Visas i steget Arbetet under den sista kontrollen. Listar kundens stationer:
//  - stationer som ingår i ärendet (avtalsstationer, och tilläggen ärendet tar)
//    kan hämtas upp eller markeras Saknas, en och en eller "Hämta upp alla"
//  - övriga tillägg syns men är inte valbara ("Tillägg, löper utanför avtalet")
// Upphämtning görs via servern (decommission_set_station_status), som släpper
// spärren för avtalsstationer bara i ett avetableringsärende. Tillägg som
// hämtas synkar faktureringen som vid enstaka upphämtning.
// Åtgång registreras först i kontrollen ovanför (Kontrollera + hämta upp).
// Ärendet avslutas med Klarmarkera i kontrollen, som är spärrad tills alla
// stationer i ärendet är upphämtade eller saknade.

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { supabase } from '../../../../lib/supabase'
import { Icon } from '../../../icons/Icon'
import StationTypeTile from '../../../shared/stations/StationTypeTile'
import { AvetableringService } from '../../../../services/avetableringService'
import { AddonStationBillingService } from '../../../../services/addonStationBillingService'
import { decommissionComplete, stationInDecommission } from '../../../../shared/avetablering'
import { StatusPunkt } from '../besokUi'
import { KNAPP_PRIMAR, KORT, RADKNAPP, stationStatus, typInfo, type TypBar } from './utrustningUi'
import type { AvetableringScope } from './avetableringScope'
import type { AddonBillingModel } from '../../../../types/addonStations'

interface Rad extends TypBar {
  id: string
  indoor: boolean
  status: string
  is_addon: boolean | null
  addon_billing_model: string | null
  etikett: string
}

/** Kundens stationer (aktiva, skadade, saknade och upphämtade) för avetableringen */
async function hamtaStationer(customerId: string): Promise<Rad[]> {
  const ut: Rad[] = []
  const { data: eq } = await supabase
    .from('equipment_placements')
    .select('id, serial_number, equipment_type, status, is_addon, addon_billing_model, station_type_data:station_types(name, color, icon), article:articles(icon)')
    .eq('customer_id', customerId)
    .order('placed_at', { ascending: true })
  for (const r of (eq ?? []) as unknown as (Rad & { serial_number: string | null })[]) {
    ut.push({ ...r, indoor: false, etikett: r.serial_number ? `Ute, ${r.serial_number}` : 'Ute' })
  }
  const { data: plans } = await supabase.from('floor_plans').select('id, name').eq('customer_id', customerId)
  const planNamn = new Map(((plans ?? []) as { id: string; name: string | null }[]).map((p) => [p.id, p.name]))
  if (planNamn.size > 0) {
    const { data: ins } = await supabase
      .from('indoor_stations')
      .select('id, station_number, station_type, floor_plan_id, status, is_addon, addon_billing_model, station_type_data:station_types(name, color, icon), article:articles(icon)')
      .in('floor_plan_id', [...planNamn.keys()])
      .order('station_number', { ascending: true })
    for (const r of (ins ?? []) as unknown as (Rad & { station_number: string | null; floor_plan_id: string })[]) {
      const plan = planNamn.get(r.floor_plan_id)
      ut.push({ ...r, indoor: true, etikett: [plan || 'Inne', r.station_number ? `nr ${r.station_number}` : null].filter(Boolean).join(', ') })
    }
  }
  return ut
}

export default function AvetableringPanel({
  caseId,
  customerId,
  scope,
  technicianId,
  technicianName,
  lasEndast = false,
  onAndrad,
  laddaOmNyckel = 0,
}: {
  caseId: string
  customerId: string
  scope: AvetableringScope
  technicianId: string | null
  technicianName: string | null
  /** Ärendet är avslutat: bara visning */
  lasEndast?: boolean
  /** Efter varje ändring (kontrollen ovanför laddar om sina stationer) */
  onAndrad?: () => void
  /**
   * Räknas upp av värden när stationer ändrats utanför listan (Spara och hämta
   * upp i kontrollarket). Listan läses då om utan att tömmas.
   */
  laddaOmNyckel?: number
}) {
  const [rader, setRader] = useState<Rad[] | null>(null)
  const [arbetar, setArbetar] = useState<string | null>(null)
  const [bekraftaAlla, setBekraftaAlla] = useState(false)

  const ladda = useCallback(async () => {
    try {
      setRader(await hamtaStationer(customerId))
    } catch (e) {
      console.error('Kunde inte hämta stationerna:', e)
      setRader([])
    }
  }, [customerId])
  useEffect(() => { void ladda() }, [ladda])
  // Upphämtning i kontrollarket: läs om antal kvar, status och spärren direkt
  useEffect(() => {
    if (laddaOmNyckel > 0) void ladda()
  }, [laddaOmNyckel, ladda])

  const ingar = useMemo(() => (rader ?? []).filter((r) => stationInDecommission(r, scope)), [rader, scope])
  const utanfor = useMemo(() => (rader ?? []).filter((r) => !stationInDecommission(r, scope) && r.status !== 'removed'), [rader, scope])
  // Upphämtade före avetableringen räknas inte (de syns som upphämtade)
  const kvar = ingar.filter((r) => r.status === 'active' || r.status === 'damaged')
  const klar = rader !== null && decommissionComplete(ingar)

  const satt = async (r: Rad, status: 'removed' | 'missing') => {
    await AvetableringService.setStationStatus(caseId, r.id, r.indoor, status)
    if (r.is_addon) {
      try {
        const missing = await AddonStationBillingService.syncAfterStationChange(customerId, r.addon_billing_model as AddonBillingModel | null, technicianId, technicianName)
        const warning = AddonStationBillingService.priceMissingMessage(missing)
        if (warning) toast.error(warning, { duration: 8000 })
      } catch (syncErr) {
        console.error('Tilläggsraderna kunde inte synkas efter upphämtning:', syncErr)
        toast.error('Stationen är upphämtad men faktureringsraderna kunde inte uppdateras. Meddela kontoret.')
      }
    }
  }

  const en = async (r: Rad, status: 'removed' | 'missing') => {
    setArbetar(r.id)
    try {
      await satt(r, status)
      toast.success(status === 'removed' ? 'Stationen är upphämtad' : 'Stationen är markerad som saknad')
      await ladda()
      onAndrad?.()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Kunde inte ändra stationen')
    } finally {
      setArbetar(null)
    }
  }

  const alla = async () => {
    setArbetar('alla')
    let ok = 0
    const fel: string[] = []
    for (const r of kvar) {
      try {
        await satt(r, 'removed')
        ok++
      } catch (e) {
        fel.push(e instanceof Error ? e.message : r.etikett)
      }
    }
    setBekraftaAlla(false)
    setArbetar(null)
    if (ok > 0) toast.success(`${ok} stationer upphämtade`)
    if (fel.length > 0) toast.error(`${fel.length} stationer kunde inte hämtas upp: ${fel[0]}`)
    await ladda()
    onAndrad?.()
  }

  if (rader === null) {
    return (
      <p className="text-sm text-slate-400 flex items-center gap-2 p-4">
        <Icon name="allman.laddar" size={16} className="animate-spin" />
        Hämtar stationerna...
      </p>
    )
  }

  return (
    <section aria-label="Avetablering" className={`${KORT} p-4 space-y-3`}>
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-xl bg-orange-500/15 text-orange-300 flex items-center justify-center flex-shrink-0">
          <Icon name="bokning.avetablering" size={24} />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-white">Avetablering</h3>
          <p className="text-[13px] text-slate-400">
            {klar
              ? 'Alla stationer i ärendet är upphämtade eller saknade. Klarmarkera kontrollen för att avsluta.'
              : `Registrera åtgång i kontrollen och hämta upp. ${kvar.length} av ${ingar.length} stationer kvar.`}
          </p>
        </div>
      </div>

      {!lasEndast && kvar.length > 0 && (
        bekraftaAlla ? (
          <div className="rounded-xl border border-orange-500/40 bg-orange-500/5 p-3 space-y-2">
            <p className="text-[13px] text-slate-200">
              Hämta upp alla {kvar.length} stationer som är kvar? Gör det efter att åtgången är registrerad i kontrollen. Historiken sparas.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setBekraftaAlla(false)} className={RADKNAPP}>Avbryt</button>
              <button type="button" onClick={() => void alla()} disabled={arbetar != null} className={KNAPP_PRIMAR}>
                <Icon name={arbetar === 'alla' ? 'allman.laddar' : 'station.hamtaupp'} size={20} className={arbetar === 'alla' ? 'animate-spin' : ''} />
                Hämta upp alla
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setBekraftaAlla(true)} disabled={arbetar != null} className={`${KNAPP_PRIMAR} w-full`}>
            <Icon name="station.hamtaupp" size={20} />
            Hämta upp alla ({kvar.length})
          </button>
        )
      )}

      <ul className="divide-y divide-slate-800 rounded-xl border border-slate-700/60">
        {ingar.map((r) => {
          const t = typInfo(r)
          const st = r.status === 'missing' ? { ton: 'gul' as const, text: 'Saknas' } : stationStatus(r.status)
          const aktiv = r.status === 'active' || r.status === 'damaged'
          return (
            <li key={r.id} className="px-3 py-3 space-y-2">
              {/* Namnet och platsen radbryts (390 px), knapparna på egen rad */}
              <div className="flex items-start gap-3">
                <StationTypeTile size={40} color={t.farg} icon={t.ikon} addon={r.is_addon === true} title={t.namn} />
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] text-white break-words">{t.namn}</p>
                  <p className="text-[13px] text-slate-400 break-words">{r.etikett}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <StatusPunkt ton={st.ton}>{st.text}</StatusPunkt>
                    {r.is_addon && <span className="text-[13px] font-medium text-amber-300">Tillägg</span>}
                  </div>
                </div>
              </div>
              {/* Knapparna i full bredd på mobil (390 px radbröt "Hämta upp"), indragna från sm */}
              {!lasEndast && aktiv && (
                <div className="grid grid-cols-2 gap-2 sm:pl-[52px]">
                  <button type="button" onClick={() => void en(r, 'missing')} disabled={arbetar != null} className={RADKNAPP}>
                    Saknas
                  </button>
                  <button type="button" onClick={() => void en(r, 'removed')} disabled={arbetar != null} className={`${RADKNAPP} whitespace-nowrap`}>
                    <Icon name={arbetar === r.id ? 'allman.laddar' : 'station.hamtaupp'} size={20} className={arbetar === r.id ? 'animate-spin' : ''} />
                    Hämta upp
                  </button>
                </div>
              )}
            </li>
          )
        })}
        {ingar.length === 0 && <li className="px-3 py-3 text-[13px] text-slate-400">Inga stationer ingår i avetableringen.</li>}
      </ul>

      {utanfor.length > 0 && (
        <div className="space-y-1">
          <p className="text-[12px] text-slate-500">Tillägg, löper utanför avtalet. Hämtas när den betalda perioden är slut.</p>
          <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 opacity-70">
            {utanfor.map((r) => {
              const t = typInfo(r)
              return (
                <li key={r.id} className="flex items-start gap-3 px-3 py-2">
                  <StationTypeTile size={32} color={t.farg} icon={t.ikon} addon title={t.namn} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-slate-300 break-words">{t.namn}</p>
                    <p className="text-[12px] text-slate-500 break-words">{r.etikett}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
