// src/services/contractDraftSync.ts
// "Håll avtalets utkast i fas" i webben (2026-12-02). Anropas efter en ändring
// i avtalskartan, i prisjusteringen och före sändning, så att Planera fakturor
// inte behövs i vardagen. Samma rutin som nattjobbet och aviseringsjobbet
// (src/shared/contractDraftSyncRunner.ts), med webbens Supabase-klient.
//
// Per avtal: säkra årets indexsteg om det är dags (med tilläggens uppräkning),
// synka antalet tilläggsstationer, räkna planen och räkna om varje
// redigerbart utkast utan Fortnox-nummer som skiljer sig från planen och är
// orört. Utkast som ändrats för hand lämnas och rapporteras. Inget skapas,
// inget tas bort, ingen koppling mot Fortnox.

import { supabase } from '../lib/supabase'
import { toLocalIsoDate, todayLocal } from '../shared/contractPlanner'
import { runDraftSync, draftSignatureReady, type DraftSyncItem } from '../shared/contractDraftSyncRunner'
import { handEditedBySignature, isDraftLocked } from '../shared/contractDraftSync'
import type { ContractSourceStepRow } from '../shared/contractInvoiceRows'
import type { IndexStepLike } from '../shared/contractIndexation'
import { ContractIndexService } from './contractIndexService'
import { loadPremiumSteps } from '../shared/contractIndexLoader'

export type { DraftSyncItem } from '../shared/contractDraftSyncRunner'

/** Resultatet av en omräkning. */
export interface DraftSyncResult {
  contractIds: string[]
  /** Varför omräkningen gjordes (anroparens text, loggas inte i databasen) */
  reason: string
  dryRun: boolean
  /** Utkast som prövades */
  checked: number
  /** Utkast som redan stämmer */
  unchanged: number
  /** Omräknade utkast (torrkörning: skulle räknas om) */
  updated: DraftSyncItem[]
  updatedIds: string[]
  /** Lämnade utkast: ändrade för hand, låsta, saknar period i planen, ändrade under tiden */
  left: DraftSyncItem[]
  /** Delmängden av left som är ändrade för hand */
  handEdited: DraftSyncItem[]
  /** Indexsteg som säkrades före omräkningen */
  indexSteps: Array<{ contractId: string; contractDay: string | null; inserted: boolean; addonLines?: number; addonStations?: number }>
  /** Fel (omräkningen fortsätter med nästa utkast) */
  errors: string[]
  /** Signaturkolumnen finns (migrationen 20261202 körd); utan den skrivs inget */
  signatureReady: boolean
  /** Lämnade för att de är låsta (Fortnox-nummer, status), som ApplyResult.skippedLocked */
  skippedLocked: number
  /** Fel när indexsteget skulle säkras, som ApplyResult.indexErrors */
  indexErrors?: string[]
  /** Byten gjorda utan transaktion (databasfunktionen contract_draft_replace_rows saknas) */
  nonAtomicWrites: number
  /** Utkast utan signatur som exakt motsvarade planen och fick signatur (torrkörning: skulle få) */
  signed: number
}

export interface SyncOptions {
  /** Kort svensk text om vad som ändrades ("Indexinställningen ändrad", "Steg i premietrappan") */
  reason: string
  /** Säkra årets indexsteg först (förval ja) */
  ensureIndex?: boolean
  /** Synka antalet tilläggsstationer först (förval ja, skriver § 6-raderna) */
  syncAddonCounts?: boolean
  /**
   * Premietrappan före ändringen, läst innan anroparen skrev sitt steg.
   * Gör att utkast utan signatur (skrivna före 3.134) som motsvarar planen
   * före ändringen räknas om. Utan den lämnas sådana utkast och märks.
   */
  baselineSteps?: ReadonlyArray<IndexStepLike> | null
  /** Som baselineSteps, per avtal (flera avtal i samma anrop, till exempel "indexera alla") */
  baselineStepsByContract?: ReadonlyMap<string, ReadonlyArray<IndexStepLike>>
  /** Räkna utan att skriva (visar vad som skulle hända) */
  dryRun?: boolean
}

