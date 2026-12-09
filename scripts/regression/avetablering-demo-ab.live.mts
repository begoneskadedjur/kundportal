// scripts/regression/avetablering-demo-ab.live.mts
// Prov av avetableringen mot testkunden "Demo AB" i produktion, genom samma
// serverväg som webben (api/_lib/avetablering.ts, som api/avetablering.ts anropar).
//
// Körning (från repots rot, efter push och migrationen 20261209_avetablering):
//   npx tsx --env-file=.env --env-file=.env.local scripts/regression/avetablering-demo-ab.live.mts
//       före-läge och torrkörning (avtal, enhet, organisation). Skriver ingenting.
//   npx tsx --env-file=.env --env-file=.env.local scripts/regression/avetablering-demo-ab.live.mts --kor
//       säger upp Demo AB:s avtal på riktigt, kontrollerar avetableringen, de
//       borttagna ärendena och schemana, tilläggens kontroller, ångrar och
//       kontrollerar att allt är som före. Exitkod 1 vid avvikelse.
//
// Tilläggens kontroller (Christian 2026-12-09): tillägg som är betalda längre
// än avtalet kontrolleras med schemats frekvens fram till sin avetablering.
// Provet visar kontrollerna i torrkörningen och kontrollerar att inga läggs ut
// när tilläggen är betalda till samma dag som avtalet (eller saknas).
//
// Skickar ingenting externt: inga mejl, SMS, Fortnox- eller Oneflow-anrop.
// Teknikeraviseringar som databasen köar för ärendena (technician_booking_notifications)
// markeras direkt som failed med en förklaring, så att cronen aldrig skickar dem.
// Planerade fakturor rörs inte (webben tar bort dem i ett eget steg efter
// serverns svar, och ångra återskapar dem inte, så provet hoppar över det).
// Kvar efter provet: händelser i avtalsloggen, journalraden i
// contract_terminations (markerad ångrad) och avetableringsärendena med status
// Borttaget (ärenden raderas aldrig).
//
// Avbryter om kunden inte är markerad som testkund (is_test_customer).

process.env.TZ = 'Europe/Stockholm'

import { createClient } from '@supabase/supabase-js'
import {
  applyTermination,
  planTermination,
  undoTermination,
  type Actor,
  type TerminationPlan,
} from '../../api/_lib/avetablering'

const KOR = process.argv.includes('--kor')
const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Saknar VITE_SUPABASE_URL/SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY. Kör med --env-file=.env --env-file=.env.local')
  process.exit(2)
}
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const actor: Actor = { userId: null, name: 'Testskript avetablering', isAdmin: true }

function rad(t: string) {
  console.log(t)
}

async function q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(`${what}: ${error.message}`)
  return (data ?? ([] as unknown)) as T
}

// ─── Läge ───

interface Snapshot {
  customer: Record<string, unknown>
  contracts: Record<string, unknown>[]
  sites: Record<string, unknown>[]
  parts: Record<string, unknown>[]
  schedules: Record<string, unknown>[]
  cases: Record<string, unknown>[]
  sessions: Record<string, unknown>[]
  stations: Record<string, unknown>[]
}

async function snapshot(customerId: string): Promise<Snapshot> {
  const customer = await q<Record<string, unknown>>(
    sb.from('customers').select('id, company_name, terminated_at, effective_end_date, termination_reason, billing_active, contract_status').eq('id', customerId).single(),
    'kund'
  )
  const contracts = await q<Record<string, unknown>[]>(
    sb.from('contracts').select('id, status, type, terminated_at, effective_end_date, termination_reason, billing_active, contract_start_date, contract_end_date, notice_period_months, decommission_fee').eq('customer_id', customerId).order('id'),
    'avtal'
  )
  const contractIds = contracts.map((c) => c.id as string)
  const sites = contractIds.length
    ? await q<Record<string, unknown>[]>(sb.from('contract_sites').select('id, contract_id, customer_id, active_from, active_to, part_id, service_mode').in('contract_id', contractIds).order('id'), 'omfattning')
    : []
  const parts = contractIds.length
    ? await q<Record<string, unknown>[]>(sb.from('contract_parts').select('id, contract_id, pricing_model, unit_price, active_to').in('contract_id', contractIds).order('id'), 'delar')
    : []
  const schedules = await q<Record<string, unknown>[]>(sb.from('recurring_schedules').select('id, status, contract_id, generated_until, technician_id').eq('customer_id', customerId).order('id'), 'scheman')
  const cases = await q<Record<string, unknown>[]>(
    sb.from('cases').select('id, case_number, status, service_type, scheduled_start, scheduled_end, primary_technician_id, contract_id').eq('customer_id', customerId).order('id').range(0, 4999),
    'ärenden'
  )
  const sessions = await q<Record<string, unknown>[]>(
    sb.from('station_inspection_sessions').select('id, case_id, status, scheduled_at').eq('customer_id', customerId).order('id').range(0, 4999),
    'kontrollbesök'
  )
  const eq = await q<Record<string, unknown>[]>(sb.from('equipment_placements').select('id, status, is_addon').eq('customer_id', customerId).order('id'), 'stationer ute')
  const plans = await q<{ id: string }[]>(sb.from('floor_plans').select('id').eq('customer_id', customerId), 'planritningar')
  const ins = plans.length
    ? await q<Record<string, unknown>[]>(sb.from('indoor_stations').select('id, status, is_addon').in('floor_plan_id', plans.map((p) => p.id)).order('id'), 'stationer inne')
    : []
  return { customer, contracts, sites, parts, schedules, cases, sessions, stations: [...eq.map((s) => ({ ...s, inne: false })), ...ins.map((s) => ({ ...s, inne: true }))] }
}

