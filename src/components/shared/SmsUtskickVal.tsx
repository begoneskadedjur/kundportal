// src/components/shared/SmsUtskickVal.tsx
// SMS-val vid återbesök och ombokning: Nej / Ja, första klockslaget / Ja, tidsspann.
// Texten byggs av /api/send-sms (förhandsvisa) med src/shared/smsText.ts, så
// förhandsvisningen och det som skickas kommer från samma ställe.
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { apiFetch } from '../../lib/api'
import { arMobilnummer, type SmsCaseKalla, type SmsTidslage } from '../../shared/smsText'

export type SmsVal = 'nej' | SmsTidslage

export const SMS_VAL_ALTERNATIV: { value: SmsVal; label: string }[] = [
  { value: 'nej', label: 'Nej' },
  { value: 'klockslag', label: 'Ja, första klockslaget' },
  { value: 'tidsspann', label: 'Ja, tidsspann' }
]

function iso(v: string | Date | null | undefined): string | null {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(v)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

/** Har tiden ändrats jämfört med den sparade? Jämför tidpunkter, inte strängformat. */
export function tidenArAndrad(
  sparadStart: string | Date | null | undefined,
  sparadSlut: string | Date | null | undefined,
  nyStart: string | Date | null | undefined,
  nySlut: string | Date | null | undefined
): boolean {
  // Ombokning förutsätter en bokad tid före och efter
  if (!iso(sparadStart) || !iso(nyStart)) return false
  return iso(sparadStart) !== iso(nyStart) || iso(sparadSlut) !== iso(nySlut)
}

interface Forhandsvisning {
  text: string
  till: string
  namn: string
}

interface ForhandsvisningsInput {
  aktiv: boolean
  caseId: string | null | undefined
  caseKalla: SmsCaseKalla
  templateSlug: string
  tidslage: SmsTidslage
  start: string | Date | null | undefined
  slut: string | Date | null | undefined
  kontaktnamn?: string | null
  telefon?: string | null
  tekniker?: string | null
}

function useSmsForhandsvisning(input: ForhandsvisningsInput) {
  const [data, setData] = useState<Forhandsvisning | null>(null)
  const [laddar, setLaddar] = useState(false)
  const [fel, setFel] = useState<string | null>(null)
  const startIso = iso(input.start)
  const slutIso = iso(input.slut)

  useEffect(() => {
    if (!input.aktiv || !input.caseId || !startIso) {
      setData(null)
      setFel(null)
      return
    }
    let avbruten = false
    const t = setTimeout(async () => {
      setLaddar(true)
      try {
        const svar = await apiFetch('/api/send-sms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            caseId: input.caseId,
            caseKalla: input.caseKalla,
            templateSlug: input.templateSlug,
            tidslage: input.tidslage,
            forhandsvisa: true,
            start: startIso,
            slut: slutIso,
            kontaktnamn: input.kontaktnamn ?? undefined,
            telefon: input.telefon ?? undefined,
            tekniker: input.tekniker ?? undefined
          })
        })
        const json = await svar.json().catch(() => ({}))
        if (avbruten) return
        if (!svar.ok) {
          setData(null)
          setFel(json?.error || 'Kunde inte hämta förhandsvisningen')
        } else {
          setData({ text: json.text || '', till: json.till || '', namn: json.namn || '' })
          setFel(null)
        }
      } catch {
        if (!avbruten) {
          setData(null)
          setFel('Kunde inte hämta förhandsvisningen')
        }
      } finally {
        if (!avbruten) setLaddar(false)
      }
    }, 300)
    return () => {
      avbruten = true
      clearTimeout(t)
    }
  }, [input.aktiv, input.caseId, input.caseKalla, input.templateSlug, input.tidslage, startIso, slutIso, input.kontaktnamn, input.telefon, input.tekniker])

  return { data, laddar, fel }
}

