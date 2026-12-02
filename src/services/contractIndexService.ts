// src/services/contractIndexService.ts
// Prisjustering och indexering av avtal i webben (2026-12-01).
//
// Beslutet (årets justering, texter, förhandsbesked) bor i den rena modulen
// src/shared/contractIndexation.ts och läsningen/säkringen av indexsteget i
// src/shared/contractIndexLoader.ts, som cron-jobbet generate-continuing-contracts
// också använder. Den här tjänsten är webbens väg: inställningar per avtal,
// indexvärden, årets steg före planeringen (Planera fakturor), Korrigera pris
// i avtalskartan, prisändring på en avtalsfaktura, fakturamodalens ruta och
// indexsidans översikt.
//
// Korrigera pris och prisändring på avtalsfaktura kräver admin
// (profiles.role = 'admin' eller is_admin, samma regel som AuthContext).
// Databasen spärrar också (20261202_premietrappa_behorighet.sql och _steg2):
// contract_premium_events läses och skrivs bara av kontorsroller, steg av typen
// 'adjustment' och ändring eller borttagning av befintliga steg bara av admin.

import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/fetchAllRows'
import { apiFetch } from '../lib/api'
import { ContractInvoiceGenerator } from './contractInvoiceGenerator'
import { ContractDraftSync, type DraftSyncResult } from './contractDraftSync'
import { ContractScopeService } from './contractScopeService'
import { annualValueInForce, toLocalIsoDate, todayLocal, addDaysIso } from '../shared/contractPlanner'
import { INDEX_SERIES, type IndexSeriesKey, type IndexValueRow } from '../shared/indexSeries'
import {
  changePercent,
  computeIndexation,
  correctionPreview,
  countIndexModes,
  effectiveIndexSeries,
  formatIndexPercent,
  indexCalculationDay,
  indexModeCounterText,
  indexModeLabel,
  INDEXATION_STATE_LABEL,
  INDEX_SERIES_SHORT,
  INDEX_SERIES_TINY,
  INDEX_SETTINGS_COLUMNS,
  invoicePriceChangePreview,
  latestTwelveMonthChange,
  monthText,
  nextContractDay,
  parseIndexSettings,
  premiumBeforeDay,
  premiumTodaySummary,
  premiumYearSummary,
  previousContractDay,
  previousContractYear,
  previousStepValue,
  priceNoteBelongsToPeriod,
  exactPreviousPeriodStart,
  validateIndexSettings,
  waitingForIndex,
  type ContractIndexSettings,
  type CorrectionPreview,
  type IndexationResult,
  type IndexModeKey,
  type IndexStepLike,
  type InvoicePriceChangePreview,
  type PremiumTodayRow,
  type PremiumYearRow,
} from '../shared/contractIndexation'
import {
  ensureIndexStep,
  INDEX_CONTRACT_COLUMNS,
  INDEX_STEP_COLUMNS,
  isLockedInvoice,
  loadIndexContract,
  loadIndexSettings,
  loadIndexValues,
  loadPremiumSteps,
  premiumInvoicesCovering,
  resolveIndexStep,
  type EnsureIndexStepResult,
  type IndexContractRow,
  type ResolvedIndexStep,
} from '../shared/contractIndexLoader'
import { EDITABLE_STATUSES } from '../shared/contractInvoiceMatch'

// ---------------------------------------------------------------------------
// Typer för gränssnittet

export interface IndexActor {
  userId: string
  profileId: string | null
  name: string | null
  isAdmin: boolean
}

/** Utkast som räknas om efter en prisändring */
export interface AffectedDraft {
  id: string
  invoice_number: string | null
  status: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  subtotal: number
  is_consolidated: boolean
}

export interface CorrectionConfirmation {
  preview: CorrectionPreview
  affectedDrafts: AffectedDraft[]
}

export interface PriceChangeResult {
  /** Steget som skrevs eller uppdaterades */
  stepId: string
  /** Ett befintligt steg samma dag uppdaterades i stället för att dubbleras */
  replacedExisting: boolean
  /** Ett automatiskt indexsteg samma dag ersattes */
  replacedAutoIndex: boolean
  /**
   * Omräkningen av avtalets utkast (ContractDraftSync, sedan 3.134):
   * updatedIds = omräknade, handEdited = lämnade för att de ändrats för hand.
   */
  recalculated: DraftSyncResult
}

/** Sparade indexinställningar och omräkningen av utkasten efter dem. */
export interface SaveSettingsResult {
  settings: ContractIndexSettings
  /** null när inget som påverkar priset ändrades (bara aviseringen) */
  sync: DraftSyncResult | null
}

/** Väntar fakturan på index? (faktureringslistan, fakturamodalen, sändningen) */
export interface InvoiceWaitingForIndex {
  invoiceId: string
  waiting: boolean
  /** Avtalen på fakturan som väntar */
  contractIds: string[]
  /** Avtalsdagen som väntar (första avtalet som väntar) */
  contractDay: string | null
  /** "Väntar på AKI för juli 2027" */
  reason: string | null
}

export interface ContractIndexStatus {
  contractId: string
  settings: ContractIndexSettings
  modeLabel: string
  series: IndexSeriesKey
  seriesLabel: string
  /** Nästa avtalsdag då priset justeras (från och med i dag) */
  nextContractDay: string | null
  /** Dagen steget räknas (avtalsdagen minus 40 dagar) */
  calculationDay: string | null
  /** Jämförelsemånaderna för nästa avtalsdag, 'ÅÅÅÅ-MM-01' */
  comparison: { from: string; to: string } | null
  /** "Nästa justering 2027-12-01, räknas på AKI juli 2026 till juli 2027 och på priset som gäller då." */
  nextText: string | null
  /** Läget för nästa avtalsdag */
  next: IndexationResult | null
  /** Läget för senaste avtalsdagen (i dag eller tidigare), till exempel en gjord indexering */
  current: IndexationResult | null
}

