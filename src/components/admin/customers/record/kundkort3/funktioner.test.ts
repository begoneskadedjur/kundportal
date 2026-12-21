import { describe, expect, it } from 'vitest'
import { AVSNITT_IDS, type AvsnittId } from '../../../../../shared/kundkortUrl'
import { FUNKTIONER, normalisera, sokFunktioner } from './funktioner'

const NAMN: Record<AvsnittId, string> = {
  oversikt: 'Översikt',
  avtal: 'Avtal och innehåll',
  enheter: 'Enheter och regioner',
  priser: 'Priser och prislista',
  loptid: 'Löptid och uppsägning',
  arenden: 'Ärenden och kontroller',
  stationer: 'Stationer och tillägg',
  fakturering: 'Fakturering och intäkter',
  kund: 'Kunduppgifter',
  inloggning: 'Kundens inloggning',
  anteckningar: 'Anteckningar',
}
const sok = (q: string) => sokFunktioner(q, (id) => NAMN[id])

describe('funktioner', () => {
  it('58 funktioner, alla i ett avsnitt som finns', () => {
    expect(FUNKTIONER).toHaveLength(58)
    for (const f of FUNKTIONER) expect(AVSNITT_IDS).toContain(f.avsnitt)
    expect(new Set(FUNKTIONER.map((f) => f.text)).size).toBe(FUNKTIONER.length)
  })

  it('underflik bara i Fakturering och intäkter', () => {
    for (const f of FUNKTIONER) if (f.under) expect(f.avsnitt).toBe('fakturering')
  })

  it('uppsägning leder till Löptid och uppsägning', () => {
    const t = sok('uppsägning')
    expect(t.length).toBeGreaterThan(0)
    expect(t[0].avsnitt).toBe('loptid')
    expect(sok('säga upp').every((f) => f.avsnitt === 'loptid')).toBe(true)
  })

  it('prislista leder till Priser och prislista', () => {
    const t = sok('prislista')
    expect(t[0].avsnitt).toBe('priser')
    // Funktionen med ordet i sin text går före dem som bara ligger i avsnittet
    expect(normalisera(t[0].text)).toContain('prislista')
  })

  it('spärr leder till Betalningsspärr, även utan å, ä, ö', () => {
    for (const q of ['spärr', 'sparr']) {
      const t = sok(q)
      expect(t[0].avsnitt).toBe('fakturering')
      expect(t[0].under).toBe('sparr')
    }
  })

  it('inloggning leder till Kundens inloggning', () => {
    expect(sok('inloggning')[0].avsnitt).toBe('inloggning')
  })

  it('tom sökning ger alla, okänt ord inget', () => {
    expect(sok('   ')).toHaveLength(58)
    expect(sok('xyzzy')).toHaveLength(0)
  })

  it('normalisera tar bort å, ä, ö och versaler', () => {
    expect(normalisera('Säg UPP Ö')).toBe('sag upp o')
  })
})
