import { describe, it, expect } from 'vitest'
import { formatDatum, formatTidpunkt, fyllMall, byggSmsVariabler, arMobilnummer, formatSvensktNummer } from './smsText'

describe('smsText', () => {
  it('datum i svensk tid med veckodag', () => {
    expect(formatDatum('2026-12-17T07:00:00Z')).toBe('torsdag 17 december')
    // 23.30 UTC 31 dec är redan nyårsdagen i Sverige
    expect(formatDatum('2026-12-31T23:30:00Z')).toBe('fredag 1 januari')
    // Sommartid
    expect(formatDatum('2026-07-01T22:30:00Z')).toBe('torsdag 2 juli')
  })

  it('tidpunkt som klockslag och tidsspann', () => {
    expect(formatTidpunkt('2026-12-17T07:00:00Z', '2026-12-17T09:00:00Z', 'klockslag')).toBe('kl 08.00')
    expect(formatTidpunkt('2026-12-17T07:00:00Z', '2026-12-17T09:00:00Z', 'tidsspann')).toBe('mellan kl 08.00 och 10.00')
    expect(formatTidpunkt('2026-06-17T06:15:00Z', null, 'tidsspann')).toBe('kl 08.15')
    expect(formatTidpunkt(null, null, 'klockslag')).toBe('')
  })

  it('fyller mallen för ombokning', () => {
    const mall = 'Hej {{fornamn}}, vi har flyttat besöket i ärende {{arendenummer}}. {{tekniker}} kommer {{datum}} {{tidpunkt}}. Byta tid? Ring 010 280 44 10.'
    const text = fyllMall(mall, byggSmsVariabler({
      kontaktnamn: 'Anna Svensson',
      tekniker: 'Kim Tekniker',
      start: '2026-12-16T07:00:00Z',
      slut: '2026-12-16T09:00:00Z',
      tidslage: 'tidsspann',
      arendenummer: 'BE-0010118'
    }))
    expect(text).toBe('Hej Anna, vi har flyttat besöket i ärende BE-0010118. Kim Tekniker kommer onsdag 16 december mellan kl 08.00 och 10.00. Byta tid? Ring 010 280 44 10.')
  })

  it('mobilnummer', () => {
    expect(formatSvensktNummer('070-123 45 67')).toBe('+46701234567')
    expect(arMobilnummer('070-123 45 67')).toBe(true)
    expect(arMobilnummer('+46 70 123 45 67')).toBe(true)
    expect(arMobilnummer('08-123 456 78')).toBe(false)
    expect(arMobilnummer('010 280 44 10')).toBe(false)
    expect(arMobilnummer('')).toBe(false)
    expect(arMobilnummer('+47 912 34 567')).toBe(true)
  })
})
