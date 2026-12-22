// Rendertest för avsnittet Avtal och innehåll (kundkort 3, etapp 6): varje
// sektion finns i skissens ordning med sin (i), avtalsväljaren visas bara vid
// flera avtal, och tabellerna visar det de får.

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  AvtalsHuvud,
  AvtalsSektion,
  AvtalsValjare,
  BesokLasvy,
  FlerAvtalLista,
  GrundfaktaLasvy,
  IngarTabell,
  Omfattningstabell,
} from './AvtalsDelar'
import { AVTAL_SEKTIONER, SEKTION_HJALP } from './sektioner'

const ingenting = () => undefined

describe('Avtal och innehåll', () => {
  it('har varje sektion i skissens ordning', () => {
    const html = renderToStaticMarkup(
      <div>
        {AVTAL_SEKTIONER.map((s) => (
          <AvtalsSektion key={s.id} id={s.id}>
            <p>innehåll</p>
          </AvtalsSektion>
        ))}
      </div>
    )
    const rubriker = ['Så går avtalet', 'Grundfakta', 'Omfattning', 'Det här ingår', 'Besök och takt', 'Historik och tidslinje', 'Fler avtal']
    let senast = -1
    for (const r of rubriker) {
      const i = html.indexOf(`>${r}</h3>`)
      expect(i, r).toBeGreaterThan(senast)
      senast = i
    }
    for (const s of AVTAL_SEKTIONER) {
      expect(html).toContain(`data-avtalssektion="${s.id}"`)
      expect(SEKTION_HJALP[s.id].length).toBeGreaterThan(20)
    }
    // (i) efter varje rubrik
    expect(html.match(/aria-describedby/g)?.length ?? 0).toBeGreaterThanOrEqual(AVTAL_SEKTIONER.length)
  })

  it('visar avtalsväljaren bara när kunden har flera avtal', () => {
    const ett = renderToStaticMarkup(<AvtalsValjare avtal={[{ id: 'a', namn: 'Skadedjursavtal' }]} valtId="a" onValj={ingenting} />)
    expect(ett).toBe('')
    const tva = renderToStaticMarkup(
      <AvtalsValjare
        avtal={[
          { id: 'a', namn: 'Avropsavtal' },
          { id: 'b', namn: 'Skadedjursavtal Betongstation' },
        ]}
        valtId="b"
        onValj={ingenting}
      />
    )
    expect(tva).toContain('Kunden har 2 avtal. Visar:')
    expect(tva).toContain('aria-pressed="true"')
    expect(tva).toContain('Avropsavtal')
  })

  it('huvudet visar läget och det som saknas', () => {
    const html = renderToStaticMarkup(
      <AvtalsHuvud
        parter="Avtal mellan BeGone och Exempel AB"
        namn="Skadedjursavtal generell"
        lage={{ ton: 'gron', text: 'Aktivt' }}
        rad="signerat 2026-06-30 via Portalen"
        saknas={[{ key: 'freq', text: 'Besöksfrekvens', vital: true, onClick: ingenting }]}
      />
    )
    expect(html).toContain('Aktivt')
    expect(html).toContain('Det här saknas i avtalet')
    expect(html).toContain('Besöksfrekvens')
  })

  it('grundfakta visar ärvda namn och portalavtal', () => {
    const html = renderToStaticMarkup(
      <GrundfaktaLasvy
        v={{
          namn: null,
          avtalstyp: 'Skadedjursavtal Betongstation',
          ramavtal: null,
          signerat: '2026-09-14, Oneflow',
          saljare: { namn: 'Säljare Exempel', arvs: false },
          kundansvarig: { namn: 'Ansvarig Exempel', arvs: true },
          oneflowUrl: null,
        }}
      />
    )
    expect(html).toContain('Inget')
    expect(html).toContain('ärvs från kundkortet')
    expect(html).toContain('Upplagt i portalen')
  })

  it('omfattningen visar delar och bara så många rader som sägs', () => {
    const rader = Array.from({ length: 7 }, (_, i) => ({
      id: `u${i}`,
      namn: `Enhet ${i}`,
      grupp: 'Pos. 1',
      fran: '2026-06-30',
      lage: { ton: 'gron' as const, text: 'I fas' },
      onAvsluta: ingenting,
    }))
    const html = renderToStaticMarkup(<Omfattningstabell rader={rader} gruppRubrik="Del" visa={5} avsluta={false} />)
    expect(html).toContain('>Del<')
    expect(html).toContain('Enhet 4')
    expect(html).not.toContain('Enhet 5')
    expect(html).not.toContain('Avsluta täckning')
    const alla = renderToStaticMarkup(<Omfattningstabell rader={rader} gruppRubrik={null} visa={7} avsluta />)
    expect(alla).toContain('Enhet 6')
    expect(alla).toContain('Avsluta täckning')
  })

  it('det här ingår visar pris eller andel och hur det faktureras', () => {
    const html = renderToStaticMarkup(
      <IngarTabell
        rader={[
          { id: '1', namn: 'Skadedjursavtal', enhet: null, antal: 1, prisEllerAndel: 'bär premien', faktureras: 'Ingår i premien', iPremien: true },
          { id: '2', namn: 'Tilläggsstation', enhet: 'Enhet A', antal: 48, prisEllerAndel: '2 280 kr', faktureras: 'Per styck och år', iPremien: false },
        ]}
      />
    )
    expect(html).toContain('bär premien')
    expect(html).toContain('Per styck och år')
    expect(html).toContain('Enhet A')
    expect(renderToStaticMarkup(<IngarTabell rader={[]} />)).toContain('Inga tjänster ännu')
  })

  it('besök och takt visar antalen för flera enheter och schemat för en', () => {
    const flera = renderToStaticMarkup(<BesokLasvy forval="4 besök per år" egenTakt={0} utanSchema={18} />)
    expect(flera).toContain('4 besök per år')
    expect(flera).toContain('Enheter utan schema')
    expect(flera).toContain('18')
    const en = renderToStaticMarkup(
      <BesokLasvy forval={null} egenTakt={null} utanSchema={null} schema={{ ton: 'gron', text: 'Aktivt schema, nästa besök 2027-01-14' }} />
    )
    expect(en).toContain('inte angett')
    expect(en).toContain('Aktivt schema')
    expect(en).not.toContain('Enheter utan schema')
  })

  it('fler avtal visar Förnya och importrester', () => {
    const html = renderToStaticMarkup(
      <>
        <FlerAvtalLista rubrik="Avslutade avtal" rader={[{ id: 'a', namn: 'Skadedjursavtal', period: '2019-03-01 till 2023-02-28', knapp: { text: 'Förnya', onClick: ingenting } }]} />
        <FlerAvtalLista rubrik="Importrester" rader={[{ id: 'b', namn: 'Gammalt avtal', period: '', importrest: true, knapp: { text: 'Skapa avtal av importresten', onClick: ingenting } }]} />
      </>
    )
    expect(html).toContain('Avslutade avtal (1)')
    expect(html).toContain('Förnya')
    expect(html).toContain('Importrest från gamla systemet')
    expect(html).toContain('Skapa avtal av importresten')
    expect(renderToStaticMarkup(<FlerAvtalLista rubrik="Avslutade avtal" rader={[]} />)).toBe('')
  })
})
