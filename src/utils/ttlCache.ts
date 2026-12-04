// src/utils/ttlCache.ts
// Enkel cache med livslängd för sessionen. Samtidiga anrop med samma nyckel
// delar på samma löfte, så en lista med många rader gör ett anrop per nyckel.
// Misslyckade anrop sparas inte.

export interface TtlCache<T> {
  get(key: string, load: () => Promise<T>): Promise<T>
  clear(): void
  size(): number
}

export function createTtlCache<T>(ttlMs: number, now: () => number = Date.now): TtlCache<T> {
  const entries = new Map<string, { expires: number; value: Promise<T> }>()
  return {
    get(key, load) {
      const hit = entries.get(key)
      const t = now()
      if (hit && hit.expires > t) return hit.value
      const value = load()
      entries.set(key, { expires: t + ttlMs, value })
      value.catch(() => {
        if (entries.get(key)?.value === value) entries.delete(key)
      })
      return value
    },
    clear() {
      entries.clear()
    },
    size() {
      return entries.size
    },
  }
}