export interface InvoicePriceAdjustmentInfo {
  contractId: string
  contractLabel: string | null
  /** Fakturans period hör till en prisjustering (avtalsdagen ligger i perioden) */
  applies: boolean
  contractDay: string | null
  settings: ContractIndexSettings
  modeLabel: string
  /** Förra avtalsåret: period och pris */
  previousYear: { start: string; end: string; annual: number | null } | null
  /** Indexraden (bara när läget följer AKI eller ett automatiskt steg finns) */
  index: {
    series: IndexSeriesKey
    seriesLabel: string
    fromMonth: string
    toMonth: string
    /** "juli 2025 till juli 2026" */
    monthsText: string
    fromValue: number | null
    toValue: number | null
    fromPreliminary: boolean
    toPreliminary: boolean
    indexPercent: number | null
    percent: number | null
    limitApplied: 'floor' | 'cap' | null
    limitPercent: number | null
    /** Stegets index_reference när ett automatiskt steg finns */
    reference: string | null
  } | null
  /** Nytt pris och från vilket datum */
  newPrice: { annual: number | null; from: string | null }
  /** Höjningen mot förra avtalsåret, en decimal */
  percent: number | null
  /** Avisering till kund: av eller på för avtalet */
  notify: boolean
  notifyText: string
  /** Texten som står på fakturan (textraden), null om ingen */
  invoiceText: string | null
  /** Textraden finns redan bland fakturans rader */
  invoiceTextOnInvoice: boolean
  result: IndexationResult | null
  stateLabel: string
  /** Utkastet väntar på index: avtalet följer AKI och indexvärdet för avtalsdagen saknas */
  waitingForIndex: boolean
}

export interface InvoicePriceChangeContext {
  invoiceId: string
  contractId: string
  itemId: string | null
  oldPremiumTotal: number
  newPremiumTotal: number
  preview: InvoicePriceChangePreview
}

export interface IndexOverviewRow {
  contractId: string
  customerId: string | null
  customerName: string | null
  contractLabel: string | null
  mode: IndexModeKey
  modeLabel: string
  series: IndexSeriesKey
  /** "Arbetare N · juli 2025 till juli 2026" */
  seriesText: string
  contractDay: string
  calculationDay: string
  result: IndexationResult
  /** Fakturan för perioden som börjar på avtalsdagen, om den finns */
  invoice: { id: string; invoice_number: string | null; status: string | null; locked: boolean } | null
  /** "Faktura kräver godkännande", "Räknas 2026-12-06", "Nytt pris saknas" ... */
  statusLabel: string
}

export interface IndexOverview {
  today: string
  windowEnd: string
  upcoming: IndexOverviewRow[]
  counts: Record<IndexModeKey, number>
  /** "Följer AKI 12 · Manuellt 3 · Justeras inte 40 · Ej bestämt 94" */
  countsText: string
  years: PremiumYearRow[]
  premiumToday: { total: number; contracts: number; increase: number | null; rows: PremiumTodayRow[]; percent: number | null }
  latest: Record<IndexSeriesKey, ReturnType<typeof latestTwelveMonthChange>>
  /** Senaste hämtning från SCB (index_values.fetched_at), lokal ÅÅÅÅ-MM-DD */
  lastFetched: string | null
}

// ---------------------------------------------------------------------------

const ADMIN_ONLY = 'Bara administratörer kan ändra priset.'

const INVOICE_STATUS_LABEL: Record<string, string> = {
  draft: 'Faktura skapad',
  pending_approval: 'Faktura kräver godkännande',
  ready: 'Faktura godkänd',
  booked: 'Faktura skickad',
  sent: 'Faktura skickad',
  overdue: 'Faktura skickad',
  paid: 'Faktura betald',
}

let indexCache: { at: number; rows: IndexValueRow[] } | null = null
const INDEX_CACHE_MS = 5 * 60 * 1000

const todayIso = () => toLocalIsoDate(todayLocal())

const isMissingColumn = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === '42703' || /index_(mode|series|floor|cap|notify|notified)/.test(error.message ?? ''))

function localDateKey(ts: string | null | undefined): string | null {
  if (!ts) return null
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return null
  return toLocalIsoDate(d)
}

export class ContractIndexService {
  // ------- Vem -------

  /** Inloggad användare med adminflagga (role = 'admin' eller is_admin, som AuthContext). */
  static async currentActor(): Promise<IndexActor | null> {
    const { data: auth } = await supabase.auth.getUser()
    const user = auth?.user
    if (!user) return null
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, role, is_admin, display_name, email')
      .eq('user_id', user.id)
      .maybeSingle()
    const p = profile as { id?: string; role?: string | null; is_admin?: boolean | null; display_name?: string | null; email?: string | null } | null
    return {
      userId: user.id,
      profileId: p?.id ?? null,
      name: p?.display_name || p?.email || user.email || null,
      isAdmin: p?.role === 'admin' || p?.is_admin === true,
    }
  }

  private static async requireAdmin(): Promise<IndexActor> {
    const actor = await this.currentActor()
    if (!actor || !actor.isAdmin) throw new Error(ADMIN_ONLY)
    return actor
  }

  // ------- Inställningar -------

  /** Indexinställningarna för ett avtal (förval om migrationen inte är körd). */
  static async getSettings(contractId: string): Promise<ContractIndexSettings> {
    return (await loadIndexSettings(supabase, [contractId])).get(contractId) ?? parseIndexSettings(null)
  }

  /**
   * Sparar indexinställningarna. Admin och koordinator (RLS på contracts).
   * index_notified_for skrivs av aviseringsjobbet, inte här.
   */
  static async saveSettings(
    contractId: string,
    patch: Partial<Pick<ContractIndexSettings, 'index_mode' | 'index_series' | 'index_floor_percent' | 'index_cap_percent' | 'index_notify'>>
  ): Promise<ContractIndexSettings> {
    return (await this.saveSettingsWithSync(contractId, patch)).settings
  }

