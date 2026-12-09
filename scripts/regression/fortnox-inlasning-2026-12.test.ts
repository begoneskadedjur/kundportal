// Inläsning av tolv tilläggsfakturor som skapats för hand i Fortnox 2026
// (FEV 5004, WBAB 5007, MaserFrakt 3558) som historik i portalen.
//
// Skriver ALDRIG till Fortnox: fakturan hämtas bara (GET via portalens proxy).
// Skriver till portalens databas bara med SKARPT=1, och då via portalens egen
// kodväg ContractInvoiceImportService.importForPeriod (samma som "Koppla
// Fortnox-faktura" på avtalskartan och Fortnox-kontrollen i Planera fakturor,
// som gav F-746, F-747, F-949 och F-1067). Fakturan blir F-{nr}, invoice_type
// 'contract', contract_invoice_kind 'equipment', is_historical = true, med
// Fortnox rader (line_kind 'equipment_annual') och status efter Fortnox.
// importForPeriod skriver också en händelse i contract_events på avtalet.
//
// Körning (från repots rot):
//   Torrkörning, alla:        INLASNING=1 npx vitest run scripts/regression/fortnox-inlasning-2026-12.test.ts
//   Torrkörning, en faktura:  INLASNING=1 FAKTURA=744 npx vitest run scripts/regression/fortnox-inlasning-2026-12.test.ts
//   Skarpt, en faktura:       INLASNING=1 SKARPT=1 FAKTURA=744 npx vitest run scripts/regression/fortnox-inlasning-2026-12.test.ts
//   Skarpt, alla:             INLASNING=1 SKARPT=1 npx vitest run scripts/regression/fortnox-inlasning-2026-12.test.ts
// FAKTURA tar också en kommaseparerad lista (FAKTURA=648,744).
//
// Kör portalens klientkod inloggad som övningskontot (admin) mot den
// driftsatta sajtens API (relativa /api-anrop pekas om till BASE), som
// prisjustering-live.test.ts.
import { describe, it, vi } from 'vitest'

