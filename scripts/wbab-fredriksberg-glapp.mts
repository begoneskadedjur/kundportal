// WBAB Fredriksberg, plåtstation 4 (21b9800d): glappfaktura från utsättningen
// 2026-09-04 till 2027-06-29 som utkast, med appens egen väg
// (ContractInvoiceGenerator.planForContract / createGapInvoicesNow).
// Christian sa ja 2026-12-09.
//
// Körning (service role ur .env, vite-node för import.meta.env):
//   set -a; . ./.env; set +a
//   VITE_SUPABASE_URL=$SUPABASE_URL VITE_SUPABASE_ANON_KEY=$SUPABASE_SERVICE_ROLE_KEY \
//     npx vite-node scripts/wbab-fredriksberg-glapp.mts -- --mode=plan|apply
//
// plan:  torrkörning med skrivspärr (bara GET och läsande RPC:er), skriver planen
// apply: createGapInvoicesNow(avtalet), bara nya glappfakturor skapas
process.env.TZ = 'Europe/Stockholm'

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3)
const MODE = arg('mode') ?? 'plan'
const CONTRACT = 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9'
const STATION = '21b9800d-81b9-44b6-a110-b92cc8a0e3bc'

;(globalThis as { window?: unknown }).window ??= { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } }

let blocked = 0
if (MODE === 'plan') {
  const ALLOWED_RPC = new Set(['contract_addon_ledger', 'invoice_marking_split_ready', 'addon_gap_candidates'])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const rpc = /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(url)?.[1]
    if (method === 'GET' || method === 'HEAD' || (rpc && ALLOWED_RPC.has(rpc))) return realFetch(input, init)
    blocked++
    throw new Error(`skrivspärr: ${method} ${url}`)
  }) as typeof fetch
}

const { ContractInvoiceGenerator } = await import('/src/services/contractInvoiceGenerator.ts')

if (MODE === 'plan') {
  const plan = await ContractInvoiceGenerator.planForContract(CONTRACT)
  const rows = plan.entries.map((e) => ({
    kind: e.kind,
    action: e.action,
    period: e.planned ? `${e.planned.periodStart}..${e.planned.periodEnd}` : null,
    invoiceDate: e.planned?.invoiceDate ?? null,
    subtotal: e.planned?.subtotal ?? null,
    marking: e.marking ?? null,
    caseId: e.caseId ?? null,
    existing: e.existingId ?? null,
    reason: e.reason ?? null,
    rows: (e.rows ?? []).map((r) => ({
      text: `${r.quantity} x ${r.unit_price} = ${r.total_price} | ${r.article_name}`,
      from: (r as { period_from?: string | null }).period_from ?? null,
      to: (r as { period_to?: string | null }).period_to ?? null,
      stations: (r as { station_ids?: string[] | null }).station_ids ?? null,
    })),
  }))
  console.log(JSON.stringify({ summary: plan.summary, entries: rows }, null, 1))
  const gaps = plan.entries.filter((e) => e.kind === 'equipment_gap' && e.action === 'create')
  const onlyStation = gaps.every((g) =>
    (g.rows ?? []).every((r) => {
      const ids = (r as { station_ids?: string[] | null }).station_ids ?? []
      return ids.length === 1 && ids[0] === STATION
    })
  )
  console.log(`glapp att skapa: ${gaps.length}, bara station 4: ${onlyStation}, stoppade skrivningar: ${blocked}`)
} else if (MODE === 'apply') {
  const res = await ContractInvoiceGenerator.createGapInvoicesNow(CONTRACT)
  console.log(JSON.stringify(res, null, 1))
}