function printSnapshot(s: Snapshot, today: string) {
  rad(`Kund: ${s.customer.company_name} (${s.customer.id}), contract_status ${s.customer.contract_status}, uppsagd ${s.customer.terminated_at ?? 'nej'}`)
  for (const c of s.contracts) rad(`  Avtal ${c.id} ${c.type}/${c.status} start ${c.contract_start_date ?? '-'} slut ${c.contract_end_date ?? '-'} uppsägningstid ${c.notice_period_months ?? '-'} mån, uppsagt ${c.terminated_at ?? 'nej'}, avgift ${c.decommission_fee}`)
  rad(`  Enheter i omfattningen: ${s.sites.map((x) => `${x.customer_id}${x.active_to ? ` (t.o.m. ${x.active_to})` : ''}`).join(', ') || 'inga rader'}`)
  rad(`  Scheman: ${s.schedules.map((x) => `${String(x.id).slice(0, 8)} ${x.status}`).join(', ') || 'inga'}`)
  const aktiva = s.stations.filter((x) => x.status === 'active' || x.status === 'damaged')
  rad(`  Aktiva stationer: ${aktiva.filter((x) => !x.is_addon).length} avtal (${aktiva.filter((x) => !x.is_addon && x.inne).length} inne), ${aktiva.filter((x) => x.is_addon).length} tillägg`)
  const framtid = s.cases.filter((c) => String(c.scheduled_start ?? '') >= today && !['Avslutat', 'Borttaget'].includes(String(c.status)))
  rad(`  Framtida öppna ärenden: ${framtid.length}`)
  for (const c of framtid.sort((a, b) => String(a.scheduled_start).localeCompare(String(b.scheduled_start)))) {
    rad(`    ${c.case_number} ${c.service_type} ${String(c.scheduled_start).slice(0, 16)} ${c.status}`)
  }
}

function printPlan(rubrik: string, p: TerminationPlan) {
  rad(`\n=== Torrkörning: ${rubrik} ===`)
  if (p.blocked) rad(`  SPÄRRAD: ${p.blocked}`)
  for (const t of p.targets) {
    rad(`  ${t.label}: sista dag ${t.lastDay}${t.lastNoticeDay ? `, sista uppsägningsdag ${t.lastNoticeDay}${t.renewalDue ? ' (passerad, förlängt ett år)' : ''}` : ''}`)
    rad(`    enheter: ${t.units.map((u) => u.name).join(', ')}`)
  }
  rad(`  Avetableringar: ${p.decommissions.length}`)
  for (const d of p.decommissions) {
    rad(`    ${d.unitName}: ${d.startIso} till ${d.endIso.slice(11, 16)}, tekniker ${d.technicianName ?? 'ingen'}${d.conflictFree ? '' : ' (KROCK)'}, ${d.includesContractStations ? `${d.contractStationCount} avtalsstationer` : 'bara tillägg'}, ${d.addonStations.length} tillägg, pris ${d.price} kr${d.addonsPaidThrough ? `, tillägg betalda t.o.m. ${d.addonsPaidThrough}` : ''}`)
  }
  rad(`  Ärenden som tas bort: ${p.casesRemoved.length}`)
  for (const c of p.casesRemoved) rad(`    ${c.case_number} ${c.service_type} ${c.day} ${c.status}`)
  rad(`  Ärenden som ligger kvar för tilläggen: ${p.casesKeptForAddons.length}`)
  for (const c of p.casesKeptForAddons) rad(`    ${c.case_number} ${c.service_type} ${c.day}`)
  const controls = p.addonControls ?? []
  rad(`  Kontroller som läggs ut för tilläggen: ${controls.length}`)
  for (const c of controls) rad(`    ${c.unitName}: ${c.startIso.slice(0, 16)}, ${c.addonStations.length} tillägg betalda t.o.m. ${c.paidThrough}, schema ${c.scheduleId.slice(0, 8)}${c.conflictWarning ? ' (KROCK)' : ''}`)
  rad(`  Scheman som pausas: ${p.schedulesPaused.length}`)
  if (p.site) {
    rad(`  Enheten: ${p.site.allowed ? 'kan sägas upp' : `kan inte sägas upp (${p.site.reason})`}, premien ${p.site.premiumChangePerYear === 0 ? 'påverkas inte' : `${p.site.premiumBefore} → ${p.site.premiumAfter} kr/år från ${p.site.effectiveFrom}`}${p.site.endsPart ? ', delen avslutas' : ''}`)
  }
  for (const w of p.warnings) rad(`  Obs: ${w}`)
}

