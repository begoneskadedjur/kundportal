// src/services/caseInvoicePriceService.ts
// "Spara nytt pris" för en ärendefaktura (privat/företag) som inte gått till
// Fortnox. Priset ändras där fakturan byggs ur, och allt som räknas ur samma
// rader följer med. Ingen egen räknelogik för faktura eller provision: stegen
// går via de funktioner ärendemodalen (EditCaseModal.handleSubmit) redan använder.
//
// Ordning:
//   1. Kontroller mot färska data (status, Fortnox-nummer, ROT/RUT, inaktuell
//      faktura, fast pris i kundens prislista). Inget skrivs om något stoppar.
//   2. case_billing_items: à-pris, rabatterat pris och radsumma (som prisrutan),
//      eller case_billing_overrides via CaseBillingService.setCustomPrice när
//      fakturan bär ett anpassat pris.
//   3. InvoiceService.regenerateInvoiceItems: fakturaraderna och fakturans
//      summor byggs om ur raderna. Samma faktura, samma nummer, samma status.
//      Går det fel återställs raderna i steg 2 och fakturan byggs om igen.
//   4. Ärendets pris (private_cases/business_cases.pris), bara om det stod på
//      det gamla beloppet.
//   5. Provision: ProvisionService.upsertPostsForVisits med samma underlag som
//      ärendemodalen. Poster som lämnat pending_invoice rörs aldrig.
//   6. Systemkommentar i ärendets kommunikation.
//
// Besökets intäkt (provisionsfördelningen) och statistiken läser
// case_billing_items direkt och följer med steg 2 utan egen skrivning.

import { supabase } from '../lib/supabase'
import { InvoiceService } from './invoiceService'
import { CaseBillingService } from './caseBillingService'
import { ProvisionService } from './provisionService'
import { PriceListService } from './priceListService'
import { VisitService } from './visitService'
import { createSystemComment } from './communicationService'
import { selectInvoiceableCaseRows, sumInvoiceableRows } from '../shared/caseInvoiceRows'
import {
  CUSTOM_PRICE_ROW_NAME,
  commissionPlanFromPosts,
  priceEditBlock,
  roundOre,
  rowAmounts,
} from '../shared/caseInvoicePriceEdit'
import { formatInvoiceAmount } from '../types/invoice'

export interface PriceChange {
  /** invoice_items.id */
  invoiceItemId: string
  /** Nytt à-pris exkl. moms */
  newUnitPrice: number
}

export type CommissionOutcome =
  | { status: 'updated' }
  | { status: 'none' }
  | { status: 'locked'; postStatus: string }
  | { status: 'failed'; message: string }

export interface PriceSaveResult {
  rows: Array<{ name: string; oldTotal: number; newTotal: number }>
  oldSubtotal: number
  newSubtotal: number
  customPriceUpdated: boolean
  /** true = ärendets pris ändrat, false = stod inte på det gamla beloppet, string = fel */
  casePris: boolean | string
  commission: CommissionOutcome
  commentLogged: boolean
}

type CbiRow = {
  id: string
  case_id: string
  case_type: string
  item_type: string
  service_id: string | null
  service_name: string | null
  article_name: string | null
  unit_price: number
  discounted_price: number | null
  total_price: number
  quantity: number
  discount_percent: number
  rot_rut_type: string | null
}

const kr = (n: number) => formatInvoiceAmount(n)

export class CaseInvoicePriceService {
  /** Fasta tjänstepriser i kundens prislista: de rader får inte ändras (som i prisrutan). */
  static async fixedServicePrices(customerId: string | null): Promise<Record<string, number>> {
    if (!customerId) return {}
    try {
      return await PriceListService.getServicePricesForCase(customerId, null)
    } catch (err) {
      console.warn('[CaseInvoicePriceService] Prislistan kunde inte läsas:', err)
      return {}
    }
  }

