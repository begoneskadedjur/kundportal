// src/components/admin/technicians/management/TechnicianNotificationModal.tsx
// Mailnotis-inställningar per tekniker (bokad/ombokad/avbokad).
// Notiserna skickas av api/cron/send-booking-notifications var 5:e minut —
// bokningar som skapas i batch (återkommande scheman) grupperas till ETT samlingsmail.
// Sedan notisinställningarna (3.154.0) är valen teknikerns e-postval för
// bokningstyperna i notification_user_prefs, samma som under Mitt konto.

import { useState, useEffect } from 'react'
import { Bell, CalendarClock, UserX, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import type { SupabaseClient } from '@supabase/supabase-js'
import Modal from '../../../ui/Modal'
import Button from '../../../ui/Button'
import { supabase } from '../../../../lib/supabase'
import type { Technician } from '../../../../services/technicianManagementService'

// notification_user_prefs finns inte i de genererade databastyperna
const db = supabase as unknown as SupabaseClient

interface TechnicianNotificationModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  technician: Technician
}

type NotificationSettings = {
  notify_on_booking: boolean
  notify_on_reschedule: boolean
  notify_on_unassignment: boolean
}

const TYPE_KEY: Record<keyof NotificationSettings, string> = {
  notify_on_booking: 'booking_assigned',
  notify_on_reschedule: 'booking_rescheduled',
  notify_on_unassignment: 'booking_unassigned'
}

const SETTINGS: Array<{
  key: keyof NotificationSettings
  label: string
  description: string
  icon: typeof Bell
}> = [
  {
    key: 'notify_on_booking',
    label: 'Ny bokning',
    description: 'Mail när teknikern bokas in på ett ärende (som primär, sekundär eller tertiär). Ett återkommande schema ger ett sammanfattande mail per schema, inte ett per tillfälle.',
    icon: Bell
  },
  {
    key: 'notify_on_reschedule',
    label: 'Ombokning',
    description: 'Mail när ett tilldelat ärende byter tid',
    icon: CalendarClock
  },
  {
    key: 'notify_on_unassignment',
    label: 'Avbokning',
    description: 'Mail när teknikern tas bort från ett ärende',
    icon: UserX
  }
]

export default function TechnicianNotificationModal({
  isOpen,
  onClose,
  onSuccess,
  technician
}: TechnicianNotificationModalProps) {
  const [settings, setSettings] = useState<NotificationSettings>({
    notify_on_booking: false,
    notify_on_reschedule: false,
    notify_on_unassignment: false
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // Teknikerns profil (inloggning). Valen ligger då i notification_user_prefs,
  // samma rader som personen själv ändrar under Mitt konto. Utan profil gäller
  // de gamla kolumnerna på technicians.
  const [profileId, setProfileId] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen || !technician?.id) return
    let avbruten = false
    setLoading(true)
    const ladda = async () => {
      const { data: profil } = await supabase
        .from('profiles')
        .select('id')
        .eq('technician_id', technician.id)
        .limit(1)
        .maybeSingle()
      const pid = profil?.id ?? null

      if (pid) {
        const { data: prefs } = await db
          .from('notification_user_prefs')
          .select('type_key, email_enabled')
          .eq('user_id', pid)
          .in('type_key', Object.values(TYPE_KEY))
        const val = new Map(((prefs ?? []) as { type_key: string; email_enabled: boolean }[])
          .map(r => [r.type_key, r.email_enabled]))
        if (!avbruten) {
          setProfileId(pid)
          setSettings({
            notify_on_booking: val.get(TYPE_KEY.notify_on_booking) ?? false,
            notify_on_reschedule: val.get(TYPE_KEY.notify_on_reschedule) ?? false,
            notify_on_unassignment: val.get(TYPE_KEY.notify_on_unassignment) ?? false
          })
        }
      } else {
        const { data } = await supabase
          .from('technicians')
          .select('notify_on_booking, notify_on_reschedule, notify_on_unassignment')
          .eq('id', technician.id)
          .single()
        if (!avbruten) {
          setProfileId(null)
          if (data) {
            setSettings({
              notify_on_booking: data.notify_on_booking ?? false,
              notify_on_reschedule: data.notify_on_reschedule ?? false,
              notify_on_unassignment: data.notify_on_unassignment ?? false
            })
          }
        }
      }
      if (!avbruten) setLoading(false)
    }
    void ladda()
    return () => { avbruten = true }
  }, [isOpen, technician?.id])

  const handleSave = async () => {
    setSaving(true)
    try {
      const { error } = profileId
        ? await db
            .from('notification_user_prefs')
            .upsert(
              (Object.keys(TYPE_KEY) as Array<keyof NotificationSettings>).map(k => ({
                user_id: profileId,
                type_key: TYPE_KEY[k],
                email_enabled: settings[k],
                updated_at: new Date().toISOString()
              })),
              { onConflict: 'user_id,type_key' }
            )
        : await supabase
            .from('technicians')
            .update(settings)
            .eq('id', technician.id)

      if (error) throw error

      toast.success('Notisinställningar sparade')
      onSuccess()
    } catch (err) {
      console.error('Kunde inte spara notisinställningar:', err)
      toast.error('Kunde inte spara notisinställningar')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Mailnotiser — ${technician?.name || ''}`}
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2 px-4 py-2.5">
          <Button onClick={onClose} variant="secondary" size="sm" disabled={saving}>
            Avbryt
          </Button>
          <Button onClick={handleSave} variant="primary" size="sm" loading={saving} disabled={loading}>
            Spara
          </Button>
        </div>
      }
    >
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">
          Mail skickas till <span className="text-slate-300">{technician?.email}</span> inom ~5 minuter
          efter händelsen. Engångsärenden får ett mail per bokning. Ett återkommande schema ger ett mail med kund, frekvens, dag och antal tillfällen.
        </p>

        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="w-5 h-5 animate-spin text-[#20c58f]" />
          </div>
        ) : (
          <div className="space-y-2">
            {SETTINGS.map(({ key, label, description, icon: Icon }) => (
              <div
                key={key}
                className="flex items-center justify-between gap-3 p-3 bg-slate-800/30 border border-slate-700 rounded-xl"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-[#20c58f] flex-shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{label}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{description}</p>
                  </div>
                </div>
                <button
                  onClick={() => setSettings(prev => ({ ...prev, [key]: !prev[key] }))}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${
                    settings[key] ? 'bg-[#20c58f]' : 'bg-slate-600'
                  }`}
                  title={settings[key] ? `Avaktivera ${label.toLowerCase()}` : `Aktivera ${label.toLowerCase()}`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      settings[key] ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
