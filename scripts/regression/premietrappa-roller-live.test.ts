// Rollprov av premietrappans behörighet mot PROD, genom PostgREST som riktiga
// inloggade övningskonton (RLS gäller). Skriver teststeg långt fram i tiden på
// Demo AB och tar bort dem igen som admin. Körs bara med LIVE_ROLLER=1:
//   LIVE_ROLLER=1 STEG=1 npx vitest run scripts/regression/premietrappa-roller-live.test.ts
// STEG=1 efter migrationens steg 1, STEG=2 efter steg 2 (bara admin ändrar och tar bort),
// STEG=3 efter 20261202_manuell_indexering_admin.sql (bara admin lägger andra steg än
// startsteg direkt; Fortnox-kopplingens indexsteg via premium_add_fortnox_index_step).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const LIVE = process.env.LIVE_ROLLER === '1'
const STEG = Number(process.env.STEG ?? '1')
const CONTRACT = '758f3ef0-7359-416e-8976-2222fa1ddb2d' // Demo AB
const NOTE = 'rolltest premietrappa'

const ROLES: Array<{ key: string; email: string; office: boolean; admin: boolean }> = [
  { key: 'admin', email: 'ovning.kontor@example.com', office: true, admin: true },
  { key: 'koordinator', email: 'ovning.koordinator@example.com', office: true, admin: false },
  { key: 'tekniker', email: 'ovning.tekniker@example.com', office: false, admin: false },
  { key: 'kund', email: 'ovning.saluhallen@example.com', office: false, admin: false },
]

