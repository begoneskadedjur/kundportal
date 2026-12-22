import { describe, expect, it, vi } from 'vitest'
vi.mock('./contractSigning', () => ({ diagnoseSignedContract: vi.fn(), processSignedContract: vi.fn() }))
import { valjOmkorning } from './signeringOmkorning'

const l = (contract_id: string, signering: 'fel' | 'klar') => ({ contract_id, metadata: { signering } })

describe('signeringar som körs om', () => {
  it('avtal utan kund och avtal med loggat fel, en gång var', () => {
    expect(valjOmkorning(['a'], [l('a', 'fel'), l('b', 'fel')])).toEqual([{ id: 'a', forsok: 1 }, { id: 'b', forsok: 1 }])
  })
  it('ett fel som följts av klar körs inte om', () => {
    expect(valjOmkorning([], [l('b', 'fel'), l('b', 'klar')])).toEqual([])
  })
  it('slutar efter fem försök', () => {
    expect(valjOmkorning(['a'], Array(5).fill(l('a', 'fel')))).toEqual([])
  })
})
