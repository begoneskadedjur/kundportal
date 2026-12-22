// Rendertest för avsnittet Priser och prislista (kundkort 3, etapp 9):
// korrigera pris, premietrappan, prisjusteringen och prislistan finns, och
// arvsstegen och trappan byggs i rätt ordning.

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DebiteringsForklaring,
  OvrigaTjanster,
  PremieKnappar,
  PremiePerDel,
  PremieSiffror,
  Premietrappa,
  Prislistesteg,
  PrislistaTabell,
  PrisSektion,
  TreSorterPris,
} from './PrisDelar'
import { debiteringsExempel, gallandeRad, perGrupp, prislistaSteg, trappRader } from './priser'
import type { AvropService } from '../../ContractPriceListSection'

const ingenting = () => undefined
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const ragstacken = [
  { id: 's1', event_type: 'start', effective_from: '2023-03-01', annual_value: 119000 },
  { id: 's2', event_type: 'indexation', effective_from: '2026-03-01', annual_value: 126247, percent: null },
]

describe('premietrappan', () => {
  it('visar stegen i ordning med procent och markerar det som gäller nu', () => {
    const rader = trappRader(ragstacken, '2026-12-22')
    expect(rader.map((r) => r.datum)).toEqual(['2023-03-01', '2026-03-01'])
    expect(rader[0].vad).toBe('Start')
    expect(rader[1].vad).toBe('Indexering +6,1 %')
    expect(rader[1].gallerNu).toBe(true)
    expect(rader[0].gallerNu).toBe(false)
    expect(gallandeRad(rader)?.pris).toBe(126247)
  })

  it('lägger kommande AKI-indexering sist när den inte redan är ett steg', () => {
    const rader = trappRader(ragstacken, '2026-12-22', { datum: '2027-03-01', pris: null, procent: null, vantarText: 'räknas ut när AKI för december 2026 finns' })
    expect(rader).toHaveLength(3)
    expect(rader[2].kommande).toBe(true)
    expect(rader[2].pris).toBeNull()
    expect(rader[2].not).toContain('AKI')
    const igen = trappRader(ragstacken, '2026-12-22', { datum: '2026-03-01', pris: 1, procent: 1, vantarText: null })
    expect(igen).toHaveLength(2)
  })

  it('ritar trappan som tabell och siffrorna ovanför', () => {
    const html = renderToStaticMarkup(
      <div>
        <PremieSiffror arspremie={126247} perFaktura={31562} frekvens="kvartalsvis" gallerSedan="2026-03-01" gallerSedanNot="Indexering +6,1 %" />
        <Premietrappa rader={trappRader(ragstacken, '2026-12-22')} />
      </div>
    )
    const t = text(html)
    expect(t).toContain('Årspremie i dag')
    expect(t).toContain('Per faktura')
    expect(t).toContain('Gäller sedan')
    expect(html).toContain('aria-label="Premietrappa"')
    expect(t).toContain('119 000 kr')
    expect(t).toContain('126 247 kr')
    expect(t).toContain('gäller nu')
  })
})

describe('knapparna under trappan', () => {
  it('har Korrigera pris när trappan finns och är avstängda för den som inte är admin', () => {
    const admin = renderToStaticMarkup(
      <PremieKnappar isAdmin harTrappa aktiv={null} onSteg={ingenting} onIndex={ingenting} onKorrigera={ingenting} />
    )
    expect(text(admin)).toContain('Korrigera pris')
    expect(text(admin)).toContain('Lägg till steg')
    expect(text(admin)).toContain('Indexjustering')
    expect(admin).not.toContain('disabled=""')
    const annan = renderToStaticMarkup(
      <PremieKnappar isAdmin={false} harTrappa aktiv={null} onSteg={ingenting} onIndex={ingenting} onKorrigera={ingenting} />
    )
    expect(annan.match(/disabled=""/g)?.length).toBe(3)
    expect(text(annan)).toContain('Bara administratörer')
    const utanTrappa = renderToStaticMarkup(
      <PremieKnappar isAdmin harTrappa={false} aktiv={null} onSteg={ingenting} onIndex={ingenting} onKorrigera={ingenting} />
    )
    expect(text(utanTrappa)).not.toContain('Korrigera pris')
  })
})

