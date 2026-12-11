// src/services/notisInstallningService.ts
// Notisinställningar (migration 20261211_notisinstallningar.sql).
// Tabellerna och RPC:erna finns inte i de genererade databastyperna, därav den
// otypade klienten.

import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { MinNotisInstallning } from '../types/notiser'
import {
  NOTIS_ROLLER,
  type NotisPerson,
  type NotisRoll,
  type NotisRollval,
  type NotisTyp,
  type NotisUndantag,
} from '../types/notiser'

const db = supabase as unknown as SupabaseClient

export class NotisInstallningService {
  // --- Mitt konto ---

  /** Notistyperna som är aktiva för den inloggade, med personens e-postval. */
  static async hamtaMina(): Promise<MinNotisInstallning[]> {
    const { data, error } = await db.rpc('mina_notisinstallningar')
    if (error) throw error
    return ((data ?? []) as MinNotisInstallning[]).map(r => ({
      ...r,
      epost_mojlig: !!r.epost_mojlig,
      epost: !!r.epost,
      ordning: r.ordning ?? 0,
    }))
  }

  /** Sparar den inloggades e-postval för en notistyp (RLS: bara egna rader). */
  static async sparaMittEpostval(typeKey: string, epost: boolean): Promise<void> {
    const { data: auth } = await supabase.auth.getUser()
    const userId = auth.user?.id
    if (!userId) throw new Error('Inte inloggad')

    const { error } = await db
      .from('notification_user_prefs')
      .upsert(
        { user_id: userId, type_key: typeKey, email_enabled: epost, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,type_key' },
      )
    if (error) throw error
  }

  // --- Admin (Användarkonton > Notiser) ---

  /** Hela katalogen, sorterad på ordning. */
  static async hamtaTyper(): Promise<NotisTyp[]> {
    const { data, error } = await db
      .from('notification_types')
      .select('key, kategori, etikett, beskrivning, mottagare, mottagare_text, epost_mojlig, epost_standard, ordning')
      .order('ordning', { ascending: true })
    if (error) throw error
    return (data ?? []) as NotisTyp[]
  }

  /** Alla rollval (typ x roll). */
  static async hamtaRollval(): Promise<NotisRollval[]> {
    const { data, error } = await db
      .from('notification_type_roles')
      .select('type_key, role, enabled, updated_at, updated_by')
      .range(0, 9999)
    if (error) throw error
    return (data ?? []) as NotisRollval[]
  }

  /** Alla undantag per person. */
  static async hamtaUndantag(): Promise<NotisUndantag[]> {
    const { data, error } = await db
      .from('notification_user_overrides')
      .select('type_key, user_id, enabled, updated_at, updated_by')
      .range(0, 9999)
    if (error) throw error
    return (data ?? []) as NotisUndantag[]
  }

  /** Aktiv personal med alla roller (RPC notis_roller per person). */
  static async hamtaPersonal(): Promise<NotisPerson[]> {
    const { data, error } = await db
      .from('profiles')
      .select('id, display_name, email')
      .in('role', NOTIS_ROLLER)
      .eq('is_active', true)
      .order('display_name', { ascending: true })
    if (error) throw error
    const rader = (data ?? []) as { id: string; display_name: string | null; email: string | null }[]

    const roller = await Promise.all(rader.map(async r => {
      const { data: rd, error: re } = await db.rpc('notis_roller', { p_profile_id: r.id })
      if (re) throw re
      const lista = ((rd ?? []) as string[]).filter((x): x is NotisRoll => (NOTIS_ROLLER as string[]).includes(x))
      return Array.from(new Set(lista))
    }))

    return rader.map((r, i) => ({ ...r, roller: roller[i] }))
  }

  /** Slår på eller av en notistyp för en roll. */
  static async sattRollval(typeKey: string, role: NotisRoll, enabled: boolean, updatedBy: string | null): Promise<void> {
    const { error } = await db
      .from('notification_type_roles')
      .upsert(
        { type_key: typeKey, role, enabled, updated_by: updatedBy, updated_at: new Date().toISOString() },
        { onConflict: 'type_key,role' },
      )
    if (error) throw error
  }

  /** Sätter ett undantag för en person. null = följ rollen (raden tas bort). */
  static async sattUndantag(typeKey: string, userId: string, enabled: boolean | null, updatedBy: string | null): Promise<void> {
    if (enabled === null) {
      const { error } = await db
        .from('notification_user_overrides')
        .delete()
        .eq('type_key', typeKey)
        .eq('user_id', userId)
      if (error) throw error
      return
    }
    const { error } = await db
      .from('notification_user_overrides')
      .upsert(
        { type_key: typeKey, user_id: userId, enabled, updated_by: updatedBy, updated_at: new Date().toISOString() },
        { onConflict: 'type_key,user_id' },
      )
    if (error) throw error
  }
}
