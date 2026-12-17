import { describe, expect, it } from 'vitest'
import {
  MAX_RAPPORTMOTTAGARE, arGiltigMottagare, finnsIListan, kallaFranCaseType, laggTill, mottagarText, rapportArende, stadaLista,
} from './mottagarLogik'

describe('rapportmottagare', () => {
  it('godtar vanliga adresser och avvisar listor i samma fält', () => {
    expect(arGiltigMottagare('anna@foretag.se')).toBe(true)
    expect(arGiltigMottagare(' anna@foretag.se ')).toBe(true)
    expect(arGiltigMottagare('anna@foretag')).toBe(false)
    expect(arGiltigMottagare('a@b.se,c@d.se')).toBe(false)
    expect(arGiltigMottagare('')).toBe(false)
  })

  it('lägger till inklistrade adresser och hoppar över dubbletter', () => {
    const r = laggTill(['anna@foretag.se'], 'ANNA@foretag.se; bo@hyresvard.se, fel-adress')
    expect(r.lista).toEqual(['anna@foretag.se', 'bo@hyresvard.se'])
    expect(r.ogiltiga).toEqual(['fel-adress'])
    expect(r.fullt).toBe(false)
  })

  it('stannar vid taket', () => {
    const full = Array.from({ length: MAX_RAPPORTMOTTAGARE }, (_, i) => `m${i}@x.se`)
    const r = laggTill(full, 'ny@x.se')
    expect(r.lista).toHaveLength(MAX_RAPPORTMOTTAGARE)
    expect(r.fullt).toBe(true)
  })

  it('städar listan före utskick', () => {
    expect(stadaLista([' a@x.se', 'A@x.se', 'ogiltig', 'b@y.se'])).toEqual(['a@x.se', 'b@y.se'])
    expect(finnsIListan(['a@x.se'], ' A@X.SE ')).toBe(true)
  })

  it('beskriver mottagarna kort', () => {
    expect(mottagarText([])).toBe('')
    expect(mottagarText(['a@x.se'])).toBe('a@x.se')
    expect(mottagarText(['a@x.se', 'b@y.se'])).toBe('a@x.se och b@y.se')
    expect(mottagarText(['a@x.se', 'b@y.se', 'c@z.se'])).toBe('a@x.se och 2 till')
  })

  it('översätter ärendetyp till tabell', () => {
    expect(kallaFranCaseType('private')).toBe('private_cases')
    expect(kallaFranCaseType('business')).toBe('business_cases')
    expect(kallaFranCaseType('contract')).toBe('cases')
    expect(rapportArende('', 'private')).toBeNull()
    expect(rapportArende('id-1', 'business')).toEqual({ id: 'id-1', kalla: 'business_cases' })
  })
})
