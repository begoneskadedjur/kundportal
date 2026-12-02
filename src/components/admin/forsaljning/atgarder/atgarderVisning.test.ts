import { describe, expect, it } from 'vitest'
import { forslagLage, kanBesvaras, kortKampanj, svarText, typText, uppfoljningText, utlatandeFor, utlatandeTon } from './atgarderVisning'

const bas = { svar_av_namn: 'Christian Karlsson', svar_at: null, motivering: null, vanta_till: null, vanta_villkor: null, andring: null }

describe('förslagens texter', () => {
  it('kampanj utan kontots prefix, typ med stor bokstav', () => {
    expect(kortKampanj('Christian | Sök | Råttor, annonsgrupp Råttbekämpning')).toBe('Råttor, annonsgrupp Råttbekämpning')
    expect(kortKampanj('Hela kontot')).toBe('Hela kontot')
    expect(kortKampanj(null)).toBe('Hela kontot')
    expect(typText('budget och uppföljning')).toBe('Budget och uppföljning')
  })

  it('läget: nytt, regel, analytikerns Vänta', () => {
    expect(forslagLage({ rekommendation: null, skapad_av: 'manuell', aterkom_at: null })).toEqual({ text: 'Nytt', ton: 'varning' })
    expect(forslagLage({ rekommendation: 'Vänta', skapad_av: 'manuell', aterkom_at: null }).ton).toBe('neutral')
    expect(forslagLage({ rekommendation: null, skapad_av: 'regel', aterkom_at: null }).text).toBe('Nytt, från regel')
  })

  it('svaret med vem, och att inget är ändrat i Google Ads', () => {
    expect(svarText({ ...bas, status: 'vantar' })).toBeNull()
    expect(svarText({ ...bas, status: 'godkand' })!.text).toBe('Godkänd av Christian Karlsson. Väntar på genomförande; inget är ändrat i Google Ads än.')
    expect(svarText({ ...bas, status: 'avslagen', motivering: 'Råttor orörd' })).toEqual({ text: 'Avslagen av Christian Karlsson. Skäl: Råttor orörd', ton: 'fel' })
    expect(svarText({ ...bas, status: 'vanta', vanta_till: '2026-12-20', vanta_villkor: 'minst 30 klick' })!.text).toContain('Vänta till 2026-12-20, tills minst 30 klick')
  })

  it('bara väntande förslag kan besvaras', () => {
    expect(kanBesvaras({ status: 'vantar' })).toBe(true)
    expect(kanBesvaras({ status: 'vanta' })).toBe(true)
    expect(kanBesvaras({ status: 'godkand' })).toBe(false)
    expect(kanBesvaras({ status: 'genomford' })).toBe(false)
  })
})

describe('uppföljningen', () => {
  const matt = (forfragningar: number, kpf: number) => ({
    kostnad: 0, klick: 0, visningar: 0, cpc: null, google_konv: 0, forfragningar, bokade: 0, fakturerat: 0, kostnad_per_forfragan: kpf, dagar_med_data: 28,
  })

  it('utlåtandet: utfall, dag 28, dag 14, annars för tidigt', () => {
    expect(utlatandeFor({ utfall: 'Bättre', dag14: null, dag28: null })).toBe('Bättre')
    expect(utlatandeFor({ utfall: null, dag14: { utlatande: 'För lite data' }, dag28: null })).toBe('För lite data')
    expect(utlatandeFor({ utfall: null, dag14: null, dag28: null })).toBe('För tidigt')
    expect(utlatandeTon('Bättre')).toBe('ok')
    expect(utlatandeTon('Sämre')).toBe('fel')
    expect(utlatandeTon('Ingen säker skillnad')).toBe('neutral')
  })

  it('en rad med förfrågningar och kostnad per förfrågan', () => {
    const t = uppfoljningText({ utlatande: 'Ingen säker skillnad', fore: matt(36, 2126), efter: matt(41, 1385) })
    expect(t).toBe('Ingen säker skillnad: förfrågningar 36 till 41, kostnad per förfrågan 2 126 kr till 1 385 kr')
    expect(uppfoljningText({ utlatande: 'För tidigt', klar_dag: '2026-12-10' })).toBe('För tidigt, klar 2026-12-10')
    expect(uppfoljningText(null)).toBe('Ingen uppföljning än')
  })
})
