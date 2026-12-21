// Fortnox-fakturor som skickats direkt i Fortnox blir portalfakturor (kundkort 3, etapp 3, ändrad 2026-12-21).
//
// Regeln: src/shared/fortnoxFakturaSkapare.ts. Läsning och skrivning: api/_lib/fortnoxFakturaSkapare.ts
// (laddas med jiti, samma kod som nattsteget api/cron/fortnox-skapa-portalfakturor.ts).
//
// Torrkörning som standard: skriver ingenting i databasen, bara rapporten
//   docs/kundkort3/fortnox-skapa-torrkorning-<datum>.md och .csv
// med Fortnox-nummer, kundnummer, customer_id, belopp, föreslagen koppling och osäkerhet.
// Inga kundnamn, e-post eller org.nr i rapporten.
//
//   node --env-file=.env scripts/fortnox/skapa-portalfakturor.mjs [--fortnox] [--kor] [--med-osakra]
//
// --fortnox     Hämtar varje faktura i Fortnox (bara GET) och visar läget (betald, förfallen ...).
// --kor         Skapar fakturorna. BARA efter Christians ja. Kräver giltig Fortnox-token.
// --med-osakra  Tar med förslag med hög osäkerhet i körningen (annars bara ingen och låg).
import { createJiti } from 'jiti'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const jiti = createJiti(import.meta.url)
const lib = await jiti.import('../../api/_lib/fortnoxFakturaSkapare.ts')
const spegel = await jiti.import('../../api/_lib/fortnoxFakturaspegel.ts')
const regel = await jiti.import('../../src/shared/fortnoxFakturaSkapare.ts')

const KOR = process.argv.includes('--kor')
const MED_OSAKRA = process.argv.includes('--med-osakra')
const FORTNOX = KOR || process.argv.includes('--fortnox')

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const nyckel = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
if (!url || !nyckel) {
  console.error('SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY saknas (kör med --env-file=.env).')
  process.exit(1)
}
const sb = createClient(url, nyckel, { auth: { persistSession: false } })

let lasare = null
if (FORTNOX) {
  const { data: tok } = await sb.from('fortnox_tokens').select('access_token, expires_at').order('updated_at', { ascending: false }).limit(1).maybeSingle()
  const kvarMin = tok ? (new Date(tok.expires_at).getTime() - Date.now()) / 60000 : -1
  if (!tok || kvarMin < 2) {
    console.error('Ingen giltig Fortnox-token. Vänta tills sync-fortnox-customers-incremental förnyat den och kör igen.')
    process.exit(1)
  }
  lasare = spegel.skapaFortnoxLasare(tok.access_token)
}

const { forslag, spegelHamtad } = await lib.foreslaPortalfakturor(sb)
console.log(`${forslag.length} Fortnox-fakturor saknas i portalen för kunder i portalen.`)

// Fortnox-läget per faktura (bara GET)
const lage = new Map()
if (lasare && !KOR) {
  for (const f of forslag) {
    try {
      const l = await lib.hamtaFortnoxLage(lasare, f.dokumentnummer)
      lage.set(f.dokumentnummer, l?.status ?? 'utkast')
    } catch (err) {
      lage.set(f.dokumentnummer, `fel: ${err instanceof Error ? err.message.slice(0, 60) : err}`)
    }
  }
}

if (KOR) {
  console.log(`Skapar fakturorna${MED_OSAKRA ? ' (även hög osäkerhet)' : ''} ...`)
  const res = await lib.skrivPortalfakturor(sb, forslag, { lasare, medOsakra: MED_OSAKRA, logg: (r) => console.log(r) })
  const antal = (u) => res.filter((r) => r.utfall === u).length
  console.log(`Klart: ${antal('skapad')} skapade, ${antal('finns_redan')} fanns redan, ${antal('hoppad')} hoppade, ${antal('fel')} fel.`)
  for (const r of res.filter((x) => x.utfall === 'fel')) console.log(`  ${r.dokumentnummer}: ${r.fel}`)
  process.exit(antal('fel') > 0 ? 1 : 0)
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

const idag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date())
const kr = (n) => new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n).replace(/−/g, '-')
const sum = (l) => l.reduce((s, f) => s + f.netto, 0)
const KOPPLING = {
  avtal: 'Avtal och period',
  tillagg: 'Merförsäljning (tillägg)',
  merforsaljning: 'Merförsäljning',
  kredit: 'Kreditfaktura',
  kredit_via_original: 'Kredit via originalet',
}
const ATGARD = { skapa: 'Skapas', koppla_utkast: 'Koppla utkast', hoppa_over: 'Skapas inte' }
const OSAKER = { ingen: 'Säker', lag: 'Låg', hog: 'Hög' }

const rad = (f) => {
  const koppling =
    f.koppling === 'avtal'
      ? `Avtal ${f.contract_id}, ${f.period_start} t.o.m. ${f.period_end}`
      : f.koppling === 'kredit' && f.invoice?.invoice_type === 'contract'
        ? `Kredit på avtal ${f.contract_id}, ${f.period_start ?? ''} t.o.m. ${f.period_end ?? ''}`
        : KOPPLING[f.koppling] + (f.contract_id ? `, avtal ${f.contract_id}` : '')
  return {
    fortnox: f.dokumentnummer,
    datum: f.fakturadatum,
    kundnummer: f.kundnummer,
    customer_id: f.customer_id,
    enhet: f.enhet ? 'ja' : '',
    netto: f.netto,
    kredit: f.kredit ? 'ja' : '',
    atgard: ATGARD[f.atgard],
    koppling,
    utkast: f.utkast ?? '',
    osakerhet: OSAKER[f.osakerhet],
    fortnox_lage: lage.get(f.dokumentnummer) ?? '',
    skal: f.skal.join('. '),
  }
}

