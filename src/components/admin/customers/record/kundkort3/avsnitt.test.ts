import { describe, expect, it } from 'vitest'
import { AVSNITT, AVSNITTETS_MANGDER, AVSNITT_IDS, FAKTURERING_FLIKAR, MENY, enheternasRubrik } from './avsnitt'
import { FAKTURERING_UNDER, GAMLA_FLIKAR, INSTALLNINGSGRUPPER, readKundkortVy } from '../../../../../shared/kundkortUrl'

// Komponenten per avsnitt (AVSNITT_KOMPONENT i KundkortRam.tsx) är en
// Record<AvsnittId, ComponentType>: TypeScript kräver en komponent för varje
// avsnitt. Här kontrolleras menyn, rubrikerna och de gamla flikarna.

describe('avsnitten', () => {
  it('menyn har varje avsnitt exakt en gång, i adressens ordning', () => {
    const iMenyn = MENY.flatMap((g) => g.avsnitt.map((a) => a.id))
    expect(iMenyn).toEqual([...AVSNITT_IDS])
  })

  it('menyn följer ansvar: Översikt, Avtalet, Löpande arbete, Kunden', () => {
    expect(MENY.map((g) => g.grupp)).toEqual([null, 'Avtalet', 'Löpande arbete', 'Kunden'])
  })

  it('varje avsnitt har rubrik, ikon, beskrivning och datamängder', () => {
    for (const id of AVSNITT_IDS) {
      expect(AVSNITT[id].id).toBe(id)
      expect(AVSNITT[id].rubrik.length).toBeGreaterThan(0)
      expect(AVSNITT[id].beskrivning.length).toBeGreaterThan(0)
      expect(AVSNITTETS_MANGDER[id]).toBeDefined()
    }
    for (const u of FAKTURERING_UNDER) expect(AVSNITTETS_MANGDER[`fakturering.${u}`]).toBeDefined()
    expect(FAKTURERING_FLIKAR.map((f) => f.id)).toEqual([...FAKTURERING_UNDER])
  })

  it('ingen text har tankstreck', () => {
    const texter = [...Object.values(AVSNITT).flatMap((a) => [a.rubrik, a.beskrivning]), ...FAKTURERING_FLIKAR.map((f) => f.rubrik)]
    for (const t of texter) expect(t).not.toMatch(/[–—]/)
  })

  it('varje gammal flik och inställningsgrupp leder till ett avsnitt i menyn', () => {
    const ids = new Set<string>(AVSNITT_IDS)
    for (const tab of [...GAMLA_FLIKAR, 'avtalskarta', 'avtal', 'enheter']) expect(ids.has(readKundkortVy(`?tab=${tab}`).avsnitt)).toBe(true)
    for (const g of INSTALLNINGSGRUPPER) expect(ids.has(readKundkortVy(`?tab=installningar&panel=${g}`).avsnitt)).toBe(true)
  })

  it('Enheter heter efter kundtyp', () => {
    expect(enheternasRubrik({ harEnheter: false, regionskund: false, enhetVald: false })).toBe('Plats och adress')
    expect(enheternasRubrik({ harEnheter: true, regionskund: true, enhetVald: false })).toBe('Enheter och regioner')
    expect(enheternasRubrik({ harEnheter: true, regionskund: false, enhetVald: false })).toBe('Enheter och delar')
    expect(enheternasRubrik({ harEnheter: true, regionskund: false, enhetVald: true })).toBe('Enheten')
  })
})
