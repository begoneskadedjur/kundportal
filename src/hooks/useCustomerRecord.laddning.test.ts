// Kundkortets fasade laddning (kundkort 3, etapp 2): en fråga som felar ger
// läget 'fel' och felets text, aldrig en tyst tom lista.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  /** Tabeller som ska fela, med felets text */
  felar: new Map<string, string>(),
  /** Rader per tabell */
  rader: new Map<string, unknown[]>(),
  anrop: [] as string[],
}))

vi.mock('../lib/supabase', () => {
  const fraga = (tabell: string) => {
    db.anrop.push(tabell)
    const svar = () =>
      db.felar.has(tabell)
        ? { data: null, error: { message: db.felar.get(tabell)! } }
        : { data: db.rader.get(tabell) ?? [], error: null }
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'in', 'is', 'or', 'order', 'range', 'not']) q[m] = () => q
    q.then = (ok: (v: unknown) => unknown, fel?: (e: unknown) => unknown) => Promise.resolve(svar()).then(ok, fel)
    return q
  }
  return { supabase: { from: fraga, rpc: () => Promise.resolve({ data: [], error: null }) } }
})

import { karnData, lasKarna, lasMangd, medMangd } from './useCustomerRecord'

const HK = { id: 'hk', parent_customer_id: null, company_name: 'Kund', site_name: null, organization_number: null, annual_value: null }

beforeEach(() => {
  db.felar.clear()
  db.rader.clear()
  db.anrop.length = 0
  db.rader.set('customers', [HK])
})

describe('fasad laddning', () => {
  it('kärnan ger kunden med övriga mängder i läget laddar', async () => {
    const k = await lasKarna('hk')
    const data = karnData(k)
    expect(data.root.id).toBe('hk')
    expect(data.lage.fakturor).toBe('laddar')
    expect(data.lage.arenden).toBe('laddar')
    expect(data.lage.premie).toBe('klar')
    // Kundraden och enheterna i en fråga när raden är huvudkontoret
    expect(db.anrop.filter((t) => t === 'customers')).toHaveLength(1)
  })

  it('felar fakturorna blir läget fel med felets text, inte en tom lista som klar', async () => {
    db.felar.set('invoices', 'canceling statement due to statement timeout')
    const k = await lasKarna('hk')
    let data = karnData(k)
    data = medMangd(data, 'fakturor', await lasMangd(k, 'fakturor', 0))
    expect(data.lage.fakturor).toBe('fel')
    expect(data.fel.fakturor).toContain('statement timeout')
    expect(data.invoices).toEqual([])
  })

  it('Försök igen som lyckas tar bort felet', async () => {
    db.felar.set('invoices', 'timeout')
    const k = await lasKarna('hk')
    let data = medMangd(karnData(k), 'fakturor', await lasMangd(k, 'fakturor', 0))
    db.felar.delete('invoices')
    db.rader.set('invoices', [{ id: 'f1', customer_id: 'hk' }])
    data = medMangd(data, 'fakturor', await lasMangd(k, 'fakturor', 0))
    expect(data.lage.fakturor).toBe('klar')
    expect(data.fel.fakturor).toBeUndefined()
    expect(data.invoices).toHaveLength(1)
  })

  it('ärenden som felar ger fel, inte tomma ärenden och antal noll', async () => {
    db.felar.set('cases', 'column cases.x does not exist')
    const k = await lasKarna('hk')
    const data = medMangd(karnData(k), 'arenden', await lasMangd(k, 'arenden', 0))
    expect(data.lage.arenden).toBe('fel')
  })

  it('premietrappan som felar fäller inte kortet men märks som fel', async () => {
    db.felar.set('contract_premium_events', 'timeout')
    const data = karnData(await lasKarna('hk'))
    expect(data.lage.premie).toBe('fel')
    expect(data.fel.premie).toBe('timeout')
  })

  it('avtalen som felar fäller kärnan (kortet kan inte ritas utan dem)', async () => {
    db.felar.set('contracts', 'timeout')
    await expect(lasKarna('hk')).rejects.toThrow('Kunde inte hämta avtal')
  })

  it('en enhet läser huvudkontoret och syskonen i en fråga till', async () => {
    db.rader.set('customers', [
      HK,
      { ...HK, id: 'e1', parent_customer_id: 'hk', site_name: 'Enhet 1' },
      { ...HK, id: 'e2', parent_customer_id: 'hk', site_name: 'Enhet 2' },
    ])
    const k = await lasKarna('e1')
    expect(k.root.id).toBe('hk')
    expect(k.customer.id).toBe('e1')
    expect(k.units.map((u) => u.id)).toEqual(['e1', 'e2'])
    expect(db.anrop.filter((t) => t === 'customers')).toHaveLength(2)
  })
})
