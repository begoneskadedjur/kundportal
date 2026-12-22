// src/hooks/useAddonDecisionQueue.ts
// Tillägg att besluta (3.161.0): raderna ur addon_decision_queue, en per
// enhet och avtal. Läses av Faktureringen (gruppen, nyckeltalet och flikarnas
// siffra), klockan och koordinatorns startsida. Modul-singleton som
// useAddonPending: en läsning och en prenumeration oavsett hur många
// komponenter som lyssnar, realtid på stationstabellerna med intervall som
// reserv. Bara admin, koordinator och faktureringsansvariga får rader.

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { normalizeQueueRow, type AddonQueueRow } from '../shared/addonDecisionQueue'

interface State {
  rows: AddonQueueRow[]
  loaded: boolean
}

type Listener = (s: State) => void

const store = {
  state: { rows: [], loaded: false } as State,
  listeners: new Set<Listener>(),
  key: null as string | null,
  channel: null as ReturnType<typeof supabase.channel> | null,
  interval: null as ReturnType<typeof setInterval> | null,
  timer: null as ReturnType<typeof setTimeout> | null,
}

function emit() {
  store.listeners.forEach((l) => l(store.state))
}

async function refetch() {
  const key = store.key
  if (!key) return
  try {
    const { data, error } = await supabase.rpc('addon_decision_queue')
    if (store.key !== key) return
    if (error) throw error
    store.state = { rows: ((data ?? []) as Record<string, unknown>[]).map(normalizeQueueRow), loaded: true }
  } catch (err) {
    console.warn('[Tillägg att besluta] Kunde inte läsa kön:', err)
    store.state = { ...store.state, loaded: true }
  }
  emit()
}

/** Flera stationsändringar i rad (ett beslut sparar en bricka i taget): läs en gång */
function refetchSoon() {
  if (store.timer) clearTimeout(store.timer)
  store.timer = setTimeout(() => {
    store.timer = null
    void refetch()
  }, 800)
}

function stop() {
  if (store.channel) {
    supabase.removeChannel(store.channel)
    store.channel = null
  }
  if (store.interval) {
    clearInterval(store.interval)
    store.interval = null
  }
  if (store.timer) {
    clearTimeout(store.timer)
    store.timer = null
  }
  store.key = null
  store.state = { rows: [], loaded: false }
}

function ensureStarted(key: string) {
  if (store.key === key) return
  stop()
  store.key = key
  void refetch()
  store.channel = supabase
    .channel('addon-decision-queue')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'equipment_placements' }, refetchSoon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'indoor_stations' }, refetchSoon)
    .subscribe()
  store.interval = setInterval(() => {
    if (!document.hidden) void refetch()
  }, 120000)
}

export interface AddonDecisionQueue {
  rows: AddonQueueRow[]
  loaded: boolean
  /** Läs om direkt (efter ett beslut) */
  reload: () => Promise<void>
  /** Får beslutsrutan öppnas (profiles.can_approve_invoices) */
  canDecide: boolean
}

/** Tillägg att besluta. Tom lista för den som inte är admin, koordinator eller faktureringsansvarig. */
export function useAddonDecisionQueue(): AddonDecisionQueue {
  const { user, profile } = useAuth()
  const canDecide = !!profile?.can_approve_invoices
  const allowed =
    canDecide ||
    profile?.role === 'admin' ||
    profile?.role === 'koordinator' ||
    !!profile?.is_admin ||
    !!profile?.is_koordinator
  const [state, setState] = useState<State>(store.state)

  useEffect(() => {
    const listener: Listener = (s) => setState(s)
    store.listeners.add(listener)
    if (user?.id && allowed) {
      ensureStarted(user.id)
    } else {
      stop()
    }
    setState(store.state)
    return () => {
      store.listeners.delete(listener)
      if (store.listeners.size === 0) stop()
    }
  }, [user?.id, allowed])

  const reload = useCallback(() => refetch(), [])

  return { rows: allowed ? state.rows : [], loaded: allowed ? state.loaded : true, reload, canDecide }
}
