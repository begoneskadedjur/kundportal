// src/components/coordinator/manadens-kontroller/OppnaKontrollArende.tsx
// Öppnar kontrollens ärende i samma modal som koordinatorns schema
// (CoordinatorSchedule.openContractCase): ärendet hämtas med samma select och
// skickas orört som caseData.
//   rondering_trafikkontoret    RonderingCaseModal
//   egenkontroll_trafikkontoret EgenkontrollCaseModal
//   övriga (inspection m.fl.)   EditContractCaseModal
// Där flyttar koordinatorn tiden och byter tekniker. onClose läser om sidan.

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import EditContractCaseModal from '../EditContractCaseModal'
import RonderingCaseModal from '../RonderingCaseModal'
import EgenkontrollCaseModal from '../EgenkontrollCaseModal'
import LoadingSpinner from '../../shared/LoadingSpinner'
import { ManadensKontrollerService } from '../../../services/manadensKontrollerService'

interface Props {
  caseId: string | null
  onClose: () => void
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Arende = any

export function OppnaKontrollArende({ caseId, onClose }: Props) {
  const [arende, setArende] = useState<Arende | null>(null)

  useEffect(() => {
    setArende(null)
    if (!caseId) return
    let avbruten = false
    ManadensKontrollerService.hamtaArende(caseId)
      .then(data => { if (!avbruten) setArende(data) })
      .catch(e => {
        console.error('[OppnaKontrollArende]', e)
        if (!avbruten) {
          toast.error('Kunde inte öppna ärendet')
          onClose()
        }
      })
    return () => { avbruten = true }
    // onClose ska inte trigga ny hämtning
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId])

  if (!caseId) return null

  if (!arende) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="status" aria-live="polite">
        <div className="rounded-2xl bg-slate-900 border border-slate-700 px-6 py-5">
          <LoadingSpinner text="Öppnar ärendet..." />
        </div>
      </div>
    )
  }

  const stang = () => {
    setArende(null)
    onClose()
  }

  if (arende.service_type === 'rondering_trafikkontoret') {
    return <RonderingCaseModal isOpen onClose={stang} caseData={arende} />
  }
  if (arende.service_type === 'egenkontroll_trafikkontoret') {
    return <EgenkontrollCaseModal isOpen onClose={stang} caseData={arende} />
  }
  return <EditContractCaseModal isOpen onClose={stang} onDeleted={stang} caseData={arende} />
}
