// src/components/admin/invoicing/queue/useInvoiceIndexMarks.ts
// Indexmärkningen i faktureringslistan (Avtalskunder): avtalets
// prisjusteringsläge per faktura och procenten när fakturan bär en
// prisjustering. Läses i klump efter att listan visats, så listan väntar inte:
//  - lägena för alla avtal i en fråga (contracts.index_mode, bläddrar med range)
//  - fakturornas premierader och textrader (line_kind 'premium' och
//    'index_note') i block om 100 fakturor, bläddrar med range.
// Procenten tas ur textraden som planeraren skriver under premieraden:
// "Indexuppräkning 3,6 % enligt ..." eller "Prisjustering 4,5 % från ...".
// Andra textrader ("Avser: ...", "ingår i avtalet") räknas inte.
// Därefter, i ett andra steg som inte håller upp lägena, om utkastet väntar på
// index (ContractIndexService.getWaitingForIndex) och om det är ändrat för hand
// (ContractDraftSync.getHandEditedFlags). Båda läser i block om 100 fakturor.

import { useEffect, useState } from 'react'
import { supabase } from '../../../../lib/supabase'
import { fetchAllRows } from '../../../../lib/fetchAllRows'
import { indexModeKey, type IndexMode, type IndexModeKey } from '../../../../shared/contractIndexation'
import { ContractIndexService } from '../../../../services/contractIndexService'
import { ContractDraftSync } from '../../../../services/contractDraftSync'

export interface InvoiceIndexMark {
  /** Lägena för fakturans avtal, utan dubbletter */
  modes: IndexModeKey[]
  /** Prisjusteringens procent på fakturan, null om fakturan inte bär någon */
  percent: number | null
  /** Utkastet väntar på index (avtalet följer AKI, indexvärdet för avtalsdagen saknas) */
  waitingForIndex: boolean
  /** Utkastet är ändrat för hand och räknas inte om automatiskt. Utan signatur ('unknown') räknas det inte som ändrat. */
  handEdited: boolean
}

interface InvoiceLike {
  id: string
  contract_id: string | null
}

const PRICE_NOTE = /^(?:Indexuppräkning|Prisjustering) (-?\d+(?:,\d+)?) %/

/** Procenten ur en textrad om prisjustering, annars null. */
export function priceNotePercent(text: string | null | undefined): number | null {
  const m = PRICE_NOTE.exec((text ?? '').trim())
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** invoices ska vara en stabil referens (state), annars läses raderna om vid varje rendering. */
export function useInvoiceIndexMarks(invoices: ReadonlyArray<InvoiceLike>): Map<string, InvoiceIndexMark> {
  const [marks, setMarks] = useState<Map<string, InvoiceIndexMark>>(new Map())

  useEffect(() => {
    let alive = true
    if (invoices.length === 0) {
      setMarks(new Map())
      return
    }
    const run = async () => {
      // Lägena för alla avtal i en fråga. Saknas kolumnen (migrationen inte körd) visas inget läge.
      const modeById = new Map<string, IndexMode | null>()
      let modesOk = true
      try {
        const rows = await fetchAllRows<{ id: string; index_mode: string | null }>((from, to) =>
          supabase.from('contracts').select('id, index_mode').order('id').range(from, to) as unknown as PromiseLike<{
            data: Array<{ id: string; index_mode: string | null }> | null
            error: unknown
          }>
        )
        for (const r of rows) {
          const m = r.index_mode
          modeById.set(r.id, m === 'aki' || m === 'manual' || m === 'none' ? m : null)
        }
      } catch (err) {
        modesOk = false
        console.warn('[Fakturering] Prisjusteringslägena kunde inte läsas:', err)
      }

      // Premierader (avtalen på samlade fakturor) och textrader
      const ids = invoices.map((i) => i.id)
      const items: Array<{ invoice_id: string; line_kind: string | null; contract_id: string | null; article_name: string | null }> = []
      try {
        for (let i = 0; i < ids.length; i += 100) {
          const part = ids.slice(i, i + 100)
          const rows = await fetchAllRows<(typeof items)[number]>((from, to) =>
            supabase
              .from('invoice_items')
              .select('id, invoice_id, line_kind, contract_id, article_name')
              .in('invoice_id', part)
              .in('line_kind', ['premium', 'index_note'])
              .order('id')
              .range(from, to) as unknown as PromiseLike<{ data: typeof items | null; error: unknown }>
          )
          items.push(...rows)
        }
      } catch (err) {
        console.warn('[Fakturering] Fakturaraderna för indexmärkningen kunde inte läsas:', err)
      }
      if (!alive) return

      const contractsBy = new Map<string, string[]>()
      const percentBy = new Map<string, number>()
      for (const inv of invoices) contractsBy.set(inv.id, inv.contract_id ? [inv.contract_id] : [])
      for (const it of items) {
        if (it.line_kind === 'premium' && it.contract_id) {
          const list = contractsBy.get(it.invoice_id) ?? []
          if (!list.includes(it.contract_id)) list.push(it.contract_id)
          contractsBy.set(it.invoice_id, list)
        } else if (it.line_kind === 'index_note' && !percentBy.has(it.invoice_id)) {
          const p = priceNotePercent(it.article_name)
          if (p != null) percentBy.set(it.invoice_id, p)
        }
      }

      const out = new Map<string, InvoiceIndexMark>()
      for (const inv of invoices) {
        const cids = contractsBy.get(inv.id) ?? []
        const modes = modesOk && cids.length > 0 ? [...new Set(cids.map((c) => indexModeKey(modeById.get(c) ?? null)))] : []
        out.set(inv.id, { modes, percent: percentBy.get(inv.id) ?? null, waitingForIndex: false, handEdited: false })
      }
      setMarks(out)

      // Steg två: väntar på index och ändrat för hand, i klump. Ett fel här tar inte bort lägena.
      const [waiting, edited] = await Promise.all([
        ContractIndexService.getWaitingForIndex(ids).catch((err) => {
          console.warn('[Fakturering] Kunde inte läsa vilka utkast som väntar på index:', err)
          return null
        }),
        ContractDraftSync.getHandEditedFlags(ids).catch((err) => {
          console.warn('[Fakturering] Kunde inte läsa vilka utkast som är ändrade för hand:', err)
          return null
        }),
      ])
      if (!alive || (!waiting && !edited)) return
      const next = new Map<string, InvoiceIndexMark>()
      for (const [id, mark] of out) {
        next.set(id, {
          ...mark,
          waitingForIndex: waiting?.get(id)?.waiting === true,
          handEdited: edited?.get(id) === 'hand_edited',
        })
      }
      setMarks(next)
    }
    run()
    return () => {
      alive = false
    }
    // Listan är state i föräldern: ny array vid varje laddning
  }, [invoices])

  return marks
}
