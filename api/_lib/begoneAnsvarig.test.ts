import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normaliseraAnsvarig, skapaAnsvarigUppslag, type Personal } from './begoneAnsvarig'

const PERSONAL: Personal[] = [
  { name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' },
  { name: 'Mathias Carlsson', email: 'mathias.carlsson@begone.se' },
  { name: 'Åsa Öberg', email: 'asa.oberg@begone.se' },
  { name: 'Anna Admin', email: 'anna.admin@begone.se' },
]

describe('normaliseraAnsvarig', () => {
  it('skiftläge i namnet ger registrets namn och e-post', () => {
    expect(normaliseraAnsvarig('kim wahlberg', null, PERSONAL)).toEqual({ name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' })
    expect(normaliseraAnsvarig('  Kim   wahlberg ', 'KIM.Wahlberg@Begone.se', PERSONAL)).toEqual({ name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' })
  })

  it('accenter bortses från i namnjämförelsen', () => {
    expect(normaliseraAnsvarig('asa oberg', '', PERSONAL)).toEqual({ name: 'Åsa Öberg', email: 'asa.oberg@begone.se' })
  })

  it('omkastat namn och e-post byter plats', () => {
    expect(normaliseraAnsvarig('kim.wahlberg@begone.se', 'Kim Wahlberg', PERSONAL)).toEqual({ name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' })
  })

  it('e-post som namn utan annan e-post slås upp på e-posten', () => {
    expect(normaliseraAnsvarig('Kim.Wahlberg@begone.se', null, PERSONAL)).toEqual({ name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' })
  })

  it('felstavat namn slås upp på e-posten', () => {
    expect(normaliseraAnsvarig('Mathias Carlson', 'Mathias.Carlsson@BeGone.se', PERSONAL)).toEqual({ name: 'Mathias Carlsson', email: 'mathias.carlsson@begone.se' })
  })

  it('rätt namn med en annan persons e-post: namnet avgör', () => {
    expect(normaliseraAnsvarig('Mathias Carlsson', 'anna.admin@begone.se', PERSONAL)).toEqual({ name: 'Mathias Carlsson', email: 'mathias.carlsson@begone.se' })
  })

  it('okänd person: namnet formateras, e-posten i gemener', () => {
    expect(normaliseraAnsvarig('pelle svensson', 'Pelle@Example.se', PERSONAL)).toEqual({ name: 'Pelle Svensson', email: 'pelle@example.se' })
  })

  it('namn som matchar flera personer går vidare till e-posten', () => {
    const dubbel: Personal[] = [...PERSONAL, { name: 'kim wahlberg', email: 'kim2@begone.se' }]
    expect(normaliseraAnsvarig('Kim Wahlberg', 'kim2@begone.se', dubbel)).toEqual({ name: 'Kim Wahlberg', email: 'kim2@begone.se' })
  })

  it('sammansatta värden lämnas, bara trimmade', () => {
    expect(normaliseraAnsvarig(' kim wahlberg / mathias carlsson ', ' Kim@Begone.se ', PERSONAL)).toEqual({ name: 'kim wahlberg / mathias carlsson', email: 'Kim@Begone.se' })
  })

  it('utan register: inkommet värde formaterat', () => {
    expect(normaliseraAnsvarig('kim wahlberg', 'KIM.WAHLBERG@BEGONE.SE', null)).toEqual({ name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' })
  })

  it('tomt förblir null', () => {
    expect(normaliseraAnsvarig(null, undefined, PERSONAL)).toEqual({ name: null, email: null })
  })
})

function falskDb(svar: () => Promise<{ data: Personal[] | null; error: { message: string } | null }>) {
  const range = vi.fn(svar)
  const db = { from: vi.fn(() => ({ select: vi.fn(() => ({ range })) })) }
  return { db: db as unknown as SupabaseClient, range }
}

describe('skapaAnsvarigUppslag', () => {
  it('läser registret en gång per uppslag-instans', async () => {
    const { db, range } = falskDb(async () => ({ data: PERSONAL, error: null }))
    const ansvarig = skapaAnsvarigUppslag(db)
    expect(await ansvarig('kim wahlberg', null)).toEqual({ name: 'Kim Wahlberg', email: 'kim.wahlberg@begone.se' })
    expect(await ansvarig(null, 'MATHIAS.CARLSSON@begone.se')).toEqual({ name: 'Mathias Carlsson', email: 'mathias.carlsson@begone.se' })
    expect(range).toHaveBeenCalledTimes(1)
  })

  it('läsfel: kastar inte, inkommet värde formaterat', async () => {
    const { db } = falskDb(async () => ({ data: null, error: { message: 'nere' } }))
    const ansvarig = skapaAnsvarigUppslag(db)
    expect(await ansvarig('kim wahlberg', 'Kim@X.se')).toEqual({ name: 'Kim Wahlberg', email: 'kim@x.se' })
  })

  it('undantag vid läsning: kastar inte', async () => {
    const { db } = falskDb(async () => { throw new Error('nätverk') })
    const ansvarig = skapaAnsvarigUppslag(db)
    expect(await ansvarig('mathias carlsson', null)).toEqual({ name: 'Mathias Carlsson', email: null })
  })

  it('tomma värden läser inte registret', async () => {
    const { db, range } = falskDb(async () => ({ data: PERSONAL, error: null }))
    const ansvarig = skapaAnsvarigUppslag(db)
    expect(await ansvarig(null, '')).toEqual({ name: null, email: null })
    expect(range).not.toHaveBeenCalled()
  })
})