  static async saveNewPrices(
    invoiceId: string,
    changes: PriceChange[],
    actor: { userId: string; name: string }
  ): Promise<PriceSaveResult> {
    if (changes.length === 0) throw new Error('Inget pris är ändrat.')

    // ── 1. Kontroller mot färska data ─────────────────────────────────────
    const invoice = await InvoiceService.getInvoiceWithItems(invoiceId)
    if (!invoice) throw new Error('Fakturan hittades inte.')
    const stale = await InvoiceService.isInvoiceStale(invoiceId)
    const block = priceEditBlock(invoice, { canEdit: true, stale: stale.stale })
    if (block === 'hidden') {
      throw new Error('Fakturan går inte längre att ändra. Den kan ha skickats till Fortnox under tiden. Ingenting sparades.')
    }
    if (block) throw new Error(`${block} Ingenting sparades.`)

    const caseId = invoice.case_id as string
    const caseType = invoice.case_type as 'private' | 'business'

    const customPrice = await CaseBillingService.getCustomPrice(caseId, caseType)
    const fixed = await this.fixedServicePrices(invoice.customer_id ?? null)

    type Planned =
      | { kind: 'row'; cbi: CbiRow; newUnit: number; name: string; oldTotal: number; newTotal: number }
      | { kind: 'custom'; oldPrice: number; newPrice: number; name: string; oldTotal: number; newTotal: number }
    const planned: Planned[] = []

    for (const change of changes) {
      const item = invoice.items.find(i => i.id === change.invoiceItemId)
      if (!item) throw new Error('Fakturaraden finns inte längre. Stäng och öppna fakturan igen. Ingenting sparades.')
      if (!Number.isFinite(change.newUnitPrice) || change.newUnitPrice < 0) {
        throw new Error(`Ogiltigt pris på ${item.article_name}. Ingenting sparades.`)
      }

      if (!item.case_billing_item_id) {
        if (item.article_name !== CUSTOM_PRICE_ROW_NAME || !customPrice) {
          throw new Error(`Raden ${item.article_name} hör inte till ärendets prisrader och kan inte ändras. Ingenting sparades.`)
        }
        const newPrice = roundOre(change.newUnitPrice)
        planned.push({
          kind: 'custom',
          oldPrice: Number(customPrice),
          newPrice,
          name: CUSTOM_PRICE_ROW_NAME,
          oldTotal: Number(item.total_price || 0),
          newTotal: newPrice,
        })
        continue
      }

      if (customPrice) {
        throw new Error('Ärendet har ett anpassat pris. Ändra raden Anpassat pris i stället. Ingenting sparades.')
      }

      const { data: cbi, error } = await supabase
        .from('case_billing_items')
        .select('id, case_id, case_type, item_type, service_id, service_name, article_name, unit_price, discounted_price, total_price, quantity, discount_percent, rot_rut_type')
        .eq('id', item.case_billing_item_id)
        .single()
      if (error || !cbi) throw new Error(`Ärendets rad för ${item.article_name} kunde inte läsas. Ingenting sparades.`)
      const row = cbi as unknown as CbiRow
      if (row.case_id !== caseId || row.item_type !== 'service') {
        throw new Error(`Raden ${item.article_name} hör inte till ärendets prisrader. Ingenting sparades.`)
      }
      if (row.rot_rut_type) {
        throw new Error(`Raden ${item.article_name} har ROT/RUT-avdrag. Ändra priset i ärendet. Ingenting sparades.`)
      }
      if (row.service_id && fixed[row.service_id] !== undefined) {
        throw new Error(`${item.article_name} har fast pris i kundens prislista och ändras där. Ingenting sparades.`)
      }
      const amounts = rowAmounts(change.newUnitPrice, Number(row.quantity), Number(row.discount_percent))
      planned.push({
        kind: 'row',
        cbi: row,
        newUnit: amounts.unit_price,
        name: item.article_name,
        oldTotal: Number(row.total_price || 0),
        newTotal: amounts.total_price,
      })
    }

    // Ärendets summa före ändringen (provisionsunderlaget och ärendets pris)
    const caseSumBefore = await this.caseServiceSum(caseId, caseType)
    const oldSubtotal = Number(invoice.subtotal || 0)

    // ── 2. Ärendets prisrader / anpassat pris ─────────────────────────────
    const applied: Planned[] = []
    try {
      for (const p of planned) {
        if (p.kind === 'custom') {
          await CaseBillingService.setCustomPrice(caseId, caseType, p.newPrice)
        } else {
          const amounts = rowAmounts(p.newUnit, Number(p.cbi.quantity), Number(p.cbi.discount_percent))
          const { data, error } = await supabase
            .from('case_billing_items')
            .update({ ...amounts, updated_at: new Date().toISOString() })
            .eq('id', p.cbi.id)
            .select('id')
          if (error) throw new Error(error.message)
          if (!data || data.length === 0) throw new Error('raden kunde inte skrivas (behörighet saknas)')
        }
        applied.push(p)
      }
    } catch (err) {
      const rollback = await this.restoreRows(caseId, caseType, applied)
      throw new Error(
        `Priset kunde inte sparas på ärendets rader (${err instanceof Error ? err.message : String(err)}). ` +
        (rollback ? 'Ingenting ändrades.' : 'Återställningen misslyckades, kontrollera ärendets priser.')
      )
    }

    // ── 3. Fakturan byggs om ur raderna ───────────────────────────────────
    let rebuilt
    try {
      rebuilt = await InvoiceService.regenerateInvoiceItems(invoiceId)
    } catch (err) {
      const rollback = await this.restoreRows(caseId, caseType, applied)
      let invoiceRestored = false
      if (rollback) {
        try {
          await InvoiceService.regenerateInvoiceItems(invoiceId)
          invoiceRestored = true
        } catch (again) {
          console.error('[CaseInvoicePriceService] Fakturan kunde inte byggas om efter återställning:', again)
        }
      }
      const why = err instanceof Error ? err.message : String(err)
      throw new Error(
        `Fakturan kunde inte byggas om (${why}). ` +
        (rollback && invoiceRestored
          ? 'Ärendets rader och fakturan är återställda, ingenting ändrades.'
          : rollback
            ? 'Ärendets rader är återställda men fakturans rader kan vara ofullständiga. Tryck Uppdatera i fakturan.'
            : 'Ärendets rader har nya priser men fakturan har det inte. Tryck Uppdatera i fakturan.')
      )
    }

    const caseSumAfter = await this.caseServiceSum(caseId, caseType)

    // ── 4. Ärendets pris, om det stod på det gamla beloppet ───────────────
    let casePris: boolean | string = false
    try {
      casePris = await this.updateCasePrisIfOld(caseId, caseType, caseSumBefore, caseSumAfter)
    } catch (err) {
      casePris = err instanceof Error ? err.message : String(err)
    }

    // ── 5. Provision ──────────────────────────────────────────────────────
    let commission: CommissionOutcome = { status: 'none' }
    try {
      const posts = await ProvisionService.getPostsByCase(caseId)
      const plan = commissionPlanFromPosts(posts as unknown as Parameters<typeof commissionPlanFromPosts>[0])
      if (plan.kind === 'locked') {
        commission = { status: 'locked', postStatus: plan.status }
      } else if (plan.kind === 'recalc') {
        const visits = await VisitService.getVisitsForCase(caseId)
        await ProvisionService.upsertPostsForVisits(
          {
            case_id: caseId,
            case_type: caseType,
            case_title: plan.caseTitle,
            case_number: plan.caseNumber,
            base_amount: caseSumAfter,
            // ROT/RUT-fakturor redigeras inte här, därför aldrig ROT/RUT-bas
            is_rot_rut: false,
          },
          plan.shares,
          visits.map(v => ({ id: v.id, visit_number: v.visit_number, revenue: v.revenue })),
          { deductions: plan.deductions, notes: plan.notes }
        )
        commission = { status: 'updated' }
      }
    } catch (err) {
      commission = { status: 'failed', message: err instanceof Error ? err.message : String(err) }
    }

    // ── 6. Systemkommentar ────────────────────────────────────────────────
    let commentLogged = false
    try {
      const rowsText = planned.map(p => `${p.name} ${kr(p.oldTotal)} till ${kr(p.newTotal)}`).join(', ')
      await createSystemComment(
        caseId,
        caseType,
        'price_updated',
        `Pris ändrat på fakturan ${invoice.invoice_number} av ${actor.name}: ${rowsText} exkl. moms. Fakturan ${kr(oldSubtotal)} till ${kr(Number(rebuilt.subtotal))} exkl. moms.`,
        actor.userId,
        actor.name
      )
      commentLogged = true
    } catch (err) {
      console.warn('[CaseInvoicePriceService] Systemkommentaren kunde inte sparas:', err)
    }

    return {
      rows: planned.map(p => ({ name: p.name, oldTotal: p.oldTotal, newTotal: p.newTotal })),
      oldSubtotal,
      newSubtotal: Number(rebuilt.subtotal),
      customPriceUpdated: planned.some(p => p.kind === 'custom'),
      casePris,
      commission,
      commentLogged,
    }
  }

