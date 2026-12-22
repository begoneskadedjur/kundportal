import { describe, expect, it } from 'vitest'
import {
  AVSNITT_IDS,
  GAMLA_FLIKAR,
  INSTALLNINGSGRUPPER,
  kundkortLank,
  kundkortSok,
  readKundkortVy,
} from './kundkortUrl'
import { WORK_ITEM_KINDS, buildWorkItemLink } from './contractWorkItems'

const none = { addonDecide: null, workItem: null, settings: null }

describe('readKundkortVy: ny form', () => {
  it('avsnitt, urval och underflik', () => {
    expect(readKundkortVy('?avsnitt=loptid&urval=avtal:c1')).toEqual({ ...none, avsnitt: 'loptid', under: null, urval: 'avtal:c1' })
    expect(readKundkortVy('?avsnitt=fakturering&under=intakter&urval=enhet:e1')).toEqual({
      ...none,
      avsnitt: 'fakturering',
      under: 'intakter',
      urval: 'enhet:e1',
    })
  })

  it('underflik gäller bara Fakturering och intäkter', () => {
    expect(readKundkortVy('?avsnitt=priser&under=intakter').under).toBeNull()
    expect(readKundkortVy('?avsnitt=fakturering&under=okand').under).toBeNull()
  })

  it('avtal= blir urvalet när urval saknas', () => {
    expect(readKundkortVy('?avsnitt=priser&avtal=c3').urval).toBe('avtal:c3')
    expect(readKundkortVy('?avsnitt=priser&avtal=c3&urval=enhet:e1').urval).toBe('enhet:e1')
  })

  it('okänt avsnitt och tom adress ger Översikt', () => {
    expect(readKundkortVy('?avsnitt=nagot')).toEqual({ ...none, avsnitt: 'oversikt', under: null, urval: null })
    expect(readKundkortVy('')).toEqual({ ...none, avsnitt: 'oversikt', under: null, urval: null })
  })

  it('ny form med uppgift: rutan öppnas ovanpå det angivna avsnittet', () => {
    expect(readKundkortVy('?avsnitt=fakturering&under=fakturor&todo=coverage_cancelled&contract=c1')).toEqual({
      ...none,
      avsnitt: 'fakturering',
      under: 'fakturor',
      urval: 'avtal:c1',
      workItem: { kind: 'coverage_cancelled', contractId: 'c1', unitId: null },
    })
  })
})

describe('readKundkortVy: gamla flikar', () => {
  const fall: [string, string, string | null][] = [
    ['?tab=oversikt', 'oversikt', null],
    ['?tab=avtal', 'oversikt', null],
    ['?tab=avtalskarta', 'oversikt', null],
    ['?tab=anteckningar', 'anteckningar', null],
    ['?tab=arenden', 'arenden', null],
    ['?tab=utrustning', 'stationer', null],
    ['?tab=fakturering', 'fakturering', 'fakturor'],
    ['?tab=intakter', 'fakturering', 'intakter'],
    ['?tab=atkomst', 'inloggning', null],
    ['?tab=enheter', 'enheter', null],
    ['?tab=installningar', 'kund', null],
    ['?tab=nagot', 'oversikt', null],
  ]
  for (const [search, avsnitt, under] of fall) {
    it(`${search} leder till ${avsnitt}${under ? ` (${under})` : ''}`, () => {
      const v = readKundkortVy(search)
      expect(v.avsnitt).toBe(avsnitt)
      expect(v.under).toBe(under)
    })
  }

  it('Inställningar följer urvalet: enhet och del blir Enheter, avtal blir Avtal och innehåll', () => {
    expect(readKundkortVy('?tab=installningar&urval=enhet:e1:c1')).toEqual({ ...none, avsnitt: 'enheter', under: null, urval: 'enhet:e1:c1' })
    expect(readKundkortVy('?tab=installningar&urval=del:p1').avsnitt).toBe('enheter')
    expect(readKundkortVy('?tab=installningar&urval=avrop:c1').avsnitt).toBe('enheter')
    expect(readKundkortVy('?tab=installningar&urval=avtal:c1').avsnitt).toBe('avtal')
    expect(readKundkortVy('?tab=installningar&urval=kund').avsnitt).toBe('kund')
  })

  it('urvalet följer med', () => {
    expect(readKundkortVy('?tab=fakturering&urval=del:p9')).toEqual({ ...none, avsnitt: 'fakturering', under: 'fakturor', urval: 'del:p9' })
    expect(readKundkortVy('?tab=anteckningar&urval=kund')).toEqual({ ...none, avsnitt: 'anteckningar', under: null, urval: 'kund' })
    expect(readKundkortVy('?tab=avtalskarta&contract=c1')).toEqual({ ...none, avsnitt: 'oversikt', under: null, urval: 'avtal:c1' })
  })
})

