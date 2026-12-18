// Koppla avtalsfakturor som skickats manuellt från Fortnox till portalens utkast (2026-12-18).
//
// Utkastet behåller sitt INV-nummer och blir exakt som en faktura portalen själv skickat:
// fortnox_document_number sätts, belopp och rader blir Fortnox-fakturans, och status, saldo
// och förfallodag sätts med samma regel som Fortnox-webhooken (src/shared/fortnoxInvoiceSync.ts).
// Därefter uppdaterar webhooken betalstatusen som för alla andra fakturor.
// Har premien höjts läggs steget i premietrappan (prisjusteringen) och avtalets kommande
// utkast räknas om med samma rutin som nattjobbet (src/shared/contractDraftSyncRunner.ts).
//
// Bara läsning i Fortnox. Torrkörning som standard, --kor skriver.
//   node --env-file=.env scripts/fortnox/koppla-manuella-avtalsfakturor.mjs [--kor]
import { createJiti } from 'jiti'
import { createClient } from '@supabase/supabase-js'

const jiti = createJiti(import.meta.url)
const sync = await jiti.import('../../src/shared/fortnoxInvoiceSync.ts')
const runner = await jiti.import('../../src/shared/contractDraftSyncRunner.ts')

const KOR = process.argv.includes('--kor')
const FORTNOX_API = 'https://api.fortnox.se/3'

// Premiesteg: index = nytt indexsteg från periodstart, rattaIndex = befintligt indexsteg får
// Fortnox belopp, andring = prisändring från datumet (månadsavtal: månadsbelopp x 12).
// Körda 2026-12-18 (omgång 1): INV-202610-13136 ← 1261 (index), INV-202610-0040 ← 1263 (rattaIndex),
// INV-202610-13171 ← 1280 (andring 2026-10-04, 1 063 kr/mån).
// Omgång 2 (2026-12-18, beslut Christian):
//   INV-202611-0054 indexeras 3 % till 17 924. INV-202610-0001: premien är det fakturerade beloppet.
//   INV-202612-0033: kunden har sagt upp avtalet, 1295 krediterad helt med 1317, ersatt av 1318 för
//   2026-12-15 t.o.m. 2027-05-14. Kredit = noteringen på den krediterade fakturan (portalens sätt).
// periodSlut: fakturans period slutar tidigare än utkastets. kreditNot: notering på en
// redan makulerad faktura (fakturanummer → text).
const KOPPLINGAR = [
  {
    inv: 'INV-202611-0054',
    fortnox: '1124',
    premie: { typ: 'index', procent: 3, text: 'Indexerat 3 % enligt Fortnox 1124 (17 402 → 17 924 kr/år)' },
  },
  {
    inv: 'INV-202610-0001',
    fortnox: '1107',
    premie: { typ: 'andring', fran: '2026-11-14', text: 'Årspremien är det fakturerade beloppet enligt Fortnox 1107 (beslut Christian 2026-12-18). Tätningsarbetet ingick i första årets 9 090 kr' },
  },
  {
    inv: 'INV-202612-0033',
    fortnox: '1318',
    periodSlut: '2027-05-14',
    premie: null,
    kreditNot: {
      'INV-202609-0358': 'Krediterad i sin helhet i Fortnox med kreditfaktura 1317 (2026-12-09) och ersatt av Fortnox 1318 (INV-202612-0033) för 2026-12-15 t.o.m. 2027-05-14. Kunden har sagt upp avtalet.',
    },
  },
]

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const nyckel = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
if (!url || !nyckel) {
  console.error('SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY saknas (kör med --env-file=.env).')
  process.exit(1)
}
const sb = createClient(url, nyckel, { auth: { persistSession: false } })

const { data: tok } = await sb.from('fortnox_tokens').select('access_token, expires_at').order('updated_at', { ascending: false }).limit(1).maybeSingle()
if (!tok || new Date(tok.expires_at).getTime() - Date.now() < 120000) {
  console.error('Ingen giltig Fortnox-token. Vänta på sync-fortnox-customers-incremental och kör igen.')
  process.exit(1)
}
const hamta = async (nr) => {
  const r = await fetch(`${FORTNOX_API}/invoices/${nr}`, { headers: { Authorization: `Bearer ${tok.access_token}`, Accept: 'application/json' } })
  if (!r.ok) throw new Error(`Fortnox ${nr}: ${r.status}`)
  return (await r.json()).Invoice
}

