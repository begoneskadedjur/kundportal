// api/_lib/signeringOmkorning.ts
// Signeringar som inte gick klart körs om (Christian 2026-12-22). Förut fångades
// felet i webhooken och ingen fick veta det.
//
// Vilka: avtal signerade de senaste 30 dagarna (tidigast 2026-12-22) som saknar
// kund, och avtal där webhooken loggat ett fel (contract_events,
// metadata.signering = 'fel') som inte följts av 'klar'. Äldre avtal utan kund
// rörs aldrig, de visas i avstämningen och tas för hand.
// Behandlingen är idempotent (api/_lib/contractSigning.ts). Högst fem försök.
import type { SupabaseClient } from '@supabase/supabase-js'
import { diagnoseSignedContract, processSignedContract } from './contractSigning'

export const OMKORNING_FRAN = '2026-12-22'
export const MAX_FORSOK = 5
/** Så länge får webhooken arbeta i fred: annars kan kunden läggas upp två gånger */
export const VANTA_MINUTER = 15

type Logg = { contract_id: string; metadata: { signering?: 'fel' | 'klar' } | null }

export async function loggaSignering(db: SupabaseClient, avtalId: string, lage: 'fel' | 'klar', detalj: string): Promise<void> {
  const { error } = await db.from('contract_events').insert({
    contract_id: avtalId,
    event_type: 'other',
    title: lage === 'fel' ? 'Signeringen gick inte klart' : 'Signeringen är klar efter ett nytt försök',
    detail: detalj,
    metadata: { signering: lage },
    created_by_name: 'Systemet',
  })
  if (error) throw new Error(`Händelsen kunde inte sparas: ${error.message}`)
}

/** Avtalen som ska köras om, ur loggen (äldst först) och avtalen utan kund. */
export function valjOmkorning(utanKund: string[], logg: Logg[]): Array<{ id: string; forsok: number }> {
  const fel = new Map<string, number>()
  for (const l of logg) {
    if (l.metadata?.signering === 'fel') fel.set(l.contract_id, (fel.get(l.contract_id) ?? 0) + 1)
    else if (l.metadata?.signering === 'klar') fel.delete(l.contract_id)
  }
  return [...new Set([...utanKund, ...fel.keys()])].map((id) => ({ id, forsok: fel.get(id) ?? 0 })).filter((x) => x.forsok < MAX_FORSOK)
}

export async function korOmSigneringar(db: SupabaseClient, dry: boolean, nu = new Date()): Promise<{ provade: number; klara: string[]; fel: Array<{ avtal: string; fel: string }> }> {
  const grans = new Date(nu.getTime() - 30 * 86400000).toISOString().slice(0, 10)
  const fran = grans > OMKORNING_FRAN ? grans : OMKORNING_FRAN
  const senast = new Date(nu.getTime() - VANTA_MINUTER * 60000).toISOString()
  const [avtal, logg] = await Promise.all([
    db.from('contracts').select('id').eq('type', 'contract').in('status', ['signed', 'active']).is('customer_id', null).is('terminated_at', null)
      .lt('updated_at', senast)
      .or(`signed_at.gte.${fran},and(signed_at.is.null,created_at.gte.${fran})`).limit(100),
    db.from('contract_events').select('contract_id, metadata').not('metadata->>signering', 'is', null).gte('occurred_at', fran).order('occurred_at').limit(1000),
  ])
  if (avtal.error) throw new Error(`Avtalen kunde inte läsas: ${avtal.error.message}`)
  if (logg.error) throw new Error(`Loggen kunde inte läsas: ${logg.error.message}`)

  const lista = valjOmkorning(((avtal.data ?? []) as Array<{ id: string }>).map((c) => c.id), (logg.data ?? []) as Logg[])
  const klara: string[] = []
  const fel: Array<{ avtal: string; fel: string }> = []
  for (const { id } of lista) {
    try {
      // Saknas uppgifter hjälper inget nytt försök: felet säger vad som ska rättas
      const d = await diagnoseSignedContract(db, id)
      if (!d.canCreateCustomer) {
        throw new Error(d.items.filter((i) => i.level === 'hinder').map((i) => i.problem).join(' ') || 'Kunden kan inte läggas upp.')
      }
      const r = await processSignedContract(db, { contractId: id }, { dryRun: dry })
      if (r.skipped) throw new Error(r.skipped)
      if (!r.customerId) throw new Error(r.notes.join(' ') || 'Kunden lades inte upp.')
      if (!dry) await loggaSignering(db, id, 'klar', r.actions.length > 0 ? `${r.actions.length} steg som saknades är gjorda.` : 'Inget saknades.')
      klara.push(id)
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      fel.push({ avtal: id, fel: text })
      if (!dry) await loggaSignering(db, id, 'fel', text).catch((e) => console.error('[signering-omkorning]', e))
    }
  }
  return { provade: lista.length, klara, fel }
}