describe('readKundkortVy: gamla paneler', () => {
  const grupper: [string, string, string | null][] = [
    ['avtalet', 'avtal', null],
    ['omfattning', 'avtal', null],
    ['innehall', 'avtal', null],
    ['uppfoljning', 'avtal', null],
    ['prislista', 'priser', null],
    ['fakturering', 'fakturering', 'sa'],
    ['referenser', 'fakturering', 'sa'],
    ['loptid', 'loptid', null],
  ]
  for (const [panel, avsnitt, under] of grupper) {
    it(`?tab=installningar&panel=${panel} öppnar gruppen under ${avsnitt}`, () => {
      expect(readKundkortVy(`?tab=installningar&panel=${panel}&contract=c1`)).toEqual({
        ...none,
        avsnitt,
        under,
        urval: 'avtal:c1',
        settings: { contractId: 'c1', group: panel, focusAnchor: false },
      })
    })
  }

  it('gamla avtalskartans panel med avtal', () => {
    expect(readKundkortVy('?tab=avtalskarta&panel=fakturering&contract=c1')).toEqual({
      ...none,
      avsnitt: 'fakturering',
      under: 'sa',
      urval: 'avtal:c1',
      settings: { contractId: 'c1', group: 'fakturering', focusAnchor: false },
    })
  })

  it('panel med urval men utan avtal: kundens första avtal väljs i kortet', () => {
    expect(readKundkortVy('?tab=installningar&urval=avtal:c2&panel=loptid')).toEqual({
      ...none,
      avsnitt: 'loptid',
      under: null,
      urval: 'avtal:c2',
      settings: { contractId: null, group: 'loptid', focusAnchor: false },
    })
  })

  it('ny form med grupp (fakturans länk till avtalets premie)', () => {
    expect(readKundkortVy('?avsnitt=priser&panel=fakturering&contract=c1')).toEqual({
      ...none,
      avsnitt: 'priser',
      under: null,
      urval: 'avtal:c1',
      settings: { contractId: 'c1', group: 'fakturering', focusAnchor: false },
    })
  })

  it('okänd grupp: bara fliken', () => {
    expect(readKundkortVy('?tab=avtalskarta&panel=nagot&contract=c1')).toEqual({ ...none, avsnitt: 'oversikt', under: null, urval: 'avtal:c1' })
  })
})