const toStepRows = (steps: ReadonlyArray<IndexStepLike>): ContractSourceStepRow[] =>
  steps.map((s) => ({
    effective_from: String(s.effective_from).slice(0, 10),
    annual_value: s.annual_value,
    event_type: s.event_type ?? null,
    note: s.note ?? null,
    percent: s.percent ?? null,
    source: s.source ?? null,
    created_at: s.created_at ?? null,
  }))

/** Pågående omräkning per avtal (kön i syncContracts). */
const runningByContract = new Map<string, Promise<unknown>>()

export class ContractDraftSync {
  /**
   * Premietrappan som den ligger nu, per avtal. Läs den INNAN ett steg skrivs
   * och skicka den som baselineSteps (eller baselineStepsByContract) till
   * syncContractDrafts efteråt.
   */
  static async loadStepsBeforeChange(contractIds: ReadonlyArray<string>): Promise<Map<string, IndexStepLike[]>> {
    const out = new Map<string, IndexStepLike[]>()
    for (const id of [...new Set(contractIds.filter(Boolean))]) out.set(id, await loadPremiumSteps(supabase, id))
    return out
  }

  /**
   * Håll ett avtals utkast i fas efter en ändring. Även samlade fakturor där
   * avtalet har rader räknas om (med alla avtals aktuella rader), och avtal
   * med tilläggsregler v2.
   */
  static async syncContractDrafts(contractId: string, opts: SyncOptions): Promise<DraftSyncResult> {
    return this.syncContracts([contractId], opts)
  }

  /** Samma sak för flera avtal (till exempel "indexera alla"). */
  static syncContracts(contractIds: ReadonlyArray<string>, opts: SyncOptions): Promise<DraftSyncResult> {
    // En omräkning i taget per avtal: pågår en för något av avtalen väntar den
    // här på den (bakgrundskörningen när kartan öppnas och en sparning samtidigt)
    const ids = [...new Set(contractIds.filter(Boolean))]
    const prior = ids.map((id) => runningByContract.get(id)).filter((p): p is Promise<unknown> => !!p)
    const run = (async () => {
      if (prior.length > 0) await Promise.allSettled(prior)
      return this.syncContractsNow(ids, opts)
    })()
    for (const id of ids) runningByContract.set(id, run)
    const clear = () => {
      for (const id of ids) if (runningByContract.get(id) === run) runningByContract.delete(id)
    }
    run.then(clear, clear)
    return run
  }

  private static async syncContractsNow(contractIds: ReadonlyArray<string>, opts: SyncOptions): Promise<DraftSyncResult> {
    const ids = [...new Set(contractIds.filter((id) => !!id && !id.startsWith('synth-') && !id.startsWith('kundrad-')))]
    const out: DraftSyncResult = {
      contractIds: ids,
      reason: opts.reason,
      dryRun: opts.dryRun === true,
      checked: 0,
      unchanged: 0,
      updated: [],
      updatedIds: [],
      left: [],
      handEdited: [],
      indexSteps: [],
      errors: [],
      signatureReady: await draftSignatureReady(supabase),
      skippedLocked: 0,
      nonAtomicWrites: 0,
      signed: 0,
    }
    if (ids.length === 0) return out
    if (opts.ensureIndex !== false && !opts.dryRun) {
      const ensured = await ContractIndexService.ensureIndexSteps(ids)
      out.errors.push(...ensured.errors)
      if (ensured.errors.length > 0) out.indexErrors = [...ensured.errors]
      for (const r of ensured.results) {
        out.indexSteps.push({
          contractId: r.contractId,
          contractDay: r.contractDay,
          inserted: r.inserted,
          ...(r.inserted ? { addonLines: r.addonLines ?? 0, addonStations: r.addonStations ?? 0 } : {}),
        })
      }
    }
    if (opts.syncAddonCounts !== false && !opts.dryRun) {
      for (const id of ids) {
        try {
          await supabase.rpc('sync_addon_period_lines', { p_customer_id: null, p_contract_id: id, p_annual_price: null })
          await supabase.rpc('sync_addon_article_lines', { p_contract_id: id })
        } catch (err) {
          console.warn('[ContractDraftSync] Antalssynk av tilläggsstationer misslyckades:', err)
        }
      }
    }
    const baselineSteps = new Map<string, ContractSourceStepRow[]>()
    if (opts.baselineSteps && ids.length === 1) baselineSteps.set(ids[0], toStepRows(opts.baselineSteps))
    for (const [id, steps] of opts.baselineStepsByContract ?? []) baselineSteps.set(id, toStepRows(steps))
    const report = await runDraftSync(supabase, {
      contractIds: ids,
      today: toLocalIsoDate(todayLocal()),
      dryRun: opts.dryRun === true,
      baselineSteps,
    })
    out.checked = report.checked
    out.unchanged = report.unchanged
    out.updated = report.updated
    out.updatedIds = report.updated.map((u) => u.invoiceId)
    out.left = report.left
    out.handEdited = report.left.filter((l) => l.action === 'hand_edited')
    out.skippedLocked = report.left.filter((l) => l.action === 'locked').length
    out.nonAtomicWrites = report.nonAtomicWrites
    out.signed = report.signed
    out.errors.push(...report.errors.map((e) => e.message))
    return out
  }

