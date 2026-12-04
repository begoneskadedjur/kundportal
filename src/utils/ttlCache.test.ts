import { describe, it, expect, vi } from 'vitest'
import { createTtlCache } from './ttlCache'

describe('createTtlCache', () => {
  it('ett anrop per nyckel inom livslängden, även samtidiga', async () => {
    let t = 0
    const cache = createTtlCache<string>(1000, () => t)
    const load = vi.fn(async () => 'lista')
    await Promise.all([cache.get('k|a', load), cache.get('k|a', load), cache.get('k|a', load)])
    expect(load).toHaveBeenCalledTimes(1)
    t = 999
    await cache.get('k|a', load)
    expect(load).toHaveBeenCalledTimes(1)
    t = 1001
    await cache.get('k|a', load)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('olika nycklar och misslyckade anrop sparas inte', async () => {
    const cache = createTtlCache<string | null>(1000)
    const fail = vi.fn(async () => {
      throw new Error('nej')
    })
    await expect(cache.get('x', fail)).rejects.toThrow('nej')
    await Promise.resolve()
    expect(cache.size()).toBe(0)
    await cache.get('y', async () => null)
    expect(cache.size()).toBe(1)
    cache.clear()
    expect(cache.size()).toBe(0)
  })
})