  /**
   * Som saveSettings, och därefter (när läge, serie eller gränser ändrats):
   * säkra årets indexsteg om avtalsdagen ligger i fönstret och räkna om
   * avtalets orörda utkast (ContractDraftSync). Handändrade utkast lämnas och
   * finns i sync.handEdited.
   */
  static async saveSettingsWithSync(
    contractId: string,
    patch: Partial<Pick<ContractIndexSettings, 'index_mode' | 'index_series' | 'index_floor_percent' | 'index_cap_percent' | 'index_notify'>>
  ): Promise<SaveSettingsResult> {
    const before = await this.getSettings(contractId)
    const next = { ...before, ...patch }
    const errors = validateIndexSettings(next)
    if (errors.length > 0) throw new Error(errors.join('. '))
    const update: Record<string, unknown> = {}
    for (const k of ['index_mode', 'index_series', 'index_floor_percent', 'index_cap_percent', 'index_notify'] as const) {
      if (k in patch) update[k] = patch[k] ?? (k === 'index_notify' ? false : null)
    }
    if (Object.keys(update).length === 0) return { settings: before, sync: null }
    const { data, error } = await supabase.from('contracts').update(update).eq('id', contractId).select(`id, ${INDEX_SETTINGS_COLUMNS}`)
    if (error) {
      if (isMissingColumn(error)) throw new Error('Indexinställningarna finns inte i databasen än (migrationen 20261201_contract_index_settings.sql).')
      throw new Error(`Kunde inte spara prisjusteringen: ${error.message}`)
    }
    if (!data || data.length === 0) throw new Error('Prisjusteringen sparades inte (saknar behörighet?)')
    const saved = parseIndexSettings(data[0] as Record<string, unknown>)
    const parts: string[] = []
    if (before.index_mode !== saved.index_mode) parts.push(`${indexModeLabel(before.index_mode)} till ${indexModeLabel(saved.index_mode)}`)
    if (before.index_series !== saved.index_series) parts.push(`serie ${INDEX_SERIES_TINY[effectiveIndexSeries(saved)]}`)
    if (before.index_floor_percent !== saved.index_floor_percent)
      parts.push(`lägst ${saved.index_floor_percent == null ? 'ingen' : `${formatIndexPercent(saved.index_floor_percent)} %`}`)
    if (before.index_cap_percent !== saved.index_cap_percent)
      parts.push(`högst ${saved.index_cap_percent == null ? 'ingen' : `${formatIndexPercent(saved.index_cap_percent)} %`}`)
    if (before.index_notify !== saved.index_notify) parts.push(`avisering ${saved.index_notify ? 'på' : 'av'}`)
    if (parts.length > 0) {
      await ContractScopeService.logEvent(contractId, {
        event_type: 'indexation',
        title: 'Prisjustering ändrad',
        detail: parts.join(', '),
        metadata: { before, after: saved },
      })
    }
    const affectsPrice =
      before.index_mode !== saved.index_mode ||
      before.index_series !== saved.index_series ||
      before.index_floor_percent !== saved.index_floor_percent ||
      before.index_cap_percent !== saved.index_cap_percent
    const sync = affectsPrice ? await ContractDraftSync.syncContractDrafts(contractId, { reason: 'Prisjusteringen ändrad' }) : null
    return { settings: saved, sync }
  }

  // ------- Indexvärden -------

  /** Indexvärdena (alla serier eller de angivna), cachade fem minuter. */
  static async getIndexValues(opts: { series?: IndexSeriesKey[]; force?: boolean } = {}): Promise<IndexValueRow[]> {
    if (opts.force || !indexCache || Date.now() - indexCache.at > INDEX_CACHE_MS) {
      indexCache = { at: Date.now(), rows: await loadIndexValues(supabase) }
    }
    const rows = indexCache.rows
    return opts.series && opts.series.length > 0 ? rows.filter((r) => (opts.series as string[]).includes(r.series)) : rows
  }

  /** Tömmer cachen, till exempel efter "Hämta från SCB nu". */
  static clearIndexCache(): void {
    indexCache = null
  }

  /**
   * "Hämta från SCB nu": anropar api/index/sync-now (admin eller koordinator)
   * och tömmer cachen. Svaret är samma summering som cron-jobbet ger.
   */
  static async syncFromScbNow(opts: { dry?: boolean } = {}): Promise<{ success: boolean; error?: string; dry: boolean; series: Array<Record<string, unknown>> }> {
    const res = await apiFetch(`/api/index/sync-now${opts.dry ? '?dry=1' : ''}`, { method: 'POST' })
    const body = await res.json().catch(() => ({}))
    this.clearIndexCache()
    if (!res.ok && !body?.series) throw new Error(body?.error || `SCB-hämtningen misslyckades (${res.status})`)
    return body
  }

  // ------- Årets indexsteg -------

  /**
   * Det tänkta steget för förhandsvisningen (Planera fakturor). Skriver inget.
   * null när avtalet inte har någon aktuell avtalsdag.
   */
  static async previewIndexStep(contract: IndexContractRow, steps: IndexStepLike[]): Promise<ResolvedIndexStep | null> {
    const settings = await this.getSettings(contract.id)
    if (settings.index_mode !== 'aki') return null
    const indexRows = await this.getIndexValues()
    return resolveIndexStep(supabase, { contract, steps, settings, indexRows, today: todayIso() })
  }

  /** Säkrar årets automatiska indexsteg för ett avtal (skriver när läget är apply). */
  static async ensureIndexStep(contractId: string): Promise<EnsureIndexStepResult | null> {
    const contract = await loadIndexContract(supabase, contractId)
    if (!contract) return null
    const settings = await this.getSettings(contractId)
    if (settings.index_mode !== 'aki') return null
    const actor = await this.currentActor().catch(() => null)
    return ensureIndexStep(supabase, {
      contract,
      settings,
      indexRows: await this.getIndexValues(),
      today: todayIso(),
      createdBy: actor?.name ?? 'system',
    })
  }

  /**
   * Säkrar årets indexsteg för flera avtal innan fakturorna skrivs (apply,
   * omräkning före sändning). Fel samlas, de stoppar inte faktureringen.
   */
  static async ensureIndexSteps(contractIds: ReadonlyArray<string>): Promise<{ inserted: number; errors: string[]; results: EnsureIndexStepResult[] }> {
    const out = { inserted: 0, errors: [] as string[], results: [] as EnsureIndexStepResult[] }
    const ids = [...new Set(contractIds.filter(Boolean))]
    if (ids.length === 0) return out
    let settings: Map<string, ContractIndexSettings>
    try {
      settings = await loadIndexSettings(supabase, ids)
    } catch (err) {
      out.errors.push(err instanceof Error ? err.message : String(err))
      return out
    }
    const aki = ids.filter((id) => settings.get(id)?.index_mode === 'aki')
    if (aki.length === 0) return out
    const actor = await this.currentActor().catch(() => null)
    let indexRows: IndexValueRow[]
    try {
      indexRows = await this.getIndexValues()
    } catch (err) {
      out.errors.push(err instanceof Error ? err.message : String(err))
      return out
    }
    for (const id of aki) {
      try {
        const contract = await loadIndexContract(supabase, id)
        if (!contract) continue
        const r = await ensureIndexStep(supabase, {
          contract,
          settings: settings.get(id),
          indexRows,
          today: todayIso(),
          createdBy: actor?.name ?? 'system',
        })
        out.results.push(r)
        if (r.inserted) {
          out.inserted++
          await ContractScopeService.logEvent(id, {
            event_type: 'indexation',
            title: `Indexering gäller från ${r.result?.contractDay}`,
            detail: `${r.result?.priceBefore?.toLocaleString('sv-SE')} → ${r.result?.priceAfter?.toLocaleString('sv-SE')} kr/år · ${r.result?.indexReference ?? ''}`,
            metadata: { source: 'auto_index', percent: r.result?.percent ?? null },
          })
        }
        if (r.error) out.errors.push(`Indexsteget kunde inte läggas in: ${r.error}`)
      } catch (err) {
        out.errors.push(err instanceof Error ? err.message : String(err))
      }
    }
    return out
  }

