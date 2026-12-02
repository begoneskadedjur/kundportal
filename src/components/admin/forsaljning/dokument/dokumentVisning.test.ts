import { describe, expect, it } from 'vitest'
import {
  TOM_SUMMA,
  tolkaDokumentStatistik,
  type AnsvarigStat,
  type Avstamning,
  type DokSumma,
  type ListDokument,
  type ManadRad,
} from '../../../../services/dokumentStatistikService'
import type { DokumentStatistik } from '../../../../services/webLeadStatistikService'
import {
  ageraRader,
  faktureringsdelar,
  gallerText,
  manadsserie,
  oversiktAlla,
  oversiktWebb,
  perAnsvarigVisning,
  tolkaAvstamning,
  utfallRaderAlla,
  utfallRaderWebb,
  utfallsdelar,
  vinstandel,
} from './dokumentVisning'

// Svaret från dokument_statistik för 2026-10-05 till 2026-12-02 (samma tal som skissen)
const s = (sk: [number, number], sig: [number, number], forf: [number, number], van: [number, number], extra: Partial<DokSumma> = {}): DokSumma => ({
  ...TOM_SUMMA,
  skickade: { antal: sk[0], varde: sk[1] },
  signerade: { antal: sig[0], varde: sig[1] },
  forfallna: { antal: forf[0], varde: forf[1] },
  avbojda: { antal: 0, varde: 0 },
  vantar: { antal: van[0], varde: van[1] },
  ...extra,
})

const SUMMOR = {
  offert: s([29, 367395], [17, 216811], [8, 125484], [4, 25100], { vinstandel_av_avgjorda_pct: 68, median_dagar_till_signering: 0.8 }),
  offert_privat: s([21, 213258], [15, 146491], [4, 48686], [2, 18081], { vinstandel_av_avgjorda_pct: 79, median_dagar_till_signering: 0.5 }),
  offert_foretag: s([8, 154137], [2, 70320], [4, 76798], [2, 7019], { vinstandel_av_avgjorda_pct: 33, median_dagar_till_signering: 7.5 }),
  offert_okand: s([0, 0], [0, 0], [0, 0], [0, 0]),
  offert_rot_rut: s([15, 132113], [11, 89573], [2, 24459], [2, 18081]),
  avtal: s([25, 502943], [9, 179760], [13, 275014], [3, 48169], {
    vinstandel_av_avgjorda_pct: 41,
    median_dagar_till_signering: 1.1,
    hela_avtalstiden: { skickat_varde: 1364257, signerat_varde: 486104, forfallet_varde: 747246, vantande_varde: 130907 },
  }),
}

/** Samma svar utan behörigheten Marknadsansvarig: databasen sätter varde och belopp till null. */
const doljKronor = (x: DokSumma): DokSumma => ({
  ...x,
  skickade: { ...x.skickade, varde: null },
  signerade: { ...x.signerade, varde: null },
  forfallna: { ...x.forfallna, varde: null },
  avbojda: { ...x.avbojda, varde: null },
  vantar: { ...x.vantar, varde: null },
  hela_avtalstiden: x.hela_avtalstiden && { skickat_varde: null, signerat_varde: null, forfallet_varde: null, vantande_varde: null },
})

describe('de två delarna överst', () => {
  it('offerter och avtalsförslag hålls isär, med utfall och vinstandel', () => {
    const o = oversiktAlla(SUMMOR, 'ar1', true)
    expect(o.offert).toMatchObject({ skickade: 29, signerade: 17, forfallna: 8, vantar: 4, avbojda: 0, skickatVarde: 367395, signeratVarde: 216811, vinstandel: 68 })
    expect(o.avtal).toMatchObject({ skickade: 25, signerade: 9, forfallna: 13, vantar: 3, avbojda: 0, skickatVarde: 502943, signeratVarde: 179760, vinstandel: 41 })
  })

  it('avtalen följer växeln hela avtalstiden, offerterna påverkas inte', () => {
    const o = oversiktAlla(SUMMOR, 'hela', true)
    expect(o.avtal).toMatchObject({ skickatVarde: 1364257, signeratVarde: 486104 })
    expect(o.offert.skickatVarde).toBe(367395)
  })

  it('utan behörighet: alla antal kvar, inga belopp', () => {
    const dolda = Object.fromEntries(Object.entries(SUMMOR).map(([k, v]) => [k, doljKronor(v)])) as typeof SUMMOR
    const o = oversiktAlla(dolda, 'ar1', false)
    expect(o.offert).toMatchObject({ skickade: 29, signerade: 17, skickatVarde: null, signeratVarde: null })
    // Även om databasen skulle skicka belopp döljs de när visningen saknar behörighet
    expect(oversiktAlla(SUMMOR, 'hela', false).avtal.skickatVarde).toBeNull()
  })
})

