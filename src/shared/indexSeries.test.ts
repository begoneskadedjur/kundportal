import { describe, expect, it } from 'vitest'
import {
  INDEX_SERIES,
  buildScbQuery,
  indexChangePercent,
  indexValue,
  parseScbResponse,
  parseScbText,
  scbMonthToPeriod,
  scbTableUrl,
} from './indexSeries'

const ARB = INDEX_SERIES.AKI_ARB_N
const TJM = INDEX_SERIES.AKI_TJM_N

// Utdrag i samma form som SCB svarar för AKIAM07, SNI2007 N
const ARB_SVAR = {
  columns: [
    { code: 'SNI2007', text: 'näringsgren SNI 2007', type: 'd' },
    { code: 'Tid', text: 'månad', type: 't' },
    { code: 'AM0301AA', text: 'Arbetskostnadsindex, preliminära', type: 'c' },
    { code: 'AM0301AB', text: 'Arbetskostnadsindex, definitiva', type: 'c' },
  ],
  data: [
    { key: ['N', '2026M09'], values: ['161.7', '..'] },
    { key: ['N', '2025M09'], values: ['155.4', '155.8'] },
  ],
}

describe('serierna', () => {
  it('båda AKI-serierna pekar på rätt tabell och innehållskoder', () => {
    expect(scbTableUrl(ARB)).toBe('https://api.scb.se/OV0104/v1/doris/sv/ssd/AM/AM0301/AM0301A/AKIAM07')
    expect(scbTableUrl(TJM)).toBe('https://api.scb.se/OV0104/v1/doris/sv/ssd/AM/AM0301/AM0301A/AKITM07')
    expect([ARB.preliminaryCode, ARB.definitiveCode]).toEqual(['AM0301AA', 'AM0301AB'])
    expect([TJM.preliminaryCode, TJM.definitiveCode]).toEqual(['AM0301AC', 'AM0301AD'])
  })

  it('frågan filtrerar på SNI N och tar alla månader om inget annat sägs', () => {
    expect(buildScbQuery(ARB)).toEqual({
      query: [{ code: 'SNI2007', selection: { filter: 'item', values: ['N'] } }],
      response: { format: 'json' },
    })
    expect(buildScbQuery(ARB, 16)).toEqual({
      query: [
        { code: 'SNI2007', selection: { filter: 'item', values: ['N'] } },
        { code: 'Tid', selection: { filter: 'top', values: ['16'] } },
      ],
      response: { format: 'json' },
    })
  })
})

describe('parseScbResponse', () => {
  it('ger rader per månad, sorterade, med ".." som null', () => {
    expect(parseScbResponse(ARB_SVAR, ARB)).toEqual([
      { series: 'AKI_ARB_N', period: '2025-09-01', value_preliminary: 155.4, value_definitive: 155.8 },
      { series: 'AKI_ARB_N', period: '2026-09-01', value_preliminary: 161.7, value_definitive: null },
    ])
  })

  it('tål text med BOM', () => {
    const text = String.fromCharCode(0xfeff) + JSON.stringify(ARB_SVAR)
    expect(parseScbText(text)).toEqual(ARB_SVAR)
    expect(parseScbResponse(text, ARB)).toHaveLength(2)
  })

  it('läser kolumnordningen ur columns och antar den inte', () => {
    const omkastad = {
      columns: [
        { code: 'AM0301AB', type: 'c' },
        { code: 'Tid', type: 't' },
        { code: 'AM0301AA', type: 'c' },
        { code: 'SNI2007', type: 'd' },
      ],
      data: [
        { key: ['2025M09', 'N'], values: ['155.8', '155.4'] },
        { key: ['2026M09', 'N'], values: ['..', '161.7'] },
      ],
    }
    expect(parseScbResponse(omkastad, ARB)).toEqual(parseScbResponse(ARB_SVAR, ARB))
  })

  it('hoppar över månader där båda värdena saknas och andra näringsgrenar', () => {
    const svar = {
      ...ARB_SVAR,
      data: [
        ...ARB_SVAR.data,
        { key: ['N', '2026M10'], values: ['..', '..'] },
        { key: ['C', '2025M09'], values: ['140.0', '140.1'] },
      ],
    }
    expect(parseScbResponse(svar, ARB).map((r) => r.period)).toEqual(['2025-09-01', '2026-09-01'])
  })

  it('kastar fel när innehållskolumnerna saknas', () => {
    expect(() => parseScbResponse(ARB_SVAR, TJM)).toThrow(/AM0301AC/)
    expect(() => parseScbResponse({ data: [] }, ARB)).toThrow(/columns/)
  })

  it('scbMonthToPeriod', () => {
    expect(scbMonthToPeriod('2008M01')).toBe('2008-01-01')
    expect(scbMonthToPeriod('2008K1')).toBeNull()
    expect(scbMonthToPeriod('2008M13')).toBeNull()
  })
})

describe('indexValue och indexChangePercent', () => {
  const rader = parseScbResponse(ARB_SVAR, ARB)

  it('definitivt före preliminärt', () => {
    expect(indexValue(rader[0])).toBe(155.8)
    expect(indexValue(rader[1])).toBe(161.7)
    expect(indexValue({ value_preliminary: null, value_definitive: null })).toBeNull()
  })

  it('förändring 2025M09 till 2026M09 räknas på 155,8 och 161,7', () => {
    // (161,7 / 155,8 - 1) * 100 = 3,787 ger 3,8
    expect(indexChangePercent(rader, '2025-09-01', '2026-09-01')).toBe(3.8)
    expect(indexChangePercent(rader, '2025-09', '2026M09')).toBe(3.8)
    expect(indexChangePercent(rader, '2026-09-01', '2025-09-01')).toBe(-3.6)
  })

  it('null när en månad saknas', () => {
    expect(indexChangePercent(rader, '2025-08-01', '2026-09-01')).toBeNull()
    expect(indexChangePercent(rader, '2025-09-01', 'fel')).toBeNull()
  })
})
