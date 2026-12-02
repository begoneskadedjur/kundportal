// Liveprov av prisjustering mot Demo AB. SKRIVER TILL PROD och till Fortnox.
// Körs bara med LIVE_PRISJUSTERING=1 och ett steg i STEG, till exempel:
//   LIVE_PRISJUSTERING=1 STEG=sync npx vitest run scripts/regression/prisjustering-live.test.ts
// Kör portalens egen klientkod, inloggad som övningskontot, mot den driftsatta
// sajtens API (relativa /api-anrop pekas om till BASE).
import { describe, it, expect, vi } from 'vitest'

// Toasterna ritar i webbläsaren: här skrivs de ut i stället.
vi.mock('react-hot-toast', () => {
  const say = (kind: string) => (m: unknown) => { console.log(`[toast ${kind}] ${String(m)}`); return '' }
  const toast = Object.assign(say('info'), { success: say('ok'), error: say('fel'), loading: say('laddar'), dismiss: () => {}, custom: say('custom') })
  return { default: toast, toast, Toaster: () => null }
})
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const LIVE = process.env.LIVE_PRISJUSTERING === '1'
const STEG = (process.env.STEG ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const BASE = process.env.LIVE_BASE ?? 'https://kundportal.vercel.app'
const ADMIN_EMAIL = 'ovning.kontor@example.com'
const CUSTOMER = '8e72048d-6152-4006-b032-baa729617e1e' // Demo AB
const CONTRACT = '758f3ef0-7359-416e-8976-2222fa1ddb2d'
const INVOICE = process.env.LIVE_INVOICE ?? '3e6ed777-a652-4ae8-9692-57e0f2bffbe3' // INV-202611-0165

function envFile(path: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

const show = (label: string, v: unknown) => console.log(`\n== ${label}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`)

describe.skipIf(!LIVE)('prisjustering live mot Demo AB', () => {
  it('kör valda steg', async () => {
    const env = envFile('.env')
    const service = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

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
      if (typeof input === 'string' && input.startsWith('/api/')) return realFetch(BASE + input, init)
      return realFetch(input, init)
    }) as typeof fetch

    const { supabase } = await import('../../src/lib/supabase')

    // Logga in som övningskontot (admin med rätt att godkänna fakturor)
    const link = await service.auth.admin.generateLink({ type: 'magiclink', email: ADMIN_EMAIL })
    if (link.error) throw link.error
    const verified = await supabase.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' })
    if (verified.error) throw verified.error
    const user = verified.data.user!
    show('inloggad som', { email: user.email, id: user.id })

    const { ContractIndexService } = await import('../../src/services/contractIndexService')
    const { ContractInvoiceGenerator } = await import('../../src/services/contractInvoiceGenerator')
    const { InvoiceService } = await import('../../src/services/invoiceService')
    const { FortnoxService } = await import('../../src/services/fortnoxService')
    const { sendInvoiceToFortnox } = await import('../../src/services/invoiceFortnoxSendService')

    const readInvoice = async () => {
      const { data: inv } = await service
        .from('invoices')
        .select('id, invoice_number, status, subtotal, vat_amount, total_amount, billing_period_start, billing_period_end, fortnox_document_number, requires_approval, approved_by_name')
        .eq('id', INVOICE)
        .maybeSingle()
      const { data: items } = await service
        .from('invoice_items')
        .select('line_kind, article_code, article_name, quantity, unit_price, total_price, created_at')
        .eq('invoice_id', INVOICE)
        .order('created_at')
      const { data: steps } = await service
        .from('contract_premium_events')
        .select('effective_from, event_type, annual_value, percent, source, index_reference, note, created_by')
        .eq('contract_id', CONTRACT)
        .order('effective_from')
      const { data: contract } = await service
        .from('contracts')
        .select('annual_value, index_mode, index_series, index_floor_percent, index_cap_percent, index_notify')
        .eq('id', CONTRACT)
        .maybeSingle()
      return { inv, items, steps, contract }
    }

    for (const steg of STEG) {
      if (steg === 'sync') {
        const r = await ContractIndexService.syncFromScbNow()
        show('sync-now', r)
        const { count } = await service.from('index_values').select('id', { count: 'exact', head: true })
        show('index_values rader', count)
      } else if (steg === 'settings') {
        const s = await ContractIndexService.saveSettings(CONTRACT, { index_mode: 'aki', index_series: 'AKI_ARB_N' })
        show('sparade inställningar', s)
        show('status', await ContractIndexService.getIndexationStatus(CONTRACT))
      } else if (steg === 'plan') {
        const plans = await ContractInvoiceGenerator.planCombinedForCustomer(CUSTOMER)
        const merged = ContractInvoiceGenerator.mergePlans(CUSTOMER, plans)
        show('plan, sammanfattning', merged.summary)
        show('plan, rader', merged.entries.filter((e) => e.action !== 'keep').map((e) => ({ action: e.action, kind: e.kind, period: e.planned ? [(e.planned as unknown as Record<string, unknown>).periodStart, (e.planned as unknown as Record<string, unknown>).periodEnd, (e.planned as unknown as Record<string, unknown>).amount] : null, existing: e.existingId, existingSubtotal: e.existingSubtotal, reason: e.reason, rows: e.rows?.map((r) => [r.line_kind, r.article_name, r.total_price]) })))
        show('virtuella indexsteg', merged.virtualIndexSteps ?? null)
      } else if (steg === 'apply') {
        show('apply', await ContractInvoiceGenerator.regenerateForCustomer(CUSTOMER))
      } else if (steg === 'check') {
        show('läge', await readInvoice())
        show('prisjustering i fakturamodalen', await ContractIndexService.getInvoicePriceAdjustment(INVOICE))
      } else if (steg === 'pricepreview') {
        show('förhandsbesked 18 000 kr', await ContractIndexService.previewInvoicePriceChange(INVOICE, 18000))
      } else if (steg === 'pricechange') {
        show('prisändring via fakturan', await ContractIndexService.changeInvoicePrice({ invoiceId: INVOICE, newPrice: 18000, reason: 'Liveprov av prisändring på avtalsfaktura' }))
      } else if (steg === 'correctpreview') {
        show('bekräftelse Korrigera pris', await ContractIndexService.correctionConfirmation(CONTRACT, Number(process.env.LIVE_PRIS ?? 17000), process.env.LIVE_FROM ?? '2027-01-01'))
      } else if (steg === 'correct') {
        show('Korrigera pris', await ContractIndexService.correctPrice({ contractId: CONTRACT, annualValue: Number(process.env.LIVE_PRIS ?? 17000), effectiveFrom: process.env.LIVE_FROM ?? '2027-01-01' }))
      } else if (steg === 'overview') {
        const o = await ContractIndexService.getOverview({})
        show('översikt', { counts: o.counts, countsText: o.countsText, years: o.years, premiumToday: o.premiumToday, latest: o.latest, lastFetched: o.lastFetched, upcoming: o.upcoming.slice(0, 8) })
      } else if (steg === 'kundgrupp') {
        // Företag Privat lokalt, serien 3500 till 3999 (Christians val 2026-12-01)
        const { data, error } = await supabase
          .from('customers')
          .update({ customer_group_id: '7106ba4c-2ca9-4663-8cfb-d8f02ed13d38' } as never)
          .eq('id', CUSTOMER)
          .select('id, company_name, customer_group_id, customer_number')
        if (error) throw error
        show('kundgrupp satt', data)
      } else if (steg === 'kund') {
        const { data } = await service.from('customers').select('company_name, customer_group_id, customer_number, organization_number').eq('id', CUSTOMER).maybeSingle()
        show('kunden', data)
      } else if (steg === 'approve') {
        show('godkänd', await InvoiceService.approveInvoice(INVOICE, user.id, 'Övning Kontor'))
      } else if (steg === 'send') {
        const log: string[] = []
        const r = await sendInvoiceToFortnox(INVOICE, {
          actor: { userId: user.id, name: 'Övning Kontor' },
          chosenCustomerNumber: process.env.LIVE_KUNDNR || undefined,
          forceNew: process.env.LIVE_FORCE_NEW === '1' || undefined,
          notify: {
            success: (m) => void log.push('OK: ' + m),
            error: (m) => void log.push('FEL: ' + m),
            info: (m) => void log.push('INFO: ' + m),
          },
        })
        show('skicka till Fortnox', { r, log })
      } else if (steg === 'fortnox') {
        const { inv } = await readInvoice()
        const doc = (inv as { fortnox_document_number?: string | null } | null)?.fortnox_document_number
        expect(doc, 'fakturan saknar Fortnox-nummer').toBeTruthy()
        const f = (await FortnoxService.getInvoice(doc!)) as unknown as Record<string, unknown>
        show('Fortnox-fakturan', {
          DocumentNumber: f.DocumentNumber, CustomerNumber: f.CustomerNumber, CustomerName: f.CustomerName,
          Net: f.Net, Total: f.Total, Booked: f.Booked, Cancelled: f.Cancelled, Sent: f.Sent,
          rows: ((f.InvoiceRows as Array<Record<string, unknown>>) ?? []).map((r) => ({ art: r.ArticleNumber, text: r.Description, antal: r.DeliveredQuantity, pris: r.Price, summa: r.Total })),
        })
      } else if (steg === 'cancel') {
        const { inv } = await readInvoice()
        const doc = (inv as { fortnox_document_number?: string | null } | null)?.fortnox_document_number
        expect(doc, 'fakturan saknar Fortnox-nummer').toBeTruthy()
        await FortnoxService.cancelInvoice(doc!)
        const f = (await FortnoxService.getInvoice(doc!)) as unknown as Record<string, unknown>
        show('makulerad i Fortnox', { DocumentNumber: f.DocumentNumber, Cancelled: f.Cancelled })
      } else {
        throw new Error(`Okänt steg: ${steg}`)
      }
    }
    await supabase.auth.signOut({ scope: 'local' })
    globalThis.fetch = realFetch
  }, 240_000)
})
