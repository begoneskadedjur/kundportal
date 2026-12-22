// Rendertest och räkning för avsnittet Löptid och uppsägning (kundkort 3,
// etapp 7): rullande avtal (Rågstacken), option (Lomma) och uppsagt men
// löpande avtal (Ångra visas). Sista uppsägningsdag ska vara densamma som
// huvudet visar (kundkortTal.sistaUppsagningsdag).

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { RecordContract } from '../../../../../../hooks/useCustomerRecord'
import { sistaUppsagningsdag } from '../../../../../../shared/kundkortTal'
import type { TreeContract, TreeUnit } from '../../kundkort2/selection'
import {
  avtaletHander,
  enhetenHander,
  enhetensRegel,
  enheterAttSagaUpp,
  forvaldEnhet,
  loptidsVy,
  uppsagdaEnheter,
  uppsagningsStege,
} from './loptid'
import { AvtaletsUppsagning, EnhetensUppsagning, LoptidOversikt, RaderaAvtalet, RedanUppsagt } from './LoptidDelar'

const TODAY = '2026-12-22'
const ingenting = () => undefined

const ragstacken = {
  id: 'r',
  contract_start_date: '2023-03-01',
  contract_end_date: '2026-11-01',
  notice_period_months: 3,
  renewal_mode: 'rolling',
  terminated_at: null,
  effective_end_date: null,
} as unknown as RecordContract

const lomma = {
  ...ragstacken,
  id: 'l',
  contract_start_date: '2026-10-11',
  contract_end_date: '2028-10-11',
  renewal_mode: 'option',
  option_until: '2030-10-11',
  option_decision_deadline: '2028-04-11',
} as unknown as RecordContract

const uppsagt = {
  ...ragstacken,
  id: 'u',
  contract_start_date: '2024-01-01',
  contract_end_date: '2027-01-01',
  terminated_at: '2026-12-01T10:00:00+00:00',
  effective_end_date: '2026-12-31',
  status: 'active',
} as unknown as RecordContract

const unit = (u: Partial<TreeUnit>): TreeUnit => ({
  unitId: 'e1',
  name: 'Enhet 1',
  contractId: 'r',
  contractSiteId: 'cs1',
  activeTo: null,
  partId: null,
  serviceMode: 'inspection',
  visitFrequency: null,
  visitsPerYear: null,
  stations: 6,
  reference: null,
  todos: [],
  ...u,
})

describe('löptiden', () => {
  it('rullande: stapeln och faktan visar samma sista uppsägningsdag som huvudet', () => {
    const vy = loptidsVy(ragstacken, TODAY)
    expect(vy.sistaUppsagningsdag).toBe('2027-08-01')
    expect(vy.sistaUppsagningsdag).toBe(sistaUppsagningsdag(ragstacken, TODAY))
    expect(vy.stapel?.mitt).toBe('2027-08-01')
    expect(vy.stapel?.mittEtikett).toBe('sista uppsägningsdag')
    const html = renderToStaticMarkup(<LoptidOversikt vy={vy} />)
    expect(html).toContain('2027-08-01')
    expect(html).toContain('Rullar vidare ett år i taget')
    expect(html).toContain('Sägs avtalet upp i dag blir sista dagen')
    expect(html).toContain('Missas sista uppsägningsdagen löper avtalet ett år till')
    expect(html).toContain('2023-03-01')
  })

  it('option: ingen sista uppsägningsdag, i stället besked senast', () => {
    const vy = loptidsVy(lomma, TODAY)
    expect(vy.sistaUppsagningsdag).toBeNull()
    expect(vy.beskedSenast).toBe('2028-04-11')
    expect(vy.stapel?.mitt).toBe('2028-04-11')
    expect(vy.stapel?.mittEtikett).toBe('besked om option senast')
    expect(vy.stapel?.slut).toBe('2028-10-10')
    const html = renderToStaticMarkup(<LoptidOversikt vy={vy} />)
    expect(html).toContain('Option på förlängning')
    expect(html).toContain('Ingen, avtalet förlängs inte av sig självt')
    expect(html).toContain('besked senast 2028-04-11')
    expect(html).toContain('till 2030-10-11')
    expect(html).not.toContain('Missas sista uppsägningsdagen')
  })

  it('uppsagt men löpande: sista dag och Ångra uppsägningen visas', () => {
    const vy = loptidsVy(uppsagt, TODAY)
    expect(vy.lage).toBe('uppsagt')
    expect(vy.sistaDag).toBe('2026-12-31')
    expect(vy.sistaDagOmIdag).toBeNull()
    const html = renderToStaticMarkup(
      <>
        <LoptidOversikt vy={vy} />
        <AvtaletsUppsagning lage="angra" enheter={3} rader={[]} sistaDag={vy.sistaDag} orsak={null} busy={false} onSagUpp={ingenting} onAngra={ingenting} />
      </>
    )
    expect(html).toContain('Avtalet är uppsagt')
    expect(html).toContain('Ångra uppsägningen')
    expect(html).toContain('2026-12-31')
    expect(html).not.toContain('Säg upp avtalet')
  })
})

