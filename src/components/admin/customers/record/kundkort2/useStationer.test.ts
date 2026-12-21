// Kundkortets enda stationsläsning (etapp 2): varje tabell läses en gång och
// de fyra gamla läsningarnas resultat räknas ur samma rader.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ anrop: [] as string[], rader: new Map<string, unknown[]>() }))

vi.mock('../../../../../lib/supabase', () => {
  const fraga = (tabell: string) => {
    db.anrop.push(tabell)
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'in', 'is', 'order', 'range']) q[m] = () => q
    q.then = (ok: (v: unknown) => unknown, fel?: (e: unknown) => unknown) =>
      Promise.resolve({ data: db.rader.get(tabell) ?? [], error: null }).then(ok, fel)
    return q
  }
  return { supabase: { from: fraga } }
})

import { inomhusPerAgare, lasStationer, stationInfoFran, tillaggsbrickorFran, tillaggsstationerFran } from './useStationer'
import { buildAddonBricks } from '../../../../../hooks/useAddonBricks'

const ute = (o: Record<string, unknown>) => ({
  id: 'u',
  customer_id: 'e1',
  contract_id: null,
  status: 'active',
  is_addon: false,
  station_type_id: 't1',
  addon_billing_model: null,
  addon_contract_mode: null,
  addon_contract_id: null,
  addon_unit_price_annual: null,
  addon_unit_cost: null,
  station_type_data: { name: 'Råttbox' },
  ...o,
})

beforeEach(() => {
  db.anrop.length = 0
  db.rader.clear()
  db.rader.set('equipment_placements', [
    ute({ id: 'u1' }),
    ute({ id: 'u2', is_addon: true, addon_billing_model: 'per_year', addon_unit_price_annual: '400' }),
    ute({ id: 'u3', status: 'removed', is_addon: true }),
    ute({ id: 'u4', status: 'inactive' }),
  ])
  db.rader.set('floor_plans', [{ id: 'p1', customer_id: 'e2' }])
  db.rader.set('indoor_stations', [
    { ...ute({ id: 'i1', station_type_id: null }), floor_plan_id: 'p1', station_type: 'fluga' },
    { ...ute({ id: 'i2' }), floor_plan_id: 'p1', station_type: null, status: 'removed' },
  ])
})

describe('lasStationer', () => {
  it('läser varje tabell en gång', async () => {
    await lasStationer(['e1', 'e2'])
    expect(db.anrop.sort()).toEqual(['equipment_placements', 'floor_plans', 'indoor_stations'])
  })

  it('ger samma tal som de gamla läsningarna', async () => {
    const rader = await lasStationer(['e1', 'e2'])
    // useStationInfo: allt utom removed räknas, unitOf har alla
    const info = stationInfoFran(rader)
    expect(info.total.get('e1')).toBe(3)
    expect(info.total.get('e2')).toBe(1)
    expect(info.addon.get('e1')).toBe(1)
    expect(info.unitOf.get('u3')).toBe('e1')
    expect(info.unitOf.get('i2')).toBe('e2')
    expect(info.byType.get('e2')?.get('kod:fluga')).toBe(1)
    // useAddonBricks: bara aktiva stationer
    const { outdoor, indoor } = tillaggsbrickorFran(rader)
    expect(outdoor.map((r) => r.id)).toEqual(['u1', 'u2'])
    expect(indoor.map((r) => r.id)).toEqual(['i1'])
    const bricks = buildAddonBricks(outdoor, indoor)
    expect(bricks.addonBricksByCustomer.get('e1')?.[0].count).toBe(1)
    expect(bricks.addonBricksByCustomer.get('e1')?.[0].stationTypeName).toBe('Råttbox')
    // useAddonData: tillägg som inte är borttagna
    const tillagg = tillaggsstationerFran(rader)
    expect(tillagg.map((s) => s.id)).toEqual(['u2'])
    expect(tillagg[0].priceAnnual).toBe(400)
    // Regionkartan: inomhus utom removed
    expect(inomhusPerAgare(rader).get('e2')).toBe(1)
  })

  it('läser inget utan kundrader', async () => {
    expect(await lasStationer([])).toEqual([])
    expect(db.anrop).toEqual([])
  })
})