describe('delade staplar och vinstandel', () => {
  it('delarna kommer i fast ordning och avböjda är med även när de är 0', () => {
    expect(utfallsdelar({ signerade: 17, vantar: 4, forfallna: 8, avbojda: 0 })).toEqual([
      { id: 'signerad', antal: 17 },
      { id: 'vantar', antal: 4 },
      { id: 'forfallen', antal: 8 },
      { id: 'avbojd', antal: 0 },
    ])
  })

  it('okända avböjda (webbunderlaget) ger ingen del', () => {
    expect(utfallsdelar({ signerade: 1, vantar: 0, forfallna: 2, avbojda: null }).map((d) => d.id)).toEqual(['signerad', 'vantar', 'forfallen'])
  })

  it('vinstandel av avgjorda, null utan avgjorda', () => {
    expect(vinstandel(17, 8, 0)).toBe(68)
    expect(vinstandel(26, 21, 0)).toBe(55)
    expect(vinstandel(2, 1, 1)).toBe(50)
    expect(vinstandel(0, 0, 0)).toBeNull()
  })
})

describe('utfall och värde', () => {
  it('grupper för offerter och avtalsförslag och en rad för allt tillsammans', () => {
    const r = utfallRaderAlla(SUMMOR, 'ar1', true)
    expect(r.map((x) => [x.typ, x.namn])).toEqual([
      ['grupp', 'Offerter'],
      ['del', 'Offert, privatperson'],
      ['del', 'Offert, företag'],
      ['summa', 'Offerter totalt'],
      ['grupp', 'Avtalsförslag'],
      ['summa', 'Avtalsförslag, första året'],
      ['alla', 'Offerter och avtal tillsammans'],
    ])
    const alla = r[r.length - 1]!
    expect(alla).toMatchObject({ skickade: 54, signerade: 26, forfallna: 21, vantar: 7, avbojda: 0, vinstandel: 55, median: null })
    expect(alla.skickatVarde).toBe(367395 + 502943)
    expect(r[1]).toMatchObject({ skickade: 21, signerade: 15, forfallna: 4, vantar: 2, vinstandel: 79, median: 0.5 })
  })

  it('hela avtalstiden byter avtalsraden och summan', () => {
    const r = utfallRaderAlla(SUMMOR, 'hela', true)
    const avtal = r.find((x) => x.id === 'avtal')!
    expect(avtal).toMatchObject({ namn: 'Avtalsförslag, hela avtalstiden', skickatVarde: 1364257, signeratVarde: 486104, forfalletVarde: 747246, vantarVarde: 130907 })
    expect(r.find((x) => x.id === 'alla')!.signeratVarde).toBe(216811 + 486104)
  })

  it('utan behörighet är alla värden null men antal och procent finns', () => {
    const r = utfallRaderAlla(SUMMOR, 'ar1', false)
    for (const x of r) {
      expect(x.skickatVarde).toBeNull()
      expect(x.signeratVarde).toBeNull()
      expect(x.forfalletVarde).toBeNull()
      expect(x.vantarVarde).toBeNull()
    }
    expect(r.find((x) => x.id === 'alla')).toMatchObject({ skickade: 54, vinstandel: 55 })
  })

  it('offert med okänd mall visas bara när det finns några', () => {
    const med = { ...SUMMOR, offert_okand: s([1, 1000], [0, 0], [1, 1000], [0, 0]) }
    expect(utfallRaderAlla(med, 'ar1', true).some((x) => x.id === 'offert_okand')).toBe(true)
    expect(utfallRaderAlla(SUMMOR, 'ar1', true).some((x) => x.id === 'offert_okand')).toBe(false)
  })
})