describe('uppsägningen', () => {
  it('Säg upp hela avtalet visar Det här händer och knappen', () => {
    const rader = avtaletHander({ sistaDag: '2027-10-31', stationer: 280, tillagg: 4, avgift: 4500, harPremie: true })
    expect(rader.map((r) => r.etikett)).toEqual(['Sista dag', 'Besök efter sista dag', 'Avetablering', 'Fakturor'])
    expect(rader[2].varde).toBe('bokas för 276 stationer')
    const html = renderToStaticMarkup(
      <AvtaletsUppsagning lage="sag-upp" enheter={53} rader={rader} sistaDag={null} orsak={null} busy={false} onSagUpp={ingenting} onAngra={ingenting} />
    )
    expect(html).toContain('Säg upp hela avtalet')
    expect(html).toContain('Alla 53 enheter')
    expect(html).toContain('Dölj vad som händer')
    expect(html).toContain('2027-10-31')
    expect(html).toContain('Säg upp avtalet')
    expect(html).not.toContain('Ångra uppsägningen')
  })

  it('en enhet: premien per enhet, regeln och arvsstegen', () => {
    const tc = {
      contract: ragstacken,
      parts: [{ part: { id: 'p', pricing_model: 'per_unit', unit_price: 1446 }, units: [unit({ partId: 'p' }), unit({ unitId: 'e2', partId: 'p' })], premium: 0, todo: false }],
      avrop: [],
      direct: [],
      units: [unit({ partId: 'p' }), unit({ unitId: 'e2', partId: 'p' })],
      partsPremium: null,
      ownTodos: [],
      todo: false,
    } as unknown as TreeContract
    const regel = enhetensRegel(tc, tc.units[0])
    expect(regel.allowed).toBe(true)
    const rader = enhetenHander({ sistaDag: '2027-10-31', stationer: 6, tillagg: 0, regel, delNamn: 'Pos. 1', vidBehov: false })
    expect(rader[3].varde).toContain('minskar med')
    const stege = uppsagningsStege({
      enhet: { namn: 'Enhet 1', activeTo: null },
      region: { namn: 'Norra' },
      del: null,
      avtal: { namn: 'Avtalet', uppsagt: false, uppsagtSistaDag: null, notice: 3 },
      kund: { namn: 'Kunden', notice: null },
    })
    expect(stege.map((s) => s.niva)).toEqual(['enhet', 'region', 'avtal', 'kund'])
    expect(stege.find((s) => s.galler)?.niva).toBe('avtal')
    const html = renderToStaticMarkup(
      <EnhetensUppsagning
        enheter={[{ id: 'e1', namn: 'Enhet 1' }]}
        valtId="e1"
        kalla="vald i urvalet"
        onValj={ingenting}
        rader={rader}
        stege={stege}
        tillaten
        orsak={null}
        onSagUpp={ingenting}
      />
    )
    expect(html).toContain('Säg upp en enhet')
    expect(html).toContain('Säg upp enheten')
    expect(html).toContain('vald i urvalet')
    expect(html).toContain('3 månader uppsägningstid')
  })

  it('enhetens egen uppsägning går före avtalet i stegen', () => {
    const stege = uppsagningsStege({
      enhet: { namn: 'E', activeTo: '2027-03-31' },
      region: null,
      del: { namn: 'Pos. 2' },
      avtal: { namn: 'A', uppsagt: false, uppsagtSistaDag: null, notice: null },
      kund: { namn: 'K', notice: 6 },
    })
    expect(stege.find((s) => s.galler)?.niva).toBe('enhet')
    expect(stege.find((s) => s.niva === 'avtal')?.varde).toContain('(standard)')
  })

  it('väljer enheter och visar redan uppsagda', () => {
    const units = [unit({}), unit({ unitId: 'e2', name: 'Uppsagd', activeTo: '2027-01-31' }), unit({ unitId: 'e3', contractSiteId: null })]
    expect(enheterAttSagaUpp(units).map((u) => u.unitId)).toEqual(['e1'])
    expect(uppsagdaEnheter(units).map((u) => u.unitId)).toEqual(['e2'])
    expect(forvaldEnhet(enheterAttSagaUpp(units), 'e1').kalla).toBe('vald i urvalet')
    expect(forvaldEnhet(enheterAttSagaUpp(units), 'e9').kalla).toBe('exempel')
    const html = renderToStaticMarkup(
      <RedanUppsagt rader={[{ id: 'e2', namn: 'Uppsagd', sistaDag: '2027-01-31', kanAngra: true }]} angrar={null} onAngra={ingenting} />
    )
    expect(html).toContain('Redan uppsagt')
    expect(html).toContain('Ångra uppsägningen')
  })

  it('Radera avtalet bara för portalskapade avtal', () => {
    expect(renderToStaticMarkup(<RaderaAvtalet onRadera={ingenting} />)).toContain('Radera avtalet')
    const ej = renderToStaticMarkup(<RaderaAvtalet onRadera={null} />)
    expect(ej).toContain('Säg upp det i stället')
    expect(ej).not.toContain('<button')
  })
})
