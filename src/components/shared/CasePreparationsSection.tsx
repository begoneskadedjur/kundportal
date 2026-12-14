// src/components/shared/CasePreparationsSection.tsx
// Sektion för preparathantering i ärende-modaler
// Ska INTE visas för service_type === 'inspection' (kontrollrunda)
//
// Krysset Inget preparat använt (2026-12-14): ärendet får inte avslutas utan en
// preparatrad eller krysset (arendeAvslutService.kontrolleraPreparat). Krysset
// sparas direkt på ärendet (inget_preparat), visas bara när inga preparat finns
// och nollställs när ett preparat läggs till.

import { useEffect, useState } from 'react'
import {
  Beaker,
  Plus,
  Trash2,
  Info,
  ChevronDown,
  ChevronUp,
  Package,
  Loader2
} from 'lucide-react'
import { useCasePreparations } from '../../hooks/useCasePreparations'
import {
  CasePreparationType,
  PREPARATION_UNIT_CONFIG,
  PreparationUnit
} from '../../types/casePreparations'
import { PREPARATION_CATEGORY_CONFIG } from '../../types/preparations'
import { CasePreparationService } from '../../services/casePreparationService'
import { kraverPreparat } from '../../services/arendeAvslutService'
import toast from 'react-hot-toast'
import Button from '../ui/Button'
import Select from '../ui/Select'

interface CasePreparationsSectionProps {
  caseId: string | null
  caseType: CasePreparationType
  pestType?: string | null
  serviceGroupId?: string | null
  serviceType?: string | null
  technicianId?: string | null
  technicianName?: string | null
  isReadOnly?: boolean
}