interface SmsUtskickValProps {
  /** Rubriken ovanför valet */
  rubrik: string
  /** Raden under förhandsvisningen, t.ex. "Skickas när du trycker Spara ändringar." */
  fotnot: string
  val: SmsVal
  onChange: (val: SmsVal) => void
  caseId: string | null | undefined
  caseKalla: SmsCaseKalla
  templateSlug: string
  /** Tiden som gäller efter sparning (kan vara osparad) */
  start: string | Date | null | undefined
  slut: string | Date | null | undefined
  /** Kontakten som gäller efter sparning; telefon ska redan ha kundens nummer som reserv */
  kontaktnamn: string | null | undefined
  telefon: string | null | undefined
  /** Primär tekniker som gäller efter sparning (osparat val i formuläret) */
  tekniker?: string | null
  /** Unikt namn för radiogruppen */
  namn: string
  disabled?: boolean
}

export function SmsUtskickVal({
  rubrik, fotnot, val, onChange, caseId, caseKalla, templateSlug,
  start, slut, kontaktnamn, telefon, tekniker, namn, disabled
}: SmsUtskickValProps) {
  const nummer = (telefon ?? '').trim()
  const mobil = arMobilnummer(nummer)

  // Försvinner numret går valet tillbaka till Nej
  useEffect(() => {
    if (!mobil && val !== 'nej') onChange('nej')
  }, [mobil, val, onChange])

  const { data, laddar, fel } = useSmsForhandsvisning({
    aktiv: val !== 'nej' && mobil,
    caseId,
    caseKalla,
    templateSlug,
    tidslage: val === 'tidsspann' ? 'tidsspann' : 'klockslag',
    start,
    slut,
    kontaktnamn,
    telefon: nummer,
    tekniker
  })

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-400">{rubrik}</label>

      {mobil ? (
        <p className="text-sm text-slate-300">
          {(kontaktnamn ?? '').trim() || 'Kontakt utan namn'}
          <span className="text-slate-500">, </span>
          <span className="font-mono text-slate-300">{nummer}</span>
        </p>
      ) : (
        <p className="text-sm text-amber-400">
          Inget mobilnummer på ärendet.
          {nummer && <span className="text-slate-500"> ({nummer} kan inte ta emot SMS)</span>}
        </p>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {SMS_VAL_ALTERNATIV.map(opt => (
          <label
            key={opt.value}
            className={`flex items-center gap-2 ${!mobil || disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
          >
            <input
              type="radio"
              name={namn}
              value={opt.value}
              checked={val === opt.value}
              disabled={!mobil || disabled}
              onChange={() => onChange(opt.value)}
              className="w-4 h-4 accent-[#20c58f] text-[#20c58f] focus:ring-[#20c58f]"
            />
            <span className="text-sm text-slate-300">{opt.label}</span>
          </label>
        ))}
      </div>

      {val !== 'nej' && mobil && (
        <div className="space-y-1">
          <div className="px-3 py-2 bg-slate-900/60 border border-slate-700/50 rounded-lg text-sm text-slate-200 whitespace-pre-wrap">
            {laddar && !data ? (
              <span className="text-slate-500">Hämtar meddelandet...</span>
            ) : fel ? (
              <span className="text-red-400">{fel}</span>
            ) : (
              data?.text
            )}
          </div>
          <p className="text-xs text-slate-500">{fotnot}</p>
        </div>
      )}
    </div>
  )
}

/**
 * Skickar SMS för ett sparat ärende. Visar toast och kastar aldrig: ett
 * misslyckat SMS får inte se ut som att sparningen misslyckades.
 */
export async function skickaArendeSms(args: {
  caseId: string
  caseKalla: SmsCaseKalla
  templateSlug: string
  tidslage: SmsTidslage
}): Promise<boolean> {
  try {
    const svar = await apiFetch('/api/send-sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...args, forhandsvisa: false })
    })
    const json = await svar.json().catch(() => ({}))
    if (!svar.ok) {
      toast.error(`SMS skickades inte: ${json?.error || 'okänt fel'}`, { duration: 8000 })
      return false
    }
    if (json?.skickat === false) {
      toast(json?.orsak || 'SMS:et var redan skickat')
      return false
    }
    toast.success(`SMS skickat till ${json?.namn || 'kunden'}`)
    return true
  } catch {
    toast.error('SMS skickades inte: nätverksfel', { duration: 8000 })
    return false
  }
}