function envFile(path: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

describe.skipIf(!LIVE)('premietrappans behörighet per roll', () => {
  it(`steg ${STEG}`, async () => {
    const env = { ...envFile('.env'), ...envFile('.env.local') }
    const service = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    const login = async (email: string): Promise<SupabaseClient> => {
      const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
      const link = await service.auth.admin.generateLink({ type: 'magiclink', email })
      if (link.error) throw link.error
      const v = await c.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' })
      if (v.error) throw v.error
      return c
    }
    const clients = new Map<string, SupabaseClient>()
    for (const r of ROLES) clients.set(r.key, await login(r.email))
    const admin = clients.get('admin')!

    const { count: base } = await service.from('contract_premium_events').select('id', { count: 'exact', head: true }).eq('contract_id', CONTRACT)
    const rows: string[] = []
    let fel = 0
    const check = (role: string, action: string, got: string, exp: string) => {
      if (got !== exp) fel++
      rows.push(`${role.padEnd(12)} ${action.padEnd(16)} faktiskt ${got.padEnd(22)} förväntat ${exp.padEnd(22)} ${got === exp ? 'OK' : 'FEL'}`)
    }
    // Ändra och ta bort: steg 1 kontoret, steg 2 bara admin
    const mayWrite = (r: (typeof ROLES)[number]) => (STEG === 1 ? r.office : r.admin)
    // Nya steg utom start: steg 1 och 2 kontoret, steg 3 bara admin
    const mayAddStep = (r: (typeof ROLES)[number]) => (STEG >= 3 ? r.admin : r.office)

    try {
      // Ett teststeg som admin lägger, som de andra försöker ändra
      const seed = await admin.from('contract_premium_events')
        .insert({ contract_id: CONTRACT, effective_from: '2035-01-01', annual_value: 30000, event_type: 'step_up', source: 'rolltest', note: NOTE })
        .select('id').single()
      if (seed.error) throw new Error('admin kunde inte lägga teststeget: ' + seed.error.message)
      const seedId = seed.data.id as string

      let month = 2
      for (const r of ROLES) {
        const c = clients.get(r.key)!
        const read = await c.from('contract_premium_events').select('id', { count: 'exact', head: true }).eq('contract_id', CONTRACT)
        // Kontoret ser stegen (antalet växer under provet), övriga ser inga
        check(r.key, 'läsa', (read.count ?? 0) > 0 ? 'ser steg' : '0', r.office ? 'ser steg' : '0')

        const d1 = `2035-${String(month++).padStart(2, '0')}-01`
        const ins = await c.from('contract_premium_events')
          .insert({ contract_id: CONTRACT, effective_from: d1, annual_value: 30100, event_type: 'indexation', source: 'rolltest', percent: 1, note: NOTE }).select('id')
        check(r.key, 'ny indexering', ins.error ? `ERR ${ins.error.code}` : `OK ${ins.data?.length ?? 0}`, mayAddStep(r) ? 'OK 1' : 'ERR 42501')

        const d3 = `2036-${String(month).padStart(2, '0')}-01`
        const up = await c.from('contract_premium_events')
          .insert({ contract_id: CONTRACT, effective_from: d3, annual_value: 30300, event_type: 'step_up', source: 'rolltest', note: NOTE }).select('id')
        check(r.key, 'ny upptrappning', up.error ? `ERR ${up.error.code}` : `OK ${up.data?.length ?? 0}`, mayAddStep(r) ? 'OK 1' : 'ERR 42501')

        const d4 = `2037-${String(month).padStart(2, '0')}-01`
        const st = await c.from('contract_premium_events')
          .insert({ contract_id: CONTRACT, effective_from: d4, annual_value: 30400, event_type: 'start', source: 'rolltest', note: NOTE }).select('id')
        check(r.key, 'nytt startsteg', st.error ? `ERR ${st.error.code}` : `OK ${st.data?.length ?? 0}`, r.office ? 'OK 1' : 'ERR 42501')

        if (STEG >= 3) {
          // Fortnox-kopplingens väg: ett nummer som inte är kopplat ger 22023 för kontoret (släppt förbi behörigheten)
          const fx = await c.rpc('premium_add_fortnox_index_step', {
            p_contract_id: CONTRACT, p_effective_from: '2038-01-01', p_annual_value: 30500,
            p_fortnox_number: 'rolltest-0', p_note: NOTE, p_created_by: null,
          })
          check(r.key, 'rpc fortnox-index', fx.error ? `ERR ${fx.error.code}` : 'OK', r.office ? 'ERR 22023' : 'ERR 42501')
        }

        const d2 = `2035-${String(month++).padStart(2, '0')}-01`
        const adj = await c.from('contract_premium_events')
          .insert({ contract_id: CONTRACT, effective_from: d2, annual_value: 30200, event_type: 'adjustment', source: 'rolltest', note: NOTE }).select('id')
        check(r.key, 'ny korrigering', adj.error ? `ERR ${adj.error.code}` : `OK ${adj.data?.length ?? 0}`, r.admin ? 'OK 1' : 'ERR 42501')

        const upd = await c.from('contract_premium_events').update({ annual_value: 30001 }).eq('id', seedId).select('id')
        check(r.key, 'ändra steg', upd.error ? `ERR ${upd.error.code}` : `OK ${upd.data?.length ?? 0}`, mayWrite(r) ? 'OK 1' : 'OK 0')

        // Funktionerna: 0 kr och samma avtal ändrar ingenting, men visar om behörigheten släpper igenom
        const add = await c.rpc('premium_add_addition_step', { p_contract_id: CONTRACT, p_add: 0, p_note: NOTE, p_effective_from: '2035-12-01' })
        const addGot = add.error ? (add.error.code === '42501' ? 'ERR 42501' : `släppt (${add.error.message.slice(0, 12)})`) : 'OK'
        check(r.key, 'rpc tillägg', addGot, r.office ? 'släppt (Tillägget må)' : 'ERR 42501')
        const mv = await c.rpc('premium_events_move', { p_from: CONTRACT, p_to: CONTRACT })
        check(r.key, 'rpc flytt', mv.error ? `ERR ${mv.error.code}` : `OK ${mv.data}`, r.office ? 'OK 0' : 'ERR 42501')

        if (!r.admin) {
          const del = await c.from('contract_premium_events').delete().eq('id', seedId).select('id')
          check(r.key, 'ta bort steg', del.error ? `ERR ${del.error.code}` : `OK ${del.data?.length ?? 0}`, mayWrite(r) ? 'OK 1' : 'OK 0')
          if ((del.data?.length ?? 0) > 0) {
            // Koordinatorn fick ta bort det (steg 1): lägg tillbaka för nästa roll
            await admin.from('contract_premium_events')
              .insert({ id: seedId, contract_id: CONTRACT, effective_from: '2035-01-01', annual_value: 30000, event_type: 'step_up', source: 'rolltest', note: NOTE })
          }
        }
      }
    } finally {
      // Städa: admin tar bort alla teststeg
      const del = await admin.from('contract_premium_events').delete().eq('contract_id', CONTRACT).eq('note', NOTE).select('id')
      rows.push(`\nStädat: admin tog bort ${del.data?.length ?? 0} teststeg${del.error ? ' FEL: ' + del.error.message : ''}`)
      const { count: after } = await service.from('contract_premium_events').select('id', { count: 'exact', head: true }).eq('contract_id', CONTRACT)
      rows.push(`Steg på Demo AB före ${base}, efter ${after}`)
      if (after !== base) fel++
    }
    console.log(`\n== Rollprov steg ${STEG}\n${rows.join('\n')}\nAntal FEL: ${fel}`)
    expect(fel).toBe(0)
  }, 180_000)
})
