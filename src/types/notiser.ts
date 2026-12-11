// src/types/notiser.ts
// Typer för notisinställningarna (migration 20261211_notisinstallningar.sql).
// Delas mellan Mitt konto (Notiser och e-post) och adminfliken.

/** En rad från RPC mina_notisinstallningar(): en notistyp som är aktiv för mig. */
export interface MinNotisInstallning {
  key: string
  kategori: string
  etikett: string
  beskrivning: string | null
  epost_mojlig: boolean
  epost: boolean
  ordning: number
}

// --- Adminfliken (Användarkonton > Notiser) ---

/** Rollerna som kan få notiser, som i notification_type_roles.role. */
export type NotisRoll = 'admin' | 'koordinator' | 'technician' | 'säljare'

export const NOTIS_ROLLER: NotisRoll[] = ['admin', 'koordinator', 'technician', 'säljare']

export const NOTIS_ROLL_NAMN: Record<NotisRoll, string> = {
  admin: 'Admin',
  koordinator: 'Koordinator',
  technician: 'Tekniker',
  säljare: 'Säljare',
}

/** En rad i notification_types. */
export interface NotisTyp {
  key: string
  kategori: string
  etikett: string
  beskrivning: string | null
  mottagare: 'berord' | 'roll'
  mottagare_text: string | null
  epost_mojlig: boolean
  epost_standard: boolean
  ordning: number
}

/** En rad i notification_type_roles. */
export interface NotisRollval {
  type_key: string
  role: NotisRoll
  enabled: boolean
  updated_at?: string
  updated_by?: string | null
}

/** En rad i notification_user_overrides (undantag per person). */
export interface NotisUndantag {
  type_key: string
  user_id: string
  enabled: boolean
  updated_at?: string
  updated_by?: string | null
}

/** Personal som kan få notiser, med alla roller enligt RPC notis_roller. */
export interface NotisPerson {
  id: string
  display_name: string | null
  email: string | null
  roller: NotisRoll[]
}

/** Valet i undantagspanelen. */
export type NotisUndantagsval = 'folj' | 'pa' | 'av'