describe('webbunderlaget', () => {
  const dok: DokumentStatistik = {
    dokument: [
      { kategori: 'offert_engang', grupp: 'signerad', n: 7, ar1: 42800, hela: 42800 },
      { kategori: 'offert_engang', grupp: 'vantar', n: 3, ar1: 20899.8, hela: 20899.8 },
      { kategori: 'offert_engang', grupp: 'forfallen', n: 4, ar1: 57579, hela: 57579 },
      { kategori: 'avtal', grupp: 'signerad', n: 2, ar1: 16800, hela: 36800 },
      { kategori: 'avtal', grupp: 'vantar', n: 1, ar1: 24950, hela: 74850 },
      { kategori: 'avtal', grupp: 'forfallen', n: 3, ar1: 43745, hela: 131235 },
    ],
    med_dokument: 18,
    med_signerat: 9,
    vunna_via_dokument: 5,
    fakturerat: { avtal: 16800, efter_offert: 28938, avtalskund: 0, direkt: 54367 },
    rader: [],
    ansvariga: [],
  }

  it('offerter och avtal isär, avböjda okända och utan median', () => {
    const o = oversiktWebb(dok, 'ar1', true)
    expect(o.offert).toMatchObject({ skickade: 14, signerade: 7, vantar: 3, forfallna: 4, avbojda: null, vinstandel: 64 })
    expect(o.offert.skickatVarde).toBeCloseTo(42800 + 20899.8 + 57579, 2)
    expect(oversiktWebb(dok, 'hela', true).avtal.signeratVarde).toBe(36800)
    const r = utfallRaderWebb(dok, 'ar1', false)
    expect(r.map((x) => x.id)).toEqual(['g_offert', 'offert_engang', 'offert_avtalskund', 'offert', 'g_avtal', 'avtal', 'alla'])
    expect(r.every((x) => x.avbojda == null && x.median == null && x.skickatVarde == null)).toBe(true)
  })

  it('hur de vunna förfrågningarna fakturerades summerar till värdet vunna', () => {
    const f = faktureringsdelar(dok.fakturerat)
    expect(f.total).toBe(100105)
    expect(f.engang).toEqual({ direkt: 54367, efterOffert: 28938, summa: 83305 })
    expect(f.avtal.summa).toBe(16800)
  })
})