/** Köade teknikeraviseringar för kundens ärenden skickas aldrig från provet. */
async function tystaAviseringar(customerId: string, sinceIso: string) {
  const ids = (await q<{ id: string }[]>(sb.from('cases').select('id').eq('customer_id', customerId).range(0, 4999), 'ärenden')).map((c) => c.id)
  if (ids.length === 0) return 0
  let n = 0
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb
      .from('technician_booking_notifications')
      .update({ status: 'failed', error_message: 'Testkörning avetablering (Demo AB): skickas inte' })
      .in('case_id', ids.slice(i, i + 100))
      .eq('status', 'pending')
      .gte('created_at', sinceIso)
      .select('id')
    if (error) throw new Error(`Kunde inte tysta aviseringar: ${error.message}`)
    n += (data ?? []).length
  }
  return n
}

function byId(rows: Record<string, unknown>[]) {
  return new Map(rows.map((r) => [String(r.id), r]))
}

/** Jämför före och efter fält för fält. Nya rader är bara tillåtna som avetableringar med status Borttaget. */
function compare(before: Snapshot, after: Snapshot, decommIds: Set<string>, decommSessionIds: Set<string>, controlIds: Set<string> = new Set()): string[] {
  const diffs: string[] = []
  const cmpRows = (name: string, a: Record<string, unknown>[], b: Record<string, unknown>[], allowNew: (r: Record<string, unknown>) => string | null) => {
    const am = byId(a)
    const bm = byId(b)
    for (const [id, ra] of am) {
      const rb = bm.get(id)
      if (!rb) {
        diffs.push(`${name} ${id} saknas efter ångra`)
        continue
      }
      for (const k of Object.keys(ra)) {
        if (JSON.stringify(ra[k]) !== JSON.stringify(rb[k])) diffs.push(`${name} ${id}: ${k} ${JSON.stringify(ra[k])} → ${JSON.stringify(rb[k])}`)
      }
    }
    for (const [id, rb] of bm) {
      if (am.has(id)) continue
      const why = allowNew(rb)
      if (why) diffs.push(`${name} ${id} är ny: ${why}`)
    }
  }
  for (const k of Object.keys(before.customer)) {
    if (JSON.stringify(before.customer[k]) !== JSON.stringify(after.customer[k])) diffs.push(`kund: ${k} ${JSON.stringify(before.customer[k])} → ${JSON.stringify(after.customer[k])}`)
  }
  cmpRows('avtal', before.contracts, after.contracts, () => 'oväntat avtal')
  cmpRows('omfattning', before.sites, after.sites, () => 'oväntad omfattningsrad')
  cmpRows('del', before.parts, after.parts, () => 'oväntad del')
  cmpRows('schema', before.schedules, after.schedules, () => 'oväntat schema')
  cmpRows('ärende', before.cases, after.cases, (r) =>
    decommIds.has(String(r.id)) || controlIds.has(String(r.id))
      ? (r.status === 'Borttaget' ? null : `${decommIds.has(String(r.id)) ? 'avetableringen' : 'kontrollen för tilläggen'} har status ${r.status}, väntat Borttaget`)
      : 'oväntat ärende'
  )
  cmpRows('kontrollbesök', before.sessions, after.sessions, (r) =>
    decommSessionIds.has(String(r.id)) || controlIds.has(String(r.case_id))
      ? (r.status === 'cancelled' ? null : `kontrollbesöket ${r.id} har status ${r.status}, väntat cancelled`)
      : 'oväntat kontrollbesök'
  )
  cmpRows('station', before.stations, after.stations, () => 'oväntad station')
  return diffs
}