const rader = forslag.map(rad)
const kolumner = Object.keys(rader[0] ?? { fortnox: '' })
const csvFalt = (v) => {
  const s = String(v ?? '')
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = [kolumner.join(';'), ...rader.map((r) => kolumner.map((k) => csvFalt(k === 'netto' ? String(r[k]).replace('.', ',') : r[k])).join(';'))].join('\n')

const grupp = (pred) => forslag.filter(pred)
const skapas = grupp((f) => f.atgard === 'skapa')
const skrivsDirekt = skapas.filter((f) => regel.skaSkrivas(f))
const tabell = (titel, lista) => `| ${titel} | ${lista.length} | ${kr(sum(lista))} |`

const md = `# Fortnox-fakturor som blir portalfakturor: torrkörning ${idag}

Kundkort 3, etapp 3 (ändrad 2026-12-21). Fortnox-fakturor för kunder i portalen som saknas i \`invoices\` skapas som vanliga portalfakturor (\`invoices\` + \`invoice_items\`, \`fortnox_document_number\` satt, status skickad, sedan betald, förfallen eller makulerad från Fortnox). Ingenting är skrivet. Körningen görs först efter Christians ja.

Spegeln \`fortnox_fakturor\` hämtades senast ${spegelHamtad ? spegelHamtad.slice(0, 16).replace('T', ' ') : 'okänt'} (UTC). Belopp exkl. moms. Bara kundnummer och portalens customer_id, inga namn.
${lage.size ? '\nKolumnen Fortnox visar läget i Fortnox i dag (hämtat med GET), som synken sätter direkt efter att fakturan skapats.\n' : ''}
## Sammanfattning

| Grupp | Antal | Netto kr |
|---|---:|---:|
${tabell('Alla saknade', forslag)}
${tabell('Skapas', skapas)}
${tabell('Varav skapas makulerade (krediterade i sin helhet, räknas inte)', skapas.filter((f) => f.invoice?.status === 'cancelled'))}
${tabell('Varav räknas som fakturerat i kundkortet', skapas.filter((f) => f.invoice?.status !== 'cancelled'))}
${tabell('Varav kopplas till avtal och period', skapas.filter((f) => f.koppling === 'avtal'))}
${tabell('Varav merförsäljning', skapas.filter((f) => f.koppling === 'merforsaljning' || f.koppling === 'tillagg'))}
${tabell('Varav kreditfakturor', skapas.filter((f) => f.koppling === 'kredit'))}
${tabell('Koppla befintligt utkast i stället', grupp((f) => f.atgard === 'koppla_utkast'))}
${tabell('Kredit som inte skapas (originalet blir makulerat)', grupp((f) => f.atgard === 'hoppa_over'))}
${tabell('Säker', grupp((f) => f.osakerhet === 'ingen'))}
${tabell('Låg osäkerhet', grupp((f) => f.osakerhet === 'lag'))}
${tabell('Hög osäkerhet (skapas inte utan beslut)', grupp((f) => f.osakerhet === 'hog'))}
${tabell('Skapas i körningen (säker och låg)', skrivsDirekt)}

## Vad körningen gör

1. Kontrollerar att Fortnox-numret inte redan finns i \`invoices\`.
2. Hämtar fakturan i Fortnox (GET): märkning, saldo och förfallodag.
3. Skapar fakturan som portalens egna: nästa INV-nummer i fakturadatumets månad, status skickad, fakturadatum som skickad och bokförd, \`created_from_fortnox_at\` satt. Raderna ur Fortnox (artikelnummer, text, antal, pris).
4. Sätter status som webhooken: betald, förfallen eller makulerad (helkrediterad). Därefter sköter webhooken och fortnox-sync statusen.
5. Avtal och period: premiefaktura med ett levande avtal och en period (ur fakturatexten eller avtalets period runt fakturadatumet) som inte redan är fakturerad. Annars merförsäljning på kunden. Finns ett utkast för perioden kopplas utkastet i stället (\`scripts/fortnox/koppla-manuella-avtalsfakturor.mjs\`), ingen ny faktura.
6. Krediter som portalen: helkrediterad faktura blir makulerad och krediten skapas inte. Delkredit, eller kredit mot en faktura som står kvar som betald i portalen, blir en kreditfaktura med negativt belopp (avtalets premie som justering, annars merförsäljning).

## Alla fakturor

| Fortnox | Datum | Kundnr | customer_id | Netto | Åtgärd | Koppling | Osäkerhet | ${lage.size ? 'Fortnox | ' : ''}Skäl |
|---|---|---|---|---:|---|---|---|${lage.size ? '---|' : ''}---|
${rader
  .map(
    (r) =>
      `| ${r.fortnox}${r.kredit ? ' (kredit)' : ''} | ${r.datum} | ${r.kundnummer}${r.enhet ? ' (enhet)' : ''} | ${r.customer_id} | ${kr(r.netto)} | ${r.atgard}${r.utkast ? ` ${r.utkast}` : ''} | ${r.koppling} | ${r.osakerhet} | ${lage.size ? `${r.fortnox_lage} | ` : ''}${r.skal.replace(/\|/g, '/')} |`
  )
  .join('\n')}
`

const rot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const bas = join(rot, 'docs', 'kundkort3', `fortnox-skapa-torrkorning-${idag}`)
writeFileSync(`${bas}.md`, md)
writeFileSync(`${bas}.csv`, '﻿' + csv)
console.log(`Rapport: ${bas}.md och .csv`)
console.log(`Skapas ${skapas.length} (${kr(sum(skapas))} kr), varav avtal ${skapas.filter((f) => f.koppling === 'avtal').length}. Hög osäkerhet ${grupp((f) => f.osakerhet === 'hog').length}.`)