  /**
   * Som syncContracts men kastar aldrig: fel hamnar i errors. Används efter
   * en ändring som redan är sparad (premietrappan, tillägg), så att ett fel i
   * omräkningen aldrig stoppar själva ändringen.
   */
  static async syncSafely(contractIds: ReadonlyArray<string>, opts: SyncOptions): Promise<DraftSyncResult> {
    try {
      return await this.syncContracts(contractIds, opts)
    } catch (err) {
      return {
        contractIds: [...contractIds],
        reason: opts.reason,
        dryRun: opts.dryRun === true,
        checked: 0,
        unchanged: 0,
        updated: [],
        updatedIds: [],
        left: [],
        handEdited: [],
        indexSteps: [],
        errors: [`Utkasten kunde inte räknas om: ${err instanceof Error ? err.message : String(err)}`],
        signatureReady: false,
        skippedLocked: 0,
        nonAtomicWrites: 0,
      signed: 0,
      }
    }
  }

  /**
   * Vad omräkningen skulle göra, utan att skriva något (inget indexsteg, ingen
   * antalssynk). Till Planera fakturor ("kontrollera"): visar vilka utkast som
   * är ändrade för hand och vilka som skulle räknas om.
   */
  static async inspectContracts(contractIds: ReadonlyArray<string>): Promise<DraftSyncResult> {
    return this.syncContracts(contractIds, { reason: 'Kontroll', dryRun: true, ensureIndex: false, syncAddonCounts: false })
  }

  /**
   * Handredigering per faktura i klump, utan att räkna någon plan: 'hand_edited'
   * när raderna inte stämmer med signaturen, 'untouched' när de stämmer,
   * 'unknown' utan signatur (skrivna före 3.134), 'locked' för skickade eller
   * Fortnox-kopplade. En fråga per 100 fakturor.
   */
  static async getHandEditedFlags(invoiceIds: ReadonlyArray<string>): Promise<Map<string, 'hand_edited' | 'untouched' | 'unknown' | 'locked'>> {
    const out = new Map<string, 'hand_edited' | 'untouched' | 'unknown' | 'locked'>()
    const ids = [...new Set(invoiceIds.filter(Boolean))]
    if (ids.length === 0) return out
    const ready = await draftSignatureReady(supabase)
    const cols = `id, status, fortnox_document_number, invoice_number, invoice_marking, notes${ready ? ', generated_signature' : ''}, invoice_items(contract_id, line_kind, article_code, article_name, quantity, unit_price, total_price, vat_rate, discount_percent)`
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase.from('invoices').select(cols).in('id', ids.slice(i, i + 100))
      if (error) throw new Error(`Kunde inte läsa fakturorna: ${error.message}`)
      for (const row of (data ?? []) as unknown as Array<{
        id: string
        status: string | null
        fortnox_document_number: string | null
        invoice_number: string | null
        invoice_marking: string | null
        notes: string | null
        generated_signature?: string | null
        invoice_items: Array<Record<string, unknown>> | null
      }>) {
        if (isDraftLocked(row)) {
          out.set(row.id, 'locked')
          continue
        }
        const edited = handEditedBySignature(row, (row.invoice_items ?? []) as never)
        out.set(row.id, edited === null ? 'unknown' : edited ? 'hand_edited' : 'untouched')
      }
    }
    return out
  }
}