vi.mock('react-hot-toast', () => {
  const say = (kind: string) => (m: unknown) => { console.log(`[toast ${kind}] ${String(m)}`); return '' }
  const toast = Object.assign(say('info'), { success: say('ok'), error: say('fel'), loading: say('laddar'), dismiss: () => {}, custom: say('custom') })
  return { default: toast, toast, Toaster: () => null }
})
import { existsSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const RUN = process.env.INLASNING === '1'
const SKARPT = process.env.SKARPT === '1'
const VALDA = (process.env.FAKTURA ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const BASE = process.env.LIVE_BASE ?? 'https://kundportal.vercel.app'
const ADMIN_EMAIL = 'ovning.kontor@example.com'

// Kundrader (huvudkontoren, som F-643, F-642 och F-746 med flera)
const FEV = '9da6ff49-eaab-4bbe-a657-9c59ce8cfac7' // 5004
const WBAB = '67ffdb9f-ff14-450e-94ee-cf5095906d80' // 5007
const MASER = 'c41cdaba-672b-4c55-a454-0b314a0040b5' // 3558
const FALU = 'c67ae185-2dd8-47bf-a778-6448333fe070' // 5006

interface Jobb {
  nr: string
  kundnummer: string
  customerId: string
  contractId: string
  periodStart: string
  periodEnd: string
  /** Nettobelopp enligt hämtningen 2026-12-02, bara för varning vid avvikelse */
  forvantatNetto: number
  /** Varför avtal och period valts, och vad som är antagande */
  grund: string
}

// Perioder för årsfakturorna: täckningsraderna i addon_station_coverage
// (källa fortnox_manual, datasteg 17), tidigaste covered_from t.o.m. covered_to.
const JOBB: Jobb[] = [
  { nr: '648', kundnummer: '5004', customerId: FEV, contractId: '72818957-73cb-4860-9080-ebcde5351670', periodStart: '2026-07-09', periodEnd: '2027-06-29', forvantatNetto: 22156,
    grund: 'Avtal med referens 4019 (ÅVC). Period = täckningsraderna för 648.' },
  { nr: '744', kundnummer: '5004', customerId: FEV, contractId: 'bca4c235-e9ad-421d-9ef9-3a94550ac6be', periodStart: '2026-08-06', periodEnd: '2027-06-29', forvantatNetto: 46722,
    grund: 'Avtal med referens 3099 (reningsverken). Period = täckningsraderna för 744. 2 Aurocon och 2 ljusfällor finns bara i Fortnox.' },
  { nr: '745', kundnummer: '5004', customerId: FEV, contractId: 'ad96ab94-0246-4279-b9c3-0278ede0a2c3', periodStart: '2026-08-10', periodEnd: '2027-06-29', forvantatNetto: 7044,
    grund: 'Avtal med referens 5037 (KVV). Period = täckningsraderna för 745.' },
  { nr: '862', kundnummer: '5004', customerId: FEV, contractId: '7c1f0e59-a77d-4a87-a98b-bacdd689c4b9', periodStart: '2026-08-28', periodEnd: '2027-06-29', forvantatNetto: 7044,
    grund: 'Avtal med referens 8315 (huvudkontoret). Period = täckningsraderna för 862.' },
  { nr: '961', kundnummer: '5004', customerId: FEV, contractId: '72818957-73cb-4860-9080-ebcde5351670', periodStart: '2026-09-24', periodEnd: '2027-06-29', forvantatNetto: 7196,
    grund: 'Avtal med referens 4019 (ÅVC). Period = täckningsraderna för 961.' },
  { nr: '897', kundnummer: '5007', customerId: WBAB, contractId: 'c01e3ee6-23d0-41d2-bdce-a315857e0514', periodStart: '2026-09-02', periodEnd: '2027-06-29', forvantatNetto: 21132,
    grund: 'Avtal med referens YX301. ANTAGANDE: 7 av 9 stationer ligger på YX301-avtalet, 2 (Fredriksberg) på avtalet d86fbf4e. Period = täckningsraderna.' },
  { nr: '918', kundnummer: '5007', customerId: WBAB, contractId: 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9', periodStart: '2026-09-04', periodEnd: '2027-06-29', forvantatNetto: 29862,
    grund: 'Avtalet där alla täckningsrader för 918 (YX206-enheterna) ligger. Period = täckningsraderna.' },
  { nr: '928', kundnummer: '5007', customerId: WBAB, contractId: 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9', periodStart: '2026-09-14', periodEnd: '2027-06-29', forvantatNetto: 63758,
    grund: 'ANTAGANDE: avtalet där nästan alla täckningsrader för 928 ligger (1 station, Lyvicom, ligger på YX201-avtalet 5c00b63c). Period = tidigaste täckningsrad t.o.m. 2027-06-29.' },
  { nr: '896', kundnummer: '5007', customerId: WBAB, contractId: 'c01e3ee6-23d0-41d2-bdce-a315857e0514', periodStart: '2026-09-01', periodEnd: '2026-09-30', forvantatNetto: 9334,
    grund: 'Avtal med referens YX301 (Björnhyttan). ANTAGANDE: plåtstationerna gäller september (kalendermånaden för fakturadatum). Fakturan har också två saneringar (6 486 kr) som blir rader med samma radtyp.' },
  { nr: '980', kundnummer: '5007', customerId: WBAB, contractId: 'c01e3ee6-23d0-41d2-bdce-a315857e0514', periodStart: '2026-10-01', periodEnd: '2026-10-31', forvantatNetto: 2848,
    grund: 'Avtal med referens YX301 (Björnhyttan). ANTAGANDE: oktober (kalendermånaden för fakturadatum).' },
  { nr: '1257', kundnummer: '5007', customerId: WBAB, contractId: 'c01e3ee6-23d0-41d2-bdce-a315857e0514', periodStart: '2026-11-01', periodEnd: '2026-11-30', forvantatNetto: 2848,
    grund: 'Avtal med referens YX301 (Björnhyttan). ANTAGANDE: november (fakturadatum 2026-11-30). Kan vara december i förskott.' },
  { nr: '1214', kundnummer: '3558', customerId: MASER, contractId: '4c40f714-6174-45c1-8907-bf9fab7fdd99', periodStart: '2026-11-23', periodEnd: '2026-12-22', forvantatNetto: 980,
    grund: 'Samma avtal och mönster som F-949 och F-1067 (fakturadatum och en månad framåt). Periodslutet är ett antagande.' },
  // Tillagda 2026-12-09 efter Christians ja
  { nr: '946', kundnummer: '5006', customerId: FALU, contractId: '23a115e3-c492-486c-830a-976a454c4ea0', periodStart: '2026-09-23', periodEnd: '2027-09-22', forvantatNetto: 5760,
    grund: 'Falu kommun, avropsavtalet. Två Aurocon vid Lugnetgymnasiet (objekt 10071, 91MRO48), helt år från fakturadatum. Täckningsraderna (fortnox_document_number 946) kopplas till fakturan separat.' },
  { nr: '1282', kundnummer: '5007', customerId: WBAB, contractId: 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9', periodStart: '2026-11-01', periodEnd: '2026-11-30', forvantatNetto: 2848,
    grund: 'Plåtstationerna vid Björnhyttan (YX301), november. Samma kund och avtal som F-896, F-980 och F-1257 (YX301-avtalet c01e3ee6 är avslutat).' },
]

function envFile(path: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!existsSync(path)) return out
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

const show = (label: string, v: unknown) => console.log(`\n== ${label}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`)
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
const ore = (n: number) => Math.round(n * 100) / 100
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe.skipIf(!RUN)('inläsning av Fortnox-fakturor 2026-12', () => {
  it(SKARPT ? 'läser in (SKARPT)' : 'torrkörning', async () => {
    const env = { ...envFile('.env'), ...envFile('.env.local') }
    const service = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

    const okanda = VALDA.filter((v) => !JOBB.some((j) => j.nr === v))
    if (okanda.length) throw new Error(`Okänt fakturanummer i FAKTURA: ${okanda.join(', ')}. Tillåtna: ${JOBB.map((j) => j.nr).join(', ')}`)
    const jobb = VALDA.length ? JOBB.filter((j) => VALDA.includes(j.nr)) : JOBB

    // Webbläsarmiljö i miniatyr för klientkoden
    const store = new Map<string, string>()
    const g = globalThis as unknown as Record<string, unknown>
    if (!g.window) g.window = g
    if (!g.localStorage) {
      g.localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      }
    }
    const realFetch = globalThis.fetch
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === 'string' && input.startsWith('/api/')) {
        // Spärr: inget annat än GET mot Fortnox-proxyn
        if (input.startsWith('/api/fortnox/') && (init?.method ?? 'GET').toUpperCase() !== 'GET') {
          return Promise.reject(new Error(`Stoppat: ${init?.method} ${input} (skriptet skriver aldrig till Fortnox)`))
        }
        return realFetch(BASE + input, init)
      }
      return realFetch(input, init)
    }) as typeof fetch

    const { supabase } = await import('../../src/lib/supabase')
    const link = await service.auth.admin.generateLink({ type: 'magiclink', email: ADMIN_EMAIL })
    if (link.error) throw link.error
    const verified = await supabase.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' })
    if (verified.error) throw verified.error
    show('inloggad som', { email: verified.data.user?.email, läge: SKARPT ? 'SKARPT, skriver till portalen' : 'TORRKÖRNING, skriver ingenting', fakturor: jobb.map((j) => j.nr) })

    const { FortnoxService } = await import('../../src/services/fortnoxService')
    const { ContractInvoiceImportService } = await import('../../src/services/contractInvoiceImportService')

    const resultat: Array<{ nr: string; utfall: string }> = []

    try {
      for (const j of jobb) {
        const fel: string[] = []
        const varningar: string[] = []

        // 1. Finns fakturan redan i portalen?
        const { data: finns, error: fErr } = await service
          .from('invoices')
          .select('id, invoice_number, status, fortnox_document_number')
          .or(`invoice_number.eq.F-${j.nr},fortnox_document_number.eq.${j.nr}`)
        if (fErr) throw new Error(`Kunde inte kontrollera F-${j.nr}: ${fErr.message}`)
        if ((finns ?? []).length > 0) fel.push(`Finns redan i portalen: ${(finns ?? []).map((f) => `${f.invoice_number} (${f.status})`).join(', ')}`)

        // 2. Kund och avtal
        const { data: kund } = await service
          .from('customers')
          .select('id, company_name, organization_number, billing_email, contact_email, contact_phone, billing_address, contact_address, customer_number')
          .eq('id', j.customerId)
          .maybeSingle()
        const { data: avtal } = await service
          .from('contracts')
          .select('id, customer_id, status, invoice_reference, contract_start_date, contract_end_date')
          .eq('id', j.contractId)
          .maybeSingle()
        if (!kund) fel.push(`Kunden ${j.customerId} finns inte`)
        else if (String(kund.customer_number ?? '') !== j.kundnummer) fel.push(`Kundnumret är ${kund.customer_number}, väntat ${j.kundnummer}`)
        if (!avtal) fel.push(`Avtalet ${j.contractId} finns inte`)
        else if (avtal.customer_id !== j.customerId) fel.push('Avtalet hör inte till kunden')
        if (j.periodEnd < j.periodStart) fel.push('Perioden är ogiltig')

        // 3. Färskt från Fortnox (bara GET)
        let d: Record<string, unknown> | null = null
        try {
          d = (await FortnoxService.getInvoice(j.nr)) as unknown as Record<string, unknown>
        } catch (err) {
          fel.push(`Kunde inte hämta Fortnox ${j.nr}: ${err instanceof Error ? err.message : String(err)}`)
        }
        await pause(300)

        if (d) {
          const rader = ((d.InvoiceRows as Array<Record<string, unknown>>) ?? [])
          const net = ore(num(d.Net))
          const radsumma = ore(rader.reduce((s, r) => s + num(r.Total), 0))
          if (String(d.CustomerNumber ?? '') !== j.kundnummer) fel.push(`Fortnox kundnummer ${d.CustomerNumber}, väntat ${j.kundnummer}`)
          if (d.Cancelled === true) fel.push('Makulerad i Fortnox')
          if (d.Credit === true || String(d.Credit) === 'true') fel.push('Kreditfaktura i Fortnox')
          if (Math.abs(radsumma - net) >= 0.5) fel.push(`Raderna summerar ${radsumma} kr men fakturan är ${net} kr netto`)
          if (net <= 0) fel.push(`Nettobeloppet är ${net} kr`)
          if (Math.abs(net - j.forvantatNetto) >= 0.5) varningar.push(`Netto ${net} kr skiljer sig från hämtningen 2026-12-02 (${j.forvantatNetto} kr)`)
          if (d.YourOrderNumber) varningar.push(`Ert ordernummer "${String(d.YourOrderNumber)}" sparas inte (portalens import sparar Er referens som märkning)`)

          // Samma beräkning som ContractInvoiceImportService.importForPeriod
          const balance = ore(num(d.Balance))
          const paid = num(d.Balance) === 0 && (d.Booked === true || d.Sent === true)
          const status = paid ? 'paid' : d.Sent ? 'sent' : d.Booked ? 'booked' : 'sent'
          const stamp = (x: unknown) => (x ? `${String(x)}T12:00:00+02:00` : null)
          const remarks = d.Remarks ? ` · ${String(d.Remarks).replace(/\s+/g, ' ').trim().slice(0, 200)}` : ''
          const faktura = {
            invoice_number: `F-${j.nr}`,
            invoice_type: 'contract',
            contract_invoice_kind: 'equipment',
            customer_id: j.customerId,
            customer_name: kund?.company_name ?? null,
            contract_id: j.contractId,
            is_consolidated: false,
            subtotal: ore(num(d.Net)),
            vat_amount: ore(num(d.TotalVAT)),
            total_amount: ore(num(d.Total)),
            status,
            requires_approval: false,
            billing_period_start: j.periodStart,
            billing_period_end: j.periodEnd,
            due_date: d.DueDate || null,
            sent_at: stamp(d.InvoiceDate),
            booked_at: d.Booked ? stamp(d.InvoiceDate) : null,
            paid_at: paid ? stamp(d.FinalPayDate ?? d.DueDate ?? d.InvoiceDate) : null,
            created_at: stamp(d.InvoiceDate),
            is_historical: true,
            fortnox_document_number: j.nr,
            balance_due: balance,
            invoice_marking: d.YourReference || null,
            marking_key: null,
            addon_billing_group_id: null,
            notes: `Importerad från Fortnox ${j.nr}. Tilläggsstationer utöver avtal, period ${j.periodStart} t.o.m. ${j.periodEnd}${remarks}`,
          }
          const fakturarader = rader
            .filter((r) => num(r.DeliveredQuantity) !== 0 || num(r.Total) !== 0)
            .map((r) => ({
              contract_id: j.contractId,
              line_kind: 'equipment_annual',
              article_code: r.ArticleNumber || null,
              article_name: String(r.Description || 'Årspremie').trim(),
              quantity: num(r.DeliveredQuantity) || 1,
              unit_price: num(r.Price),
              total_price: num(r.Total),
              vat_rate: num(r.VAT),
              discount_percent: num(r.Discount),
            }))
          const textrader = rader.filter((r) => !(num(r.DeliveredQuantity) !== 0 || num(r.Total) !== 0)).map((r) => String(r.Description ?? '').trim()).filter(Boolean)

          // Utkast som överlappar perioden på samma avtal (rörs inte av skriptet)
          const { data: overlapp } = await service
            .from('invoices')
            .select('invoice_number, contract_invoice_kind, billing_period_start, billing_period_end, status, subtotal')
            .eq('contract_id', j.contractId)
            .in('contract_invoice_kind', ['equipment', 'equipment_monthly', 'equipment_gap'])
            .neq('status', 'cancelled')
            .lte('billing_period_start', j.periodEnd)
            .gte('billing_period_end', j.periodStart)

          show(`Fortnox ${j.nr}: ${SKARPT && fel.length === 0 ? 'läses in' : fel.length ? 'VÄGRAS' : 'skulle läsas in'}`, {
            grund: j.grund,
            fortnox: {
              kundnummer: d.CustomerNumber, kund: d.CustomerName, fakturadatum: d.InvoiceDate, forfallodag: d.DueDate,
              netto: net, moms: d.TotalVAT, total: d.Total, saldo: d.Balance, slutbetald: d.FinalPayDate ?? null,
              skickad: d.Sent, bokford: d.Booked, makulerad: d.Cancelled, kredit: d.Credit ?? null,
              er_referens: d.YourReference ?? null, ert_ordernummer: d.YourOrderNumber ?? null,
            },
            faktura,
            fakturarader,
            textrader_som_inte_blir_rader: textrader,
            overlappande_fakturor_pa_avtalet: overlapp ?? [],
            varningar,
            fel,
          })
        } else {
          show(`Fortnox ${j.nr}: VÄGRAS`, { grund: j.grund, fel })
        }

        if (fel.length > 0) {
          resultat.push({ nr: j.nr, utfall: `vägrad: ${fel.join('; ')}` })
          continue
        }
        if (!SKARPT) {
          resultat.push({ nr: j.nr, utfall: 'torrkörning, inget skrivet' })
          continue
        }

        // 4. Skarpt: portalens egen import. Ingen replaceInvoiceId och inga
        // removeInvoiceIds, så inget utkast rörs.
        try {
          const r = await ContractInvoiceImportService.importForPeriod({
            fortnoxNumber: j.nr,
            customerId: j.customerId,
            contractId: j.contractId,
            kind: 'equipment',
            periodStart: j.periodStart,
            periodEnd: j.periodEnd,
            detail: d as never,
          })
          if (r.alreadyImported) throw new Error('importen rapporterar att fakturan redan fanns')
          resultat.push({ nr: j.nr, utfall: `inläst som ${r.invoiceNumber} (${r.invoiceId}), ${r.rows} rader, ${r.subtotal} kr exkl. moms` })
        } catch (err) {
          resultat.push({ nr: j.nr, utfall: `FEL vid inläsning: ${err instanceof Error ? err.message : String(err)}` })
        }
      }

      // 5. Läs tillbaka det som skapades
      if (SKARPT) {
        const nummer = jobb.map((j) => `F-${j.nr}`)
        const { data: inv } = await service
          .from('invoices')
          .select('id, invoice_number, invoice_type, contract_invoice_kind, customer_id, contract_id, is_consolidated, billing_period_start, billing_period_end, status, subtotal, vat_amount, total_amount, is_historical, fortnox_document_number, invoice_marking, marking_key, created_at, sent_at, booked_at, paid_at, due_date, balance_due, notes')
          .in('invoice_number', nummer)
          .order('invoice_number')
        const ids = (inv ?? []).map((i) => i.id as string)
        const { data: items } = ids.length
          ? await service.from('invoice_items').select('invoice_id, line_kind, article_code, article_name, quantity, unit_price, total_price, contract_id').in('invoice_id', ids)
          : { data: [] as Array<Record<string, unknown>> }
        const { data: events } = await service
          .from('contract_events')
          .select('id, contract_id, title, detail, created_at')
          .in('contract_id', [...new Set(jobb.map((j) => j.contractId))])
          .ilike('title', 'Fortnox % kopplad till perioden %')
          .gte('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString())
        show('tillbakaläst: fakturor', inv ?? [])
        show('tillbakaläst: rader', items ?? [])
        show('tillbakaläst: avtalshändelser senaste timmen', events ?? [])
      }
      show('sammanfattning', resultat)
    } finally {
      await supabase.auth.signOut({ scope: 'local' })
      globalThis.fetch = realFetch
    }
  }, 300_000)
})
