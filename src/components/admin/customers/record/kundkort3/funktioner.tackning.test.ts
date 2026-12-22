// Täckningstest för kundkortets funktioner (kundkort 3, etapp 13): varje rad
// i funktionslistan ska gå att hitta i Hitta i kundkortet och peka på ett
// avsnitt som finns i AVSNITT och i menyn.

import { describe, expect, it } from 'vitest'
import { FAKTURERING_FLIKAR, AVSNITT, MENY } from './avsnitt'
import { FUNKTIONER, sokFunktioner } from './funktioner'
import { isInstallningsgrupp } from '../../../../../shared/kundkortUrl'

const rubrik = (id: keyof typeof AVSNITT) => AVSNITT[id].rubrik
const iMenyn = new Set(MENY.flatMap((g) => g.avsnitt.map((a) => a.id)))
const underflikar = new Set(FAKTURERING_FLIKAR.map((f) => f.id))

describe('funktionstäckning', () => {
  it('listan har alla 58 funktioner', () => {
    expect(FUNKTIONER).toHaveLength(58)
  })

  describe.each(FUNKTIONER.map((f) => [f.text, f] as const))('%s', (_text, f) => {
    it('pekar på ett avsnitt som finns i AVSNITT och i menyn', () => {
      expect(AVSNITT[f.avsnitt]).toBeDefined()
      expect(AVSNITT[f.avsnitt].id).toBe(f.avsnitt)
      expect(iMenyn.has(f.avsnitt)).toBe(true)
    })

    it('underflik och inställningsgrupp finns', () => {
      if (f.under) expect(underflikar.has(f.under)).toBe(true)
      if (f.grupp) expect(isInstallningsgrupp(f.grupp)).toBe(true)
    })

    it('ger träff i Hitta i kundkortet på sin egen text', () => {
      expect(sokFunktioner(f.text, rubrik)).toContain(f)
    })

    it('ger träff på sina sökord', () => {
      expect(sokFunktioner(f.ord, rubrik)).toContain(f)
    })

    it('ger träff på var den finns i avsnittet', () => {
      expect(sokFunktioner(f.var, rubrik)).toContain(f)
    })
  })
})