// ─── Körning ───

async function main() {
  const customers = await q<{ id: string; company_name: string; is_test_customer: boolean | null }[]>(
    sb.from('customers').select('id, company_name, is_test_customer').eq('company_name', 'Demo AB'),
    'Demo AB'
  )
  if (customers.length !== 1) throw new Error(`Hittade ${customers.length} kunder med namnet Demo AB, väntade en`)
  const demo = customers[0]
  if (!demo.is_test_customer) throw new Error('Demo AB är inte markerad som testkund. Avbryter.')

  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  rad(`=== Före-läge ${today} ===`)
  const before = await snapshot(demo.id)
  printSnapshot(before, today)

  const live = before.contracts.filter((c) => c.type === 'contract' && (c.status === 'active' || c.status === 'signed') && !c.terminated_at)
  if (live.length !== 1) throw new Error(`Demo AB har ${live.length} löpande avtal, väntade ett`)
  const contractId = String(live[0].id)

  const plan = await planTermination(sb, { kind: 'contract', contractId }, { actor })
  printPlan('säg upp avtalet', plan)
  const site = before.sites.find((s) => !s.active_to)
  if (site) printPlan('säg upp enheten', await planTermination(sb, { kind: 'site', contractId, siteCustomerId: String(site.customer_id) }, { actor }))
  printPlan('säg upp organisationen', await planTermination(sb, { kind: 'organization', customerIds: [demo.id] }, { actor }))

  // Torrkörningen får inte ha skrivit något
  const afterDry = await snapshot(demo.id)
  const dryDiffs = compare(before, afterDry, new Set(), new Set())
  if (dryDiffs.length > 0) {
    rad('\nFEL: torrkörningen ändrade data:')
    dryDiffs.forEach((d) => rad(`  ${d}`))
    process.exit(1)
  }
  rad('\nTorrkörningen skrev ingenting.')

  // Tilläggens kontroller: bara när tillägg är betalda längre än avtalet
  const senare = plan.decommissions.filter((d) => !d.includesContractStations && d.addonsPaidThrough && d.addonsPaidThrough > plan.lastDay)
  const kontroller = plan.addonControls ?? []
  if (senare.length === 0) {
    if (kontroller.length > 0) {
      rad(`FEL: tilläggen löper inte längre än avtalet men ${kontroller.length} kontroller skulle läggas ut`)
      process.exit(1)
    }
    rad('Tilläggen är betalda till samma dag som avtalet (eller saknas): inga extra kontroller läggs ut. OK')
  } else {
    const sista = senare.reduce((m, d) => (d.addonsPaidThrough! > m ? d.addonsPaidThrough! : m), plan.lastDay)
    const utanfor = kontroller.filter((k) => k.date <= plan.lastDay || k.date > sista)
    if (utanfor.length > 0) {
      rad(`FEL: ${utanfor.length} kontroller för tilläggen ligger utanför ${plan.lastDay} till ${sista}`)
      process.exit(1)
    }
    rad(`Tilläggen löper till ${sista}: ${kontroller.length} kontroller läggs ut, alla efter sista dagen och senast ${sista}. OK`)
  }

  if (!KOR) {
    rad('Kör med --kor för att säga upp, kontrollera och ångra på riktigt.')
    return
  }
  if (plan.blocked) throw new Error(`Uppsägningen är spärrad: ${plan.blocked}`)

  rad('\n=== Skarp uppsägning ===')
  const start = new Date(Date.now() - 5_000).toISOString()
  const res = await applyTermination(sb, { kind: 'contract', contractId }, { reason: 'Testkörning avetablering (Demo AB), ångras direkt', actor })
  rad(`  Tystade aviseringar: ${await tystaAviseringar(demo.id, start)}`)
  rad(`  Uppsägning ${res.terminationId}: ${res.createdDecommissions.length} avetablering, ${res.removedCases} ärenden borttagna, ${res.pausedSchedules} scheman pausade`)
  res.warnings.forEach((w) => rad(`  Obs: ${w}`))

  const fel: string[] = []
  const mid = await snapshot(demo.id)
  const c = mid.contracts.find((x) => x.id === contractId)
  if (c?.effective_end_date !== plan.lastDay) fel.push(`avtalets sista dag ${c?.effective_end_date}, väntat ${plan.lastDay}`)
  if (!c?.terminated_at) fel.push('avtalet är inte uppsagt')
  const decommIds = new Set(res.createdDecommissions.map((d) => d.caseId))
  for (const d of plan.decommissions) {
    const hit = mid.cases.find((x) => decommIds.has(String(x.id)) && String(x.scheduled_start).slice(0, 10) === d.date)
    if (!hit) fel.push(`avetableringen ${d.date} saknas`)
    else if (hit.service_type !== 'decommission' || hit.status !== 'Bokad') fel.push(`avetableringen ${hit.case_number} har ${hit.service_type}/${hit.status}`)
    else rad(`  Avetablering ${hit.case_number} ${String(hit.scheduled_start).slice(0, 16)} OK`)
  }
  const decommSessions = mid.sessions.filter((s) => decommIds.has(String(s.case_id)))
  if (decommSessions.length !== decommIds.size) fel.push(`${decommSessions.length} kontrollbesök för ${decommIds.size} avetableringar`)
  const lines = decommIds.size
    ? await q<{ id: string; service_id: string; total_price: number }[]>(sb.from('case_billing_items').select('id, service_id, total_price').in('case_id', [...decommIds]), 'tjänst 133')
    : []
  const withContract = plan.decommissions.filter((d) => d.includesContractStations).length
  if (lines.filter((l) => l.service_id === '1cff4587-fac6-4d65-923a-3d310e0b924a').length !== withContract) fel.push(`tjänst 133 finns på ${lines.length} av ${withContract} avetableringar`)
  for (const r of plan.casesRemoved) {
    const x = mid.cases.find((y) => y.id === r.id)
    if (x?.status !== 'Borttaget') fel.push(`${r.case_number} har status ${x?.status}, väntat Borttaget`)
    const s = mid.sessions.find((y) => y.case_id === r.id)
    if (s && s.status !== 'cancelled') fel.push(`kontrollbesöket för ${r.case_number} har status ${s.status}`)
  }
  const controlIds = new Set(res.addonControlCaseIds ?? [])
  if (controlIds.size !== (plan.addonControls ?? []).length) fel.push(`${controlIds.size} kontroller för tilläggen utlagda, väntat ${(plan.addonControls ?? []).length}`)
  for (const id of controlIds) {
    const x = mid.cases.find((y) => y.id === id)
    const s = mid.sessions.find((y) => y.case_id === id)
    if (x?.status !== 'Bokad') fel.push(`kontrollen för tilläggen ${x?.case_number ?? id} har status ${x?.status}`)
    if (!s || s.status !== 'scheduled') fel.push(`kontrollen för tilläggen ${x?.case_number ?? id} saknar bokat kontrollbesök`)
    else rad(`  Kontroll för tilläggen ${x?.case_number} ${String(x?.scheduled_start).slice(0, 16)} OK`)
  }
  for (const s of plan.schedulesPaused) {
    const x = mid.schedules.find((y) => y.id === s.id)
    if (x?.status !== 'paused') fel.push(`schemat ${s.id} har status ${x?.status}, väntat paused`)
  }
  const keptBefore = before.cases.filter((x) => !['Avslutat', 'Borttaget'].includes(String(x.status)) && !plan.casesRemoved.some((r) => r.id === x.id))
  for (const k of keptBefore) {
    const x = mid.cases.find((y) => y.id === k.id)
    if (x?.status !== k.status) fel.push(`${k.case_number} skulle ligga kvar men har status ${x?.status}`)
  }
  if (fel.length) fel.forEach((f) => rad(`  FEL: ${f}`))
  else rad('  Uppsägningen stämmer med torrkörningen.')

  rad('\n=== Ångra ===')
  const undoStart = new Date(Date.now() - 5_000).toISOString()
  const u = await undoTermination(sb, { contractId }, actor)
  rad(`  Tystade aviseringar: ${await tystaAviseringar(demo.id, undoStart)}`)
  rad(`  Ångrad: ${u.found ? 'ja' : 'NEJ'}, ${u.restoredCases} ärenden återställda, ${u.resumedSchedules} scheman återupptagna, ${u.removedDecommissions} avetableringar borttagna, ${u.removedAddonControls} kontroller för tilläggen borttagna`)
  u.warnings.forEach((w) => rad(`  Obs: ${w}`))

  const after = await snapshot(demo.id)
  const diffs = compare(before, after, decommIds, new Set(decommSessions.map((s) => String(s.id))), controlIds)
  if (diffs.length) {
    rad('  FEL: läget efter ångra skiljer sig från före-läget:')
    diffs.forEach((d) => rad(`    ${d}`))
  } else rad('  Allt är återställt som i före-läget (avetableringarna och tilläggens kontroller ligger kvar som Borttaget).')

  if (fel.length || diffs.length || !u.found) process.exit(1)
}

main().catch((e) => {
  console.error('Avbrutet:', e instanceof Error ? e.message : e)
  process.exit(1)
})
