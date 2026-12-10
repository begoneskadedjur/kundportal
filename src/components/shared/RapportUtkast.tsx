// src/components/shared/RapportUtkast.tsx
// 3.153.0: notisen under rapportfältet när ett osparat utkast lagts tillbaka,
// och frågan som visas när en ärendemodal stängs med osparade ändringar.

import { useState } from 'react'
import Portal from '../ui/Portal'
import { Loader2 } from 'lucide-react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'

/** "kl. 12:41" i dag, annars "2026-12-09 kl. 12:41" */
function narSkrevs(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  const datum = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const nu = new Date()
  const idag = `${nu.getFullYear()}-${pad(nu.getMonth() + 1)}-${pad(nu.getDate())}`
  const klocka = `kl. ${pad(d.getHours())}:${pad(d.getMinutes())}`
  return datum === idag ? klocka : `${datum} ${klocka}`
}

export function UtkastNotis({ tid, onSlang }: { tid: string; onSlang: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="flex items-center gap-1.5 text-amber-400">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
        Osparad text från {narSkrevs(tid)} är återställd. Spara ärendet för att behålla den.
      </span>
      <button
        type="button"
        onClick={onSlang}
        className="text-slate-400 hover:text-white underline underline-offset-2"
      >
        Släng texten
      </button>
    </div>
  )
}

interface StangFragaProps {
  isOpen: boolean
  onAvbryt: () => void
  /** Stäng utan att spara */
  onStang: () => void
  /** Spara och stäng. Returnerar sant om sparningen gick bra. */
  onSpara: () => Promise<boolean>
}

export function StangOsparatFraga({ isOpen, onAvbryt, onStang, onSpara }: StangFragaProps) {
  const [sparar, setSparar] = useState(false)
  const spara = async () => {
    setSparar(true)
    try {
      await onSpara()
    } finally {
      setSparar(false)
    }
  }
  if (!isOpen) return null
  // Portal runt en vanlig Modal i stället för usePortal, som ger en minsta höjd på 600 px.
  // Samma container som ärendemodalen (z-index 9999), därför 10000.
  return (
    <Portal>
    <Modal
      isOpen={isOpen}
      onClose={sparar ? () => {} : onAvbryt}
      title="Osparade ändringar"
      size="sm"
      zIndex={10000}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-2.5">
          <Button variant="secondary" size="sm" onClick={onAvbryt} disabled={sparar}>Avbryt</Button>
          <Button variant="outline" size="sm" onClick={onStang} disabled={sparar}>Stäng utan att spara</Button>
          <Button variant="primary" size="sm" onClick={spara} disabled={sparar} className="flex items-center gap-2">
            {sparar && <Loader2 className="w-4 h-4 animate-spin" />}
            Spara och stäng
          </Button>
        </div>
      }
    >
      <div className="p-4">
        <p className="text-sm text-slate-300">Ärendet har ändringar som inte är sparade. Vill du spara innan du stänger?</p>
      </div>
    </Modal>
    </Portal>
  )
}
