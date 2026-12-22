import { describe, it, expect } from 'vitest'
import { beskrivEnhetsfel, nyEnhetsrad } from './enhetsradService'

const form = { company_name: 'Kund - Enhet', site_name: 'Enhet', contact_email: 'a@example.com', billing_reference: 'EX1' }
const parent = { organization_id: 'org-1', contract_type: 'Skadedjursavtal' }

describe('nyEnhetsrad', () => {
  it('sätter enhetens fasta fält ovanpå formulärets', () => {
    const rad = nyEnhetsrad(form, 'hk-1', parent, null)
    expect(rad).toEqual({
      ...form,
      organization_id: 'org-1',
      parent_customer_id: 'hk-1',
      is_multisite: true,
      site_type: 'enhet',
      contract_type: 'Skadedjursavtal',
      contract_status: 'signed',
      is_active: true,
      source_type: 'oneflow',
    })
  })

  it('kopierar huvudkontorets kundansvariga när de är kända', () => {
    const rad = nyEnhetsrad(form, 'hk-1', parent, {
      assigned_account_manager: 'Ansvarig',
      account_manager_email: 'ansvarig@example.com',
      sales_person: 'Säljare',
      sales_person_email: 'saljare@example.com',
    })
    expect(rad).toMatchObject({
      assigned_account_manager: 'Ansvarig',
      account_manager_email: 'ansvarig@example.com',
      sales_person: 'Säljare',
      sales_person_email: 'saljare@example.com',
    })
    expect(rad).not.toHaveProperty('is_regional')
  })

  it('under en regionskund blir en ny enhet alltid en vanlig enhet', () => {
    expect(nyEnhetsrad(form, 'hk-1', parent, { is_regional: true }).is_regional).toBe(false)
  })

  it('kopierar aldrig avtalsdatum', () => {
    const rad = nyEnhetsrad(form, 'hk-1', parent, { is_regional: false })
    expect(Object.keys(rad).some((k) => k.includes('contract_start') || k.includes('contract_end'))).toBe(false)
  })
})

describe('beskrivEnhetsfel', () => {
  it('ger klartext för dubbletter', () => {
    expect((beskrivEnhetsfel({ code: '23505', message: 'customers_customer_number_key' }) as Error).message).toBe(
      'Kundnumret sitter redan på en annan kundrad i portalen'
    )
    expect((beskrivEnhetsfel({ code: '23505', message: 'annat' }) as Error).message).toBe('En enhet med samma uppgifter finns redan')
    expect(beskrivEnhetsfel({ code: '42501', message: 'nej' })).toEqual({ code: '42501', message: 'nej' })
  })
})