describe('avstämningen mot Dokumentsignering', () => {
  const bas: Avstamning = {
    technician_id: 't1',
    namn: 'Sofia Pålshagen',
    ser_alla_dokument: true,
    antal_statistik: 5,
    antal_vyn: 7,
    status_statistik: { vantar: 0, forfallna: 5, avbojda: 0, signerade: 0 },
    status_vyn: { vantar: 1, forfallna: 5, avbojda: 0, signerade: 1 },
    skillnader: [
      { id: 'a', typ: 'offert', status: 'signed', skapad: '2026-10-07', finns_i: 'vyn', skal: 'Skapat av personen åt en annan ansvarig: syns i personens vy, räknas på den ansvarige' },
      { id: 'b', typ: 'avtal', status: 'pending', skapad: '2026-11-20', finns_i: 'vyn', skal: 'Skapat av personen åt en annan ansvarig: syns i personens vy, räknas på den ansvarige' },
    ],
  }

  it('dokument skapade åt en annan ansvarig är förklarade: raden stämmer', () => {
    const t = tolkaAvstamning(bas, 5)
    expect(t).toMatchObject({ lage: 'stammer', text: 'Stämmer, 5 av 5 dokument', skiljer: 0 })
    expect(t.skapadeAtAndra).toHaveLength(2)
  })

  it('andra skäl skiljer, med dokumenten', () => {
    const t = tolkaAvstamning(
      { ...bas, antal_statistik: 6, skillnader: [...bas.skillnader, { id: 'c', typ: 'avtal', status: 'ended', skapad: '2026-10-10', finns_i: 'statistiken', skal: 'Avslutat avtal visas inte i vyn' }] },
      6,
    )
    expect(t).toMatchObject({ lage: 'skiljer', text: 'Skiljer 1', skiljer: 1 })
    expect(t.avvikelser.map((x) => x.id)).toEqual(['c'])
  })

  it('per ansvarig: offerter och avtal i var sin del, totalrad och skala', () => {
    const del = (sk: number, sig: number, forf: number, van: number, v: number, extra = {}) => ({
      skickade: sk, signerade: sig, forfallna: forf, avbojda: 0, vantar: van, vinstandel_av_avgjorda_pct: null, vinstandel_av_skickade_pct: null,
      signerat_varde: v, forfallet_varde: 0, vantande_varde: 0, skapade_av_annan: 0, ...extra,
    })
    const per: AnsvarigStat[] = [
      { technician_id: 'k', namn: 'Kim Wahlberg', totalt: { ...del(11, 7, 3, 1, 186338), forfallet_varde: 12495 }, offerter: del(4, 2, 1, 1, 43166), avtal: del(7, 5, 2, 0, 143172, { signerat_hela_varde: 429516 }) },
      { technician_id: 't1', namn: 'Sofia Pålshagen', totalt: { ...del(5, 0, 5, 0, 0), forfallet_varde: 72650 }, offerter: del(2, 0, 2, 0, 0), avtal: del(3, 0, 3, 0, 0, { signerat_hela_varde: 0 }) },
      { technician_id: 'c', namn: 'Christian Karlsson', totalt: { ...del(2, 0, 2, 0, 0), forfallet_varde: 35576 }, offerter: null, avtal: del(2, 0, 2, 0, 0, { signerat_hela_varde: 0 }) },
    ]
    const avst: Avstamning[] = [
      { ...bas, technician_id: 'k', namn: 'Kim Wahlberg', antal_statistik: 11, antal_vyn: 11, skillnader: [] },
      bas,
      { ...bas, technician_id: 'c', namn: 'Christian Karlsson', antal_statistik: 2, antal_vyn: 2, skillnader: [] },
      // Förklarad skillnad hos någon utan egna dokument: ingen egen rad
      { ...bas, technician_id: 'p', namn: 'Peter Bergqvist', antal_statistik: 0, antal_vyn: 1, skillnader: [bas.skillnader[0]!] },
    ]
    const v = perAnsvarigVisning(per, avst, 'ar1', true)
    expect(v.rader.map((r) => r.namn)).toEqual(['Kim Wahlberg', 'Sofia Pålshagen', 'Christian Karlsson'])
    expect(v.rader.every((r) => r.avstamning.lage === 'stammer')).toBe(true)
    expect(v.totalt.avstamning.text).toBe('Stämmer, 18 av 18 dokument')
    expect(v.totalt.offerter).toMatchObject({ skickade: 6, signerade: 2, forfallna: 3, vantar: 1, signeratVarde: 43166 })
    expect(v.totalt.forfalletVarde).toBe(12495 + 72650 + 35576)
    expect(v.rader[2]!.offerter).toBeNull()
    expect(v.maxOfferter).toBe(4)
    expect(v.maxAvtal).toBe(7)
    expect(perAnsvarigVisning(per, avst, 'hela', true).rader[0]!.avtal!.signeratVarde).toBe(429516)
    const utan = perAnsvarigVisning(per, avst, 'ar1', false)
    expect(utan.rader[0]!.offerter!.signeratVarde).toBeNull()
    expect(utan.totalt.forfalletVarde).toBeNull()
  })
})

