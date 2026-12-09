// api/cron/expire-contracts.ts
// Nattlig cron: stäng avtal vars uppsägningstid löpt ut.
//
// KRITISKT — bara UPPSAGDA avtal (terminated_at satt) får avslutas. Portalen
// kör en rullande avtalsmodell: ett passerat contract_end_date betyder INTE att
// avtalet är slut, det förlängs automatiskt vid periodskifte (se
// generate-continuing-contracts). Utan terminated_at-filtret skulle det här
// jobbet döda varje löpande avtal vars slutdatum passerat — det var 12 stycken
// när jobbet skrevs.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { withCronLog } from '../_lib/cronLogger'
import { requireCronSecret } from '../_lib/cronAuth'
import { syncOpenTerminations } from '../_lib/avetablering'

export const config = { maxDuration: 180 }

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

/** Dagens datum i lokal svensk tid (aldrig rå toISOString/UTC) */
function todayLocalIso(): string {
  const n = new Date()
  const y = n.getFullYear()
  const m = String(n.getMonth() + 1).padStart(2, '0')
  const d = String(n.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  type ExpiredDetail = {
    id: string
    customer_id: string | null
    name: string | null
    effective_end_date: string
  }
  type DecommissionSync = { checked: number; created: number; removed: number } | null
  type Summary = { expired: number; schedules_paused: number; details: ExpiredDetail[]; decommission: DecommissionSync }

  const result = await withCronLog<Summary>('expire-contracts', async () => {
    const today = todayLocalIso()

    // Signerade avtal vars avtalstid börjat blir aktiva. Triggern på contracts
    // tar de som skrivs i dag, den här raden tar de som når sitt startdatum.
    const { data: activated, error: activateErr } = await supabase.rpc('activate_started_contracts')
    if (activateErr) console.error('[expire-contracts] Kunde inte aktivera signerade avtal:', activateErr.message)
    else if (activated) console.log(`[expire-contracts] ${activated} signerade avtal blev aktiva`)

    // Avetablering (docs/avetablering/PLAN.md): fram till sista dagen skapas en
    // avetablering när avtalsstationer placerats ut efter uppsägningen, och den
    // tas bort när allt redan hämtats upp. Svensk dag räknas i funktionen.
    // Får aldrig fälla jobbet.
    let decommission: DecommissionSync = null
    try {
      const sync = await syncOpenTerminations(supabase)
      decommission = { checked: sync.checked, created: sync.created.length, removed: sync.removed.length }
      if (sync.created.length || sync.removed.length) console.log('[expire-contracts] Avetablering:', JSON.stringify(sync))
    } catch (e) {
      console.error('[expire-contracts] Avetableringens kontroll misslyckades:', e instanceof Error ? e.message : e)
    }

    const { data: candidates, error } = await supabase
      .from('contracts')
      .select('id, customer_id, company_name, label, effective_end_date, terminated_at')
      // Bara uppsagda avtal. UTAN detta filter träffas alla rullande avtal vars
      // slutdatum passerat — de ska förlängas, inte avslutas.
      .not('terminated_at', 'is', null)
      .not('effective_end_date', 'is', null)
      // lt, inte lte: effective_end_date är sista GILTIGA dagen. Avtalet är slut
      // först dagen efter, annars stängs det en dag för tidigt.
      .lt('effective_end_date', today)
      .in('status', ['signed', 'active'])

    if (error) throw error

    const rows = (candidates ?? []) as {
      id: string
      customer_id: string | null
      company_name: string | null
      label: string | null
      effective_end_date: string
    }[]

    if (rows.length === 0) {
      return {
        status: 'success' as const,
        summary: { expired: 0, schedules_paused: 0, details: [] as ExpiredDetail[], decommission },
      }
    }

    const ids = rows.map((r) => r.id)
    const { error: updateErr } = await supabase
      .from('contracts')
      .update({
        status: 'ended',
        billing_active: false,
        updated_at: new Date().toISOString(),
      })
      .in('id', ids)
      // Källan syns i avtalsloggen (contracts_status_log). Spärren
      // contracts_status_guard släpper igenom raderna för att terminated_at är satt.
      .setHeader('x-status-source', 'expire')

    if (updateErr) throw updateErr

    // Uppsagda kunder: stäng kundradens fakturering när avtalet tagit slut.
    // Uppsägningen låter den stå på till slutdatumet (kunden betalar till och
    // med det), men utan levande avtal skulle annars buildSyntheticContract
    // läsa kundraden och planera fakturor igen.
    const customerIds = [...new Set(rows.map((r) => r.customer_id).filter((id): id is string => !!id))]
    if (customerIds.length > 0) {
      const { data: stillLive } = await supabase
        .from('contracts')
        .select('customer_id')
        .in('customer_id', customerIds)
        .in('status', ['signed', 'active'])
        .is('terminated_at', null)
      const keep = new Set((stillLive ?? []).map((c) => c.customer_id as string))
      const close = customerIds.filter((id) => !keep.has(id))
      if (close.length > 0) {
        const { error: custErr } = await supabase
          .from('customers')
          .update({ billing_active: false })
          .in('id', close)
          .not('terminated_at', 'is', null)
        if (custErr) console.error('[expire-contracts] Kunde inte stänga kundradens fakturering:', custErr.message)
      }
    }

    // Pausa scheman som fortfarande ligger aktiva på avtalet. ALDRIG
    // 'cancelled' — den vägen är irreversibel och sätter kopplade ärenden till
    // 'Borttaget'. 'paused' stoppar extend-recurring-schedules (som bara
    // plockar status='active') och går att ångra.
    let pausedSchedules = 0
    const { data: pausedRows, error: schedErr } = await supabase
      .from('recurring_schedules')
      .update({ status: 'paused', updated_at: new Date().toISOString() })
      .in('contract_id', ids)
      .eq('status', 'active')
      .select('id')
    if (schedErr) {
      console.error('[expire-contracts] Kunde inte pausa scheman:', schedErr.message)
    } else {
      pausedSchedules = (pausedRows ?? []).length
    }

    // Loggen får aldrig fälla jobbet
    for (const r of rows) {
      const { error: logErr } = await supabase.from('contract_events').insert({
        contract_id: r.id,
        event_type: 'other',
        title: 'Avtalet avslutat',
        detail: `Uppsägningstiden löpte ut ${r.effective_end_date}`,
        created_by_name: 'System (expire-contracts)',
      })
      if (logErr) {
        console.error(`[expire-contracts] Kunde inte logga för ${r.id}:`, logErr.message)
      }
    }

    console.log(`[expire-contracts] ${rows.length} avtal avslutade, ${pausedSchedules} schema pausade`)
    return {
      status: 'success' as const,
      summary: {
        expired: rows.length,
        schedules_paused: pausedSchedules,
        decommission,
        details: rows.map((r) => ({
          id: r.id,
          customer_id: r.customer_id,
          name: r.label || r.company_name,
          effective_end_date: r.effective_end_date,
        })),
      },
    }
  })

  if (result.status === 'failed') {
    console.error('[expire-contracts] Körningen misslyckades:', result.errorMessage)
    return res.status(500).json({ success: false, error: result.errorMessage })
  }
  return res.status(200).json({ success: true, ...result.summary })
}
