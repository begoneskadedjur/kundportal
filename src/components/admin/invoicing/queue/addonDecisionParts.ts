// src/components/admin/invoicing/queue/addonDecisionParts.ts
// Delar till gruppen Tillägg att besluta (AddonDecisionGroup): beslutsrutans
// underlag för en rad och nyckeltalet först i Faktureringens nyckeltalsrad.

import type { AddonDecisionPrompt } from '../../customers/record/AddonDecisionCore'
import { addonDecisionInvoice, krText, workdaysSince, workdaysText, type AddonQueueRow } from '../../../../shared/addonDecisionQueue'
import type { Kpi } from './QueueParts'

/** Ankaret som koordinatorns startsida länkar till (?tillagg=1) */
export const ADDON_GROUP_ANCHOR = 'tillagg-att-besluta'

/** Beslutsrutans underlag för en rad: samma form som kundkortet bygger */
export function promptForQueueRow(row: AddonQueueRow): AddonDecisionPrompt {
  return {
    contractId: row.contract_id,
    contractLabel: row.contract_name,
    bricks: row.types.map((t) => ({
      brick: {
        unitId: row.unit_id,
        stationTypeId: t.station_type_id,
        stationTypeName: t.name,
        model: t.model,
        count: t.count,
        outdoorIds: t.outdoor_ids,
        indoorIds: t.indoor_ids,
      },
      unitName: row.unit_name,
    })),
    zone: 'equipment',
    annualInForce: row.contract_annual_value,
  }
}

/** Nyckeltalet först i raden: antal enheter och beloppet som faktureras vid beslut */
export function addonDecisionKpi(rows: AddonQueueRow[], today: string): Kpi | null {
  if (rows.length === 0) return null
  const total = rows.reduce((s, r) => s + addonDecisionInvoice(r, today).total, 0)
  const oldest = Math.max(...rows.map((r) => workdaysSince(r.marked_day, today)))
  return {
    key: 'addon-decide',
    label: 'Tillägg att besluta',
    tone: 'yellow',
    count: rows.length,
    sum: krText(total),
    hint: oldest > 0 ? `Äldsta väntat ${workdaysText(oldest)}, exkl. moms` : 'Utsatt i dag, exkl. moms',
  }
}

