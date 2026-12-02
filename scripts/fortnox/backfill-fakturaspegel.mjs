// Engångsfyllning av fakturaspegeln fortnox_fakturor från 2026-02-02 (sidan Försäljning och marknad).
// Samma kod som nattjobbet api/cron/fortnox-fakturaspegel.ts (api/_lib/fortnoxFakturaspegel.ts, laddas med jiti).
// Bara läsning i Fortnox. Ungefär 0,22 s per faktura (Fortnox tillåter 25 anrop per 5 s).
//
// Kör från repots rot:
//   node --env-file=.env scripts/fortnox/backfill-fakturaspegel.mjs [--fran ÅÅÅÅ-MM-DD] [--klassa] [--torr]
//
// Kräver SUPABASE_URL (eller VITE_SUPABASE_URL) och SUPABASE_SERVICE_ROLE_KEY i miljön.
// Fortnox-token läses ur fortnox_tokens (förnyas var tionde minut av sync-fortnox-customers-incremental).
// --klassa: kör forsaljning_klassa() efteråt. --torr: listar bara fakturorna, sparar ingenting.
// Sätter inte nattjobbets vattenstämpel om den redan finns; finns ingen sätts den till starttiden.
import { createJiti } from 'jiti'
import { createClient } from '@supabase/supabase-js'

const jiti = createJiti(import.meta.url)
const lib = await jiti.import('../../api/_lib/fortnoxFakturaspegel.ts')

const arg = (namn) => {
  const i = process.argv.indexOf(`--${namn}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
const fran = arg('fran') ?? lib.FORTNOX_HISTORIK_START
if (!/^\d{4}-\d{2}-\d{2}$/.test(fran)) {
  console.error('--fran ska vara ett datum ÅÅÅÅ-MM-DD')
  process.exit(1)
}

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const nyckel = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
if (!url || !nyckel) {
  console.error('SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY saknas i miljön (kör med --env-file=.env).')
  process.exit(1)
}
const supabase = createClient(url, nyckel, { auth: { persistSession: false } })

const { data: tok, error: tokFel } = await supabase
  .from('fortnox_tokens')
  .select('access_token, expires_at')
  .order('updated_at', { ascending: false })
  .limit(1)
  .maybeSingle()
if (tokFel || !tok) {
  console.error('Ingen Fortnox-token:', tokFel?.message ?? 'tabellen är tom')
  process.exit(1)
}
const kvarMin = (new Date(tok.expires_at).getTime() - Date.now()) / 60000
if (kvarMin < 2) {
  console.error(`Fortnox-token har gått ut (${tok.expires_at}). Vänta tills sync-fortnox-customers-incremental förnyat den och kör igen.`)
  process.exit(1)
}

const start = new Date()
if (process.argv.includes('--torr')) {
  const lasare = lib.skapaFortnoxLasare(tok.access_token)
  const lista = await lib.listaFakturor(lasare, { fran })
  console.log(`Torrkörning: ${lista.length} fakturor från ${fran}, inget sparat.`)
  process.exit(0)
}

console.log(`Speglar alla fakturor från ${fran} ...`)
const res = await lib.speglaFakturor({ supabase, token: tok.access_token, fran, logg: (r) => console.log(r) })
console.log('Klart:', res)

const { data: lage } = await supabase.from('fortnox_fakturaspegel_lage').select('vattenstampel').eq('id', 1).maybeSingle()
const uppd = { senaste_korning: start.toISOString(), senaste_lage: 'success', senaste_fel: null, uppdaterad_at: new Date().toISOString() }
if (!lage?.vattenstampel && fran <= lib.FORTNOX_HISTORIK_START) uppd.vattenstampel = start.toISOString()
await supabase.from('fortnox_fakturaspegel_lage').update(uppd).eq('id', 1)

if (process.argv.includes('--klassa')) {
  const { data, error } = await supabase.rpc('forsaljning_klassa')
  if (error) {
    console.error('Klassningen misslyckades:', error.message)
    process.exit(1)
  }
  console.log('Klassning:', data)
}
