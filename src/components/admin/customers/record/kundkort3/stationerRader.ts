// src/components/admin/customers/record/kundkort3/stationerRader.ts
// Raderna i Stationer och tillägg (kundkort 3, etapp 10). Rena funktioner med
// test:
//   attBeslutaRader  tilläggsstationer som väntar på beslut, en rad per avtal
//                    och enhet med stationstyperna, äldst överst
//   bestandsRader    beståndet per enhet: stationer, tillägg, avtalat mot på
//                    plats och läge, det som behöver åtgärdas överst
// Texterna nämner alltid stationstypen (minnet: kundvyer och stationsikoner).

import type { AddonBrick } from '../../../../../types/addonStations'
import type { ContractWorkItem } from '../../../../../shared/contractWorkItems'
import type { RecordContractSite } from '../../../../../hooks/useCustomerRecord'
import type { Scope, TreeModel } from '../kundkort2/selection'
import type { StationInfo } from '../kundkort2/useKundkortData'
import { svensktDatum } from './arendegrupper'

export type Ton = 'gron' | 'gul' | 'rod' | 'bla' | 'gra'

export interface AttBeslutaRad {
  nyckel: string
  contractId: string
  unitId: string
  enhet: string
  typer: { namn: string; antal: number }[]
  antal: number
  /** Äldsta dagen i arbetslistan (ÅÅÅÅ-MM-DD), null utan arbetslista */
  sedan: string | null
  /** Ärendena där stationerna sattes ut */
  arenden: string[]
}

/** "3 st Betongstation och 1 st Slagfälla" */
export function typerText(typer: { namn: string; antal: number }[]): string {
  const delar = typer.map((t) => `${t.antal} st ${t.namn}`)
  if (delar.length <= 1) return delar[0] ?? ''
  return `${delar.slice(0, -1).join(', ')} och ${delar[delar.length - 1]}`
}

export function attBeslutaRader(p: {
  /** Avtalen i visningsordning med brickorna för deras kundrader */
  avtal: { contractId: string; bricks: AddonBrick[] }[]
  workItems: ContractWorkItem[]
  scope: Scope
  unitName: (unitId: string) => string
}): AttBeslutaRad[] {
  const sedda = new Set<string>()
  const rader = new Map<string, AttBeslutaRad>()
  for (const a of p.avtal) {
    if (p.scope.contractIds && !p.scope.contractIds.has(a.contractId)) continue
    for (const b of a.bricks) {
      if (p.scope.unitIds && !p.scope.unitIds.has(b.unitId)) continue
      // En bricka hör till kundraden, inte avtalet: första avtalet som omfattar enheten tar den
      const brickKey = `${b.unitId}|${b.stationTypeId ?? ''}|${b.model}`
      if (sedda.has(brickKey)) continue
      sedda.add(brickKey)
      const nyckel = `${a.contractId}|${b.unitId}`
      const rad =
        rader.get(nyckel) ??
        ({ nyckel, contractId: a.contractId, unitId: b.unitId, enhet: p.unitName(b.unitId), typer: [], antal: 0, sedan: null, arenden: [] } as AttBeslutaRad)
      const typ = rad.typer.find((t) => t.namn === b.stationTypeName)
      if (typ) typ.antal += b.count
      else rad.typer.push({ namn: b.stationTypeName, antal: b.count })
      rad.antal += b.count
      rader.set(nyckel, rad)
    }
  }
  for (const rad of rader.values()) {
    rad.typer.sort((x, y) => y.antal - x.antal || x.namn.localeCompare(y.namn, 'sv'))
    const items = p.workItems.filter(
      (w) => w.kind === 'addon_decide' && w.unit_id === rad.unitId && (!w.contract_id || w.contract_id === rad.contractId)
    )
    const dagar = items.map((w) => svensktDatum(w.sort_at)).filter((d): d is string => !!d).sort()
    rad.sedan = dagar[0] ?? null
    rad.arenden = [...new Set(items.map((w) => w.case_number).filter((x): x is string => !!x))].sort()
  }
  return [...rader.values()].sort(
    (x, y) => (x.sedan ?? '9999').localeCompare(y.sedan ?? '9999') || x.enhet.localeCompare(y.enhet, 'sv')
  )
}

