// Kunden får aldrig någon bokningsbekräftelse för avetableringen (Christian
// 2026-12-09). Testet läser källkoden och säkrar alla vägar:
//  1. serverns avetablering och tilläggens kontroller skapas med
//     send_booking_confirmation: false
//  2. den enda vägen som skickar kundens bokningsbekräftelse (SMS-mallarna
//     booking_first_time och booking_timespan via /api/send-sms) är Nytt
//     ärende i CreateCaseModal, där avetablering inte går att välja
//  3. flytt av ärendet skickar ingen bokningsbekräftelse. Koordinatorns schema
//     skickar inget alls; ärendemodalen erbjuder sedan 2026-12-11 ett
//     ombokningsSMS (mallen rescheduled) som bara går ut om någon väljer Ja
// Databasens triggers på cases och station_inspection_sessions köar bara
// teknikerns aviseringar (technician_booking_notifications), aldrig kundens.
// Kontrollerat i produktion 2026-12-09: inga triggers anropar net.http eller
// skickar SMS eller mejl.

import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8')

function filer(dir: string): string[] {
  const out: string[] = []
  for (const namn of readdirSync(join(root, dir))) {
    const rel = `${dir}/${namn}`
    if (namn === 'node_modules') continue
    if (statSync(join(root, rel)).isDirectory()) out.push(...filer(rel))
    else if (/\.(ts|tsx)$/.test(namn) && !/\.test\.tsx?$/.test(namn)) out.push(rel)
  }
  return out
}

describe('ingen bokningsbekräftelse för avetableringen', () => {
  it('serverns avetablering och tilläggens kontroller stänger av bekräftelsen', () => {
    const src = read('api/_lib/avetablering.ts')
    const inserts = src.split(".from('cases')").slice(1).filter((d) => d.trimStart().startsWith('.insert('))
    expect(inserts.length).toBeGreaterThanOrEqual(2)
    for (const ins of inserts) expect(ins.slice(0, 2500)).toContain('send_booking_confirmation: false')
  })

  it('bara Nytt ärende skickar kundens bokningsbekräftelse, och där finns inte avetablering', () => {
    // api/send-sms.ts skickar bara den mall anroparen anger
    const alla = [...filer('src'), ...filer('api')].filter((f) => f !== 'api/send-sms.ts')
    const bekraftelse = alla.filter((f) =>
      /booking_(first_time|timespan)'/.test(read(f).replace(/placeholder="[^"]*"/g, ''))
    )
    expect(bekraftelse).toEqual(['src/components/admin/coordinator/CreateCaseModal.tsx'])
    expect(read('src/components/admin/coordinator/CreateCaseModal.tsx')).not.toMatch(/decommission|DECOMMISSION|Avetablering/)
  })

  it('övriga SMS (återbesök, ombokning) går bara via SmsUtskickVal, aldrig med bokningsmallarna', () => {
    // Ombokning och återbesök (2026-12-11) är ett aktivt val med förval Nej,
    // beslutat av Christian, och gäller även avtalsärenden.
    const alla = [...filer('src'), ...filer('api')].filter((f) => f !== 'api/send-sms.ts')
    const anropar = alla.filter((f) => read(f).includes('/api/send-sms')).sort()
    // Alla SMS går via SmsUtskickVal (ärendeläget). Bokningsmallarna används
    // bara av CreateCaseModal, när ett nytt ärende bokas.
    expect(anropar).toEqual(['src/components/shared/SmsUtskickVal.tsx'])
    expect(read('src/components/shared/SmsUtskickVal.tsx')).not.toMatch(/booking_(first_time|timespan)/)
    const bokningsmallar = alla.filter((f) => /booking_(first_time|timespan)/.test(read(f)) && !f.endsWith('.test.ts')).sort()
    expect(bokningsmallar.filter((f) => !f.includes('settings/'))).toEqual(['src/components/admin/coordinator/CreateCaseModal.tsx'])
  })

  it('avetablering får inget SMS-val när tiden ändras', () => {
    expect(read('src/components/coordinator/EditContractCaseModal.tsx')).toMatch(/!isDecommissionCase && tidenArAndrad\(/)
  })

  it('flytt i schemat och i ärendemodalen skickar inget till kunden', () => {
    for (const f of ['src/pages/coordinator/CoordinatorSchedule.tsx', 'src/components/coordinator/EditContractCaseModal.tsx']) {
      const s = read(f)
      expect(s).not.toContain('/api/send-sms')
      expect(s).not.toMatch(/booking_(first_time|timespan)/)
      expect(s).not.toContain('functions.invoke(')
    }
  })
})
