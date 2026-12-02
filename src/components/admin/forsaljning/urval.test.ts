import { describe, expect, it } from 'vitest'
import { adressFranGammal, lasUrval, periodFor, skrivUrval } from './urval'
import { behorighetFor, tillatenFlik } from './behorighet'
import { utfallsrader } from './forfragningar/forfragningarData'
import { TOM_MATT, type StatRad } from '../../../services/webLeadStatistikService'

const IDAG = new Date(2026, 11, 2) // 2026-12-02

describe('periodFor', () => {
  it('snabbvalen slutar i går', () => {
    expect(periodFor('7', IDAG)).toEqual({ fran: '2026-11-25', till: '2026-12-01' })
    expect(periodFor('30', IDAG)).toEqual({ fran: '2026-11-02', till: '2026-12-01' })
    expect(periodFor('sedan', IDAG)).toEqual({ fran: '2026-10-05', till: '2026-12-01' })
    expect(periodFor('12m', IDAG)).toEqual({ fran: '2026-01-01', till: '2026-12-01' })
  })
  it('Denna månad den första blir bara i dag', () => {
    expect(periodFor('manad', IDAG)).toEqual({ fran: '2026-12-01', till: '2026-12-01' })
    expect(periodFor('manad', new Date(2026, 11, 1))).toEqual({ fran: '2026-12-01', till: '2026-12-01' })
    expect(periodFor('manad', new Date(2026, 10, 20))).toEqual({ fran: '2026-11-01', till: '2026-11-19' })
  })
})

describe('lasUrval', () => {
  it('standard: Översikt, 30 dagar, jämförelse på, första året', () => {
    const u = lasUrval(new URLSearchParams(), IDAG)
    expect(u.flik).toBe('oversikt')
    expect(u.period).toBe('30')
    expect(u.jamfor).toBe(true)
    expect(u.fore).toEqual({ fran: '2026-10-03', till: '2026-11-01' })
    expect(u.avtal).toBe('ar1')
    expect(u.gran).toBe('dag')
  })
  it('Sedan 2026-10-05 har jämförelsen av och veckor', () => {
    const u = lasUrval(new URLSearchParams('period=sedan'), IDAG)
    expect(u.jamfor).toBe(false)
    expect(u.fore).toBeNull()
    expect(u.dagar).toBe(58)
    expect(u.gran).toBe('vecka')
  })
  it('egen period och avtal hela ur adressen', () => {
    const u = lasUrval(new URLSearchParams('flik=annonser&period=egen&fran=2026-10-01&till=2026-10-31&avtal=hela&jamfor=0'), IDAG)
    expect(u).toMatchObject({ flik: 'annonser', fran: '2026-10-01', till: '2026-10-31', avtal: 'hela', jamfor: false, giltig: true })
  })
  it('okända värden ger standard', () => {
    const u = lasUrval(new URLSearchParams('flik=x&period=y&avtal=z'), IDAG)
    expect(u).toMatchObject({ flik: 'oversikt', period: '30', avtal: 'ar1' })
  })
})

describe('skrivUrval', () => {
  it('byte till egen period tar med datumen, byte tillbaka tar bort dem', () => {
    const nu = lasUrval(new URLSearchParams(), IDAG)
    const egen = skrivUrval(new URLSearchParams(), { period: 'egen' }, nu)
    expect(egen.get('fran')).toBe(nu.fran)
    const tillbaka = skrivUrval(egen, { period: '30' }, lasUrval(egen, IDAG))
    expect(tillbaka.toString()).toBe('')
  })
  it('jämförelse som avviker från periodens standard skrivs ut', () => {
    const nu = lasUrval(new URLSearchParams('period=sedan'), IDAG)
    expect(skrivUrval(new URLSearchParams('period=sedan'), { jamfor: true }, nu).get('jamfor')).toBe('1')
    expect(skrivUrval(new URLSearchParams(), { jamfor: false }, nu).get('jamfor')).toBe('0')
  })
})

describe('adressFranGammal', () => {
  it('Statistik i Leads (Webb) behåller perioden', () => {
    expect(adressFranGammal('/koordinator', 'forfragningar', new URLSearchParams('flik=statistik&period=egen&pfran=2026-10-01&ptill=2026-10-10'))).toBe(
      '/koordinator/forsaljning-marknad?flik=forfragningar&period=egen&fran=2026-10-01&till=2026-10-10',
    )
    expect(adressFranGammal('/admin', 'forfragningar', new URLSearchParams('flik=statistik&period=90'))).toBe('/admin/forsaljning-marknad?flik=forfragningar&period=90')
  })
})

describe('behörighet', () => {
  it('utan Marknadsansvarig: Förfrågningar och Offerter och avtal, inga belopp', () => {
    const b = behorighetFor({ can_view_marketing: false })
    expect(b.flikar).toEqual(['forfragningar', 'dokument'])
    expect(b.belopp).toBe(false)
    expect(tillatenFlik('oversikt', b)).toBe('forfragningar')
    expect(tillatenFlik('dokument', b)).toBe('dokument')
  })
  it('med Marknadsansvarig: alla flikar och belopp', () => {
    const b = behorighetFor({ can_view_marketing: true })
    expect(b.flikar).toHaveLength(5)
    expect(b.belopp && b.annonser && b.atgarder).toBe(true)
    expect(tillatenFlik('annonser', b)).toBe('annonser')
  })
})

describe('utfallsrader', () => {
  it('delarna summerar till antalet och unga veckor är omogna', () => {
    const rad = (b: string, m: Partial<StatRad>): StatRad => ({ ...TOM_MATT, g: 'tid_alla', k: '', b, ...m })
    const rader = [rad('2026-10-05', { n: 18, vunna: 3, pagaende: 0, forl_efter: 8, bokade: 11 }), rad('2026-11-23', { n: 22, vunna: 1, pagaende: 9, forl_efter: 0 })]
    const ut = utfallsrader(rader, ['2026-10-05', '2026-11-23', '2026-11-30'], 'vecka', '2026-12-02')
    expect(ut[0]).toMatchObject({ n: 18, vunna: 3, forlorade: 8, aldrigBokade: 7, omogen: false })
    expect(ut[1]).toMatchObject({ aldrigBokade: 12, omogen: true })
    expect(ut[2]!.n).toBe(0)
  })
})
