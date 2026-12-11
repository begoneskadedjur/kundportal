// src/components/shared/equipment/EquipmentPlacementForm.tsx - Formulär för att skapa/redigera utrustning
import { AddonModelPicker } from './AddonModelPicker'
import { getStationIconComponent } from '../stationIcons'
import { defaultAddonBillingModel, type AddonBillingModel, type AddonPrices } from '../../../types/addonStations'
import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  EquipmentType,
  EquipmentStatus,
  EquipmentPlacementWithRelations,
  EQUIPMENT_TYPE_CONFIG,
  EQUIPMENT_STATUS_CONFIG,
  requiresSerialNumber
} from '../../../types/database'
import { useGpsLocation } from '../../../hooks/useGpsLocation'
import { isImageFile, MAX_RAW_PHOTO_SIZE } from '../../../utils/imageUtils'
import { useAddonRemovalGuard, useAddonPaidLock } from '../../../hooks/useAddonRemovalGuard'
import AddonRemovalNotice, { AddonPaidLockNotice } from './AddonRemovalNotice'
import { MapLocationPicker, type ExistingStation } from './MapLocationPicker'
import { StationTypeService, type ChangeStationTypeResult } from '../../../services/stationTypeService'
import { StationTypeTile, ChangeStationTypeModal, type ChangeStationTypeChoice } from '../stations'
import { Icon as SvgIcon } from '../../icons/Icon'
import toast from 'react-hot-toast'
import type { StationType } from '../../../types/stationTypes'
import { AddonStationBillingService } from '../../../services/addonStationBillingService'
import type { StationTypeArticle } from '../../../types/addonStations'
import { CasePreparationService } from '../../../services/casePreparationService'
import type { Preparation } from '../../../types/preparations'
import type { PreparationUnit } from '../../../types/casePreparations'
import { PREPARATION_UNIT_CONFIG } from '../../../types/casePreparations'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import type { OutdoorInspectionWithRelations } from '../../../types/inspectionSession'
import { INSPECTION_STATUS_CONFIG } from '../../../types/indoor'
import { inspectionStatusLabel, useInspectionStatusLabels } from '../../../hooks/useInspectionStatusLabels'
import type { InspectionStatus } from '../../../types/indoor'
import {
  MapPin,
  Crosshair,
  Box,
  Target,
  Camera,
  Loader2,
  AlertCircle,
  Check,
  X,
  Map,
  Building,
  Search,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ZoomIn,
  FlaskConical
} from 'lucide-react'
import ImageLightbox from '../ImageLightbox'

// Typ för kund i dropdown
interface CustomerOption {
  id: string
  company_name: string
  contact_address?: string | null
}

interface EquipmentPlacementFormProps {
  customerId: string
  technicianId: string
  existingEquipment?: EquipmentPlacementWithRelations | null
  onSubmit: (data: FormData) => void
  onCancel: () => void
  onLocationCapture?: (lat: number, lng: number) => void
  isSubmitting?: boolean
  // Nya props för kundväljare
  customers?: CustomerOption[]
  onCustomerChange?: (customerId: string) => void
  showCustomerPicker?: boolean
  // Batch-placering: bevara val mellan stationer
  initialEquipmentType?: EquipmentType
  autoShowMap?: boolean
  // Kopiera från föregående station: preparat + mängd + märkning följer med
  initialPreparation?: { id: string; quantity: number | null; unit: PreparationUnit } | null
  initialIsAddon?: boolean
  /** Kopierad modell från föregående station i batchen */
  initialAddonBillingModel?: AddonBillingModel | null
  /** Priser ur kundens prislista (laddas av föräldern) */
  addonPrices?: AddonPrices | null
  addonPricesLoading?: boolean
  /** Produkt från föregående station i batch-flödet */
  initialArticleId?: string | null
  // Befintliga stationer att visa på kartan
  existingStations?: ExistingStation[]
  otherCustomerStations?: ExistingStation[]
  // Kontrollhistorik
  inspections?: OutdoorInspectionWithRelations[]
  /**
   * Efter typbyte på befintlig station (RPC change_station_type). Formuläret
   * har redan uppdaterat sina fält; föräldern laddar om stationen/listan.
   */
  onTypeChanged?: (result: ChangeStationTypeResult, newType: StationType, choice: ChangeStationTypeChoice) => void
}

export interface FormData {
  equipment_type: EquipmentType
  serial_number: string
  latitude: number
  longitude: number
  comment: string
  status: EquipmentStatus
  is_addon: boolean
  /** Betalningsmodell för tilläggsstation (null när is_addon är false) */
  addon_billing_model: AddonBillingModel | null
  /** Produkten som placeras ut. Intern kostnad, visas aldrig för kund. */
  article_id?: string | null
  photo?: File | null
  preparation_id?: string | null
  preparation_quantity?: number | null
  preparation_unit?: PreparationUnit
}

// Legacy-ikoner för bakåtkompatibilitet
const LEGACY_EQUIPMENT_TYPE_ICONS: Record<string, React.ElementType> = {
  mechanical_trap: Crosshair,
  concrete_station: Box,
  bait_station: Target
}