export interface BestandsRad {
  unitId: string
  contractId: string | null
  namn: string
  /** null innan stationerna är lästa */
  stationer: number | null
  tillagg: number | null
  /** Summan av avtalat antal, null när inget avtalat antal finns */
  avtalat: number | null
  vantar: number
  motPaPlats: { ton: Ton; text: string }
  lage: { ton: Ton; text: string }
}

const LAGE_ORDNING: Record<Ton, number> = { rod: 0, gul: 1, bla: 2, gron: 3, gra: 4 }

const summa = (m: Record<string, number> | null | undefined): number | null => {
  if (!m) return null
  const v = Object.values(m)
  return v.length === 0 ? null : v.reduce((s, n) => s + Number(n || 0), 0)
}

export function bestandsRader(p: {
  unitIds: string[]
  rootId: string
  model: TreeModel
  contractSites: Pick<RecordContractSite, 'id' | 'agreed_station_counts'>[]
  stationer: StationInfo | null
  /** Tilläggsstationer att besluta per kundrad */
  vantar: Map<string, number>
  namn: (unitId: string) => string
}): BestandsRad[] {
  const out: BestandsRad[] = []
  for (const id of [...new Set(p.unitIds)]) {
    const tc = p.model.contracts.find((c) => c.units.some((u) => u.unitId === id)) ?? null
    const tu = tc?.units.find((u) => u.unitId === id) ?? null
    const stationer = p.stationer ? p.stationer.total.get(id) ?? 0 : null
    const tillagg = p.stationer ? p.stationer.addon.get(id) ?? 0 : null
    // Huvudkontoret utan egna stationer är ingen plats i beståndet
    if (id === p.rootId && !tu && stationer === 0) continue
    const egen = tu?.contractSiteId ? p.contractSites.find((cs) => cs.id === tu.contractSiteId)?.agreed_station_counts : null
    const delens = tu?.partId ? tc?.parts.find((x) => x.part.id === tu.partId)?.part.agreed_station_counts : null
    const avtalat = summa(egen) ?? summa(delens)
    const vantar = p.vantar.get(id) ?? 0

    let motPaPlats: BestandsRad['motPaPlats']
    if (stationer == null) motPaPlats = { ton: 'gra', text: 'räknas' }
    else if (avtalat == null) motPaPlats = tillagg ? { ton: 'gul', text: `${tillagg} tillägg utöver avtalet` } : { ton: 'gra', text: 'inget avtalat antal' }
    else if (stationer === avtalat) motPaPlats = { ton: 'gron', text: 'stämmer' }
    else if (stationer > avtalat) motPaPlats = { ton: 'gul', text: `+${stationer - avtalat} utöver avtalet` }
    else motPaPlats = { ton: 'gul', text: `${avtalat - stationer} färre än avtalat` }

    let lage: BestandsRad['lage']
    if (tu?.activeTo) lage = { ton: 'rod', text: `uppsagd, sista dag ${tu.activeTo}` }
    else if (vantar > 0) lage = { ton: 'gul', text: `${vantar} tillägg att besluta` }
    else if (stationer === 0) lage = { ton: 'gra', text: 'inga stationer' }
    else lage = { ton: 'gron', text: 'inget att åtgärda' }

    out.push({ unitId: id, contractId: tc?.contract.id ?? null, namn: p.namn(id), stationer, tillagg, avtalat, vantar, motPaPlats, lage })
  }
  return out.sort(
    (a, b) =>
      b.vantar - a.vantar ||
      LAGE_ORDNING[a.lage.ton] - LAGE_ORDNING[b.lage.ton] ||
      (b.stationer ?? 0) - (a.stationer ?? 0) ||
      a.namn.localeCompare(b.namn, 'sv')
  )
}