  /** Läget för avtalskartans § 6: inställningar, nästa avtalsdag och senaste justering. */
  static async getIndexationStatus(contractId: string): Promise<ContractIndexStatus | null> {
    const contract = await loadIndexContract(supabase, contractId)
    if (!contract) return null
    const [settings, steps, indexRows] = await Promise.all([this.getSettings(contractId), loadPremiumSteps(supabase, contractId), this.getIndexValues()])
    const today = todayIso()
    const fallbackAnnual = contract.annual_value == null ? null : Number(contract.annual_value)
    const series = effectiveIndexSeries(settings)
    const nextDay = nextContractDay(contract, today)
    const currentDay = previousContractDay(contract, today)
    const next = nextDay ? computeIndexation({ settings, steps, contractDay: nextDay, indexRows, fallbackAnnual }) : null
    const current = currentDay ? computeIndexation({ settings, steps, contractDay: currentDay, indexRows, fallbackAnnual }) : null
    const comparison = next ? { from: next.fromMonth, to: next.toMonth } : null
    let nextText: string | null = null
    if (nextDay && next) {
      if (settings.index_mode === 'aki') {
        nextText = `Nästa justering ${nextDay}, räknas på AKI ${monthText(next.fromMonth)} till ${monthText(next.toMonth)} och på priset som gäller då.`
      } else if (settings.index_mode === 'manual') {
        nextText = `Nästa justering ${nextDay}, nytt pris sätts manuellt.`
      }
    }
    return {
      contractId,
      settings,
      modeLabel: indexModeLabel(settings.index_mode),
      series,
      seriesLabel: INDEX_SERIES_SHORT[series],
      nextContractDay: nextDay,
      calculationDay: nextDay ? indexCalculationDay(nextDay) : null,
      comparison,
      nextText,
      next,
      current,
    }
  }

  // ------- Korrigera pris (avtalskartan) -------

  /** Bekräftelsetexten och utkasten som räknas om. Skriver inget. */
  static async correctionConfirmation(contractId: string, newAnnual: number, effectiveFrom: string): Promise<CorrectionConfirmation> {
    const contract = await loadIndexContract(supabase, contractId)
    if (!contract) throw new Error('Avtalet hittades inte')
    const steps = await loadPremiumSteps(supabase, contractId)
    const preview = correctionPreview({
      steps,
      fallbackAnnual: contract.annual_value == null ? null : Number(contract.annual_value),
      newAnnual,
      effectiveFrom,
    })
    const affectedDrafts = await ContractInvoiceGenerator.draftsForContract(contractId, effectiveFrom)
    return { preview, affectedDrafts }
  }