describe('readKundkortVy: uppgifter från notiser och arbetslistan', () => {
  it('Tillägg att besluta öppnar beslutsrutan under Stationer och tillägg, även gamla länkar', () => {
    expect(readKundkortVy('?todo=addon_decide&contract=c1&unit=e1')).toEqual({
      ...none,
      avsnitt: 'stationer',
      under: null,
      urval: 'avtal:c1',
      addonDecide: { contractId: 'c1', unitId: 'e1' },
    })
    expect(readKundkortVy('?tab=avtalskarta&panel=innehall&todo=addon_decide&contract=c1&unit=e1')).toEqual({
      ...none,
      avsnitt: 'stationer',
      under: null,
      urval: 'avtal:c1',
      addonDecide: { contractId: 'c1', unitId: 'e1' },
    })
    expect(readKundkortVy('?tab=oversikt&todo=addon_decide&contract=c1').addonDecide).toEqual({ contractId: 'c1', unitId: null })
    // Kundlistans gamla länk utan avtal: första avtalet med tillägg
    expect(readKundkortVy('?tab=avtalskarta&panel=innehall')).toEqual({
      ...none,
      avsnitt: 'stationer',
      under: null,
      urval: null,
      addonDecide: { contractId: null, unitId: null },
    })
  })

  it('Avtalsdag att kontrollera öppnar gruppen Fakturering under Så faktureras kunden', () => {
    const want = {
      ...none,
      avsnitt: 'fakturering',
      under: 'sa',
      urval: 'avtal:c1',
      settings: { contractId: 'c1', group: 'fakturering', focusAnchor: true },
    }
    expect(readKundkortVy('?tab=avtalskarta&panel=fakturering&todo=anchor_verify&contract=c1')).toEqual(want)
    expect(readKundkortVy('?tab=installningar&panel=fakturering&todo=anchor_verify&contract=c1')).toEqual(want)
    expect(readKundkortVy('?avsnitt=fakturering&under=sa&todo=anchor_verify&contract=c1')).toEqual(want)
    // Utan anchor_verify leder panel=fakturering till avtalets faktureringsregler (etapp 11)
    expect(readKundkortVy('?tab=installningar&panel=fakturering&contract=c1')).toMatchObject({ avsnitt: 'fakturering', under: 'sa' })
  })

  it('övriga uppgifter öppnas ovanpå avsnittet de hör till', () => {
    expect(readKundkortVy('?tab=avtalskarta&panel=innehall&todo=coverage_conflict&contract=c1&unit=e1')).toEqual({
      ...none,
      avsnitt: 'fakturering',
      under: 'fakturor',
      urval: 'avtal:c1',
      workItem: { kind: 'coverage_conflict', contractId: 'c1', unitId: 'e1' },
    })
    expect(readKundkortVy('?tab=oversikt&todo=gap_invoice&contract=c1').workItem).toEqual({ kind: 'gap_invoice', contractId: 'c1', unitId: null })
    expect(readKundkortVy('?tab=oversikt&todo=addon_no_case&unit=e1')).toMatchObject({ avsnitt: 'stationer', urval: null })
  })

  it('varje länk från arbetslistan läses tillbaka till samma uppgift', () => {
    for (const kind of WORK_ITEM_KINDS) {
      const url = buildWorkItemLink('/admin', kind, { rootId: 'r1', contractId: 'c1', unitId: 'e1' })
      const v = readKundkortVy(url.slice(url.indexOf('?')))
      if (kind === 'addon_decide') expect(v.addonDecide).toEqual({ contractId: 'c1', unitId: 'e1' })
      else if (kind === 'anchor_verify') expect(v.settings).toEqual({ contractId: 'c1', group: 'fakturering', focusAnchor: true })
      else expect(v.workItem).toEqual({ kind, contractId: 'c1', unitId: 'e1' })
    }
  })
})

describe('kundkortSok', () => {
  it('skriver ny form och tar bort gamla och engångsparametrar', () => {
    expect(kundkortSok('?tab=installningar&panel=loptid&contract=c1&todo=x&unit=u', { avsnitt: 'loptid', urval: 'avtal:c1', under: null })).toBe(
      'avsnitt=loptid&urval=avtal%3Ac1'
    )
  })
  it('underflik bara i Fakturering, kunden ger inget urval', () => {
    expect(kundkortSok('', { avsnitt: 'fakturering', urval: 'kund', under: 'sparr' })).toBe('avsnitt=fakturering&under=sparr')
    expect(kundkortSok('', { avsnitt: 'fakturering', urval: 'kund', under: 'kommande' })).toBe('avsnitt=fakturering&under=kommande')
    expect(readKundkortVy('?avsnitt=fakturering&under=kommande').under).toBe('kommande')
    expect(kundkortSok('?under=sparr', { avsnitt: 'priser', urval: null, under: 'sparr' })).toBe('avsnitt=priser')
  })
  it('andra parametrar ligger kvar', () => {
    expect(kundkortSok('?edit=1', { avsnitt: 'oversikt', urval: null, under: null })).toBe('edit=1&avsnitt=oversikt')
  })
})

describe('kundkortLank', () => {
  it('bygger länk i ny form', () => {
    expect(kundkortLank('/admin', 'k1', { avsnitt: 'fakturering', under: 'sparr' })).toBe('/admin/befintliga-kunder/k1?avsnitt=fakturering&under=sparr')
    expect(kundkortLank('/koordinator', 'k1', { avsnitt: 'priser' }, { avtal: 'c1', todo: null })).toBe('/koordinator/befintliga-kunder/k1?avsnitt=priser&avtal=c1')
  })
})

describe('täckning', () => {
  it('varje gammal flik och grupp har en plats bland avsnitten', () => {
    for (const tab of GAMLA_FLIKAR) expect(AVSNITT_IDS).toContain(readKundkortVy(`?tab=${tab}`).avsnitt)
    for (const g of INSTALLNINGSGRUPPER) expect(AVSNITT_IDS).toContain(readKundkortVy(`?tab=installningar&panel=${g}`).avsnitt)
  })
})