export default function CasePreparationsSection({
  caseId,
  caseType,
  pestType,
  serviceGroupId,
  serviceType,
  technicianId,
  technicianName,
  isReadOnly = false
}: CasePreparationsSectionProps) {
  const [isExpanded, setIsExpanded] = useState(true)
  const [showAddForm, setShowAddForm] = useState(false)
  const [selectedPreparationId, setSelectedPreparationId] = useState('')
  const [quantity, setQuantity] = useState<number>(1)
  const [unit, setUnit] = useState<PreparationUnit>('st')
  const [notes, setNotes] = useState('')
  const [ingetPreparat, setIngetPreparat] = useState(false)
  const [spararKryss, setSpararKryss] = useState(false)
  const kalla = caseType === 'private' ? 'private_cases' : caseType === 'business' ? 'business_cases' : 'cases'
  const visaKryss = kraverPreparat(kalla, serviceType)

  const {
    casePreparations,
    availablePreparations,
    loading,
    savingPreparation,
    addPreparation,
    removePreparation
  } = useCasePreparations({
    caseId,
    caseType,
    pestType,
    serviceGroupId,
    technicianId,
    technicianName,
    enabled: !!caseId
  })

  // Krysset läses från ärendet
  useEffect(() => {
    if (!caseId || !visaKryss) return
    let aktuell = true
    CasePreparationService.getIngetPreparat(caseId, caseType)
      .then(v => { if (aktuell) setIngetPreparat(v) })
      .catch(err => console.error(err))
    return () => { aktuell = false }
  }, [caseId, caseType, visaKryss])

  // Ett registrerat preparat tar bort krysset
  useEffect(() => {
    if (!caseId || isReadOnly || !ingetPreparat || casePreparations.length === 0) return
    setIngetPreparat(false)
    CasePreparationService.setIngetPreparat(caseId, caseType, false).catch(err => console.error(err))
  }, [caseId, caseType, isReadOnly, ingetPreparat, casePreparations.length])

  const vaxlaIngetPreparat = async (varde: boolean) => {
    if (!caseId) return
    setSpararKryss(true)
    try {
      await CasePreparationService.setIngetPreparat(caseId, caseType, varde)
      setIngetPreparat(varde)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara Inget preparat använt')
    } finally {
      setSpararKryss(false)
    }
  }

  const handleAdd = async () => {
    if (!selectedPreparationId || quantity <= 0) return

    await addPreparation(selectedPreparationId, quantity, unit, notes || undefined)

    // Reset form
    setSelectedPreparationId('')
    setQuantity(1)
    setUnit('st')
    setNotes('')
    setShowAddForm(false)
  }

  const selectedPreparation = availablePreparations.find((p) => p.id === selectedPreparationId)

  if (!caseId) return null

  return (
    <div className="bg-slate-800/50 rounded-lg border border-slate-700">
      {/* Header */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between px-3 py-2 hover:bg-slate-800/70 transition-colors"
      >
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-purple-500/20 rounded-lg">
            <Beaker className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-left">
            <h3 className="text-white font-medium text-sm">Använda preparat</h3>
            <p className="text-[10px] text-slate-400">
              {casePreparations.length === 0 && ingetPreparat ? 'Inget preparat använt' : `${casePreparations.length} registrerade`}
            </p>
          </div>
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-slate-400" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-400" />
        )}
      </button>

      {isExpanded && (
        <div className="px-3 pb-3 space-y-2">
          {loading ? (
            <div className="flex justify-center py-4">
              <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
            </div>
          ) : (
            <>
              {/* Lista över använda preparat */}
              {casePreparations.length > 0 ? (
                <div className="space-y-1.5">
                  {casePreparations.map((cp) => {
                    const categoryConfig = PREPARATION_CATEGORY_CONFIG[cp.preparation.category]
                    return (
                      <div
                        key={cp.id}
                        className="flex items-center justify-between py-2 px-2.5 bg-slate-700/50 rounded-lg"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-white text-sm font-medium truncate">{cp.preparation.name}</span>
                            {cp.preparation.registration_number && (
                              <span className="text-[10px] text-slate-500 font-mono">{cp.preparation.registration_number}</span>
                            )}
                            {categoryConfig && (
                              <span
                                className={`px-1.5 py-0.5 text-[10px] rounded-full ${categoryConfig.bgColor} ${categoryConfig.color}`}
                              >
                                {categoryConfig.label}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
                            <span className="flex items-center gap-1">
                              <Package className="w-3 h-3" />
                              {cp.quantity} {PREPARATION_UNIT_CONFIG[cp.unit]?.label || cp.unit}
                            </span>
                            {cp.dosage_notes && (
                              <span className="text-slate-500 italic truncate">{cp.dosage_notes}</span>
                            )}
                          </div>
                        </div>

                        {!isReadOnly && (
                          <button
                            onClick={() => removePreparation(cp.id)}
                            disabled={savingPreparation}
                            className="p-1.5 text-red-400 hover:bg-red-500/20 rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="text-slate-500 text-xs text-center py-3">
                  {ingetPreparat ? 'Inget preparat använt' : 'Inga preparat registrerade'}
                </p>
              )}

              {/* Inget preparat använt: bara utan preparatrader, krävs annars för att avsluta */}
              {visaKryss && !isReadOnly && casePreparations.length === 0 && !showAddForm && (
                <label className="flex items-start gap-3 py-2 px-2.5 rounded-lg hover:bg-slate-700/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ingetPreparat}
                    disabled={spararKryss}
                    onChange={e => void vaxlaIngetPreparat(e.target.checked)}
                    className="mt-0.5 h-5 w-5 flex-shrink-0 rounded border-slate-600 bg-slate-800 accent-[#20c58f] disabled:opacity-50"
                  />
                  <span className="flex flex-col">
                    <span className="text-sm text-white">Inget preparat använt</span>
                    <span className="text-xs text-slate-400">Kryssa i om inget preparat användes. Ärendet avslutas inte utan preparat eller kryss.</span>
                  </span>
                </label>
              )}

              {/* Lägg till formulär */}
              {!isReadOnly && (
                <>
                  {showAddForm ? (
                    <div className="p-3 bg-slate-700/30 rounded-lg space-y-3 border border-slate-600">
                      {/* Välj preparat */}
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Preparat
                        </label>
                        <Select
                          value={selectedPreparationId}
                          onChange={setSelectedPreparationId}
                          placeholder="Välj preparat..."
                          options={availablePreparations.map(p => ({
                            value: p.id,
                            label: `${p.name}${p.registration_number ? ` (${p.registration_number})` : ''}`,
                          }))}
                        />
                        {availablePreparations.length === 0 && (
                          <p className="text-xs text-amber-400 mt-1">
                            Inga aktiva preparat hittades
                          </p>
                        )}
                      </div>

                      {/* Visa detaljer om valt preparat */}
                      {selectedPreparation && (
                        <div className="p-3 bg-slate-800 rounded-lg text-sm">
                          <div className="flex items-start gap-2">
                            <Info className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0" />
                            <div className="flex-1">
                              {selectedPreparation.dosage && (
                                <p className="text-slate-300">
                                  <span className="text-slate-500">Rekommenderad dos:</span>{' '}
                                  {selectedPreparation.dosage}
                                </p>
                              )}
                              {selectedPreparation.active_substances && (
                                <p className="text-slate-400 text-xs mt-1">
                                  Aktiva substanser: {selectedPreparation.active_substances}
                                </p>
                              )}
                              {serviceType === 'inspection' && selectedPreparation.threshold_warning != null && (
                                <div className="mt-2 pt-2 border-t border-slate-700 space-y-0.5">
                                  <p className="text-xs font-medium text-slate-400">Tröskelvärden</p>
                                  <p className="text-xs text-amber-400">
                                    Varning: {selectedPreparation.threshold_warning} {selectedPreparation.measurement_unit}
                                  </p>
                                  {selectedPreparation.threshold_critical != null && (
                                    <p className="text-xs text-red-400">
                                      Kritisk: {selectedPreparation.threshold_critical} {selectedPreparation.measurement_unit}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Mängd och enhet */}
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1">
                            Antal/Mängd
                          </label>
                          <input
                            type="number"
                            min="0.1"
                            step="0.1"
                            value={quantity}
                            onChange={(e) => setQuantity(parseFloat(e.target.value) || 0)}
                            className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white text-sm focus:outline-none focus:border-purple-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1">
                            Enhet
                          </label>
                          <Select
                            value={unit}
                            onChange={(v) => setUnit(v as PreparationUnit)}
                            options={Object.entries(PREPARATION_UNIT_CONFIG).map(([key, config]) => ({
                              value: key,
                              label: config.label,
                            }))}
                          />
                        </div>
                      </div>

                      {/* Anteckningar */}
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Anteckningar (valfritt)
                        </label>
                        <textarea
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="T.ex. avvikelse från standarddosering..."
                          rows={2}
                          className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white text-sm resize-none focus:outline-none focus:border-purple-500"
                        />
                      </div>

                      {/* Knappar */}
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setShowAddForm(false)}>
                          Avbryt
                        </Button>
                        <Button
                          size="sm"
                          onClick={handleAdd}
                          disabled={!selectedPreparationId || quantity <= 0 || savingPreparation}
                        >
                          {savingPreparation ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin mr-1" />
                              Sparar...
                            </>
                          ) : (
                            'Lägg till'
                          )}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowAddForm(true)}
                      className="w-full border-dashed border-slate-600"
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      Lägg till preparat
                    </Button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
