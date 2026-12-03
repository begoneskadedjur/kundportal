import { describe, expect, it } from 'vitest'
import type { FormularDetaljrad, FormularSidrad } from '../../../../services/forsaljningMarknadService'
import { detaljFor, perSida, summa, trappa } from './formularMatningData'

const rad = (sida: string, enhet: string, d: Partial<FormularSidrad>): FormularSidrad => ({
  sida,
  enhet,
  visningar: 0,
  starter: 0,
  steg_1b: 0,
  steg_2: 0,
  steg_3: 0,
  skickade: 0,
  sparade: 0,
  misslyckade: 0,
  avbrott: 0,
  felmeddelanden: 0,
  telefonklick: 0,
  ...d,
})

const rader = [
  rad('/a/', 'mobil', { visningar: 10, starter: 4, steg_2: 3, steg_3: 2, sparade: 1 }),
  rad('/a/', 'dator', { visningar: 5, starter: 1 }),
  rad('/b/', 'mobil', { visningar: 20, starter: 2 }),
  rad('/c/', '', { telefonklick: 1 }),
]

describe('formularMatningData', () => {
  it('summerar per sida och sorterar på visningar', () => {
    const alla = perSida(rader, 'alla')
    expect(alla.map((s) => s.sida)).toEqual(['/b/', '/a/', '/c/'])
    expect(alla[1]).toMatchObject({ visningar: 15, starter: 5, sparade: 1 })
    expect(summa(alla)).toMatchObject({ visningar: 35, starter: 7, telefonklick: 1 })
  })

  it('filtrerar på enhet', () => {
    expect(perSida(rader, 'dator')).toEqual([expect.objectContaining({ sida: '/a/', visningar: 5 })])
    expect(perSida([], 'mobil')).toEqual([])
  })

  it('räknar tappet mellan stegen', () => {
    const [a] = perSida(rader, 'mobil').filter((s) => s.sida === '/a/')
    const t = trappa(a!)
    expect(t.map((x) => x.antal)).toEqual([10, 4, 3, 2, 1])
    expect(t[0]!.tapp).toBeNull()
    expect(t[1]).toMatchObject({ tapp: 6, tappAndel: 0.6 })
  })

  it('ger tappAndel null när steget före är noll', () => {
    const t = trappa(summa([]))
    expect(t[1]).toMatchObject({ tapp: 0, tappAndel: null })
  })

  it('slår ihop detaljen över enheter', () => {
    const d: FormularDetaljrad[] = [
      { sida: '/a/', enhet: 'mobil', handelse: 'form_error', nyckel: 'telefon', antal: 2 },
      { sida: '/a/', enhet: 'dator', handelse: 'form_error', nyckel: 'telefon', antal: 1 },
      { sida: '/a/', enhet: 'dator', handelse: 'form_error', nyckel: 'epost', antal: 4 },
      { sida: '/b/', enhet: 'dator', handelse: 'form_error', nyckel: 'namn', antal: 9 },
    ]
    expect(detaljFor(d, '/a/', 'alla', 'form_error')).toEqual([
      { nyckel: 'epost', antal: 4 },
      { nyckel: 'telefon', antal: 3 },
    ])
    expect(detaljFor(d, '/a/', 'mobil', 'form_error')).toEqual([{ nyckel: 'telefon', antal: 2 }])
  })
})
