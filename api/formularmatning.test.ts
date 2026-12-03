import { describe, expect, it, vi } from 'vitest'
import { valideraMatning, MatningsFel } from './formularmatning'

// rateLimit skapar en Supabase-klient vid import; testet rör aldrig databasen (vi.mock lyfts före importen).
vi.mock('./_lib/rateLimit', () => ({ withinRateLimit: async () => true }))

describe('valideraMatning', () => {
  it('godtar en formulärstart med plats och enhet', () => {
    expect(valideraMatning({ h: 'form_start', sida: '/tjanster/rattbekampning/', form_plats: 'hero', enhet: 'mobil' })).toEqual({
      p_handelse: 'form_start',
      p_sida: '/tjanster/rattbekampning/',
      p_steg: '',
      p_falt: '',
      p_plats: '',
      p_form_plats: 'hero',
      p_fel: '',
      p_enhet: 'mobil',
    })
  })

  it('sparar fältets namn vid fel, aldrig något annat', () => {
    const r = valideraMatning({ h: 'form_error', sida: '/inomhus/', falt: 'telefon', steg: '3', form_plats: 'avslut', enhet: 'dator', varde: '0701234567' })
    expect(r.p_falt).toBe('telefon')
    expect(JSON.stringify(r)).not.toContain('0701234567')
  })

  it('nekar okänt fält, okänd händelse och sida med frågesträng', () => {
    expect(() => valideraMatning({ h: 'form_error', sida: '/x/', falt: '0701234567' })).toThrow(MatningsFel)
    expect(() => valideraMatning({ h: 'page_view', sida: '/x/' })).toThrow(MatningsFel)
    expect(() => valideraMatning({ h: 'form_start', sida: '/x/?gclid=abc' })).toThrow(MatningsFel)
    expect(() => valideraMatning({ h: 'form_start', sida: 'https://begone.se/x/' })).toThrow(MatningsFel)
  })

  it('kräver plats vid telefonklick och tar inte med formulärets plats', () => {
    expect(() => valideraMatning({ h: 'tel_click', sida: '/' })).toThrow(MatningsFel)
    expect(valideraMatning({ h: 'tel_click', sida: '/', plats: 'bottenrad', form_plats: 'hero' }).p_form_plats).toBe('')
  })

  it('tar bara med fel vid misslyckad sändning', () => {
    expect(valideraMatning({ h: 'form_submit_fail', sida: '/', fel: 'nat', form_plats: 'hero' }).p_fel).toBe('nat')
    expect(valideraMatning({ h: 'form_start', sida: '/', fel: 'nat' }).p_fel).toBe('')
  })
})