describe('att agera på', () => {
  const dok = (id: string, slag: ListDokument['slag'], varde: number | null, skapad: string, dagar = 1): ListDokument => ({
    id, oneflow_contract_id: null, slag, status: 'pending', kund: null, ansvarig: 'A', technician_id: null, varde, skapad, frist: null, dagar,
    bokat_arende_id: null, fakturerat_varde: 0,
  })
  const listor = tolkaDokumentStatistik({
    atgardslistor: {
      vantar_svar_over_7_dagar: { antal: 2, varde: 30000, dokument: [dok('1', 'avtal', 20000, '2026-11-01', 31), dok('2', 'offert_foretag', 10000, '2026-11-20', 12)] },
      signerat_ej_bokat: { antal: 3, varde: 6000, dokument: [dok('3', 'offert_privat', 1000, '2026-06-01'), dok('4', 'offert_privat', 2000, '2026-10-02'), dok('5', 'offert_foretag', 3000, '2026-11-02')] },
      utkast_aldre_an_3_dagar: { antal: 1, varde: 0, dokument: [dok('6', 'avtal', null, '2026-09-30', 63)] },
    },
  }).atgardslistor

  it('åtta listor i fast ordning, Gäller med antal per slag', () => {
    const r = ageraRader(listor, true)
    expect(r).toHaveLength(8)
    expect(r[0]).toMatchObject({ galler: 'Båda: 1 offert, 1 avtalsförslag', antal: 2, varde: 30000, ton: 'varning' })
    expect(r[0]!.steg).toContain('ett avtalsförslag, har väntat 31 dagar')
    expect(r[1]).toMatchObject({ antal: 0, ton: 'ok', galler: 'Inga' })
    expect(r.find((x) => x.nyckel === 'utkast_aldre_an_3_dagar')).toMatchObject({ utanVarde: true, ton: 'neutral', galler: 'Avtalsförslag: 1' })
  })

  it('signerat men inte bokat visar bara dem sedan oktober', () => {
    const r = ageraRader(listor, true).find((x) => x.nyckel === 'signerat_ej_bokat')!
    expect(r).toMatchObject({ antal: 2, varde: 5000, aldre: { antal: 1, varde: 1000 }, galler: 'Offerter: 2' })
    expect(ageraRader(listor, false).find((x) => x.nyckel === 'signerat_ej_bokat')!.varde).toBeNull()
  })

  it('gäller-texten', () => {
    expect(gallerText([dok('a', 'avtal', 1, '2026-11-01')], 'avtal')).toBe('Avtal: 1')
    expect(gallerText([dok('a', 'offert_privat', 1, '2026-11-01'), dok('b', 'offert_privat', 1, '2026-11-01')], 'avtal')).toBe('Offerter: 2')
  })
})

describe('skickat per månad', () => {
  const m = (manad: string, o: [number, number, number, number, number], a: [number, number, number, number]): ManadRad => {
    const slag = (sk: number, sig: number, van: number, forf: number, avb = 0, v = [0, 0, 0]) => ({
      skickade: sk, skickat_varde: v[0]!, signerade: sig, signerat_varde: v[1]!, forfallna: forf, forfallet_varde: v[2]!, avbojda: avb, vantar: van,
      vinstandel_av_skickade_pct: null, vinstandel_av_avgjorda_pct: null,
    })
    return {
      manad,
      offert: slag(o[0], o[1], o[2], o[3], o[4], [10000, 6000, 3000]),
      offert_privat: slag(0, 0, 0, 0),
      offert_foretag: slag(0, 0, 0, 0),
      avtal: slag(a[0], a[1], a[2], a[3]),
    }
  }
  const serie = [m('2026-10', [10, 8, 0, 2, 0], [15, 5, 1, 9]), m('2026-11', [19, 11, 2, 5, 1], [11, 5, 2, 4])]

  it('antal staplat på utfall, svenska månadsnamn', () => {
    const r = manadsserie(serie, 'avtal', 'antal')
    expect(r[0]).toMatchObject({ etikett: 'okt', summa: 15, signerad: 5, vantar: 1, forfallen: 9, avbojd: 0 })
  })

  it('värde: resten är väntar, eller väntar eller avböjda när månaden har avböjda', () => {
    const r = manadsserie(serie, 'offert', 'varde')
    expect(r[0]).toMatchObject({ signerad: 6000, forfallen: 3000, vantar: 1000, ovrigt: 0, summa: 10000 })
    expect(r[1]).toMatchObject({ vantar: 0, ovrigt: 1000 })
  })
})