const tal = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
const ore = (n) => Math.round(n * 100) / 100
const kl12 = (d) => (d ? `${d}T12:00:00+01:00` : null)
const idag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
const kr = (n) => n.toLocaleString('sv-SE', { maximumFractionDigits: 2 })

let fel = 0
for (const k of KOPPLINGAR) {
  console.log(`\n=== ${k.inv} ← Fortnox ${k.fortnox}`)
  try {
    const { data: inv, error } = await sb
      .from('invoices')
      .select('id, invoice_number, status, fortnox_document_number, contract_id, customer_id, subtotal, notes, invoice_marking, billing_period_start, billing_period_end, invoice_items(id, line_kind, article_code, article_name, quantity, unit_price, total_price, vat_rate)')
      .eq('invoice_number', k.inv)
      .single()
    if (error || !inv) throw new Error(`Hittar inte ${k.inv}: ${error?.message}`)
    if (inv.fortnox_document_number) throw new Error(`Redan kopplad till Fortnox ${inv.fortnox_document_number}`)
    if (!['draft', 'pending_approval', 'ready'].includes(inv.status)) throw new Error(`Status ${inv.status}, rörs inte`)

    const { data: kund } = await sb.from('customers').select('customer_number').eq('id', inv.customer_id).single()
    const fx = await hamta(k.fortnox)
    if (fx.Cancelled) throw new Error('Fortnox-fakturan är makulerad')
    if (String(fx.CustomerNumber) !== String(kund?.customer_number)) throw new Error(`Kundnummer skiljer: Fortnox ${fx.CustomerNumber}, portalen ${kund?.customer_number}`)
    const { data: dubbel } = await sb.from('invoices').select('invoice_number').eq('fortnox_document_number', k.fortnox)
    if ((dubbel ?? []).length > 0) throw new Error(`Fortnox ${k.fortnox} är redan kopplad till ${dubbel.map((d) => d.invoice_number).join(', ')}`)

    // Kreditfaktura (samma som webhooken)
    let creditInvoiceTotal = null
    const kredit = sync.fortnoxCreditReference(fx)
    if (kredit) creditInvoiceTotal = tal((await hamta(kredit)).Total)
    const beslut = sync.decideFortnoxInvoiceSync(fx, { rotRutClaimStatus: null, creditInvoiceTotal })

    // Raderna: Fortnox prissatta rader. Textrader (0 kr) blir anmärkning.
    const prisRader = (fx.InvoiceRows ?? []).filter((r) => tal(r.Total) !== 0)
    const textRader = (fx.InvoiceRows ?? []).filter((r) => tal(r.Total) === 0 && (r.Description ?? '').trim()).map((r) => r.Description.trim())
    const portalRader = inv.invoice_items ?? []
    if (prisRader.length !== 1 || portalRader.length !== 1) {
      throw new Error(`Radantal skiljer (Fortnox ${prisRader.length}, portalen ${portalRader.length}); koppla för hand`)
    }
    const fr = prisRader[0]
    const moms = tal(fr.VAT)
    const ink = fx.VATIncluded === true
    const aPris = ore(ink ? tal(fr.Price) / (1 + moms / 100) : tal(fr.Price))
    const radSumma = ore(ink ? tal(fr.Total) / (1 + moms / 100) : tal(fr.Total))
    const netto = ore(tal(fx.Net))
    const radUppdatering = {
      article_code: fr.ArticleNumber || portalRader[0].article_code,
      article_name: (fr.Description || portalRader[0].article_name).trim(),
      quantity: tal(fr.DeliveredQuantity) || 1,
      unit_price: aPris,
      total_price: radSumma,
      vat_rate: moms,
      discount_percent: tal(fr.Discount),
    }

    if (k.periodSlut && k.periodSlut >= inv.billing_period_end) throw new Error('periodSlut ska vara före utkastets periodslut')
    const status = beslut.status ?? 'draft'
    const fakturadag = kl12(fx.InvoiceDate)
    const uppdatering = {
      fortnox_document_number: String(fx.DocumentNumber),
      subtotal: netto,
      vat_amount: ore(tal(fx.TotalVAT)),
      total_amount: ore(tal(fx.Total)),
      status,
      requires_approval: false,
      approved_at: fakturadag,
      approved_by_name: 'Fakturerad manuellt i Fortnox',
      invoice_marking: fx.YourReference || inv.invoice_marking,
      booked_at: fx.Booked ? fakturadag : null,
      sent_at: fx.Sent || status === 'sent' || status === 'paid' || status === 'overdue' ? fakturadag : null,
      paid_at: status === 'paid' ? beslut.timestamp ?? kl12(fx.FinalPayDate) : null,
      overdue_at: status === 'overdue' ? beslut.timestamp : null,
      ...sync.fortnoxMirrorFields(beslut),
      ...(k.periodSlut ? { billing_period_end: k.periodSlut } : {}),
      notes: [
        inv.notes,
        `Skickad manuellt från Fortnox ${fx.DocumentNumber} ${fx.InvoiceDate} och kopplad ${idag} (${kr(inv.subtotal)} kr i utkastet, ${kr(netto)} kr i Fortnox).`,
        textRader.length ? `Fakturatext: ${textRader.join(' · ')}` : null,
      ].filter(Boolean).join(' · '),
    }

    console.log(`  Utkast ${kr(inv.subtotal)} kr → ${kr(netto)} kr exkl. moms, status ${inv.status} → ${status}, saldo ${uppdatering.balance_due ?? '?'}, förfaller ${uppdatering.due_date ?? fx.DueDate}`)
    console.log(`  Rad: "${portalRader[0].article_name}" ${kr(tal(portalRader[0].total_price))} → "${radUppdatering.article_name}" ${kr(radSumma)} (art ${radUppdatering.article_code})`)

    // Premietrappan
    let steg = null
    const { data: avtal } = await sb.from('contracts').select('id, billing_frequency, annual_value').eq('id', inv.contract_id).single()
    const { data: trappaFore } = await sb.from('contract_premium_events').select('*').eq('contract_id', inv.contract_id).order('effective_from')
    const gammal = tal(avtal.annual_value)
    if (!k.premie) {
      // Ingen ändring av premien
    } else if (k.premie.typ === 'index') {
      if (avtal.billing_frequency !== 'annual') throw new Error('Indexsteg bara på årsavtal')
      const ny = Math.round(netto)
      steg = { slag: 'nytt', rad: { contract_id: avtal.id, effective_from: inv.billing_period_start, annual_value: ny, event_type: 'indexation', source: 'index', percent: k.premie.procent ?? ore((ny / gammal - 1) * 100), note: k.premie.text ?? `Indexerat belopp enligt Fortnox ${fx.DocumentNumber}` } }
    } else if (k.premie.typ === 'rattaIndex') {
      const befintligt = (trappaFore ?? []).find((s) => s.event_type === 'indexation' && s.effective_from === inv.billing_period_start)
      if (!befintligt) throw new Error('Inget indexsteg att rätta')
      const fore = (trappaFore ?? []).filter((s) => s.effective_from < befintligt.effective_from).pop()
      const ny = Math.round(netto)
      steg = { slag: 'ratta', id: befintligt.id, rad: { annual_value: ny, percent: fore ? ore((ny / tal(fore.annual_value) - 1) * 100) : null, note: `${befintligt.note ?? 'Indexering'}. Rättad ${idag} till beloppet i Fortnox ${fx.DocumentNumber}` }, fran: tal(befintligt.annual_value) }
    } else if (k.premie.typ === 'andring') {
      const ny = Math.round(k.premie.manadsvis ? netto * 12 : netto)
      steg = { slag: 'nytt', rad: { contract_id: avtal.id, effective_from: k.premie.fran, annual_value: ny, event_type: 'adjustment', source: 'karta', percent: ore((ny / gammal - 1) * 100), note: k.premie.text } }
    }
    if (steg?.slag === 'nytt') console.log(`  Premietrappan: nytt ${steg.rad.event_type}-steg från ${steg.rad.effective_from}: ${kr(gammal)} → ${kr(steg.rad.annual_value)} kr/år (${kr(steg.rad.percent)} %)`)
    if (steg?.slag === 'ratta') console.log(`  Premietrappan: indexsteget ${inv.billing_period_start} ${kr(steg.fran)} → ${kr(steg.rad.annual_value)} kr/år (${kr(steg.rad.percent)} %)`)

    if (k.periodSlut) console.log(`  Period: ${inv.billing_period_start} t.o.m. ${inv.billing_period_end} → t.o.m. ${k.periodSlut}`)
    for (const [nr, text] of Object.entries(k.kreditNot ?? {})) {
      const { data: kr0 } = await sb.from('invoices').select('id, status, notes, fortnox_document_number').eq('invoice_number', nr).single()
      if (!kr0 || kr0.status !== 'cancelled') throw new Error(`${nr} är inte makulerad i portalen`)
      console.log(`  ${nr} (Fortnox ${kr0.fortnox_document_number}, makulerad): notering "${text}"`)
      if (KOR && !(kr0.notes ?? '').includes(text)) {
        const { error: nErr } = await sb.from('invoices').update({ notes: [kr0.notes, text].filter(Boolean).join(' · ') }).eq('id', kr0.id)
        if (nErr) throw new Error(`Noteringen på ${nr}: ${nErr.message}`)
      }
    }

    if (!KOR) {
      // Utkasten som skulle räknas om (trappan i minnet går inte att visa här; körs skarpt efter steget)
      console.log('  Torrkörning: inget sparat.')
      continue
    }

    const { error: uErr } = await sb.from('invoices').update(uppdatering).eq('id', inv.id).is('fortnox_document_number', null)
    if (uErr) throw new Error(`Fakturan: ${uErr.message}`)
    const { error: rErr } = await sb.from('invoice_items').update(radUppdatering).eq('id', portalRader[0].id)
    if (rErr) throw new Error(`Raden: ${rErr.message}`)

    if (steg?.slag === 'nytt') {
      const { error: sErr } = await sb.from('contract_premium_events').insert({ ...steg.rad, created_by: 'Fortnox-koppling', first_invoice_id: inv.id })
      if (sErr) throw new Error(`Premiesteget: ${sErr.message}`)
    } else if (steg?.slag === 'ratta') {
      const { error: sErr } = await sb.from('contract_premium_events').update(steg.rad).eq('id', steg.id)
      if (sErr) throw new Error(`Premiesteget: ${sErr.message}`)
    }

    await sb.from('contract_events').insert({
      contract_id: avtal.id,
      event_type: 'billing',
      title: `Fortnox ${fx.DocumentNumber} kopplad till ${inv.invoice_number}`,
      detail: `Skickad manuellt från Fortnox ${fx.InvoiceDate} · ${kr(netto)} kr exkl. moms · ${status}${steg ? ` · premien ${kr(gammal)} → ${kr(steg.rad.annual_value)} kr/år` : ''}`,
      metadata: { fortnox_document_number: String(fx.DocumentNumber), invoice_id: inv.id },
      created_by_name: 'Fortnox-koppling',
    })

    // Kommande utkast i fas med den nya trappan (samma rutin som nattjobbet)
    const rapport = await runner.runDraftSync(sb, {
      contractIds: [avtal.id],
      today: idag,
      dryRun: false,
      includeStarted: true,
      baselineSteps: new Map([[avtal.id, trappaFore ?? []]]),
    })
    console.log(`  Utkast omräknade: ${rapport.updated.map((u) => `${u.invoiceNumber ?? u.invoiceId} ${kr(u.subtotalBefore)}→${kr(u.subtotalAfter ?? u.subtotalBefore)}`).join(', ') || 'inga'}; lämnade: ${rapport.left.map((l) => `${l.invoiceNumber ?? l.invoiceId} (${l.action})`).join(', ') || 'inga'}${rapport.errors.length ? `; fel: ${rapport.errors.map((e) => e.message).join(' | ')}` : ''}`)
    console.log('  Klart.')
  } catch (err) {
    fel++
    console.error(`  FEL: ${err instanceof Error ? err.message : err}`)
  }
}
console.log(`\n${KOR ? 'Skarp körning' : 'Torrkörning'} klar, ${fel} fel.`)
process.exit(fel ? 1 : 0)