  /**
   * Korrigera pris: nytt årspris från ett datum. Bara admin. Lägger ett steg
   * 'adjustment' (source 'price_correction'); finns ett steg exakt det datumet
   * uppdateras det i stället. Räknar sedan om utkast som inte gått till Fortnox.
   */
  static async correctPrice(input: { contractId: string; annualValue: number; effectiveFrom: string; note?: string | null }): Promise<PriceChangeResult> {
    const actor = await this.requireAdmin()
    const annual = Math.round(Number(input.annualValue))
    if (!(annual > 0)) throw new Error('Årspremien måste vara större än noll')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom)) throw new Error('Ange datumet som ÅÅÅÅ-MM-DD')
    const contract = await loadIndexContract(supabase, input.contractId)
    if (!contract) throw new Error('Avtalet hittades inte')
    const steps = await loadPremiumSteps(supabase, input.contractId)
    const before = annualValueInForce(
      { annual_value: contract.annual_value == null ? 0 : Number(contract.annual_value) },
      steps.map((s) => ({ effective_from: s.effective_from, annual_value: Number(s.annual_value), event_type: s.event_type ?? null })),
      input.effectiveFrom
    )
    const written = await this.upsertAdjustmentStep({
      contractId: input.contractId,
      steps,
      effectiveFrom: input.effectiveFrom,
      annual,
      source: 'price_correction',
      note: input.note?.trim() || 'Korrigerat pris',
      actor,
      firstInvoiceId: null,
    })
    await ContractScopeService.logEvent(input.contractId, {
      event_type: 'billing',
      title: `Pris korrigerat från ${input.effectiveFrom}`,
      detail: `${before > 0 ? `${before.toLocaleString('sv-SE')} → ` : ''}${annual.toLocaleString('sv-SE')} kr/år${input.note?.trim() ? ` · ${input.note.trim()}` : ''}`,
      metadata: { source: 'price_correction', from: before > 0 ? before : null, to: annual, effective_from: input.effectiveFrom },
    })
    // Utkasten i fas: trappan före korrigeringen är planen före ändringen
    const recalculated = await ContractDraftSync.syncContractDrafts(input.contractId, { reason: 'Pris korrigerat', baselineSteps: steps })
    return { ...written, recalculated }
  }

  /**
   * Skriver ett 'adjustment'-steg. Finns ett steg samma dag uppdateras det
   * (justering före indexering före start före övriga). Ett automatiskt
   * indexsteg samma dag görs om till justeringen. Finns både en justering och
   * en indexering samma dag uppdateras justeringen och indexeringen tas bort,
   * annars bestämmer ordningen vilket pris som gäller.
   */
  private static async upsertAdjustmentStep(args: {
    contractId: string
    steps: IndexStepLike[]
    effectiveFrom: string
    annual: number
    source: 'price_correction' | 'invoice_price'
    note: string
    actor: IndexActor
    firstInvoiceId: string | null
  }): Promise<Omit<PriceChangeResult, 'recalculated'>> {
    const sameDay = args.steps.filter((s) => s.effective_from === args.effectiveFrom)
    const rank = (t: string | null | undefined) => (t === 'adjustment' ? 0 : t === 'indexation' ? 1 : t === 'start' ? 2 : 3)
    const target = [...sameDay].sort((a, b) => rank(a.event_type) - rank(b.event_type))[0] ?? null
    const prev = previousStepValue(args.steps, args.effectiveFrom)
    const percent = changePercent(prev, args.annual)
    const replacedAutoIndex = sameDay.some((s) => s.event_type === 'indexation' && s.source === 'auto_index')
    const common = {
      annual_value: args.annual,
      percent,
      note: args.note,
      approved_by: args.actor.userId,
      approved_by_name: args.actor.name,
      ...(args.firstInvoiceId ? { first_invoice_id: args.firstInvoiceId } : {}),
    }

    if (target && target.id) {
      // Startsteget behåller sin typ (premien från avtalets start), övriga blir justering
      const keepType = target.event_type === 'start' || target.event_type === 'addition' || target.event_type === 'step_up'
      const update: Record<string, unknown> = keepType
        ? { annual_value: args.annual, approved_by: args.actor.userId, approved_by_name: args.actor.name, note: args.note }
        : { ...common, event_type: 'adjustment', source: args.source, index_reference: null }
      const { error } = await supabase.from('contract_premium_events').update(update).eq('id', target.id)
      if (error) throw new Error(`Kunde inte spara priset: ${error.message}`)
      // En kvarvarande indexering samma dag skulle konkurrera med justeringen
      if (!keepType) {
        const leftovers = sameDay.filter((s) => s.id && s.id !== target.id && s.event_type === 'indexation')
        for (const l of leftovers) {
          const { error: delErr } = await supabase.from('contract_premium_events').delete().eq('id', l.id as string)
          if (delErr) throw new Error(`Kunde inte ta bort indexeringen samma dag: ${delErr.message}`)
        }
      }
      return { stepId: target.id, replacedExisting: true, replacedAutoIndex }
    }

    const { data, error } = await supabase
      .from('contract_premium_events')
      .insert({
        contract_id: args.contractId,
        effective_from: args.effectiveFrom,
        event_type: 'adjustment',
        source: args.source,
        created_by: args.actor.name,
        ...common,
      })
      .select('id')
      .single()
    if (error || !data) throw new Error(`Kunde inte spara priset: ${error?.message ?? 'okänt fel'}`)
    return { stepId: (data as { id: string }).id, replacedExisting: false, replacedAutoIndex }
  }

  // ------- Prisändring på avtalsfaktura -------

  /** Fakturan, raderna och avtalet för en prisändring. */
  private static async loadInvoiceForPrice(invoiceId: string, itemId?: string | null) {
    const { data: inv, error } = await supabase
      .from('invoices')
      .select('id, invoice_number, invoice_type, contract_id, is_consolidated, status, fortnox_document_number, billing_period_start, billing_period_end, contract_invoice_kind')
      .eq('id', invoiceId)
      .maybeSingle()
    if (error) throw new Error(`Kunde inte läsa fakturan: ${error.message}`)
    if (!inv) throw new Error('Fakturan hittades inte')
    const invoice = inv as {
      id: string
      invoice_number: string | null
      invoice_type: string | null
      contract_id: string | null
      is_consolidated: boolean | null
      status: string | null
      fortnox_document_number: string | null
      billing_period_start: string | null
      billing_period_end: string | null
      contract_invoice_kind: string | null
    }
    if (invoice.invoice_type !== 'contract') throw new Error('Bara avtalsfakturor har avtalspris')
    if (!invoice.billing_period_start || !invoice.billing_period_end) throw new Error('Fakturan saknar period')
    const { data: itemRows, error: itemErr } = await supabase
      .from('invoice_items')
      .select('id, line_kind, contract_id, article_name, total_price, unit_price, quantity')
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: true })
    if (itemErr) throw new Error(`Kunde inte läsa fakturaraderna: ${itemErr.message}`)
    const items = (itemRows ?? []) as Array<{ id: string; line_kind: string | null; contract_id: string | null; article_name: string; total_price: number | string; unit_price: number | string; quantity: number | string }>
    const premiumRows = items.filter((r) => r.line_kind === 'premium')
    const chosen = itemId ? premiumRows.find((r) => r.id === itemId) : null
    if (itemId && !chosen) throw new Error('Raden är inte en premierad')
    const contractId = chosen?.contract_id ?? invoice.contract_id ?? premiumRows.find((r) => r.contract_id)?.contract_id ?? null
    if (!contractId) throw new Error('Fakturan saknar avtal')
    const contractPremiumRows = premiumRows.filter((r) => (r.contract_id ?? invoice.contract_id) === contractId)
    if (contractPremiumRows.length === 0) throw new Error('Fakturan saknar premierad för avtalet')
    const contractIds = new Set(premiumRows.map((r) => r.contract_id ?? invoice.contract_id).filter(Boolean))
    if (!itemId && contractIds.size > 1) throw new Error('Samlad faktura: välj premieraden som ska ändras')
    const row = chosen ?? (contractPremiumRows.length === 1 ? contractPremiumRows[0] : null)
    if (!row) throw new Error('Avtalet har flera premierader: välj raden som ska ändras')
    return { invoice, items, contractId, row, contractPremiumRows }
  }

  /** Förhandsbeskedet för en prisändring på avtalsfakturan. Skriver inget. */
  static async previewInvoicePriceChange(invoiceId: string, newPrice: number, itemId?: string | null): Promise<InvoicePriceChangeContext> {
    const { invoice, contractId, row, contractPremiumRows } = await this.loadInvoiceForPrice(invoiceId, itemId)
    const contract = await loadIndexContract(supabase, contractId)
    if (!contract) throw new Error('Avtalet hittades inte')
    const [steps, settings] = await Promise.all([loadPremiumSteps(supabase, contractId), this.getSettings(contractId)])
    const oldPremiumTotal = Math.round(contractPremiumRows.reduce((s, r) => s + Number(r.total_price), 0) * 100) / 100
    const newPremiumTotal = Math.round((oldPremiumTotal - Number(row.total_price) + Number(newPrice)) * 100) / 100
    const ps = invoice.billing_period_start as string
    const preview = invoicePriceChangePreview({
      steps,
      fallbackAnnual: contract.annual_value == null ? null : Number(contract.annual_value),
      periodStart: ps,
      periodEnd: invoice.billing_period_end as string,
      oldPremiumTotal,
      newPremiumTotal,
      settings,
      contractDay: previousContractDay(contract, ps) ?? ps,
    })
    return { invoiceId, contractId, itemId: row.id, oldPremiumTotal, newPremiumTotal, preview }
  }

  /**
   * Ändra priset på en avtalsfaktura. Bara admin, motivering krävs. Räknar om
   * radens pris till årspremie, lägger ett 'adjustment'-steg (source
   * 'invoice_price', first_invoice_id = fakturan) från fakturans periodstart
   * (ett automatiskt indexsteg samma dag görs om till justeringen) och räknar
   * om fakturan och avtalets övriga utkast. Textraden "Prisjustering p % från
   * datum, enligt överenskommelse" kommer med vid omräkningen.
   */
  static async changeInvoicePrice(input: {
    invoiceId: string
    newPrice: number
    reason: string
    itemId?: string | null
  }): Promise<PriceChangeResult & { context: InvoicePriceChangeContext }> {
    const actor = await this.requireAdmin()
    const reason = (input.reason ?? '').trim()
    if (!reason) throw new Error('Skriv en motivering')
    if (!(Number(input.newPrice) > 0)) throw new Error('Priset måste vara större än noll')
    const { invoice } = await this.loadInvoiceForPrice(input.invoiceId, input.itemId)
    if (!EDITABLE_STATUSES.has(invoice.status ?? '') || invoice.fortnox_document_number || (invoice.invoice_number ?? '').startsWith('F-')) {
      throw new Error('Fakturan har redan gått till Fortnox och kan inte ändras här')
    }
    const context = await this.previewInvoicePriceChange(input.invoiceId, input.newPrice, input.itemId)
    const steps = await loadPremiumSteps(supabase, context.contractId)
    const from = context.preview.effectiveFrom
    const written = await this.upsertAdjustmentStep({
      contractId: context.contractId,
      steps,
      effectiveFrom: from,
      annual: context.preview.newAnnual,
      source: 'invoice_price',
      note: reason,
      actor,
      firstInvoiceId: input.invoiceId,
    })
    await ContractScopeService.logEvent(context.contractId, {
      event_type: 'billing',
      title: `Pris ändrat på faktura ${invoice.invoice_number ?? ''}`.trim(),
      detail: `${context.preview.oldAnnual != null ? `${context.preview.oldAnnual.toLocaleString('sv-SE')} → ` : ''}${context.preview.newAnnual.toLocaleString(
        'sv-SE'
      )} kr/år från ${from} · ${reason}`,
      metadata: {
        source: 'invoice_price',
        invoice_id: input.invoiceId,
        from: context.preview.oldAnnual,
        to: context.preview.newAnnual,
        increase_percent: context.preview.increasePercent,
        over_cap: context.preview.overCap,
      },
    })
    // Utkasten i fas, fakturan själv inräknad: trappan före ändringen är planen före ändringen
    const recalculated = await ContractDraftSync.syncContractDrafts(context.contractId, { reason: 'Pris ändrat på avtalsfakturan', baselineSteps: steps })
    return { ...written, recalculated, context }
  }

  // ------- Fakturamodalens ruta -------

  /** Underlaget till rutan "Prisjustering" i fakturamodalen, ett per avtal på fakturan. */
  static async getInvoicePriceAdjustment(invoiceId: string): Promise<InvoicePriceAdjustmentInfo[]> {
    const { data: inv, error } = await supabase
      .from('invoices')
      .select('id, invoice_type, contract_id, billing_period_start, billing_period_end, contract_invoice_kind')
      .eq('id', invoiceId)
      .maybeSingle()
    if (error) throw new Error(`Kunde inte läsa fakturan: ${error.message}`)
    const invoice = inv as { id: string; invoice_type: string | null; contract_id: string | null; billing_period_start: string | null; billing_period_end: string | null; contract_invoice_kind: string | null } | null
    if (!invoice || invoice.invoice_type !== 'contract' || !invoice.billing_period_start || !invoice.billing_period_end) return []
    if ((invoice.contract_invoice_kind ?? 'premium') !== 'premium') return []
    const { data: itemRows } = await supabase.from('invoice_items').select('line_kind, contract_id, article_name').eq('invoice_id', invoiceId)
    const items = (itemRows ?? []) as Array<{ line_kind: string | null; contract_id: string | null; article_name: string | null }>
    const ids = new Set<string>()
    if (invoice.contract_id) ids.add(invoice.contract_id)
    for (const it of items) if (it.contract_id && it.line_kind === 'premium') ids.add(it.contract_id)
    if (ids.size === 0) return []
    const indexRows = await this.getIndexValues()
    const settingsMap = await loadIndexSettings(supabase, [...ids])
    const period = { periodStart: invoice.billing_period_start, periodEnd: invoice.billing_period_end }
    const out: InvoicePriceAdjustmentInfo[] = []
    for (const contractId of ids) {
      const contract = await loadIndexContract(supabase, contractId)
      if (!contract) continue
      const { data: labelRow } = await supabase.from('contracts').select('display_name, label, contract_type').eq('id', contractId).maybeSingle()
      const lr = labelRow as { display_name?: string | null; label?: string | null; contract_type?: string | null } | null
      const settings = settingsMap.get(contractId) ?? parseIndexSettings(null)
      const steps = await loadPremiumSteps(supabase, contractId)
      const snaps = contract.billing_anchor_mode === 'start_day'
      const previousPeriodStart = snaps && contract.contract_start_date ? exactPreviousPeriodStart(contract.contract_start_date.slice(0, 10), period.periodStart, period.periodEnd) : null
      // Avtalsdagen som hör till fakturan: ett prissteg i perioden, annars avtalsdagen periodens första faktura börjar på
      const priceStepDays = [...new Set(steps.filter((s) => s.event_type === 'indexation' || s.event_type === 'adjustment').map((s) => s.effective_from))]
      const stepDay = priceStepDays.find((d) => priceNoteBelongsToPeriod(d, period, { snaps, previousPeriodStart })) ?? null
      const candidates = [previousContractDay(contract, period.periodEnd), nextContractDay(contract, period.periodStart)].filter((d): d is string => !!d)
      const contractDay = stepDay ?? candidates.find((d) => priceNoteBelongsToPeriod(d, period, { snaps, previousPeriodStart })) ?? null
      const fallbackAnnual = contract.annual_value == null ? null : Number(contract.annual_value)
      const result = contractDay ? computeIndexation({ settings, steps, contractDay, indexRows, fallbackAnnual }) : null
      const prevYear = contractDay ? previousContractYear(contractDay) : null
      const prevAnnual = contractDay ? premiumBeforeDay(steps, contractDay, fallbackAnnual) : null
      const showIndex = !!result && (settings.index_mode === 'aki' || result.existingStep?.source === 'auto_index')
      const noteOnInvoice = !!result?.invoiceText && items.some((it) => it.line_kind === 'index_note' && (it.article_name ?? '').trim() === result.invoiceText)
      const stateLabel = result ? INDEXATION_STATE_LABEL[result.state] : 'Ingen prisjustering på fakturan'
      const newAnnual = result?.priceAfter ?? null
      out.push({
        contractId,
        contractLabel: (lr?.display_name && lr.display_name.trim()) || lr?.label || lr?.contract_type || null,
        applies: !!contractDay,
        contractDay,
        settings,
        modeLabel: indexModeLabel(settings.index_mode),
        previousYear: prevYear ? { ...prevYear, annual: prevAnnual && prevAnnual > 0 ? prevAnnual : null } : null,
        index:
          showIndex && result
            ? {
                series: result.series,
                seriesLabel: INDEX_SERIES_SHORT[result.series],
                fromMonth: result.fromMonth,
                toMonth: result.toMonth,
                monthsText: `${monthText(result.fromMonth)} till ${monthText(result.toMonth)}`,
                fromValue: result.fromValue,
                toValue: result.toValue,
                fromPreliminary: result.fromPreliminary,
                toPreliminary: result.toPreliminary,
                indexPercent: result.indexPercent,
                percent: result.percent,
                limitApplied: result.limitApplied,
                limitPercent: result.limitPercent,
                reference: result.indexReference,
              }
            : null,
        newPrice: { annual: newAnnual, from: newAnnual != null ? contractDay : null },
        percent: result?.percent ?? null,
        notify: settings.index_notify,
        notifyText: `Avisering till kund: ${settings.index_notify ? 'på' : 'av'} för avtalet`,
        invoiceText: result?.invoiceText ?? null,
        invoiceTextOnInvoice: noteOnInvoice,
        result,
        stateLabel,
        waitingForIndex:
          settings.index_mode === 'aki' &&
          waitingForIndex({ settings, contract, steps, periodStart: period.periodStart, indexRows, fallbackAnnual }).waiting,
      })
    }
    return out
  }

  // ------- Väntar på index -------

  /**
   * Väntar fakturorna på index? I klump för faktureringslistan: fakturorna,
   * radernas avtal (samlade fakturor), avtalen, inställningarna och trapporna
   * läses i block om 100, aldrig en fråga per rad. En faktura väntar när något
   * av dess avtal följer AKI, perioden hör till ett avtalsår vars avtalsdag
   * saknar steg och indexvärdet saknas (waitingForIndex i contractIndexation).
   * Bara redigerbara avtalsfakturor av typen premie prövas.
   */
  static async getWaitingForIndex(invoiceIds: ReadonlyArray<string>): Promise<Map<string, InvoiceWaitingForIndex>> {
    const out = new Map<string, InvoiceWaitingForIndex>()
    const ids = [...new Set(invoiceIds.filter(Boolean))]
    if (ids.length === 0) return out
    type Inv = { id: string; contract_id: string | null; invoice_type: string | null; status: string | null; contract_invoice_kind: string | null; billing_period_start: string | null }
    const invoices: Inv[] = []
    const itemContracts = new Map<string, Set<string>>()
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100)
      const { data, error } = await supabase
        .from('invoices')
        .select('id, contract_id, invoice_type, status, contract_invoice_kind, billing_period_start')
        .in('id', part)
      if (error) throw new Error(`Kunde inte läsa fakturorna: ${error.message}`)
      invoices.push(...((data ?? []) as Inv[]))
      const rows = await fetchAllRows<{ invoice_id: string; contract_id: string | null }>((from, to) =>
        supabase
          .from('invoice_items')
          .select('id, invoice_id, contract_id')
          .in('invoice_id', part)
          .eq('line_kind', 'premium')
          .not('contract_id', 'is', null)
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: Array<{ invoice_id: string; contract_id: string | null }> | null; error: unknown }>
      )
      for (const r of rows) {
        if (!r.contract_id) continue
        itemContracts.set(r.invoice_id, (itemContracts.get(r.invoice_id) ?? new Set()).add(r.contract_id))
      }
    }
    const candidates = invoices.filter(
      (inv) => inv.invoice_type === 'contract' && (inv.contract_invoice_kind ?? 'premium') === 'premium' && !!inv.billing_period_start && EDITABLE_STATUSES.has(inv.status ?? '')
    )
    const contractsOf = (inv: Inv) => [...new Set([...(inv.contract_id ? [inv.contract_id] : []), ...(itemContracts.get(inv.id) ?? [])])]
    const allContractIds = [...new Set(candidates.flatMap(contractsOf))]
    const settings = await loadIndexSettings(supabase, allContractIds)
    const akiIds = allContractIds.filter((id) => settings.get(id)?.index_mode === 'aki')
    const contracts = new Map<string, IndexContractRow>()
    const stepsBy = new Map<string, IndexStepLike[]>()
    for (let i = 0; i < akiIds.length; i += 100) {
      const part = akiIds.slice(i, i + 100)
      const { data, error } = await supabase.from('contracts').select(INDEX_CONTRACT_COLUMNS).in('id', part)
      if (error) throw new Error(`Kunde inte läsa avtalen: ${error.message}`)
      for (const c of (data ?? []) as unknown as IndexContractRow[]) contracts.set(c.id, c)
      const steps = await fetchAllRows<IndexStepLike & { contract_id: string }>((from, to) =>
        supabase
          .from('contract_premium_events')
          .select(`contract_id, ${INDEX_STEP_COLUMNS}`)
          .in('contract_id', part)
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: Array<IndexStepLike & { contract_id: string }> | null; error: unknown }>
      )
      for (const st of steps) stepsBy.set(st.contract_id, [...(stepsBy.get(st.contract_id) ?? []), { ...st, effective_from: String(st.effective_from).slice(0, 10) }])
    }
    const indexRows = akiIds.length > 0 ? await this.getIndexValues() : []
    for (const id of ids) out.set(id, { invoiceId: id, waiting: false, contractIds: [], contractDay: null, reason: null })
    for (const inv of candidates) {
      const entry = out.get(inv.id)!
      for (const cid of contractsOf(inv)) {
        const c = contracts.get(cid)
        const st = settings.get(cid)
        if (!c || !st) continue
        const w = waitingForIndex({
          settings: st,
          contract: c,
          steps: stepsBy.get(cid) ?? [],
          periodStart: inv.billing_period_start as string,
          indexRows,
          fallbackAnnual: c.annual_value == null ? null : Number(c.annual_value),
        })
        if (!w.waiting) continue
        entry.waiting = true
        entry.contractIds.push(cid)
        if (!entry.contractDay) {
          entry.contractDay = w.contractDay
          entry.reason = w.result?.reason ?? 'Väntar på index'
        }
      }
    }
    return out
  }

  /**
   * Väntar fakturan på index? Till sändningen (sendInvoiceToFortnox), som kan
   * fråga innan den skickar. Bygger ingen dialog.
   */
  static async isInvoiceWaitingForIndex(invoiceId: string): Promise<InvoiceWaitingForIndex> {
    return (await this.getWaitingForIndex([invoiceId])).get(invoiceId) ?? { invoiceId, waiting: false, contractIds: [], contractDay: null, reason: null }
  }

  // ------- Indexsidan -------

  /**
   * Översikten för indexsidan: avtal som justeras de närmaste dagarna (förval
   * 90), räknaren per läge, summor per år ur premietrappan, premiesumman i dag
   * per betalningssätt med räkneexemplet för senaste AKI (arbetare) och
   * senaste värdet per serie.
   */
  static async getOverview(opts: { today?: string; days?: number; examplePercent?: number | null } = {}): Promise<IndexOverview> {
    const today = opts.today ?? todayIso()
    const windowEnd = addDaysIso(today, opts.days ?? 90)
    type Row = IndexContractRow & {
      display_name: string | null
      label: string | null
      contract_type: string | null
      template_id: string | null
      oneflow_contract_id: string | null
      customer: { company_name: string | null } | Array<{ company_name: string | null }> | null
    }
    const contracts = await fetchAllRows<Row>((from, to) =>
      supabase
        .from('contracts')
        .select(`${INDEX_CONTRACT_COLUMNS}, display_name, label, contract_type, template_id, oneflow_contract_id, customer:customers!contracts_customer_id_fkey(company_name)`)
        .in('status', ['signed', 'active'])
        .eq('type', 'contract')
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>
    )
    const live = contracts.filter((c) => {
      if (c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')) return false
      if (!c.terminated_at) return true
      const last = c.effective_end_date ?? c.contract_end_date
      return !last || last >= today
    })
    const ids = live.map((c) => c.id)
    const [settingsMap, indexRows, allSteps] = await Promise.all([
      loadIndexSettings(supabase, ids),
      this.getIndexValues(),
      fetchAllRows<IndexStepLike & { contract_id: string }>((from, to) =>
        supabase
          .from('contract_premium_events')
          .select(`contract_id, ${INDEX_STEP_COLUMNS}`)
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: Array<IndexStepLike & { contract_id: string }> | null; error: unknown }>
      ),
    ])
    const stepsBy = new Map<string, IndexStepLike[]>()
    for (const s of allSteps) {
      const list = stepsBy.get(s.contract_id) ?? []
      list.push({ ...s, effective_from: String(s.effective_from).slice(0, 10) })
      stepsBy.set(s.contract_id, list)
    }

    const upcoming: IndexOverviewRow[] = []
    for (const c of live) {
      const settings = settingsMap.get(c.id) ?? parseIndexSettings(null)
      const day = nextContractDay(c, today)
      if (!day || day > windowEnd) continue
      if (c.billing_active === false) continue
      const steps = stepsBy.get(c.id) ?? []
      const result = computeIndexation({ settings, steps, contractDay: day, indexRows, fallbackAnnual: c.annual_value == null ? null : Number(c.annual_value) })
      const covering = await premiumInvoicesCovering(supabase, c.id, day)
      const inv = covering.sort((a, b) => (b.billing_period_start ?? '').localeCompare(a.billing_period_start ?? ''))[0] ?? null
      const calcDay = indexCalculationDay(day)
      const tiny = INDEX_SERIES_TINY[result.series]
      const seriesText =
        settings.index_mode === 'aki'
          ? `${tiny} · ${monthText(result.fromMonth).replace(/^(\w{3})\w*/, '$1')} till ${monthText(result.toMonth).replace(/^(\w{3})\w*/, '$1')}`
          : indexModeLabel(settings.index_mode)
      let statusLabel: string
      if (inv) statusLabel = INVOICE_STATUS_LABEL[inv.status ?? ''] ?? 'Faktura skapad'
      else if (result.state === 'manual_missing') statusLabel = 'Nytt pris saknas'
      else if (today < calcDay && (result.state === 'apply' || result.state === 'waiting_for_index')) statusLabel = `Räknas ${calcDay}`
      else statusLabel = INDEXATION_STATE_LABEL[result.state]
      const cust = Array.isArray(c.customer) ? c.customer[0] : c.customer
      upcoming.push({
        contractId: c.id,
        customerId: c.customer_id ?? null,
        customerName: cust?.company_name ?? null,
        contractLabel: (c.display_name && c.display_name.trim()) || c.label || c.contract_type || null,
        mode: settings.index_mode ?? 'not_set',
        modeLabel: indexModeLabel(settings.index_mode),
        series: result.series,
        seriesText,
        contractDay: day,
        calculationDay: calcDay,
        result,
        invoice: inv ? { id: inv.id, invoice_number: inv.invoice_number, status: inv.status, locked: isLockedInvoice(inv) } : null,
        statusLabel,
      })
    }
    upcoming.sort((a, b) => a.contractDay.localeCompare(b.contractDay) || (a.customerName ?? '').localeCompare(b.customerName ?? '', 'sv'))

    const counts = countIndexModes(live.map((c) => settingsMap.get(c.id)?.index_mode ?? null))
    const years = premiumYearSummary(live.map((c) => ({ id: c.id, steps: stepsBy.get(c.id) ?? [] })))
    const latest = {
      AKI_ARB_N: latestTwelveMonthChange(indexRows, 'AKI_ARB_N'),
      AKI_TJM_N: latestTwelveMonthChange(indexRows, 'AKI_TJM_N'),
    } as Record<IndexSeriesKey, ReturnType<typeof latestTwelveMonthChange>>
    const examplePercent = opts.examplePercent !== undefined ? opts.examplePercent : latest.AKI_ARB_N?.percent ?? null
    const premiumToday = premiumTodaySummary(
      live.map((c) => {
        const steps = stepsBy.get(c.id) ?? []
        const annual = annualValueInForce(
          { annual_value: c.annual_value == null ? 0 : Number(c.annual_value) },
          steps.map((s) => ({ effective_from: s.effective_from, annual_value: Number(s.annual_value), event_type: s.event_type ?? null })),
          today
        )
        return { annual, billing_frequency: c.billing_frequency == null ? null : String(c.billing_frequency) }
      }),
      examplePercent
    )
    const { data: fetchedRow } = await supabase.from('index_values').select('fetched_at').order('fetched_at', { ascending: false }).limit(1).maybeSingle()
    return {
      today,
      windowEnd,
      upcoming,
      counts,
      countsText: indexModeCounterText(counts),
      years,
      premiumToday: { ...premiumToday, percent: examplePercent },
      latest,
      lastFetched: localDateKey((fetchedRow as { fetched_at?: string } | null)?.fetched_at ?? null),
    }
  }

  /** Serierna som finns, med etiketter (till väljaren i inställningarna). */
  static seriesOptions(): Array<{ key: IndexSeriesKey; label: string; short: string }> {
    return (Object.keys(INDEX_SERIES) as IndexSeriesKey[]).map((key) => ({ key, label: INDEX_SERIES[key].label, short: INDEX_SERIES_SHORT[key] }))
  }
}