describe('premien per del', () => {
  it('visar delarnas prismodell, enheter, pris och summan', () => {
    const html = renderToStaticMarkup(
      <PremiePerDel
        rader={[
          { id: 'a', namn: 'Pos. 1 Avfallsanläggningar', prismodell: 'Fast pris per år', not: null, enheter: 3, perAr: 19698, vald: false },
          { id: 'b', namn: 'Pos. 2 Tryckstegringsstationer', prismodell: 'Pris per enhet och år', not: '1 446 kr per enhet', enheter: 20, perAr: 28920, vald: true },
        ]}
        summa={48618}
      />
    )
    const t = text(html)
    expect(t).toContain('Pris per enhet och år')
    expect(t).toContain('1 446 kr per enhet')
    expect(t).toContain('Avtalets premie')
    expect(t).toContain('48 618 kr')
  })
})

describe('prislistan', () => {
  const namn = (id: string) => ({ avtal: 'Prislista EX 2026/12', std: 'Standardprislista 2026', kund: 'Kundlistan' })[id] ?? null

  it('går från vänster: avtalets lista före delens, enhetens och kundens', () => {
    const { steg, gallandeId, gallandeNiva } = prislistaSteg({ avtal: 'avtal', del: null, enhet: null, standard: 'std', namn })
    expect(steg.map((s) => s.niva)).toEqual(['avtal', 'del', 'enhet', 'standard', 'prisguiden'])
    expect(gallandeId).toBe('avtal')
    expect(gallandeNiva).toBe('avtal')
    expect(steg.find((s) => s.niva === 'standard')?.anvandsInte).toBe(true)
    expect(steg.find((s) => s.niva === 'del')?.text).toBe('ingen egen')
  })

  it('faller till kundens lista, standardlistan och sist prisguiden', () => {
    expect(prislistaSteg({ avtal: null, kund: 'kund', standard: 'std', namn }).gallandeId).toBe('kund')
    expect(prislistaSteg({ avtal: null, kund: null, standard: 'std', namn }).gallandeNiva).toBe('standard')
    const ingen = prislistaSteg({ avtal: null, kund: null, standard: null, namn })
    expect(ingen.gallandeId).toBeNull()
    expect(ingen.steg[ingen.steg.length - 1]).toMatchObject({ niva: 'prisguiden', galler: true })
  })

  it('ritar stegen, tabellen med styck och timme och övriga tjänster', () => {
    const tjanster: AvropService[] = [
      { serviceId: '1', name: 'Skadedjurstekniker, arbetstid', code: null, groupName: 'Arbete', price: 890, unit: 'timme' },
      { serviceId: '2', name: 'Sanering råtta', code: null, groupName: 'Fasta priser', price: 2100, unit: 'st' },
    ]
    const html = renderToStaticMarkup(
      <div>
        <Prislistesteg fraga="Vilken prislista gäller?" steg={prislistaSteg({ avtal: 'avtal', kund: 'kund', standard: null, namn }).steg} />
        <PrislistaTabell grupper={perGrupp(tjanster)} />
        <DebiteringsForklaring {...debiteringsExempel(tjanster)} />
        <OvrigaTjanster grupper={[]} antal={56} oppen={false} onVaxla={ingenting} />
      </div>
    )
    const t = text(html)
    expect(t).toContain('Avtalets prislista')
    expect(t).toContain('Kundlistan, används inte')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('aria-label="Prislistan"')
    expect(t).toContain('890 kr per timme')
    expect(t).toContain('Per styck')
    expect(t).toContain('2 timmar × 890 kr = 1 780 kr')
    expect(t).toContain('Övriga 56 tjänster, separat offert')
  })
})

describe('sektionerna', () => {
  it('har rubrik med (i) och förklaringen Tre sorters pris', () => {
    const html = renderToStaticMarkup(
      <div>
        <TreSorterPris utanPremie onDolj={ingenting} />
        {['Premien', 'Prisjustering', 'Prislistan för avrop och tillägg'].map((r) => (
          <PrisSektion key={r} id={r} rubrik={r} hjalp="En förklaring som är tillräckligt lång.">
            <p>innehåll</p>
          </PrisSektion>
        ))}
      </div>
    )
    const t = text(html)
    expect(t).toContain('Tre sorters pris')
    expect(t).toContain('Det här avtalet har ingen premie.')
    let senast = -1
    for (const r of ['Premien', 'Prisjustering', 'Prislistan för avrop och tillägg']) {
      const i = html.indexOf(`>${r}</h3>`)
      expect(i, r).toBeGreaterThan(senast)
      senast = i
    }
    expect(html.match(/aria-describedby/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
  })
})
