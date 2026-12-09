// src/components/technician/ny/utrustning/avetableringScope.ts
// Avetableringsärendets omfattning ur cases.decommission_scope (skrivs av
// servern vid uppsägningen, api/_lib/avetablering.ts).

export interface AvetableringScope {
  /** Avtalets stationer ingår (avtalets avetablering) */
  includesContractStations: boolean
  /** Tilläggsstationer som ärendet tar (samma dag eller tilläggens eget besök) */
  addonIds: string[]
}

export function scopeFromCase(raw: unknown): AvetableringScope {
  const s = (raw ?? {}) as { includes_contract_stations?: boolean; addon_station_ids?: { id: string }[] }
  return {
    includesContractStations: s.includes_contract_stations === true,
    addonIds: (s.addon_station_ids ?? []).map((a) => a.id),
  }
}