export function EquipmentPlacementForm({
  customerId,
  technicianId,
  existingEquipment,
  onSubmit,
  onCancel,
  onLocationCapture,
  isSubmitting = false,
  customers = [],
  onCustomerChange,
  showCustomerPicker = false,
  initialEquipmentType,
  autoShowMap = false,
  initialPreparation = null,
  initialIsAddon = false,
  initialAddonBillingModel = null,
  addonPrices = null,
  addonPricesLoading = false,
  initialArticleId = null,
  existingStations,
  otherCustomerStations,
  inspections = [],
  onTypeChanged
}: EquipmentPlacementFormProps) {
  const isEditing = !!existingEquipment
  // Befintlig station: typen byts bara via RPC:n (Byt typ), aldrig via spara
  const [showChangeType, setShowChangeType] = useState(false)
  const [editTypeId, setEditTypeId] = useState<string | null>(existingEquipment?.station_type_id ?? null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Dynamiska stationstyper från DB
  const [dynamicStationTypes, setDynamicStationTypes] = useState<StationType[]>([])
  const [loadingTypes, setLoadingTypes] = useState(true)

  // Preparat-state
  const [availablePreparations, setAvailablePreparations] = useState<Preparation[]>([])
  // Produkterna teknikern kan välja mellan för vald stationstyp (intern kostnad)
  const [typeArticles, setTypeArticles] = useState<StationTypeArticle[]>([])
  const [typeArticlesLoading, setTypeArticlesLoading] = useState(false)
  const [stationHasPreparations, setStationHasPreparations] = useState(false)
  const [loadingPreparations, setLoadingPreparations] = useState(false)

  // Hämta dynamiska stationstyper vid mount
  useEffect(() => {
    const loadStationTypes = async () => {
      try {
        const types = await StationTypeService.getActiveStationTypes()
        setDynamicStationTypes(types)
      } catch (err) {
        console.error('Fel vid hämtning av stationstyper:', err)
      } finally {
        setLoadingTypes(false)
      }
    }
    loadStationTypes()
  }, [])

  // State för sökbar kundväljare
  const [customerSearch, setCustomerSearch] = useState('')
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  // Filtrera kunder baserat på söktext
  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return customers
    const search = customerSearch.toLowerCase()
    return customers.filter(c =>
      c.company_name.toLowerCase().includes(search)
    )
  }, [customers, customerSearch])

  // Hitta vald kund (namn och adress)
  const selectedCustomer = useMemo(() => {
    return customers.find(c => c.id === customerId)
  }, [customers, customerId])

  const selectedCustomerName = selectedCustomer?.company_name || ''
  const selectedCustomerAddress = selectedCustomer?.contact_address || null

  // Stäng dropdown vid klick utanför
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowCustomerDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Hantera tangentbordsnavigering i dropdown
  const handleCustomerKeyDown = (e: React.KeyboardEvent) => {
    if (!showCustomerDropdown) {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault()
        setShowCustomerDropdown(true)
      }
      return
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIndex(prev =>
          prev < filteredCustomers.length - 1 ? prev + 1 : prev
        )
        break
      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIndex(prev => prev > 0 ? prev - 1 : 0)
        break
      case 'Enter':
        e.preventDefault()
        if (filteredCustomers[highlightedIndex]) {
          onCustomerChange?.(filteredCustomers[highlightedIndex].id)
          setShowCustomerDropdown(false)
          setCustomerSearch('')
        }
        break
      case 'Escape':
        setShowCustomerDropdown(false)
        break
    }
  }

  // Återställ highlightedIndex när filtrerade kunder ändras
  useEffect(() => {
    setHighlightedIndex(0)
  }, [filteredCustomers])

  const [formData, setFormData] = useState<FormData>({
    equipment_type: existingEquipment?.equipment_type || initialEquipmentType || 'mechanical_trap',
    serial_number: existingEquipment?.serial_number || '',
    latitude: existingEquipment?.latitude || 0,
    longitude: existingEquipment?.longitude || 0,
    comment: existingEquipment?.comment || '',
    status: existingEquipment?.status || 'active',
    is_addon: existingEquipment ? (existingEquipment.is_addon === true) : initialIsAddon,
    addon_billing_model: existingEquipment
      ? (existingEquipment.is_addon === true ? (existingEquipment.addon_billing_model ?? 'per_round') : null)
      : initialIsAddon
        ? (initialAddonBillingModel ?? defaultAddonBillingModel(addonPrices))
        : null,
    photo: null,
    article_id: existingEquipment?.article_id ?? (!existingEquipment ? initialArticleId ?? null : null),
    // Kopierat från föregående station i batch-flödet (samma stationstyp per definition)
    preparation_id: !existingEquipment && initialPreparation ? initialPreparation.id : null,
    preparation_quantity: !existingEquipment && initialPreparation ? initialPreparation.quantity : null,
    preparation_unit: !existingEquipment && initialPreparation ? initialPreparation.unit : undefined
  })

  // Visar "Kopierat från föregående station"-raden tills teknikern rensar eller byter typ
  const [showCopiedHint, setShowCopiedHint] = useState(
    !existingEquipment && (!!initialPreparation || initialIsAddon)
  )

  // Etablering av ett bokat avtal: stationerna ingår i avtalet. "Tillägg utöver
  // avtal" förväljs aldrig och följer inte med från föregående station; bara
  // teknikerns eget kryss gäller (Heimstaden Maria 5, 2026-11-09).
  // Avropsavtal omfattar inga stationer: är det kundens enda avtal förväljs
  // tillägg per år. Har kunden andra avtal rörs krysset inte och ingen text visas.
  const [etableringsAvtal, setEtableringsAvtal] = useState<{ label: string; avrop: boolean; endaAvtal: boolean } | null>(null)
  const addonValtAvTekniker = useRef(false)
  useEffect(() => {
    if (isEditing || !customerId) { setEtableringsAvtal(null); return }
    let cancelled = false
    AddonStationBillingService.findEstablishmentContract(customerId)
      .then(avtal => {
        if (cancelled) return
        setEtableringsAvtal(avtal)
        if (!avtal || addonValtAvTekniker.current) return
        if (!avtal.avrop) {
          setFormData(prev => prev.is_addon ? { ...prev, is_addon: false, addon_billing_model: null } : prev)
        } else if (avtal.endaAvtal) {
          setFormData(prev => prev.is_addon ? prev : { ...prev, is_addon: true, addon_billing_model: 'per_year' })
        }
      })
      .catch(() => { if (!cancelled) setEtableringsAvtal(null) })
    return () => { cancelled = true }
  }, [customerId, isEditing])

  // Betald tilläggsstation: typ, tilläggsläge och modell är låsta
  const paidLock = useAddonPaidLock(existingEquipment ? { ...existingEquipment, indoor: false } : null)

  // Typbyte nollställer alltid preparatet — dels bryter det kopieringen,
  // dels låg gammalt preparation_id annars kvar i state vid byte mellan
  // två preparatbärande typer (latent bugg, selecten visade tomt men värdet skickades)
  const handleTypeSelect = (code: EquipmentType) => {
    if (paidLock.locked) return
    setFormData(prev => {
      if (prev.equipment_type === code) return prev
      return { ...prev, equipment_type: code, preparation_id: null, preparation_quantity: null, article_id: null }
    })
    setShowCopiedHint(false)
  }

  const clearCopiedValues = () => {
    setFormData(prev => ({ ...prev, preparation_id: null, preparation_quantity: null, is_addon: false, addon_billing_model: null, article_id: null }))
    setShowCopiedHint(false)
  }

  // Uppdatera default typ till första dynamiska typen om vi skapar ny
  useEffect(() => {
    if (!isEditing && !loadingTypes && dynamicStationTypes.length > 0) {
      // Kolla om nuvarande typ finns bland dynamiska typer
      const currentTypeExists = dynamicStationTypes.some(t => t.code === formData.equipment_type)
      if (!currentTypeExists && !initialEquipmentType) {
        setFormData(prev => ({
          ...prev,
          equipment_type: dynamicStationTypes[0].code as EquipmentType
        }))
      }
    }
  }, [isEditing, loadingTypes, dynamicStationTypes])

  // Tilläggspriserna för den stationstyp som är vald just nu. Föräldern skickar
  // priser för en tidigare typ (eller ingen typ alls) i flera flöden, och då
  // visades fel årspris (BE-0010020, 2026-12-04). Förälderns priser gäller bara
  // tills formulärets egna har laddats.
  const [typePrices, setTypePrices] = useState<{ typeId: string; prices: AddonPrices } | null>(null)
  const [typePricesLoading, setTypePricesLoading] = useState(false)
  const selectedTypeId = dynamicStationTypes.find(t => t.code === formData.equipment_type)?.id ?? null
  useEffect(() => {
    if (!customerId || !selectedTypeId) { setTypePrices(null); return }
    let cancelled = false
    setTypePricesLoading(true)
    AddonStationBillingService.getAddonPrices(customerId, selectedTypeId)
      .then(p => { if (!cancelled) setTypePrices({ typeId: selectedTypeId, prices: p }) })
      .catch(() => { if (!cancelled) setTypePrices(null) })
      .finally(() => { if (!cancelled) setTypePricesLoading(false) })
    return () => { cancelled = true }
  }, [customerId, selectedTypeId])
  const effectiveAddonPrices = typePrices && typePrices.typeId === selectedTypeId ? typePrices.prices : addonPrices
  const effectiveAddonPricesLoading = typePricesLoading || (!typePrices && addonPricesLoading)

  // Produkterna för vald stationstyp. Förvalet fylls i automatiskt så
  // teknikern slipper välja när typen bara har en produkt.
  useEffect(() => {
    const type = dynamicStationTypes.find(t => t.code === formData.equipment_type)
    if (!type?.id) { setTypeArticles([]); return }
    let cancelled = false
    setTypeArticlesLoading(true)
    AddonStationBillingService.getStationTypeArticles(type.id)
      .then(list => {
        if (cancelled) return
        setTypeArticles(list)
        setFormData(prev => {
          if (prev.article_id && list.some(a => a.articleId === prev.article_id)) return prev
          const fallback = list.find(a => a.isDefault) ?? (list.length === 1 ? list[0] : null)
          return { ...prev, article_id: fallback ? fallback.articleId : null }
        })
      })
      .catch(() => { if (!cancelled) setTypeArticles([]) })
      .finally(() => { if (!cancelled) setTypeArticlesLoading(false) })
    return () => { cancelled = true }
  }, [formData.equipment_type, dynamicStationTypes])

  // Ladda preparat när stationstyp ändras
  const loadPreparationsForType = useCallback(async (equipmentType: EquipmentType) => {
    const stationType = dynamicStationTypes.find(t => t.code === equipmentType)
    if (!stationType) {
      setStationHasPreparations(false)
      setAvailablePreparations([])
      return
    }

    setLoadingPreparations(true)
    try {
      const hasPreps = await CasePreparationService.stationTypeHasPreparations(stationType.id)
      setStationHasPreparations(hasPreps)
      if (hasPreps) {
        const preps = await CasePreparationService.getPreparationsForStationType(stationType.id)
        setAvailablePreparations(preps)
        // Kopierat/kvarvarande preparat som inte finns för typen rensas
        setFormData(prev => {
          if (prev.preparation_id && !preps.some(p => p.id === prev.preparation_id)) {
            return { ...prev, preparation_id: null, preparation_quantity: null }
          }
          return prev
        })
      } else {
        setAvailablePreparations([])
        setFormData(prev => ({ ...prev, preparation_id: null, preparation_quantity: null }))
      }
    } catch (err) {
      console.error('Fel vid hämtning av preparat:', err)
      setStationHasPreparations(false)
    } finally {
      setLoadingPreparations(false)
    }
  }, [dynamicStationTypes])

  useEffect(() => {
    if (!loadingTypes && dynamicStationTypes.length > 0) {
      loadPreparationsForType(formData.equipment_type)
    }
  }, [formData.equipment_type, loadingTypes, dynamicStationTypes, loadPreparationsForType])

  const [errors, setErrors] = useState<Partial<Record<keyof FormData, string>>>({})
  const [photoPreview, setPhotoPreview] = useState<string | null>(
    existingEquipment?.photo_url || null
  )
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [showMapPicker, setShowMapPicker] = useState(autoShowMap)
  const [manualLocationSet, setManualLocationSet] = useState(false)

  const {
    latitude: gpsLat,
    longitude: gpsLng,
    loading: gpsLoading,
    error: gpsError,
    warning: gpsWarning,
    accuracy,
    captureLocation,
    hasLocation,
    formattedAccuracy,
    accuracyLevel,
    isHighAccuracy,
    positionType
  } = useGpsLocation()

  // Uppdatera koordinater när GPS fångas
  useEffect(() => {
    if (gpsLat && gpsLng) {
      setFormData(prev => ({
        ...prev,
        latitude: gpsLat,
        longitude: gpsLng
      }))
      onLocationCapture?.(gpsLat, gpsLng)
    }
  }, [gpsLat, gpsLng, onLocationCapture])

  // Hjälpfunktion för att kontrollera om aktuell typ kräver serienummer
  // Vald typ, för den nya stationens utseende i kartväljaren. Befintlig
  // station: FK:n först, textkoden som reserv (äldre rader saknar FK).
  const currentTypeData = useMemo(
    () => (isEditing && editTypeId ? dynamicStationTypes.find(t => t.id === editTypeId) : undefined)
      ?? dynamicStationTypes.find(t => t.code === formData.equipment_type)
      ?? null,
    [dynamicStationTypes, formData.equipment_type, isEditing, editTypeId]
  )

  // Efter lyckat typbyte: fälten visar det nya, preparatet nollställs
  const handleTypeChanged = (
    result: ChangeStationTypeResult,
    newType: StationType,
    choice: ChangeStationTypeChoice
  ) => {
    setEditTypeId(newType.id)
    setFormData(prev => ({
      ...prev,
      equipment_type: newType.code as EquipmentType,
      preparation_id: null,
      preparation_quantity: null,
      article_id: choice.article ? choice.article.articleId : null,
      serial_number: choice.serialNumber ?? prev.serial_number
    }))
    setErrors(prev => ({ ...prev, serial_number: undefined }))
    setShowChangeType(false)
    toast.success(`Typen ändrad till ${newType.name}`)
    onTypeChanged?.(result, newType, choice)
  }

  const currentTypeRequiresSerial = useMemo(() => {
    // Kolla dynamiska typer först
    if (currentTypeData) {
      return currentTypeData.requires_serial_number
    }
    // Fallback till legacy-funktion
    return requiresSerialNumber(formData.equipment_type)
  }, [currentTypeData, formData.equipment_type])

  // Hämta aktuell stationstyps namn för felmeddelanden
  const currentTypeName = useMemo(() => {
    if (currentTypeData) {
      return currentTypeData.name
    }
    return existingEquipment?.station_type_data?.name
      || EQUIPMENT_TYPE_CONFIG[formData.equipment_type]?.label
      || formData.equipment_type
  }, [currentTypeData, formData.equipment_type, existingEquipment])

  // Validera formulär
  const validateForm = (): boolean => {
    const newErrors: Partial<Record<keyof FormData, string>> = {}

    // Validera serienummer baserat på stationstyp
    if (currentTypeRequiresSerial && !formData.serial_number.trim()) {
      newErrors.serial_number = `Serienummer krävs för ${currentTypeName}`
    }

    // Validera koordinater
    if (!formData.latitude || !formData.longitude) {
      newErrors.latitude = 'GPS-position krävs. Tryck på Hämta GPS.'
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  // Varning när en tilläggsstation som redan är betald framåt sätts till Borttagen
  const removalGuard = useAddonRemovalGuard(
    existingEquipment ? { ...existingEquipment, indoor: false } : null,
    isEditing && formData.status === 'removed' && existingEquipment?.status !== 'removed'
  )

  // Hantera formulärsubmit
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (validateForm() && removalGuard.confirm()) {
      onSubmit(formData)
    }
  }

  // Hantera bildval
  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      // Validera filtyp och storlek. Bilden komprimeras vid uppladdning,
      // så en kamerabild på 4–8 MB ska gå igenom här.
      if (!isImageFile(file)) {
        setErrors(prev => ({ ...prev, photo: 'Ogiltigt filformat. Tillåtna: JPEG, PNG, WebP, HEIC' }))
        return
      }
      if (file.size > MAX_RAW_PHOTO_SIZE) {
        setErrors(prev => ({ ...prev, photo: `Filen är för stor. Max ${MAX_RAW_PHOTO_SIZE / 1024 / 1024} MB.` }))
        return
      }

      setFormData(prev => ({ ...prev, photo: file }))
      setPhotoPreview(URL.createObjectURL(file))
      setErrors(prev => ({ ...prev, photo: undefined }))
    }
  }

  // Hämta GPS-position
  const handleCaptureGps = async () => {
    try {
      await captureLocation()
      setManualLocationSet(false)
    } catch (error) {
      console.error('GPS-fel:', error)
    }
  }

  // Hantera manuell positionsval från kartan
  const handleMapPositionSelect = (lat: number, lng: number) => {
    setFormData(prev => ({
      ...prev,
      latitude: lat,
      longitude: lng
    }))
    setManualLocationSet(true)
    setShowMapPicker(false)
    onLocationCapture?.(lat, lng)
  }

  return (
    <form onSubmit={handleSubmit} className="p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-700">
        <h3 className="text-lg font-semibold text-white">
          {isEditing ? 'Redigera station' : 'Ny station'}
        </h3>
        <button
          type="button"
          onClick={onCancel}
          className="p-2 text-slate-400 hover:text-white hover:bg-slate-700 rounded-lg transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Sökbar kundväljare (visas när showCustomerPicker är true) */}
      {showCustomerPicker && customers.length > 0 && (
        <div ref={dropdownRef} className="relative">
          <label className="block text-sm font-medium text-slate-300 mb-2">
            <Building className="w-4 h-4 inline mr-1.5" />
            Välj kund *
          </label>

          {/* Sökfält */}
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="w-5 h-5 text-slate-500" />
            </div>
            <input
              type="text"
              value={showCustomerDropdown ? customerSearch : selectedCustomerName}
              onChange={(e) => {
                setCustomerSearch(e.target.value)
                if (!showCustomerDropdown) setShowCustomerDropdown(true)
              }}
              onFocus={() => {
                setShowCustomerDropdown(true)
                setCustomerSearch('')
              }}
              onKeyDown={handleCustomerKeyDown}
              placeholder="Sök kund..."
              className={`w-full pl-10 pr-10 py-3 bg-slate-800 border rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f] ${
                selectedCustomerName ? 'border-green-500/50' : 'border-slate-700'
              }`}
            />
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
              <ChevronDown className={`w-5 h-5 text-slate-500 transition-transform ${showCustomerDropdown ? 'rotate-180' : ''}`} />
            </div>
          </div>

          {/* Dropdown-lista */}
          <AnimatePresence>
            {showCustomerDropdown && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.15 }}
                className="absolute z-50 w-full mt-1 bg-slate-800 border border-slate-700 rounded-lg shadow-xl max-h-60 overflow-y-auto"
              >
                {filteredCustomers.length === 0 ? (
                  <div className="px-4 py-3 text-slate-400 text-sm">
                    Inga kunder hittades
                  </div>
                ) : (
                  filteredCustomers.map((customer, index) => (
                    <button
                      key={customer.id}
                      type="button"
                      onClick={() => {
                        onCustomerChange?.(customer.id)
                        setShowCustomerDropdown(false)
                        setCustomerSearch('')
                      }}
                      className={`w-full px-4 py-3 text-left flex items-center gap-2 transition-colors ${
                        index === highlightedIndex
                          ? 'bg-[#20c58f]/20 text-[#20c58f]'
                          : customer.id === customerId
                            ? 'bg-green-500/10 text-green-300'
                            : 'text-slate-300 hover:bg-slate-700/50'
                      }`}
                    >
                      <Building className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{customer.company_name}</span>
                      {customer.id === customerId && (
                        <Check className="w-4 h-4 ml-auto text-green-400" />
                      )}
                    </button>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Vald kund-indikator */}
          {selectedCustomerName && !showCustomerDropdown && (
            <p className="mt-2 text-sm text-green-400 flex items-center gap-1">
              <Check className="w-4 h-4" />
              Placerar hos: {selectedCustomerName}
            </p>
          )}
        </div>
      )}

      {/* Utrustningstyp */}
      <div>
        <label className="block text-sm font-medium text-slate-300 mb-3">
          Utrustningstyp {!isEditing && '*'}
        </label>
        {isEditing && existingEquipment ? (
          // Befintlig station: typen visas och byts via RPC:n, inte via spara
          <div className="flex items-center gap-3 p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            {loadingTypes ? (
              <Loader2 className="w-5 h-5 text-[#20c58f] animate-spin" />
            ) : (
              <StationTypeTile
                size={44}
                color={currentTypeData?.color ?? existingEquipment.station_type_data?.color}
                icon={currentTypeData?.icon ?? existingEquipment.station_type_data?.icon}
                addon={formData.is_addon}
              />
            )}
            <span className="flex-1 min-w-0 text-sm font-medium text-slate-200 truncate">
              {currentTypeName}
            </span>
            <button
              type="button"
              onClick={() => setShowChangeType(true)}
              disabled={loadingTypes}
              aria-label="Byt typ"
              title="Byt typ"
              className="w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:text-[#fff] hover:border-[#20c58f] hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <SvgIcon name="station.byttyp" size={20} />
            </button>
            {/* Portal: utanför formuläret (Enter i serienumret ska inte spara
                formuläret) och utanför bottenarkets transform/overflow */}
            {createPortal(
              <div onClick={(e) => e.stopPropagation()}>
                <ChangeStationTypeModal
                  isOpen={showChangeType}
                  station={{
                    id: existingEquipment.id,
                    kind: 'outdoor',
                    typeId: currentTypeData?.id ?? existingEquipment.station_type_id ?? null,
                    typeName: currentTypeName,
                    typeColor: currentTypeData?.color ?? existingEquipment.station_type_data?.color ?? null,
                    typeIcon: currentTypeData?.icon ?? existingEquipment.station_type_data?.icon ?? null,
                    is_addon: existingEquipment.is_addon,
                    addon_billing_model: existingEquipment.addon_billing_model,
                    addon_contract_mode: existingEquipment.addon_contract_mode,
                    article_id: formData.article_id ?? null,
                    serial_number: formData.serial_number || null,
                    label: formData.serial_number || null,
                  }}
                  stationTypes={dynamicStationTypes.length > 0 ? dynamicStationTypes : undefined}
                  onChanged={handleTypeChanged}
                  onCancel={() => setShowChangeType(false)}
                />
              </div>,
              document.body
            )}
          </div>
        ) : loadingTypes ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 text-[#20c58f] animate-spin" />
          </div>
        ) : dynamicStationTypes.length > 0 ? (
          // Visa dynamiska stationstyper från databasen
          <div className={`grid gap-3 ${dynamicStationTypes.length <= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {dynamicStationTypes.map((stationType) => {
              const Icon = stationType.icon ? getStationIconComponent(stationType.icon) : (LEGACY_EQUIPMENT_TYPE_ICONS[stationType.code] || Box)
              const isSelected = formData.equipment_type === stationType.code

              return (
                <motion.button
                  key={stationType.id}
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => handleTypeSelect(stationType.code as EquipmentType)}
                  disabled={paidLock.locked && !isSelected}
                  className={`p-4 rounded-xl border-2 transition-all ${
                    isSelected
                      ? 'border-[#20c58f] bg-[#20c58f]/10'
                      : 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                  } ${paidLock.locked && !isSelected ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  <div
                    className="w-10 h-10 rounded-full mx-auto mb-2 flex items-center justify-center"
                    style={{ backgroundColor: stationType.color }}
                  >
                    <Icon className="w-5 h-5 text-white" />
                  </div>
                  <p className={`text-sm font-medium text-center ${isSelected ? 'text-[#20c58f]' : 'text-slate-300'}`}>
                    {stationType.name}
                  </p>
                </motion.button>
              )
            })}
          </div>
        ) : (
          // Fallback till hårdkodade typer om inga dynamiska finns
          <div className="grid grid-cols-3 gap-3">
            {(Object.entries(EQUIPMENT_TYPE_CONFIG) as [EquipmentType, typeof EQUIPMENT_TYPE_CONFIG[EquipmentType]][]).map(
              ([type, config]) => {
                const Icon = LEGACY_EQUIPMENT_TYPE_ICONS[type] || Box
                const isSelected = formData.equipment_type === type

                return (
                  <motion.button
                    key={type}
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleTypeSelect(type)}
                    disabled={paidLock.locked && !isSelected}
                    className={`p-4 rounded-xl border-2 transition-all ${
                      isSelected
                        ? 'border-[#20c58f] bg-[#20c58f]/10'
                        : 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                    } ${paidLock.locked && !isSelected ? 'opacity-40 cursor-not-allowed' : ''}`}
                  >
                    <div
                      className="w-10 h-10 rounded-full mx-auto mb-2 flex items-center justify-center"
                      style={{ backgroundColor: config.color }}
                    >
                      <Icon className="w-5 h-5 text-white" />
                    </div>
                    <p className={`text-sm font-medium ${isSelected ? 'text-[#20c58f]' : 'text-slate-300'}`}>
                      {config.label}
                    </p>
                  </motion.button>
                )
              }
            )}
          </div>
        )}
      </div>

      <AddonPaidLockNotice paidThrough={paidLock.paidThrough} />

      {/* Kopierat från föregående station */}
      {showCopiedHint && (
        <div className="flex items-center justify-between px-3 py-2 bg-slate-800/40 border border-slate-700/60 rounded-lg">
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-[#20c58f]" />
            Kopierat från föregående station
          </p>
          <button
            type="button"
            onClick={clearCopiedValues}
            className="text-xs text-slate-500 hover:text-slate-300 underline transition-colors"
          >
            Rensa
          </button>
        </div>
      )}

      {/* Produkt: vilken artikel som faktiskt placeras ut. Intern kostnad,
          syns aldrig för kunden (kunden ser bara stationstypen). */}
      {typeArticles.length > 0 && (
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-2">
            Produkt {typeArticles.length > 1 && <span className="text-slate-500 font-normal">(intern)</span>}
          </label>
          <select
            value={formData.article_id ?? ''}
            onChange={(e) => setFormData(prev => ({ ...prev, article_id: e.target.value || null }))}
            disabled={typeArticlesLoading}
            className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:border-transparent"
          >
            <option value="">Ingen produkt vald</option>
            {typeArticles.map(a => (
              <option key={a.articleId} value={a.articleId}>{a.name}</option>
            ))}
          </select>
          <p className="text-xs text-slate-500 mt-1">
            Används för intern kostnad och marginal. Kunden ser bara stationstypen.
          </p>
        </div>
      )}

      {/* Tillägg utöver avtal */}
      <label className={`flex items-start gap-3 p-3 bg-slate-800/30 border border-slate-700 rounded-xl ${paidLock.locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
        <input
          type="checkbox"
          checked={formData.is_addon}
          disabled={paidLock.locked}
          onChange={(e) => {
            addonValtAvTekniker.current = true
            setFormData(prev => ({
              ...prev,
              is_addon: e.target.checked,
              addon_billing_model: e.target.checked ? (prev.addon_billing_model ?? defaultAddonBillingModel(effectiveAddonPrices)) : null,
            }))
          }}
          className="mt-0.5 w-4 h-4 rounded border-slate-600 bg-slate-800 text-[#20c58f] focus:ring-[#20c58f]"
        />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium text-slate-200">Tillägg utöver avtal</span>
          <span className="block text-xs text-slate-400 mt-0.5">
            Stationen ingår inte i avtalets årspremie. Välj hur den betalas: priserna kommer från kundens prislista.
          </span>
          {etableringsAvtal && !etableringsAvtal.avrop && (
            <span className={`block text-xs mt-1.5 ${formData.is_addon ? 'text-amber-400' : 'text-slate-400'}`}>
              Etableringen gäller {etableringsAvtal.label}. Stationerna i avtalet ingår i premien. Kryssa bara i för stationer som kunden beställt utöver avtalet.
            </span>
          )}
          {etableringsAvtal?.avrop && etableringsAvtal.endaAvtal && (
            <span className={`block text-xs mt-1.5 ${formData.is_addon ? 'text-slate-400' : 'text-amber-400'}`}>
              Avropsavtalet omfattar inga stationer, alla stationer är tillägg.
            </span>
          )}
          {formData.is_addon && (
            <AddonModelPicker
              value={formData.addon_billing_model}
              onChange={(m) => setFormData(prev => ({ ...prev, addon_billing_model: m }))}
              prices={effectiveAddonPrices}
              loading={effectiveAddonPricesLoading}
              disabled={paidLock.locked}
            />
          )}
        </span>
      </label>

      {/* Serienummer */}
      <div>
        <label className="block text-sm font-medium text-slate-300 mb-2">
          Serienummer {currentTypeRequiresSerial && '*'}
        </label>
        <input
          type="text"
          value={formData.serial_number}
          onChange={(e) => setFormData(prev => ({ ...prev, serial_number: e.target.value }))}
          placeholder={currentTypeRequiresSerial
            ? 'Ange serienummer'
            : 'Valfritt serienummer'}
          className={`w-full px-4 py-2.5 bg-slate-800 border rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f] ${
            errors.serial_number ? 'border-red-500' : 'border-slate-700'
          }`}
        />
        {errors.serial_number && (
          <p className="mt-1 text-sm text-red-400 flex items-center gap-1">
            <AlertCircle className="w-4 h-4" />
            {errors.serial_number}
          </p>
        )}
      </div>

      {/* Preparat (visas bara för stationstyper med kopplat preparat) */}
      {stationHasPreparations && (
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-2 flex items-center gap-1.5">
            <FlaskConical className="w-4 h-4" />
            Preparat (valfritt)
          </label>
          {loadingPreparations ? (
            <div className="flex items-center gap-2 py-2 text-slate-400 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Laddar preparat...
            </div>
          ) : (
            <div className="space-y-3">
              <select
                value={formData.preparation_id || ''}
                onChange={(e) => setFormData(prev => ({
                  ...prev,
                  preparation_id: e.target.value || null,
                  preparation_quantity: e.target.value ? (prev.preparation_quantity ?? 1) : null
                }))}
                className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
              >
                <option value="">Inget preparat</option>
                {availablePreparations.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>

              {formData.preparation_id && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">Mängd</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={formData.preparation_quantity ?? ''}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        preparation_quantity: e.target.value ? parseFloat(e.target.value) : null
                      }))}
                      placeholder="0"
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">Enhet</label>
                    <select
                      value={formData.preparation_unit || 'g'}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        preparation_unit: e.target.value as PreparationUnit
                      }))}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                    >
                      {(Object.entries(PREPARATION_UNIT_CONFIG) as [PreparationUnit, typeof PREPARATION_UNIT_CONFIG[PreparationUnit]][]).map(([unit, config]) => (
                        <option key={unit} value={unit}>{config.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* GPS-position */}
      <div>
        <label className="block text-sm font-medium text-slate-300 mb-2">
          GPS-position *
        </label>

        {/* Kartväljare (visas när aktiverad) */}
        <AnimatePresence>
          {showMapPicker && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3 }}
              className="mb-4 overflow-hidden"
            >
              <MapLocationPicker
                initialPosition={
                  formData.latitude && formData.longitude
                    ? { lat: formData.latitude, lng: formData.longitude }
                    : null
                }
                initialAddress={selectedCustomerAddress}
                onPositionSelect={handleMapPositionSelect}
                onCancel={() => setShowMapPicker(false)}
                height="350px"
                existingStations={existingStations}
                otherCustomerStations={otherCustomerStations}
                newStationColor={currentTypeData?.color ?? null}
                newStationIcon={typeArticles.find(a => a.articleId === formData.article_id)?.icon || currentTypeData?.icon || null}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* GPS-knappar (visas när kartväljaren är dold) */}
        {!showMapPicker && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {/* GPS-knapp */}
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleCaptureGps}
                disabled={gpsLoading}
                className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-2 ${
                  hasLocation && !manualLocationSet
                    ? 'border-green-500 bg-green-500/10'
                    : 'border-slate-700 bg-slate-800/50 hover:border-[#20c58f]'
                }`}
              >
                {gpsLoading ? (
                  <>
                    <Loader2 className="w-6 h-6 text-[#20c58f] animate-spin" />
                    <span className="text-[#20c58f] text-sm">Hämtar...</span>
                  </>
                ) : hasLocation && !manualLocationSet ? (
                  <>
                    <Check className="w-6 h-6 text-green-400" />
                    <span className="text-green-400 text-sm">GPS hämtad</span>
                  </>
                ) : (
                  <>
                    <MapPin className="w-6 h-6 text-slate-400" />
                    <span className="text-slate-300 text-sm">Hämta GPS</span>
                  </>
                )}
              </motion.button>

              {/* Kartväljare-knapp */}
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setShowMapPicker(true)}
                className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-2 ${
                  manualLocationSet
                    ? 'border-green-500 bg-green-500/10'
                    : 'border-slate-700 bg-slate-800/50 hover:border-[#20c58f]'
                }`}
              >
                {manualLocationSet ? (
                  <>
                    <Check className="w-6 h-6 text-green-400" />
                    <span className="text-green-400 text-sm">Vald på karta</span>
                  </>
                ) : (
                  <>
                    <Map className="w-6 h-6 text-slate-400" />
                    <span className="text-slate-300 text-sm">Välj på karta</span>
                  </>
                )}
              </motion.button>
            </div>

            {/* Visa koordinater */}
            {(formData.latitude !== 0 && formData.longitude !== 0) && (
              <div className={`mt-3 p-3 rounded-lg ${
                manualLocationSet
                  ? 'bg-[#20c58f]/10 border border-[#20c58f]/30'
                  : !isHighAccuracy
                    ? 'bg-amber-500/10 border border-amber-500/30'
                    : 'bg-slate-800/50'
              }`}>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-slate-400">
                      {manualLocationSet ? 'Manuellt vald position' : 'Koordinater'}
                    </p>
                    <p className="text-white font-mono">
                      {formData.latitude.toFixed(6)}, {formData.longitude.toFixed(6)}
                    </p>
                  </div>
                  {!manualLocationSet && formattedAccuracy && (
                    <div className="text-right">
                      <p className="text-sm text-slate-400">Noggrannhet</p>
                      <p className={`font-medium ${
                        accuracyLevel === 'excellent' ? 'text-green-400' :
                        accuracyLevel === 'good' ? 'text-emerald-400' :
                        accuracyLevel === 'acceptable' ? 'text-yellow-400' :
                        'text-red-400'
                      }`}>
                        {formattedAccuracy}
                        {accuracyLevel === 'excellent' && ' (Utmärkt)'}
                        {accuracyLevel === 'good' && ' (Bra)'}
                        {accuracyLevel === 'acceptable' && ' (OK)'}
                        {accuracyLevel === 'poor' && ' (Dålig!)'}
                      </p>
                      {positionType && (
                        <p className="text-xs text-slate-500">
                          {positionType === 'gps' ? 'GPS' :
                           positionType === 'network' ? 'Nätverksbaserad' :
                           'Okänd källa'}
                        </p>
                      )}
                    </div>
                  )}
                  {manualLocationSet && (
                    <div className="text-right">
                      <p className="text-xs text-[#20c58f]">
                        Markerad manuellt
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* GPS-varning (dålig noggrannhet) */}
            {gpsWarning && !manualLocationSet && (
              <div className="mt-2 p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg">
                <p className="text-sm text-amber-400 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{gpsWarning}</span>
                </p>
                <p className="text-xs text-amber-300/70 mt-2 ml-6">
                  Tips: Gå utomhus, eller använd "Välj på karta" för att markera platsen manuellt.
                </p>
              </div>
            )}

            {/* GPS-fel */}
            {gpsError && !manualLocationSet && (
              <div className="mt-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                <p className="text-sm text-red-400 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" />
                  {gpsError}
                </p>
                <p className="text-xs text-red-300/70 mt-2 ml-5">
                  Alternativ: Använd "Välj på karta" för att markera platsen manuellt.
                </p>
              </div>
            )}

            {errors.latitude && (
              <p className="mt-1 text-sm text-red-400 flex items-center gap-1">
                <AlertCircle className="w-4 h-4" />
                {errors.latitude}
              </p>
            )}
          </>
        )}
      </div>

      {/* Status (endast vid redigering) */}
      {isEditing && (
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-2">
            Status
          </label>
          <div className="grid grid-cols-3 gap-3">
            {(Object.entries(EQUIPMENT_STATUS_CONFIG) as [EquipmentStatus, typeof EQUIPMENT_STATUS_CONFIG[EquipmentStatus]][]).map(
              ([status, config]) => {
                const isSelected = formData.status === status

                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, status }))}
                    className={`p-3 rounded-lg border-2 transition-all ${
                      isSelected
                        ? `${config.borderColor} ${config.bgColor}`
                        : 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                    }`}
                  >
                    <p className={`text-sm font-medium ${isSelected ? `text-${config.color}` : 'text-slate-300'}`}>
                      {config.label}
                    </p>
                  </button>
                )
              }
            )}
          </div>
          <AddonRemovalNotice guard={removalGuard} className="mt-3" />
        </div>
      )}

      {/* Kommentar */}
      <div>
        <label className="block text-sm font-medium text-slate-300 mb-2">
          Kommentar (valfritt)
        </label>
        <textarea
          value={formData.comment}
          onChange={(e) => setFormData(prev => ({ ...prev, comment: e.target.value }))}
          placeholder="Eventuella anteckningar..."
          rows={2}
          className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f] resize-none"
        />
      </div>

      {/* Foto */}
      <div>
        <label className="block text-sm font-medium text-slate-300 mb-2">
          Foto (valfritt)
        </label>

        {photoPreview ? (
          <div className="relative rounded-lg overflow-hidden bg-slate-800">
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="w-full cursor-zoom-in"
            >
              <img
                src={photoPreview}
                alt="Förhandsgranskning"
                className="w-full aspect-video object-cover"
              />
              <div className="absolute bottom-2 left-2 p-1.5 bg-slate-900/70 rounded-lg">
                <ZoomIn className="w-3.5 h-3.5 text-white" />
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setFormData(prev => ({ ...prev, photo: null }))
                setPhotoPreview(null)
              }}
              className="absolute top-2 right-2 p-2 bg-red-500 rounded-full text-[#fff] hover:bg-red-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <label className="block cursor-pointer">
            <div className="w-full p-8 border-2 border-dashed border-slate-700 rounded-xl hover:border-[#20c58f] transition-colors flex flex-col items-center gap-3">
              <Camera className="w-8 h-8 text-slate-500" />
              <p className="text-sm text-slate-400">Klicka för att ta foto eller välja från galleri</p>
            </div>
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              className="hidden"
            />
          </label>
        )}

        {errors.photo && (
          <p className="mt-1 text-sm text-red-400 flex items-center gap-1">
            <AlertCircle className="w-4 h-4" />
            {errors.photo}
          </p>
        )}
      </div>

      {/* Kontrollhistorik */}
      {isEditing && inspections.length > 0 && (
        <OutdoorInspectionHistory inspections={inspections} />
      )}

      {/* Knappar */}
      <div className="flex gap-3 pt-4">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-4 py-3 border border-slate-700 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors"
        >
          Avbryt
        </button>
        <motion.button
          type="submit"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          disabled={isSubmitting}
          className="flex-1 px-4 py-3 bg-[#20c58f] rounded-lg text-[#fff] font-medium hover:bg-[#1ab07f] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              Sparar...
            </>
          ) : (
            <>
              <Check className="w-5 h-5" />
              {removalGuard.label(isEditing ? 'Spara ändringar' : 'Skapa placering')}
            </>
          )}
        </motion.button>
      </div>

      {/* Lightbox för stationsfoto */}
      {photoPreview && (
        <ImageLightbox
          images={[{ url: photoPreview, alt: 'Stationsfoto' }]}
          initialIndex={0}
          isOpen={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </form>
  )
}

// Kontrollhistorik-sektion för utomhusstationer
function OutdoorInspectionHistory({ inspections }: { inspections: OutdoorInspectionWithRelations[] }) {
  const [showAll, setShowAll] = useState(false)
  const displayed = showAll ? inspections : inspections.slice(0, 3)
  // Kontrollernas ord från Inspektionsstatus, ritar om när tabellen lästs
  useInspectionStatusLabels()

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-sm font-medium text-slate-300 flex items-center gap-2">
          <ClipboardList className="w-4 h-4" />
          Kontrollhistorik ({inspections.length})
        </h4>
        {inspections.length > 3 && (
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="text-xs text-[#20c58f] hover:text-[#20c58f]/80 flex items-center gap-1"
          >
            {showAll ? (
              <>Visa färre <ChevronUp className="w-3 h-3" /></>
            ) : (
              <>Visa alla <ChevronDown className="w-3 h-3" /></>
            )}
          </button>
        )}
      </div>
      <div className="space-y-2">
        {displayed.map((inspection) => {
          const statusConfig = INSPECTION_STATUS_CONFIG[inspection.status as InspectionStatus] || {
            label: inspection.status || 'Okänd',
            bgColor: 'bg-slate-500/20',
            icon: '?'
          }
          return (
            <div key={inspection.id} className="p-3 bg-slate-800/50 rounded-lg">
              <div className="flex items-start gap-2">
                <div className={`w-6 h-6 rounded-full ${statusConfig.bgColor} flex items-center justify-center flex-shrink-0`}>
                  <span className="text-xs">{statusConfig.icon}</span>
                </div>
                <div>
                  <p className="text-sm font-medium text-white">{INSPECTION_STATUS_CONFIG[inspection.status as InspectionStatus] ? inspectionStatusLabel(inspection.status) : statusConfig.label}</p>
                  {inspection.findings && (
                    <p className="text-xs text-slate-400 mt-0.5">{inspection.findings}</p>
                  )}
                  {inspection.measurement_value !== null && inspection.measurement_value !== undefined && (
                    <p className="text-xs text-slate-400 mt-0.5">
                      {inspection.station?.station_type_data?.measurement_label || 'Mätvärde'}: {inspection.measurement_value} {inspection.measurement_unit || 'st'}
                    </p>
                  )}
                  {inspection.preparation && (
                    <p className="text-xs text-slate-400 mt-0.5">
                      {inspection.preparation.name}
                      {inspection.preparation.registration_number && ` (${inspection.preparation.registration_number})`}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-1">
                    {inspection.technician?.name || 'Okänd'} • {format(new Date(inspection.inspected_at), "d MMM HH:mm", { locale: sv })}
                  </p>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default EquipmentPlacementForm