  /** Ärendets fakturerbara tjänsterader (ej makulerade), summa exkl. moms. */
  static async caseServiceSum(caseId: string, caseType: 'private' | 'business'): Promise<number> {
    const all = await CaseBillingService.getCaseBillingItems(caseId, caseType, 'all')
    const live = all.filter(i => i.status !== 'cancelled')
    return sumInvoiceableRows(selectInvoiceableCaseRows(live, 'case'))
  }

  /** Ärendets prisfält (private_cases/business_cases.pris), 0 när det är tomt. Bara läsning. */
  static async casePrisValue(caseId: string, caseType: 'private' | 'business'): Promise<number> {
    const table = caseType === 'private' ? 'private_cases' : 'business_cases'
    const { data, error } = await supabase.from(table).select('pris').eq('id', caseId).maybeSingle()
    if (error) throw new Error(error.message)
    return Number((data as { pris?: number | null } | null)?.pris ?? 0)
  }

  /**
   * private_cases/business_cases.pris ändras bara när det stod på ärendets
   * gamla summa. I nya flödet står det oftast 0 eller tomt, då rörs det inte.
   */
  private static async updateCasePrisIfOld(
    caseId: string,
    caseType: 'private' | 'business',
    oldSum: number,
    newSum: number
  ): Promise<boolean> {
    const table = caseType === 'private' ? 'private_cases' : 'business_cases'
    const { data, error } = await supabase.from(table).select('pris').eq('id', caseId).maybeSingle()
    if (error) throw new Error(error.message)
    const pris = Number((data as { pris?: number | null } | null)?.pris ?? 0)
    if (!(pris > 0) || Math.abs(pris - oldSum) > 0.005) return false
    const { data: updated, error: updateError } = await supabase
      .from(table)
      .update({ pris: newSum })
      .eq('id', caseId)
      .select('id')
    if (updateError) throw new Error(updateError.message)
    if (!updated || updated.length === 0) throw new Error('ärendet kunde inte skrivas (behörighet saknas)')
    return true
  }

  /** Återställer ärendets rader och anpassade pris till värdena före sparningen. */
  private static async restoreRows(
    caseId: string,
    caseType: 'private' | 'business',
    applied: Array<
      | { kind: 'row'; cbi: CbiRow }
      | { kind: 'custom'; oldPrice: number }
    >
  ): Promise<boolean> {
    let ok = true
    for (const p of applied) {
      try {
        if (p.kind === 'custom') {
          await CaseBillingService.setCustomPrice(caseId, caseType, p.oldPrice)
        } else {
          const { error } = await supabase
            .from('case_billing_items')
            .update({
              unit_price: p.cbi.unit_price,
              discounted_price: p.cbi.discounted_price,
              total_price: p.cbi.total_price,
              updated_at: new Date().toISOString(),
            })
            .eq('id', p.cbi.id)
          if (error) throw error
        }
      } catch (err) {
        console.error('[CaseInvoicePriceService] Återställningen misslyckades:', err)
        ok = false
      }
    }
    return ok
  }
}
