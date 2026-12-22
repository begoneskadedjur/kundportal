import { describe, expect, it } from 'vitest'
import { kundprisEtikett, kundprisFaktor, prislage } from '../utils/kundprisVisning'

/** Det som sparas när 2 490 skrivs i prisrutan */
const sparat = (typ: string | null) => 2490 / kundprisFaktor(prislage(typ))

describe('pris i Skapa ärende', () => {
  it('privat skrivs inklusive moms', () => {
    expect(sparat('private')).toBe(1992)
    expect(kundprisEtikett(prislage('private'))).toBe('Inkl. moms')
  })
  it.each(['business', 'contract', 'inspection', 'establishment', 'rondering', 'egenkontroll', null])('%s skrivs exklusive moms', (typ) => {
    expect(sparat(typ)).toBe(2490)
    expect(kundprisEtikett(prislage(typ))).toBe('Exkl. moms')
  })
})
