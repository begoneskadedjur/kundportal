// 📁 src/components/admin/coordinator/CreateCaseModal.tsx
// ⭐ VERSION 4.0 - STÖD FÖR AVTALSKUNDER OCH TRE KUNDTYPER ⭐

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase, getAuthHeaders } from '../../../lib/supabase';
import { apiFetch } from '../../../lib/api';
import { PrivateCasesInsert, BusinessCasesInsert, Technician, BeGoneCaseRow } from '../../../types/database';
import { Case } from '../../../types/cases';
import { Icon } from '../../icons/Icon';
import CaseServiceSelector from '../../shared/CaseServiceSelector';
import ServiceArticleSelector from '../../shared/ServiceArticleSelector';
import { CaseBillingService } from '../../../services/caseBillingService';
import { PriceListService } from '../../../services/priceListService';
import { resolveTieredPrice, calculatePricePerDosageUnit } from '../../../types/articles';
import type { CaseBillingItemWithRelations } from '../../../types/caseBilling';
import type { Service } from '../../../types/services';
import SiteSelector from '../../shared/SiteSelector';
import CaseImageSelector, { SelectedImage, uploadSelectedImages } from '../../shared/CaseImageSelector';
import { CaseImageService, CaseImageWithUrl } from '../../../services/caseImageService';
import { BookingSuggestionList, SingleSuggestion } from '../../shared/BookingSuggestionCard';
import { CaseNumberService } from '../../../services/caseNumberService';
import { CustomerGroupService } from '../../../services/customerGroupService';
import type { CustomerGroup } from '../../../types/customerGroups';
import { resolveContractCandidates } from '../../../services/contractResolver';
import type { ContractCandidateInfo } from '../../../services/contractResolver';
import ContractCandidateSelector from '../../shared/ContractCandidateSelector';
import { resolveSiteContact } from '../../../utils/multisiteHelpers';
import { ContractPartsService } from '../../../services/contractPartsService';
import { ContractCoverageService } from '../../../services/contractCoverageService';
import type { ContractPart } from '../../../types/contractParts';

import Modal from '../../ui/Modal';
import Button from '../../ui/Button';
import Input from '../../ui/Input';
import Select from '../../ui/Select'
import AddressAutocomplete from '../../ui/AddressAutocomplete'
import type { GeocodeResult } from '../../../services/geocoding';
import { reverseGeocode } from '../../../services/geocoding';
import toast from 'react-hot-toast';
import { sluttidForeStart, SLUTTID_FORE_START_FEL } from '../../../utils/besokstid';
import { findContractCustomerMatch, type ContractCustomerMatch } from '../../../shared/contractCustomerMatch';
import LoadingSpinner from '../../shared/LoadingSpinner';
import PaymentBlockNotice, { customerRecordBasePath } from '../../shared/PaymentBlockNotice';
import { PaymentBlockService, isPaymentBlockError, paymentBlockErrorText, type PaymentBlockStatus } from '../../../services/paymentBlockService';
import RoomNumberFields from '../../shared/RoomNumberFields';

import DatePicker from 'react-datepicker';
import { registerLocale } from 'react-datepicker';
import sv from 'date-fns/locale/sv';
import "react-datepicker/dist/react-datepicker.css";

registerLocale('sv', sv);

// --- Hjälpfunktioner och Datatyper ---
const formatCaseAddress = (address: any): string => {
  if (!address) return '';
  if (typeof address === 'string') { try { const parsed = JSON.parse(address); return parsed.formatted_address || address; } catch (e) { return address; } }
  return address.formatted_address || '';
};

interface TeamSuggestion {
    technicians: { id: string; name: string; travel_time_minutes: number; }[];
    start_time: string; end_time: string; efficiency_score: number;
}

// Effektivitets-hjälpfunktion för team-förslag
const getTeamEfficiencyInfo = (score: number): { label: string; color: string } => {
  if (score >= 90) return { label: 'Optimal', color: 'text-emerald-400' };
  if (score >= 70) return { label: 'Bra', color: 'text-blue-400' };
  if (score >= 50) return { label: 'OK', color: 'text-amber-400' };
  return { label: 'Låg', color: 'text-slate-400' };
};

interface CreateCaseModalProps {
  isOpen: boolean; onClose: () => void; onSuccess: () => void;
  technicians: Technician[]; initialCaseData?: BeGoneCaseRow | null;
  initialCaseType?: 'private' | 'business' | 'contract' | 'inspection' | 'establishment' | 'rondering' | 'egenkontroll' | null;
  /**
   * Förifyllda formulärfält för ett NYTT ärende (används ihop med initialCaseType, t.ex. från en
   * webbförfrågan i Leads (Webb)). Till skillnad från initialCaseData skapas alltid ett nytt ärende.
   */
  initialFormData?: Partial<PrivateCasesInsert & BusinessCasesInsert> | null;
  /** Bilder som ska följa med in som valda bilder och laddas upp till ärendet när det sparas. */
  initialImages?: File[] | null;
  /** Anropas när ett nytt ärende skapats, innan modalen stängs. */
  onCaseCreated?: (caseId: string, caseType: 'private' | 'business' | 'contract') => void | Promise<void>;
  /**
   * Avtalsläge (t.ex. en webbförfrågan från en befintlig avtalskund): typvalet visar bara dessa
   * avtalstyper. När en typ väljs förifylls initialFormData och initialImages, och kunden och
   * enheten nedan förväljs. Stationskontroll och etablering anropar då också onCaseCreated (med
   * caseType 'contract') och laddar upp valda bilder.
   */
  allowedCaseTypes?: Array<'contract' | 'inspection' | 'establishment'> | null;
  /** Förvald avtalskund i avtalsläge (huvudkontoret när en enhet är vald). */
  initialContractCustomerId?: string | null;
  /** Förvald enhet i avtalsläge. Med initialCaseType: förvald enhet direkt i formuläret. */
  initialSiteId?: string | null;
  /**
   * Tekniker som är ibockade för bokningsassistenten när modalen öppnas (t.ex. dokumentets
   * ansvariga tekniker från Boka in). Utelämnad: alla skadedjurstekniker som förut.
   */
  initialTechnicianIds?: string[] | null;
  /** Förvald tjänst (services.id) för ett nytt ärende med initialCaseType. */
  initialServiceId?: string | null;
  /** Ruta överst i formuläret, t.ex. vad Boka in gör efter att ärendet sparats. */
  bookingNotice?: React.ReactNode;
  /** Ersätter modalens rubrik. */
  titleOverride?: string | null;
}

/**
 * Visas när adressen kommer från huvudkontoret för att den valda enheten
 * saknar egen. Utan den ser koordinatorn en adress som ser rätt ut men pekar
 * på fel plats.
 */
function AddressInheritedHint() {
  return (
    <p className="mt-1 flex items-center gap-1.5 text-[11px] text-amber-400">
      <Icon name="rapport.avvikelse" className="w-3 h-3 shrink-0" />
      Hämtad från huvudkontoret, enheten saknar egen adress. Kontrollera innan du bokar.
    </p>
  );
}

type AssigneeFields = {
  primary_assignee_name: string | null; primary_assignee_email: string | null;
  secondary_assignee_name: string | null; secondary_assignee_email: string | null;
  tertiary_assignee_name: string | null; tertiary_assignee_email: string | null;
};

/**
 * Teknikernas namn och e-post härleds alltid från valt id när ärendet sparas.
 * Väljs tekniker för hand sätts bara id:t i formuläret, och utan detta sparas
 * ärendet utan namn: besöket och fakturan kan då inte visa vem som utförde
 * arbetet, och Fortnox får ingen Vår referens. Tekniker som inte finns i
 * listan (t.ex. inaktiverad) behåller sitt tidigare sparade namn.
 */
function resolveAssigneeFields(form: Record<string, string | null | undefined>, technicians: Technician[]): AssigneeFields {
  const resolve = (slot: 'primary' | 'secondary' | 'tertiary') => {
    const id = form[`${slot}_assignee_id`] || null;
    if (!id) return { name: null, email: null };
    const tech = technicians.find(t => t.id === id);
    return {
      name: tech?.name ?? form[`${slot}_assignee_name`] ?? null,
      email: tech?.email ?? form[`${slot}_assignee_email`] ?? null,
    };
  };
  const primary = resolve('primary');
  const secondary = resolve('secondary');
  const tertiary = resolve('tertiary');
  return {
    primary_assignee_name: primary.name, primary_assignee_email: primary.email,
    secondary_assignee_name: secondary.name, secondary_assignee_email: secondary.email,
    tertiary_assignee_name: tertiary.name, tertiary_assignee_email: tertiary.email,
  };
}

export default function CreateCaseModal({ isOpen, onClose, onSuccess, technicians, initialCaseData, initialCaseType, initialFormData, initialImages, onCaseCreated, allowedCaseTypes, initialContractCustomerId, initialSiteId, initialTechnicianIds, initialServiceId, bookingNotice, titleOverride }: CreateCaseModalProps) {
  const [step, setStep] = useState<'selectType' | 'form'>('selectType');
  const [caseType, setCaseType] = useState<'private' | 'business' | 'contract' | 'inspection' | 'establishment' | 'rondering' | 'egenkontroll' | null>(null);
  const [formData, setFormData] = useState<Partial<PrivateCasesInsert & BusinessCasesInsert>>({});
  const [serviceGroupId, setServiceGroupId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [contractCustomers, setContractCustomers] = useState<any[]>([]);
  const [customersWithStations, setCustomersWithStations] = useState<Set<string>>(new Set());
  const [selectedContractCustomer, setSelectedContractCustomer] = useState<string | null>(null);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  // Multi-kontrakt-refaktor (Fas 8c): aktiva avtal för vald kund + valt avtal.
  // Visas i UI bara när >1, annars auto-väljs det enda. Synth-rader (id 'synth-*')
  // får aldrig sparas till cases.contract_id — vi filtrerar bort dem vid insert.
  const [contractCandidates, setContractCandidates] = useState<ContractCandidateInfo[]>([]);
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  // Avtalskarta 2: avtalsdelen som vald enhet ligger i (null = avrop eller
  // ingen del) och tjänsterna som ingår i avtalets premie, för raden under avtalsvalet.
  const [selectedPart, setSelectedPart] = useState<{ unitId: string; part: ContractPart } | null>(null);
  const [coveredServiceNames, setCoveredServiceNames] = useState<string[]>([]);
  const [multisiteRoles, setMultisiteRoles] = useState<any[]>([]);
  const [timeSlotDuration, setTimeSlotDuration] = useState(60);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Avtalskund som ett engångsjobb troligen gäller, och den som koordinatorn sagt nej till
  const [dismissedContractMatchId, setDismissedContractMatchId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<SingleSuggestion[]>([]);
  const [teamSuggestions, setTeamSuggestions] = useState<TeamSuggestion[]>([]);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [searchStartDate, setSearchStartDate] = useState<Date | null>(new Date());
  const [numberOfTechnicians, setNumberOfTechnicians] = useState(1);
  const [selectedTechnicianIds, setSelectedTechnicianIds] = useState<string[]>([]);
  const [selectedImages, setSelectedImages] = useState<SelectedImage[]>([]);
  const [existingImages, setExistingImages] = useState<CaseImageWithUrl[]>([]);
  const [draftBillingItems, setDraftBillingItems] = useState<CaseBillingItemWithRelations[]>([]);
  const handleDraftArticlesChange = useCallback((items: CaseBillingItemWithRelations[]) => {
    setDraftBillingItems(items)
  }, []);
  // Default-stängd vid mount; öppnas explicit nedan via useEffect när
  // initialCaseData kommer in (befintligt ärende → tjänsterna ska synas direkt).
  // useState-initialvärdet räcker inte — modalen kan monteras innan koordinator
  // klickat (initialCaseData = undefined) och låses då till false.
  const [showArticles, setShowArticles] = useState(false);
  const [offerDetails, setOfferDetails] = useState<{
    agreement_text: string | null;
    selected_products: any[] | null;
    total_value: number | null;
  } | null>(null);
  const [offerExpanded, setOfferExpanded] = useState(true);
  const [generatedCaseNumber, setGeneratedCaseNumber] = useState<string | null>(null);
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  // Adressen som autofyllet självt skrev in senast. Bara den får ersättas när
  // kund eller enhet byts: en adress som kommer från en väntande kundförfrågan
  // (initialCaseData) eller som koordinatorn skrivit för hand ska stå kvar.
  const autofilledAddressRef = useRef<string | null>(null);
  // Samma sak för fakturamärkningen, som ärvs enhet → huvudkontor. Utan detta
  // skulle ett enhetsbyte skriva över en märkning koordinatorn skrivit själv.
  const autofilledMarkingRef = useRef<string | null>(null);
  // Kontaktuppgifterna som autofyllet skrev senast. Kunden väljs före
  // enheten, så huvudkontorets kontakt hinner fyllas i först; den ska få
  // ersättas av enhetens, medan en handskriven kontakt eller en kontakt från
  // kundens förfrågan står kvar.
  const autofilledContactRef = useRef<{ person: string; phone: string; email: string } | null>(null);
  // Sant när adressen i fältet kommer från huvudkontoret för att enheten
  // saknar egen. Styr hjälptexten under fältet.
  const [addressFromParent, setAddressFromParent] = useState(false);
  // Kundgrupper för engångsjobb företag: gruppen styr vilket Fortnox-
  // nummerintervall kunden får när fakturan skickas (docs/kundnummer-fortnox-plan.md)
  const [customerGroups, setCustomerGroups] = useState<CustomerGroup[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    CustomerGroupService.getActiveGroups()
      .then(setCustomerGroups)
      .catch(() => setCustomerGroups([]));
  }, [isOpen]);

  const handleReset = useCallback(() => {
    setStep('selectType'); setCaseType(null); setFormData({});
    setSuggestions([]); setTeamSuggestions([]);
    setError(null); setLoading(false); setSubmitted(false); setSuggestionLoading(false);
    setSearchStartDate(new Date()); setNumberOfTechnicians(1); setSelectedTechnicianIds([]);
    setSelectedContractCustomer(null);
    setSelectedSiteId(null);
    setDismissedContractMatchId(null);
    setExistingImages([]);
    setOfferDetails(null);
    setOfferExpanded(true);
    setGeneratedCaseNumber(null);
    setCustomerSearchTerm('');
    setCustomerDropdownOpen(false);
    autofilledAddressRef.current = null;
    autofilledMarkingRef.current = null;
    autofilledContactRef.current = null;
    setAddressFromParent(false);
    // Städa upp bildförhandsvisningar
    setSelectedImages(prev => {
      prev.forEach(img => URL.revokeObjectURL(img.preview));
      return [];
    });
  }, []);

  // Hämta avtalskunder och multisite-roller när modal öppnas
  useEffect(() => {
    const fetchContractCustomers = async () => {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        // Hämta ALLA kunder, både huvudkunder och multisite-enheter
        .order('company_name');

      if (!error && data) {
        setContractCustomers(data);
      }
    };

    // Hämta vilka kunder som har stationer (för stationskontroll-filtrering)
    const fetchCustomersWithStations = async () => {
      try {
        // Hämta kunder med utomhusstationer
        const { data: outdoorData } = await supabase
          .from('equipment_placements')
          .select('customer_id')
          .eq('status', 'active');

        // Hämta kunder med planritningar (som kan ha inomhusstationer)
        const { data: floorPlanData } = await supabase
          .from('floor_plans')
          .select('customer_id');

        const customerIds = new Set<string>();

        outdoorData?.forEach(item => {
          if (item.customer_id) customerIds.add(item.customer_id);
        });

        floorPlanData?.forEach(item => {
          if (item.customer_id) customerIds.add(item.customer_id);
        });

        setCustomersWithStations(customerIds);
      } catch (err) {
        console.error('Kunde inte hämta kunder med stationer:', err);
      }
    };

    const fetchMultisiteRoles = async () => {
      // Hämta multisite-roller först
      const { data: rolesData, error: rolesError } = await supabase
        .from('multisite_user_roles')
        .select('*')
        .eq('role_type', 'platsansvarig')
        .eq('is_active', true);

      if (!rolesError && rolesData) {
        // Hämta användardata via RPC (eliminerar onödiga profiles-anrop)
        const enrichedRoles = await Promise.all(rolesData.map(async (role) => {
          try {
            // Hämta metadata från auth.users
            const { data: userData, error: rpcError } = await supabase
              .rpc('get_user_metadata', { user_id: role.user_id });
            
            if (rpcError) {
              console.error('RPC error for user:', role.user_id, rpcError);
              return {
                ...role,
                user_name: `Användare ${role.user_id.slice(0, 8)}`,
                user_phone: null,
                user_email: null
              };
            }
            
            return {
              ...role,
              user_name: userData?.raw_user_meta_data?.name || userData?.raw_user_meta_data?.display_name,
              user_phone: userData?.raw_user_meta_data?.phone || userData?.phone,
              user_email: userData?.email
            };
          } catch (err) {
            console.error('Failed to fetch user metadata for:', role.user_id, err);
            return {
              ...role,
              user_name: `Användare ${role.user_id.slice(0, 8)}`,
              user_phone: null,
              user_email: null
            };
          }
        }));
        console.log('Enriched multisite roles:', enrichedRoles);
        setMultisiteRoles(enrichedRoles);
      }
    };

    if (isOpen) {
      fetchContractCustomers();
      fetchMultisiteRoles();
      fetchCustomersWithStations();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && initialCaseData) {
      const type = initialCaseData.case_type === 'private' ? 'private' :
                   initialCaseData.case_type === 'business' ? 'business' : 'contract';
      setCaseType(type);
      const formattedAddress = formatCaseAddress(initialCaseData.adress);

      // Förvälja tjänst om service_id finns (ServiceArticleSelector härleder gruppen automatiskt)
      if (initialCaseData.service_id) {
        setServiceId(initialCaseData.service_id);
      }

      // Förvälja tekniker från ärendet
      const assignedTechIds = [
        initialCaseData.primary_assignee_id,
        initialCaseData.secondary_assignee_id,
        initialCaseData.tertiary_assignee_id,
      ].filter(Boolean) as string[];
      if (assignedTechIds.length > 0) {
        setSelectedTechnicianIds(assignedTechIds);
      }

      // För contract cases, sätt bara grundläggande ärendedata
      // Låt nästa useEffect hantera kund-identifiering
      if (type === 'contract' && initialCaseData.customer_id) {
        const src = initialCaseData as any;
        setFormData({
          status: 'Bokat',
          skadedjur: initialCaseData.pest_type || initialCaseData.skadedjur,
          priority: initialCaseData.priority,
          description: initialCaseData.description,
          adress: formattedAddress || '',
          // Kundens egna uppgifter från förfrågan — koordinatorn ska slippa
          // skriva om det kunden redan fyllt i. Nästa useEffect fyller bara
          // luckor från kundkortet, den skriver inte över dessa.
          kontaktperson: src.kontaktperson || '',
          telefon_kontaktperson: src.telefon || '',
          e_post_kontaktperson: src.email || '',
          work_order_number: src.work_order_number || '',
          work_object: src.work_object || '',
          room_number: src.room_number || '',
          markning_faktura: src.markning_faktura || '',
        });
        // Vänta med att sätta customer tills vi vet om det är multisite
      } else {
        // För private/business cases, använd all data
        const mappedData = {
          ...initialCaseData,
          status: 'Bokat',
          adress: formattedAddress,
          skadedjur: initialCaseData.pest_type || initialCaseData.skadedjur
        };
        setFormData(mappedData);
      }

      setStep('form');
      const assignedCount = assignedTechIds.length;
      setNumberOfTechnicians(assignedCount > 0 ? assignedCount : 1);
    } else if (isOpen && initialCaseType) {
      // Dropdown-val: hoppa direkt till formuläret med vald typ
      handleReset();
      setCaseType(initialCaseType);
      if (initialFormData) {
        setFormData({ ...initialFormData });
      }
      // Boka in m.fl.: kund, enhet, tjänst och tekniker förväljs direkt. I avtalsläge
      // (allowedCaseTypes) sker kundvalet i selectCaseType i stället.
      if (!(allowedCaseTypes && allowedCaseTypes.length > 0) && initialContractCustomerId) {
        setSelectedContractCustomer(initialContractCustomerId);
        setSelectedSiteId(initialSiteId ?? null);
      }
      if (initialServiceId) setServiceId(initialServiceId);
      if (initialTechnicianIds && initialTechnicianIds.length > 0) {
        setSelectedTechnicianIds(initialTechnicianIds);
      }
      if (initialImages && initialImages.length > 0) {
        setSelectedImages(initialImages.slice(0, 10).map(file => ({
          file,
          preview: URL.createObjectURL(file),
          category: 'general' as const,
        })));
      }
      setStep('form');
    } else if (isOpen) {
      handleReset();
    }
  }, [isOpen, initialCaseData, initialCaseType, initialFormData, initialImages, handleReset]);

  // Default-expandera Tjänster & fakturarader vid bokning av befintligt ärende.
  // useState ovan räcker inte eftersom modalen kan monteras med initialCaseData=null
  // och låsa initialvärdet till false innan propen ändras.
  useEffect(() => {
    if (isOpen && initialCaseData?.id) {
      setShowArticles(true);
    }
  }, [isOpen, initialCaseData?.id]);

  // Separat useEffect för tekniker-förval - hanterar timing-problem med asynkron laddning
  useEffect(() => {
    // Endast förvälja om modalen är öppen, tekniker finns, och inga redan är valda
    if (!isOpen || technicians.length === 0 || selectedTechnicianIds.length > 0) {
      return;
    }

    // Kontrollera om det finns tilldelade tekniker i initialCaseData
    const hasTechniciansInData = initialCaseData?.primary_assignee_id ||
                                  (initialCaseData as any)?.primary_technician_id;

    // Förvalda tekniker från den som öppnade modalen (Boka in: dokumentets ansvariga)
    const preferred = (initialTechnicianIds || []).filter(id => technicians.some(t => t.id === id));
    if (!initialCaseData && preferred.length > 0) {
      setSelectedTechnicianIds(preferred);
      return;
    }

    // Om inga tekniker är tilldelade, förvälja Skadedjurstekniker
    if (!hasTechniciansInData) {
      const defaultSelectedTechnicians = technicians.filter(tech => tech.role === 'Skadedjurstekniker');
      setSelectedTechnicianIds(defaultSelectedTechnicians.map(t => t.id));
    }
  }, [isOpen, technicians, selectedTechnicianIds.length, initialCaseData, initialTechnicianIds]);

  // Hämta befintliga bilder från kund om vi öppnar ett befintligt ärende
  useEffect(() => {
    const fetchExistingImages = async () => {
      if (!isOpen || !initialCaseData?.id) {
        setExistingImages([]);
        return;
      }

      try {
        // cases-tabellen är för avtalskunder (contract)
        const images = await CaseImageService.getCaseImages(initialCaseData.id, 'contract');
        setExistingImages(images);
      } catch (err) {
        console.error('Kunde inte hämta befintliga bilder:', err);
      }
    };

    fetchExistingImages();
  }, [isOpen, initialCaseData?.id]);

  // Hämta offertinnehåll om ärendet har en Oneflow-koppling
  useEffect(() => {
    const fetchOfferDetails = async () => {
      const oneflowId = (initialCaseData as any)?.oneflow_contract_id;
      if (!isOpen || !oneflowId) {
        setOfferDetails(null);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('contracts')
          .select('agreement_text, selected_products, total_value')
          .eq('oneflow_contract_id', oneflowId)
          .single();

        if (!error && data) {
          setOfferDetails(data);

          // Bygg ärendebeskrivning från offertens avtalstext + produkter
          const parts: string[] = [];

          if (data.selected_products && data.selected_products.length > 0) {
            const productLines: string[] = [];
            data.selected_products.forEach((group: any) => {
              (group.products || [group]).forEach((product: any) => {
                if (!product.name) return;
                const qty = product.quantity?.amount;
                const price = product.price_2?.amount?.amount || product.price_1?.amount?.amount;
                let line = product.name;
                if (qty && qty > 1) line = `${qty}× ${line}`;
                if (price) line += ` – ${parseFloat(price).toLocaleString('sv-SE')} kr`;
                productLines.push(line);
              });
            });
            if (productLines.length > 0) {
              parts.push('Produkter / Tjänster:\n' + productLines.map(l => `- ${l}`).join('\n'));
            }
          }

          if (data.agreement_text) {
            parts.push(data.agreement_text);
          }

          if (parts.length > 0) {
            setFormData(prev => ({ ...prev, description: parts.join('\n\n') }));
          }
        }
      } catch (err) {
        console.error('Kunde inte hämta offertinnehåll:', err);
      }
    };

    fetchOfferDetails();
  }, [isOpen, initialCaseData]);

  // Identifiera och hantera multisite vs vanliga kunder när data är laddad
  useEffect(() => {
    if (initialCaseData?.customer_id && contractCustomers.length > 0 && initialCaseData.case_type === 'contract') {
      const customer = contractCustomers.find(c => c.id === initialCaseData.customer_id);
      
      if (customer) {
        if (customer.is_multisite && (customer.parent_customer_id || customer.organization_id)) {
          // Det är en multisite-enhet - sätt huvudkund och enhet
          console.log('Multisite enhet detekterad:', customer.company_name);
          
          // För multi-site: använd parent_customer_id om det finns, annars hitta huvudkontoret via organization_id
          if (customer.parent_customer_id) {
            console.log('Använder parent_customer_id:', customer.parent_customer_id);
            setSelectedContractCustomer(customer.parent_customer_id);
          } else if (customer.organization_id) {
            // Hitta huvudkontoret (site_type === 'huvudkontor')
            const huvudkontor = contractCustomers.find(c => 
              c.organization_id === customer.organization_id && 
              c.site_type === 'huvudkontor'
            );
            console.log('Hittade huvudkontor via organization_id:', huvudkontor?.company_name);
            setSelectedContractCustomer(huvudkontor?.id || customer.id);
          }
          
          setSelectedSiteId(customer.id); // Enhets-ID
        } else if (!customer.parent_customer_id && !customer.organization_id) {
          // Vanlig kund (inte multi-site)
          console.log('Vanlig kund:', customer.company_name);
          setSelectedContractCustomer(customer.id);
          setSelectedSiteId(null);
        }
      }
    }
  }, [initialCaseData, contractCustomers]);

  // Förifyllda formulärfält — t.ex. "Boka grundorsaksutredning" från
  // kundkortets rumsanalys (title, description, rum, skadedjur)
  useEffect(() => {
    const p = initialCaseData as {
      title?: string; description?: string; room_number?: string; pest_type?: string
    } | null | undefined
    if (!p || (!p.description && !p.room_number)) return
    setFormData(prev => ({
      ...prev,
      ...(p.title ? { title: p.title } : {}),
      ...(p.description ? { description: p.description } : {}),
      ...(p.room_number ? { room_number: p.room_number } : {}),
      ...(p.pest_type ? { skadedjur: p.pest_type } : {}),
    }));
  }, [initialCaseData]);

  // Separat useEffect för att fylla i kunddata när selectedContractCustomer eller selectedSiteId ändras
  useEffect(() => {
    if (selectedContractCustomer && contractCustomers.length > 0) {
      const customer = contractCustomers.find(c => c.id === selectedContractCustomer);

      // Om "customer" är en enhet (t.ex. inspection valde enhet direkt), hitta HK för fallback
      const parentCustomer = customer?.parent_customer_id
        ? contractCustomers.find(c => c.id === customer.parent_customer_id)
        : null;

      // Om en site är vald för multisite-kund, använd sitens data där det finns
      let dataSource = customer;
      // Sant när något fält föll tillbaka på huvudkontoret för att enheten
      // saknar eget värde. Används för hjälptexten vid adressfältet.
      let addressInherited = false;
      if (selectedSiteId) {
        // Rondering/egenkontroll: kontaktinfo alltid från HK (customer), inte region-siten
        if (caseType === 'rondering' || caseType === 'egenkontroll') {
          // dataSource förblir customer (HK) — inget att göra
        } else {
        const site = contractCustomers.find(c => c.id === selectedSiteId);
        if (!site) {
          console.error('Selected site not found:', selectedSiteId);
          return;
        }

        // Hitta platsansvarig för denna enhet
        const siteManager = multisiteRoles.find(role =>
          role.site_ids?.includes(selectedSiteId)
        );

        // Enhetens egna uppgifter går först, huvudkontoret fyller bara luckor.
        // 16 av 65 enheter saknar egen adress, så arvet behövs — men det ska
        // synas i gränssnittet när det sker.
        const sitePart = selectedPart?.unitId === selectedSiteId ? selectedPart.part : null;
        const resolved = resolveSiteContact(site, customer, sitePart);
        addressInherited = resolved.inheritedFields.includes('contact_address');

        // VIKTIGT: Använd SITE som bas, inte customer
        // Detta säkerställer att vi får rätt kontaktinfo från enheten
        dataSource = {
          ...site, // Använd SITE som bas istället för customer
          // Prioritet: platsansvarig → enhet → huvudkontor (se commit b4f4c658)
          contact_person: siteManager?.user_name || resolved.contact_person,
          contact_phone: siteManager?.user_phone || resolved.contact_phone,
          contact_email: siteManager?.user_email || resolved.contact_email,
          billing_email: resolved.billing_email,
          billing_address: resolved.billing_address,
          billing_reference: resolved.billing_reference,
          // Sitens egna uppgifter, fallback till huvudkund (HK)
          company_name: site.company_name,
          organization_number: site.organization_number || customer?.organization_number || parentCustomer?.organization_number,
          contact_address: resolved.contact_address
        };
        } // end else (non-rondering site logic)
      }

      if (dataSource) {
        const nextAddress = dataSource.contact_address || '';
        setAddressFromParent(!!nextAddress && addressInherited);

        setFormData(prev => {
          // Adressen skrivs bara över om fältet är tomt eller innehåller det
          // värde autofyllet självt satte förra gången. Det skyddar adressen
          // från en väntande kundförfrågan (initialCaseData) och det
          // koordinatorn skrivit för hand, men släpper fram enhetens adress
          // när den tidigare visade huvudkontorets.
          const addressIsOurs =
            !prev.adress || prev.adress === autofilledAddressRef.current;
          const adress = addressIsOurs ? (nextAddress || prev.adress || '') : prev.adress;
          if (addressIsOurs && nextAddress) autofilledAddressRef.current = nextAddress;

          // Fakturamärkningen följer samma regel som adressen: enhetens värde
          // (eller huvudkontorets, om enheten saknar eget) fylls i åt
          // koordinatorn, men det som skrivits för hand står kvar.
          const nextMarking = (dataSource.billing_reference || '').trim();
          const markingIsOurs =
            !prev.markning_faktura ||
            prev.markning_faktura === autofilledMarkingRef.current;
          const markning_faktura = markingIsOurs
            ? (nextMarking || prev.markning_faktura || '')
            : prev.markning_faktura;
          if (markingIsOurs && nextMarking) autofilledMarkingRef.current = nextMarking;

          // Kontaktuppgifterna följer samma regel som adressen: kunden kan ha
          // angett en egen kontaktperson i sin förfrågan, och den får inte
          // skrivas över av enhetens standarduppgifter. Men det autofyllet
          // självt skrev (huvudkontorets kontakt, innan enheten valdes) får
          // ersättas av enhetens.
          const ours = autofilledContactRef.current;
          const contactIsOurs =
            (!prev.kontaktperson?.trim() || prev.kontaktperson === ours?.person) &&
            (!prev.telefon_kontaktperson?.trim() || prev.telefon_kontaktperson === ours?.phone) &&
            (!prev.e_post_kontaktperson?.trim() || prev.e_post_kontaktperson === ours?.email);
          const nextContact = {
            person: dataSource.contact_person || '',
            phone: dataSource.contact_phone || '',
            email: dataSource.contact_email || '',
          };
          const fill = (current: string | null | undefined, next: string) =>
            contactIsOurs ? (next || current || '') : (current?.trim() ? current : next);
          const kontaktperson = fill(prev.kontaktperson, nextContact.person);
          const telefon_kontaktperson = fill(prev.telefon_kontaktperson, nextContact.phone);
          const e_post_kontaktperson = fill(prev.e_post_kontaktperson, nextContact.email);
          if (contactIsOurs) {
            autofilledContactRef.current = { person: kontaktperson, phone: telefon_kontaktperson, email: e_post_kontaktperson };
          }

          return {
          ...prev,
          kontaktperson,
          telefon_kontaktperson,
          e_post_kontaktperson,
          org_nr: dataSource.organization_number || parentCustomer?.organization_number || '',
          bestallare: dataSource.company_name || '',
          company_name: dataSource.company_name || customer?.company_name || parentCustomer?.company_name || '',
          adress,
          markning_faktura,
          // Lägg även till faktura-fält om de finns
          e_post_faktura: dataSource.billing_email || dataSource.contact_email || '',
          faktura_adress: dataSource.billing_address || dataSource.contact_address || '',
          // Lägg till fler fält för bättre integration
          telefon: dataSource.contact_phone || '', // För ärendet självt
          email: dataSource.contact_email || '',   // För ärendet självt
          };
        });
      }
    }
  }, [selectedContractCustomer, selectedSiteId, contractCustomers, multisiteRoles, caseType, selectedPart]);

  // Hämtar de avtal som täcker vald kund eller enhet. Enheten går först —
  // avtalet hänger normalt på siten för multisite-kunder.
  useEffect(() => {
    const targetCustomerId = selectedSiteId || selectedContractCustomer;
    if (!targetCustomerId) {
      setContractCandidates([]);
      setSelectedContractId(null);
      return;
    }
    let cancelled = false;
    // Kandidatuppslaget ser även avtal som täcker enheten via avtalsomfattning
    // eller huvudkontoret — getActiveContracts ser bara dem som bor på raden,
    // så enheter under ett omfattande avtal fick inget val alls.
    resolveContractCandidates(targetCustomerId)
      .then(candidates => {
        if (cancelled) return;
        setContractCandidates(candidates);
        setSelectedContractId(prev => {
          if (prev && candidates.some(c => c.id === prev)) return prev;
          // Flera jämbördiga avtal: koordinatorn får välja. Ett avtal: ta det.
          return candidates.length === 1 ? candidates[0].id : null;
        });
      })
      .catch(() => {
        if (!cancelled) {
          setContractCandidates([]);
          setSelectedContractId(null);
        }
      });
    return () => { cancelled = true; };
  }, [selectedContractCustomer, selectedSiteId]);

  // Avtalskarta 2: delen som enheten ligger i inom valt avtal, och vad som
  // ingår i avtalets premie (§ 4). Inga delar = inget visas och inget ändras.
  useEffect(() => {
    const unitId = selectedSiteId || selectedContractCustomer;
    const contractId = selectedContractId && !selectedContractId.startsWith('synth-') ? selectedContractId : null;
    if (!unitId || !contractId) {
      setSelectedPart(null);
      setCoveredServiceNames([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const part = await ContractPartsService.partForUnit(unitId, contractId);
      if (cancelled) return;
      setSelectedPart(part ? { unitId, part } : null);
      if (!part) {
        setCoveredServiceNames([]);
        return;
      }
      try {
        const coverage = await ContractCoverageService.forContract(contractId);
        const ids = [...coverage.coveredServiceIds];
        if (ids.length === 0) {
          if (!cancelled) setCoveredServiceNames([]);
          return;
        }
        const { data } = await supabase.from('services').select('id, name').in('id', ids);
        if (!cancelled) {
          setCoveredServiceNames(
            ((data ?? []) as { id: string; name: string | null }[])
              .map(r => r.name ?? '')
              .filter(Boolean)
              .sort((a, b) => a.localeCompare(b, 'sv'))
          );
        }
      } catch (err) {
        console.warn('Kunde inte hämta vad som ingår i avtalet:', err);
        if (!cancelled) setCoveredServiceNames([]);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedContractCustomer, selectedSiteId, selectedContractId]);

  // Click-outside och Escape för kundselektor-dropdown
  useEffect(() => {
    if (!customerDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
        setCustomerDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCustomerDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [customerDropdownOpen]);

  // Förvälj tjänst "Återbesök / Uppföljning" under grupp "Övrigt" för inspection-, rondering- och egenkontroll-typ
  useEffect(() => {
    if ((caseType === 'inspection' || caseType === 'rondering' || caseType === 'egenkontroll') && !serviceGroupId && !serviceId) {
      setServiceGroupId('43bda891-8b72-4d19-8dcd-5573ba71d84b');
      setServiceId('4d84758a-f98c-4980-a7e7-ee59a374934a');
    }
  }, [caseType]);

  // Förvälj tjänst "Etableringskostnad" under grupp "Övrigt" för establishment-typ
  useEffect(() => {
    if (caseType === 'establishment' && !serviceGroupId && !serviceId) {
      setServiceGroupId('43bda891-8b72-4d19-8dcd-5573ba71d84b');
      setServiceId('6ecc383d-c9e9-41d0-9940-232c841a9ede');
    }
  }, [caseType]);

  // Filtrerad kundlista för sökbar dropdown
  const filteredContractCustomers = useMemo(() => {
    const search = customerSearchTerm.toLowerCase().trim();
    return contractCustomers
      .filter(c => {
        if (caseType === 'inspection') return customersWithStations.has(c.id);
        if (caseType === 'establishment') return !c.parent_customer_id;
        // Rondering/egenkontroll: visa bara regionalkunder (huvud-kunder med is_regional=true)
        if (caseType === 'rondering' || caseType === 'egenkontroll') return c.is_regional === true && !c.parent_customer_id;
        if (c.parent_customer_id) return false;
        return true;
      })
      .filter(c => {
        if (!search) return true;
        return (
          c.company_name?.toLowerCase().includes(search) ||
          c.customer_number?.toString().toLowerCase().includes(search) ||
          c.organization_number?.toLowerCase().includes(search)
        );
      });
  }, [contractCustomers, customerSearchTerm, caseType, customersWithStations]);

  // Account Manager: hitta vilken tekniker som är kundens AM
  const accountManagerTechId = useMemo(() => {
    if (caseType !== 'contract' && caseType !== 'inspection' && caseType !== 'establishment' && caseType !== 'rondering' && caseType !== 'egenkontroll') return null;
    const siteCustomer = selectedSiteId ? contractCustomers.find(c => c.id === selectedSiteId) : null;
    const parentCustomer = selectedContractCustomer ? contractCustomers.find(c => c.id === selectedContractCustomer) : null;
    // account_manager_email lagrar @begone.se-email, kan vara slash-separerad
    const amEmail = siteCustomer?.account_manager_email || parentCustomer?.account_manager_email;
    if (!amEmail) return null;
    const amTech = technicians.find(t => amEmail.toLowerCase().includes(t.email.toLowerCase()));
    return amTech?.id || null;
  }, [caseType, selectedContractCustomer, selectedSiteId, contractCustomers, technicians]);

  // AM-namn: assigned_account_manager lagrar redan namn direkt
  const accountManagerName = useMemo(() => {
    const siteCustomer = selectedSiteId ? contractCustomers.find(c => c.id === selectedSiteId) : null;
    const parentCustomer = selectedContractCustomer ? contractCustomers.find(c => c.id === selectedContractCustomer) : null;
    return siteCustomer?.assigned_account_manager || parentCustomer?.assigned_account_manager || null;
  }, [selectedContractCustomer, selectedSiteId, contractCustomers]);

  // Engångsjobb hos en avtalskund ska vara Extrabesök Avtalskund. Matchar
  // org-/personnummer, adress eller företagsnamn en avtalskund visas en varning
  // med en knapp som byter typ och väljer kunden.
  const contractMatch = useMemo<ContractCustomerMatch | null>(() => {
    if (caseType !== 'private' && caseType !== 'business') return null
    const match = findContractCustomerMatch({
      orgnr: caseType === 'business' ? formData.org_nr : formData.personnummer,
      address: typeof formData.adress === 'string' ? formData.adress : null,
      name: caseType === 'business' ? (formData as { company_name?: string | null }).company_name : null,
    }, contractCustomers)
    return match && match.customer.id !== dismissedContractMatchId ? match : null
  }, [caseType, formData, contractCustomers, dismissedContractMatchId])

  // Betalningsspärr (3.128.0): kunden (eller dess huvudkontor) slås upp när
  // den väljs. Spärrad kund kan inte bokas här; hävning görs på kundkortet.
  // Privat/företag slås upp på personnummer/org.nr.
  const [paymentBlock, setPaymentBlock] = useState<PaymentBlockStatus>({ blocked: false });
  const blockCustomerId = caseType && caseType !== 'private' && caseType !== 'business'
    ? (selectedSiteId ?? selectedContractCustomer)
    : null;
  const blockIdentity = caseType === 'private'
    ? (formData.personnummer as string | null | undefined) ?? null
    : caseType === 'business'
      ? (formData.org_nr as string | null | undefined) ?? null
      : null;
  useEffect(() => {
    let cancelled = false;
    if (!isOpen || (!blockCustomerId && !blockIdentity)) {
      setPaymentBlock({ blocked: false });
      return;
    }
    const timer = setTimeout(async () => {
      const status = blockCustomerId
        ? await PaymentBlockService.getStatusSafe(blockCustomerId)
        : await PaymentBlockService.getStatusByIdentitySafe(blockIdentity);
      if (!cancelled) setPaymentBlock(status);
    }, blockCustomerId ? 0 : 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [isOpen, blockCustomerId, blockIdentity]);

  const switchToContractVisit = (match: ContractCustomerMatch) => {
    const c = match.customer
    setCaseType('contract')
    setFormData(prev => ({ ...prev, status: 'Bokad' }))
    setSelectedContractCustomer(c.parent_customer_id ?? c.id)
    setSelectedSiteId(c.parent_customer_id ? c.id : null)
    toast.success('Bytt till Extrabesök Avtalskund')
  }

  const selectCaseType = (type: 'private' | 'business' | 'contract' | 'inspection' | 'establishment' | 'rondering') => {
    setCaseType(type);
    if ((type === 'contract' || type === 'inspection' || type === 'establishment' || type === 'rondering') && contractCustomers.length === 0) {
      toast.error('Inga avtalskunder hittades');
      return;
    }
    setFormData({ status: 'Bokad' });
    // Avtalsläge: förfrågans uppgifter, bilder och den matchade kunden följer med in
    if (allowedCaseTypes && allowedCaseTypes.length > 0) {
      if (initialFormData) setFormData({ status: 'Bokad', ...initialFormData });
      if (initialImages && initialImages.length > 0) {
        setSelectedImages(prev => {
          prev.forEach(img => URL.revokeObjectURL(img.preview));
          return initialImages.slice(0, 10).map(file => ({
            file,
            preview: URL.createObjectURL(file),
            category: 'general' as const,
          }));
        });
      }
      if (initialContractCustomerId) {
        setSelectedContractCustomer(initialContractCustomerId);
        setSelectedSiteId(initialSiteId ?? null);
      }
    }
    setStep('form');
  };
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    // Koordinatorn har tagit över märkningen: autofyllet får inte skriva över
    // den när enhet byts.
    if (name === 'markning_faktura') autofilledMarkingRef.current = null;
    // Samma sak för kontaktuppgifterna: skriver koordinatorn i något av
    // fälten ska ett enhetsbyte inte längre röra dem.
    if (name === 'kontaktperson' || name === 'telefon_kontaktperson' || name === 'e_post_kontaktperson') {
      autofilledContactRef.current = null;
    }
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleAddressChange = (val: string | GeocodeResult) => {
    // Koordinatorn har tagit över adressen: autofyllet får inte skriva över
    // den när kund eller enhet byts, och hjälptexten om huvudkontoret gäller
    // inte längre.
    autofilledAddressRef.current = null;
    setAddressFromParent(false);
    setFormData(prev => ({
      ...prev,
      adress: typeof val === 'string' ? val : val.formatted_address
    }));
  };

  const handleTechnicianSelectionChange = (technicianId: string) => {
    setSelectedTechnicianIds(prev => 
      prev.includes(technicianId) 
        ? prev.filter(id => id !== technicianId) 
        : [...prev, technicianId]
    );
  };

  const handleDateChange = (date: Date | null, fieldName: 'searchStartDate' | 'start_date' | 'due_date') => {
    if (fieldName === 'searchStartDate') { 
      setSearchStartDate(date);
    } else { 
      // Bevara lokal svensk tid genom att formatera manuellt istället för toISOString()
      if (date) {
        // Format: YYYY-MM-DDTHH:mm:ss+02:00 (svensk sommartid)
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const seconds = String(date.getSeconds()).padStart(2, '0');
        
        // Svensk tidszon offset (UTC+1 vintertid, UTC+2 sommartid)
        const timezoneOffset = date.getTimezoneOffset();
        const offsetHours = Math.floor(Math.abs(timezoneOffset) / 60);
        const offsetMinutes = Math.abs(timezoneOffset) % 60;
        const offsetSign = timezoneOffset <= 0 ? '+' : '-';
        const offsetString = `${offsetSign}${String(offsetHours).padStart(2, '0')}:${String(offsetMinutes).padStart(2, '0')}`;
        
        const isoString = `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${offsetString}`;
        setFormData(prev => ({ ...prev, [fieldName]: isoString }));
      } else {
        setFormData(prev => ({ ...prev, [fieldName]: null }));
      }
    }
  };
  
  const handleSuggestTime = async () => {
    // För stationskontroll, hämta adressen från vald kund
    let searchAddress = formData.adress;
    let searchPestType = selectedService?.name || null;

    if (caseType === 'inspection') {
      // Hämta kundens adress för stationskontroll
      const customer = selectedSiteId
        ? contractCustomers.find(c => c.id === selectedSiteId)
        : contractCustomers.find(c => c.id === selectedContractCustomer);

      if (!customer) {
        return toast.error('Välj en kund först.');
      }
      // Adressen i formuläret är sanningen: den kan vara enhetens, ärvd från
      // huvudkontoret eller handskriven av koordinatorn. Läser vi rått från
      // kundraden söker ruttförslaget på en annan plats än ärendet hamnar på.
      const formAddress = typeof formData.adress === 'string' ? formData.adress.trim() : '';
      searchAddress = formAddress || customer.contact_address || '';
      searchPestType = selectedService?.name || null;

      if (!searchAddress) {
        return toast.error('Kunden saknar adress. Ange adress manuellt.');
      }
    } else if (caseType === 'rondering' || caseType === 'egenkontroll') {
      // Beräkna regionens centroid via polygon
      if (!selectedSiteId) return toast.error('Välj en region först.');
      const { data: regionRow } = await supabase
        .from('customer_regions')
        .select('geojson_polygon')
        .eq('customer_id', selectedSiteId)
        .maybeSingle();
      if (regionRow?.geojson_polygon) {
        const poly = regionRow.geojson_polygon;
        const ring: number[][] = poly.type === 'Polygon'
          ? poly.coordinates[0]
          : poly.coordinates[0][0];
        const lat = ring.reduce((s: number, c: number[]) => s + c[1], 0) / ring.length;
        const lng = ring.reduce((s: number, c: number[]) => s + c[0], 0) / ring.length;
        // Server-side reverse geocode (undviker CORS) — fallback på koordinater
        try {
          const geoRes = await apiFetch('/api/reverse-geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lat, lng })
          })
          const geoData = await geoRes.json()
          searchAddress = geoData.address ?? `${lat.toFixed(6)},${lng.toFixed(6)}`
        } catch {
          searchAddress = `${lat.toFixed(6)},${lng.toFixed(6)}`
        }
      }
      if (!searchAddress) {
        return toast.error('Regionen saknar polygon. Rita om polygonen i Hantera regioner.');
      }
      searchPestType = selectedService?.name || null;
    } else {
      if (!formData.adress || !serviceId) {
        return toast.error('Adress och Tjänst måste vara ifyllda.');
      }
    }

    setSuggestionLoading(true); setSuggestions([]); setTeamSuggestions([]); setError(null);

    const isTeamBooking = numberOfTechnicians > 1;
    const endpoint = isTeamBooking ? '/api/ruttplanerare/find-team-assistant' : '/api/ruttplanerare/booking-assistant';

    try {
      const response = await apiFetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            newCaseAddress: searchAddress, pestType: searchPestType,
            timeSlotDuration: timeSlotDuration, searchStartDate: searchStartDate ? searchStartDate.toISOString().split('T')[0] : null,
            ...(isTeamBooking ? { numberOfTechnicians } : { selectedTechnicianIds })
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Något gick fel.');

      if (isTeamBooking) { setTeamSuggestions(data); }
      else { setSuggestions(data); }

      if (data.length === 0) toast.success('Inga optimala tider hittades.');
    } catch (err: any) {
      setError(err.message); toast.error(err.message);
    } finally {
      setSuggestionLoading(false);
    }
  };
  
  const applySuggestion = (suggestion: SingleSuggestion) => {
    const primaryTech = technicians.find(t => t.id === suggestion.technician_id);
    setFormData(prev => ({ 
      ...prev, 
      start_date: suggestion.start_time, 
      due_date: suggestion.end_time, 
      primary_assignee_id: suggestion.technician_id,
      primary_assignee_name: primaryTech?.name || null,
      primary_assignee_email: primaryTech?.email || null,
      secondary_assignee_id: null, 
      secondary_assignee_name: null,
      secondary_assignee_email: null,
      tertiary_assignee_id: null,
      tertiary_assignee_name: null,
      tertiary_assignee_email: null
    }));
    const startTimeFormatted = new Date(suggestion.start_time).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    toast.success(`${suggestion.technician_name} vald som ansvarig tekniker för ${new Date(suggestion.start_time).toLocaleDateString('sv-SE')} kl. ${startTimeFormatted}`);
  };

  const applyTeamSuggestion = (suggestion: TeamSuggestion) => {
    const primaryTech = technicians.find(t => t.id === suggestion.technicians[0]?.id);
    const secondaryTech = technicians.find(t => t.id === suggestion.technicians[1]?.id);
    const tertiaryTech = technicians.find(t => t.id === suggestion.technicians[2]?.id);
    
    setFormData(prev => ({
      ...prev,
      start_date: suggestion.start_time, 
      due_date: suggestion.end_time,
      primary_assignee_id: suggestion.technicians[0]?.id || null,
      primary_assignee_name: primaryTech?.name || null,
      primary_assignee_email: primaryTech?.email || null,
      secondary_assignee_id: suggestion.technicians[1]?.id || null,
      secondary_assignee_name: secondaryTech?.name || null,
      secondary_assignee_email: secondaryTech?.email || null,
      tertiary_assignee_id: suggestion.technicians[2]?.id || null,
      tertiary_assignee_name: tertiaryTech?.name || null,
      tertiary_assignee_email: tertiaryTech?.email || null
    }));
    toast.success(`Team bokat för ${new Date(suggestion.start_time).toLocaleDateString('sv-SE')}`);
  };

  // Ärendemärkning: separata per-kund-flaggor kräver Arbetsorder nr resp. Objekt
  // på Servicebesök (contract) och Inspektion stationer (inspection).
  // Enheter ärver flaggorna från huvudkontoret (parent_customer_id).
  const requiresWorkOrderFlag = (flag: 'work_order_number_enabled' | 'work_object_enabled' | 'room_number_enabled') => {
    if (caseType !== 'contract' && caseType !== 'inspection' && caseType !== 'establishment') return false
    const cust = contractCustomers.find(c => c.id === selectedContractCustomer)
    if (!cust) return false
    if (cust[flag]) return true
    const site = selectedSiteId ? contractCustomers.find(c => c.id === selectedSiteId) : null
    if (site?.[flag]) return true
    const parentId = cust.parent_customer_id ?? site?.parent_customer_id
    const parent = parentId ? contractCustomers.find(c => c.id === parentId) : null
    return parent?.[flag] === true
  }
  const workOrderNumberRequired = requiresWorkOrderFlag('work_order_number_enabled')
  const workObjectRequired = requiresWorkOrderFlag('work_object_enabled')
  const roomNumberRequired = requiresWorkOrderFlag('room_number_enabled')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let finalCaseId: string | null = null;
    let finalCaseType: 'private' | 'business' | 'contract' = (caseType as any) || 'private';
    // Kundraden ärendet skrivs på (multisite: enheten). Funktionsscope, så att
    // utkastraderna längre ner kan läsa den - tidigare block-scopad let → ReferenceError.
    let actualCustomerId: string | null = null;
    // Stationskontroll och etablering i avtalsläge: ärendet som skapades, för onCaseCreated
    let avtalslageCaseId: string | null = null;

    // För inspection-ärenden krävs inte title från användaren
    if (!caseType) {
      return toast.error("Du måste välja en ärendetyp.");
    }
    if (sluttidForeStart(formData.start_date, formData.due_date)) {
      return toast.error(SLUTTID_FORE_START_FEL);
    }
    if (paymentBlock.blocked) {
      return toast.error('Kunden har betalningsspärr. Spärren hävs på kundkortet.');
    }

    // Företagsnamn krävs för business-ärenden
    if (caseType === 'business' && !formData.company_name?.trim()) {
      return toast.error("Företagsnamn måste vara ifyllt.");
    }

    // Kundgruppen avgör Fortnox-nummerserien när kunden läggs upp vid fakturering
    if (caseType === 'business' && !(formData as any).customer_group_id) {
      return toast.error("Välj kundgrupp för företagskunden.");
    }

    if (!formData.start_date || !formData.due_date || !formData.primary_assignee_id) {
      return toast.error("Alla fält med * under 'Bokning & Detaljer' måste vara ifyllda.");
    }

    // Täcks kunden av flera gällande avtal måste ett väljas — annars hamnar
    // ärendet på det avtal systemet råkar plocka, med fel premie och historik.
    if (contractCandidates.length > 1 && !selectedContractId) {
      return toast.error('Kunden har flera gällande avtal — välj vilket ärendet hör till.');
    }

    if ((caseType === 'contract' || caseType === 'inspection' || caseType === 'establishment' || caseType === 'rondering' || caseType === 'egenkontroll') && !selectedContractCustomer) {
      return toast.error('Du måste välja en avtalskund');
    }

    // Validera site för multisite-kunder
    const customer = contractCustomers.find(c => c.id === selectedContractCustomer);
    if ((caseType === 'contract' || caseType === 'inspection' || caseType === 'establishment' || caseType === 'rondering' || caseType === 'egenkontroll') && customer?.is_multisite && !selectedSiteId) {
      return toast.error('Du måste välja en region för denna kund');
    }
    // Rondering/egenkontroll kräver alltid en region (kunden är alltid multisite/regional)
    if ((caseType === 'rondering' || caseType === 'egenkontroll') && !selectedSiteId) {
      return toast.error('Du måste välja en region');
    }

    // Kontaktuppgifter att falla tillbaka på när ett fält lämnats tomt.
    // Enhetens uppgifter först, huvudkontoret bara för luckor. Rondering och
    // egenkontroll är undantagna: där ska kontakten alltid vara huvudkontoret
    // (regionen är ett geografiskt område, inte en plats med egen kontakt).
    const submitSite = selectedSiteId
      ? contractCustomers.find(c => c.id === selectedSiteId)
      : null;
    const contactFallback =
      submitSite && caseType !== 'rondering' && caseType !== 'egenkontroll'
        ? resolveSiteContact(submitSite, customer, selectedPart?.unitId === submitSite.id ? selectedPart?.part ?? null : null)
        : customer;

    // Ärendemärkning: obligatoriska fält per kundinställning
    if (workOrderNumberRequired && !(formData as any).work_order_number?.trim()) {
      return toast.error('Arbetsorder nr måste anges för denna kund');
    }
    if (workObjectRequired && !(formData as any).work_object?.trim()) {
      return toast.error('Objekt måste anges för denna kund');
    }
    if (roomNumberRequired && !(formData as any).room_number?.trim()) {
      return toast.error('Rum nr måste anges för denna kund');
    }
    
    setLoading(true);
    setError(null);

    try {
      // Generera ärendenummer vid submit (inte vid modal-öppning) med kollisionsskydd
      const caseNumber = generatedCaseNumber || await CaseNumberService.generateUniqueCaseNumber();
      if (!generatedCaseNumber) setGeneratedCaseNumber(caseNumber);

      const assigneeFields = resolveAssigneeFields(formData as Record<string, string | null | undefined>, technicians);

      // Multi-kontrakt-refaktor (Fas 8c): vilket kontrakt ärendet bokas mot.
      // Synth-rader (id 'synth-...') sparas inte till DB — null blir signalen
      // till runtime att fallbacka via customer_id.
      const persistedContractId = selectedContractId && !selectedContractId.startsWith('synth-')
        ? selectedContractId
        : null;
      // Avtalskarta 2: ärendets del när enheten ligger i en del av valt avtal.
      // Utan del sparas ingenting här (triggern fyller i från enheten).
      const partFieldsFor = (unitId: string | null | undefined) =>
        selectedPart && persistedContractId && unitId &&
        selectedPart.unitId === unitId && selectedPart.part.contract_id === persistedContractId
          ? { contract_part_id: selectedPart.part.id }
          : {};

      if (caseType === 'inspection') {
        // Hantera stationskontroll-ärenden
        // Om multisite, använd sitens customer_id istället för huvudkundens
        actualCustomerId = selectedContractCustomer;
        if (customer?.is_multisite && selectedSiteId) {
          actualCustomerId = selectedSiteId;
        }

        // Hämta kundnamn för titeln
        const customerForTitle = selectedSiteId
          ? contractCustomers.find(c => c.id === selectedSiteId)
          : customer;
        const customerName = customerForTitle?.company_name || 'Okänd kund';

        // Skapa case-ärende först
        const caseData = {
          customer_id: actualCustomerId!,
          contract_id: persistedContractId,
          ...partFieldsFor(actualCustomerId),
          site_id: customer?.is_multisite ? selectedSiteId : null,
          title: caseNumber,
          description: formData.description || 'Schemalagd stationskontroll',
          status: 'Bokad',
          priority: formData.priority || 'normal',
          service_type: 'inspection' as const,
          pest_type: null,
          scheduled_start: formData.start_date,
          scheduled_end: formData.due_date,
          primary_technician_id: formData.primary_assignee_id,
          primary_technician_name: assigneeFields.primary_assignee_name,
          secondary_technician_id: formData.secondary_assignee_id || null,
          tertiary_technician_id: formData.tertiary_assignee_id || null,
          contact_person: formData.kontaktperson || contactFallback?.contact_person || null,
          contact_email: formData.e_post_kontaktperson || contactFallback?.contact_email || null,
          contact_phone: formData.telefon_kontaktperson || contactFallback?.contact_phone || null,
          address: formData.adress ? { formatted_address: formData.adress } : null,
          price: null,
          case_number: caseNumber,
          send_booking_confirmation: formData.skicka_bokningsbekraftelse === 'Ja',
          // Ärendemärkning (kunder med aktiverad ärendemärkning)
          work_order_number: (formData as any).work_order_number?.trim() || null,
          work_object: (formData as any).work_object?.trim() || null,
          room_number: (formData as any).room_number?.trim() || null,
          // Fakturamärkning - fältet visas i skapa-flödet men sparades
          // tidigare bara för business_cases; på cases heter kolumnen
          // invoice_marking (blir Er referens på merförsäljningsfakturan)
          invoice_marking: formData.markning_faktura?.trim() || null
        };

        // Skapa case
        const { data: createdCase, error: caseError } = await supabase
          .from('cases')
          .insert([caseData])
          .select('id')
          .single();

        if (caseError) throw caseError;
        avtalslageCaseId = createdCase?.id ?? null;

        // Räkna stationer för denna kund
        const [outdoorResult, indoorResult] = await Promise.all([
          supabase
            .from('equipment_placements')
            .select('id', { count: 'exact' })
            .eq('customer_id', actualCustomerId!)
            .eq('status', 'active'),
          supabase
            .from('indoor_stations')
            .select('id, floor_plan_id', { count: 'exact' })
            .eq('status', 'active')
            .in('floor_plan_id',
              (await supabase
                .from('floor_plans')
                .select('id')
                .eq('customer_id', actualCustomerId!)
              ).data?.map(fp => fp.id) || []
            )
        ]);

        const outdoorCount = outdoorResult.count || 0;
        const indoorCount = indoorResult.count || 0;

        // Sessionen ska bära SAMMA avtal som ärendet. Tidigare slog den upp
        // avtalet på nytt, vilket kunde ge ett annat än det valda när kunden
        // har flera gällande avtal.
        const sessionData = {
          case_id: createdCase?.id,
          customer_id: actualCustomerId!,
          contract_id: persistedContractId ?? null,
          technician_id: formData.primary_assignee_id,
          scheduled_at: formData.start_date,
          scheduled_end: formData.due_date || null,
          status: 'scheduled' as const,
          total_outdoor_stations: outdoorCount,
          total_indoor_stations: indoorCount,
          notes: formData.description || null
        };

        const { error: sessionError } = await supabase
          .from('station_inspection_sessions')
          .insert([sessionData]);

        if (sessionError) {
          console.error('Varning: Kunde inte skapa inspektionssession:', sessionError);
          // Fortsätt ändå - ärendet är skapat
        }

        toast.success(`Stationskontroll inbokad för ${customerName}!`);

      } else if (caseType === 'establishment') {
        actualCustomerId = selectedContractCustomer;
        if (customer?.is_multisite && selectedSiteId) {
          actualCustomerId = selectedSiteId;
        }

        const customerForTitle = selectedSiteId
          ? contractCustomers.find(c => c.id === selectedSiteId)
          : customer;
        const customerName = customerForTitle?.company_name || 'Okänd kund';

        const { data: createdEstablishment, error } = await supabase.from('cases').insert([{
          customer_id: actualCustomerId!,
          contract_id: persistedContractId ?? null,
          ...partFieldsFor(actualCustomerId),
          site_id: customer?.is_multisite ? selectedSiteId : null,
          title: caseNumber,
          description: formData.description || null,
          status: 'Bokad',
          service_type: 'establishment' as const,
          scheduled_start: formData.start_date,
          scheduled_end: formData.due_date,
          primary_technician_id: formData.primary_assignee_id || null,
          primary_technician_name: assigneeFields.primary_assignee_name,
          secondary_technician_id: formData.secondary_assignee_id || null,
          tertiary_technician_id: formData.tertiary_assignee_id || null,
          contact_person: formData.kontaktperson || contactFallback?.contact_person || null,
          contact_email: formData.e_post_kontaktperson || contactFallback?.contact_email || null,
          contact_phone: formData.telefon_kontaktperson || contactFallback?.contact_phone || null,
          address: formData.adress ? { formatted_address: formData.adress } : null,
          case_number: caseNumber,
          service_id: serviceId || null,
          send_booking_confirmation: formData.skicka_bokningsbekraftelse === 'Ja',
          invoice_marking: formData.markning_faktura?.trim() || null,
          // Ärendemärkning — etableringar omfattas nu av samma krav som avtalsärenden
          work_order_number: (formData as any).work_order_number?.trim() || null,
          work_object: (formData as any).work_object?.trim() || null,
          room_number: (formData as any).room_number?.trim() || null,
        }]).select('id').single();
        if (error) throw error;
        avtalslageCaseId = createdEstablishment?.id ?? null;

        // Inga fakturarader kopieras från avtalet (beslut 2026-09-04). En
        // etablering är en del av avtalet och premien styrs av avtalskartan;
        // avtalets § 4-rader på ärendet fakturerades som merförsäljning vid
        // "Färdig med etablering" (HSB Tallen INV-202609-0317, Kiab Fortnox 889).
        // Vad som ska etableras skrivs i beskrivningen till teknikern.
        // Etableringskostnad 0 kr auto-skapas av tjänsteväljaren, tilläggs-
        // stationer får sin egen rad från utplaceringsflödet.

        toast.success(`Etablering inbokad för ${customerName}!`);

      } else if (caseType === 'rondering') {
        // Rondering Trafikkontoret: customer_id = vald region (selectedSiteId)
        const regionCustomerId = selectedSiteId!;
        const regionCustomer = contractCustomers.find(c => c.id === regionCustomerId);
        const customerName = regionCustomer?.company_name || 'Okänd region';

        const { data: createdRondering, error } = await supabase.from('cases').insert([{
          customer_id: regionCustomerId,
          site_id: regionCustomerId,
          contract_id: persistedContractId,
          ...partFieldsFor(regionCustomerId),
          title: caseNumber,
          description: formData.description || null,
          status: 'Bokad',
          service_type: 'rondering_trafikkontoret',
          scheduled_start: formData.start_date,
          scheduled_end: formData.due_date,
          primary_technician_id: formData.primary_assignee_id || null,
          primary_technician_name: assigneeFields.primary_assignee_name,
          secondary_technician_id: formData.secondary_assignee_id || null,
          tertiary_technician_id: formData.tertiary_assignee_id || null,
          contact_person: formData.kontaktperson || customer?.contact_person || null,
          contact_email: formData.e_post_kontaktperson || customer?.contact_email || null,
          contact_phone: formData.telefon_kontaktperson || customer?.contact_phone || null,
          case_number: caseNumber,
          service_id: serviceId || null,
        }]).select('id').single();
        if (error) throw error;
        avtalslageCaseId = createdRondering?.id ?? null;

        toast.success(`Rondering inbokad för ${customerName}!`);

      } else if (caseType === 'egenkontroll') {
        // Egenkontroll Trafikkontoret: customer_id = vald region (selectedSiteId)
        const regionCustomerId = selectedSiteId!;
        const regionCustomer = contractCustomers.find(c => c.id === regionCustomerId);
        const customerName = regionCustomer?.company_name || 'Okänd region';

        const { data: createdEgenkontroll, error } = await supabase.from('cases').insert([{
          customer_id: regionCustomerId,
          site_id: regionCustomerId,
          contract_id: persistedContractId,
          ...partFieldsFor(regionCustomerId),
          title: caseNumber,
          description: formData.description || null,
          status: 'Bokad',
          service_type: 'egenkontroll_trafikkontoret',
          scheduled_start: formData.start_date,
          scheduled_end: formData.due_date,
          primary_technician_id: formData.primary_assignee_id || null,
          primary_technician_name: assigneeFields.primary_assignee_name,
          secondary_technician_id: formData.secondary_assignee_id || null,
          tertiary_technician_id: formData.tertiary_assignee_id || null,
          contact_person: formData.kontaktperson || customer?.contact_person || null,
          contact_email: formData.e_post_kontaktperson || customer?.contact_email || null,
          contact_phone: formData.telefon_kontaktperson || customer?.contact_phone || null,
          case_number: caseNumber,
          service_id: serviceId || null,
        }]).select('id').single();
        if (error) throw error;
        avtalslageCaseId = createdEgenkontroll?.id ?? null;

        toast.success(`Egenkontroll inbokad för ${customerName}!`);

      } else if (caseType === 'contract') {
        // Hantera avtalskundärenden
        // Om multisite, använd sitens customer_id istället för huvudkundens
        actualCustomerId = selectedContractCustomer;
        if (customer?.is_multisite && selectedSiteId) {
          // selectedSiteId är faktiskt customer_id för siten från SiteSelector
          actualCustomerId = selectedSiteId;
        }

        // Hämta kundnamn för titeln (site eller huvudkund)
        const customerForTitle = selectedSiteId
          ? contractCustomers.find(c => c.id === selectedSiteId)
          : customer;
        const customerName = customerForTitle?.company_name || 'Okänd kund';

        const caseData = {
          customer_id: actualCustomerId, // Använd rätt customer_id (site eller huvudkund)
          contract_id: persistedContractId,
          ...partFieldsFor(actualCustomerId),
          site_id: customer?.is_multisite ? selectedSiteId : null,
          title: caseNumber,
          description: formData.description || '',
          status: 'Bokad', // Korrekt svensk status som används i systemet
          priority: formData.priority || 'normal',
          // Bokar vi in en befintlig kundförfrågan ska kundens egen ärendetyp
          // stå kvar — annars byter ärendet typ mitt i flödet och etablerings-
          // respektive inspektionsärenden tappar sin klassificering.
          service_type: ((initialCaseData as any)?.service_type || 'routine') as any,
          pest_type: selectedService?.name || formData.skadedjur || null,
          service_id: serviceId || null,
          scheduled_start: formData.start_date,
          scheduled_end: formData.due_date,
          primary_technician_id: formData.primary_assignee_id,
          primary_technician_name: assigneeFields.primary_assignee_name,
          contact_person: formData.kontaktperson || contactFallback?.contact_person || null,
          contact_email: formData.e_post_kontaktperson || contactFallback?.contact_email || null,
          contact_phone: formData.telefon_kontaktperson || contactFallback?.contact_phone || null,
          address: formData.adress ? { formatted_address: formData.adress } : null,
          price: formData.pris || null,
          case_number: caseNumber,
          // Ärendemärkning (kunder med aktiverad ärendemärkning)
          work_order_number: (formData as any).work_order_number?.trim() || null,
          work_object: (formData as any).work_object?.trim() || null,
          room_number: (formData as any).room_number?.trim() || null,
          // Fakturamärkning (Er referens på merförsäljningsfakturan)
          invoice_marking: formData.markning_faktura?.trim() || null
        };

        let createdCaseId: string | null = null;
        if (initialCaseData && initialCaseData.case_type === 'contract') {
          // Uppdatera befintligt avtalskundärende
          const { error } = await supabase.from('cases').update(caseData).eq('id', initialCaseData.id);
          if (error) throw error;
          createdCaseId = initialCaseData.id;
        } else {
          // Skapa nytt avtalskundärende
          const { data, error } = await supabase.from('cases').insert([caseData]).select('id').single();
          if (error) throw error;
          createdCaseId = data?.id || null;
        }

        // Ladda upp valda bilder om det finns några
        if (createdCaseId && selectedImages.length > 0) {
          const { success, failed } = await uploadSelectedImages(selectedImages, createdCaseId, 'contract');
          if (success > 0) {
            toast.success(`${success} bild${success > 1 ? 'er' : ''} uppladdade`);
          }
          if (failed > 0) {
            toast.error(`${failed} bild${failed > 1 ? 'er' : ''} kunde inte laddas upp`);
          }
        }

        finalCaseId = createdCaseId;
        finalCaseType = 'contract';
        toast.success(`Ärende ${caseNumber} har bokats in!`);
      } else {
        // Hantera ClickUp-ärenden (private/business)
        const tableName = caseType === 'private' ? 'private_cases' : 'business_cases';
        let createdClickUpCaseId: string | null = null;

        // Fas 13b/14: strippa JS-only-attribut som inte finns som kolumner i
        // private_cases / business_cases.
        // - case_type: flagga för tabellrouting
        // - service: nästlat join-objekt från CoordinatorSchedule:s select
        //   (`service:services!service_id(name)`)
        // oneflow_contract_id ÄR riktig kolumn nu — sparas naturligt via spread.
        const {
          case_type: _stripCaseType,
          service: _stripServiceJoin,
          ...cleanFormData
        } = formData as any;

        if (initialCaseData && initialCaseData.case_type !== 'contract') {
          const { error } = await supabase.from(tableName).update({
            ...cleanFormData,
            ...assigneeFields,
            title: caseNumber,
            service_id: serviceId || null,
            skadedjur: selectedService?.name || formData.skadedjur || null,
          }).eq('id', initialCaseData.id);
          if (error) throw error;
          createdClickUpCaseId = initialCaseData.id;
          toast.success(`Ärende ${caseNumber} har bokats in!`);
        } else {
          const { data, error } = await supabase.from(tableName).insert([{
            ...cleanFormData,
            ...assigneeFields,
            title: caseNumber,
            case_number: caseNumber,
            status: 'Bokad',
            service_id: serviceId || null,
            skadedjur: selectedService?.name || formData.skadedjur || null,
          }]).select('id');
          if (error) throw error;
          createdClickUpCaseId = data?.[0]?.id || null;
          toast.success('Ärendet har skapats!');
        }

        // Ladda upp valda bilder om det finns några
        if (createdClickUpCaseId && selectedImages.length > 0) {
          const { success, failed } = await uploadSelectedImages(selectedImages, createdClickUpCaseId, caseType);
          if (success > 0) {
            toast.success(`${success} bild${success > 1 ? 'er' : ''} uppladdade`);
          }
          if (failed > 0) {
            toast.error(`${failed} bild${failed > 1 ? 'er' : ''} kunde inte laddas upp`);
          }
        }
        finalCaseId = createdClickUpCaseId;
        finalCaseType = caseType === 'business' ? 'business' : 'private';
      }

      // Avtalsläge: stationskontroll och etablering får förfrågans bilder (avtalsärenden laddar
      // upp sina ovan) och rapporteras till den som öppnade modalen.
      const avtalslage = !!allowedCaseTypes && allowedCaseTypes.length > 0;
      if (avtalslage && avtalslageCaseId && selectedImages.length > 0) {
        const { success, failed } = await uploadSelectedImages(selectedImages, avtalslageCaseId, 'contract');
        if (success > 0) toast.success(`${success} bild${success > 1 ? 'er' : ''} uppladdade`);
        if (failed > 0) toast.error(`${failed} bild${failed > 1 ? 'er' : ''} kunde inte laddas upp`);
      }

      // Den som öppnade modalen (t.ex. Leads (Webb)) får veta vilket nytt ärende som skapades
      if (onCaseCreated && finalCaseId && !initialCaseData?.id) {
        try {
          await onCaseCreated(finalCaseId, finalCaseType);
        } catch (callbackError) {
          console.error('onCaseCreated misslyckades:', callbackError);
        }
      } else if (onCaseCreated && avtalslageCaseId && !initialCaseData?.id) {
        // Stationskontroll, etablering, rondering och egenkontroll (cases-tabellen)
        try {
          await onCaseCreated(avtalslageCaseId, 'contract');
        } catch (callbackError) {
          console.error('onCaseCreated misslyckades:', callbackError);
        }
      }

      // Spara draft-items för nya ärenden (ej befintliga ärenden – deras items är redan sparade live)
      if (draftBillingItems.length > 0 && finalCaseId && !initialCaseData?.id) {
        try {
          // Utkastet skapades innan kunden var vald, så artiklarna saknar kundpris.
          // Slå upp kundens prislista nu så avtalade artikelpriser följer med in.
          const draftArticlePrices = actualCustomerId
            ? await PriceListService.getCustomerArticlePrices(actualCustomerId).catch(() => ({} as Awaited<ReturnType<typeof PriceListService.getCustomerArticlePrices>>))
            : ({} as Awaited<ReturnType<typeof PriceListService.getCustomerArticlePrices>>)
          const customerUnitPriceFor = (it: CaseBillingItemWithRelations): number | null => {
            if (it.customer_unit_price != null) return it.customer_unit_price
            if (!it.article_id) return null
            const cp = draftArticlePrices[it.article_id]
            if (!cp) return null
            const isDosage = !!(it.article?.is_dosage_product && it.article?.total_content && it.article?.dosage_unit)
            const base = !isDosage && cp.quantity_tiers && cp.quantity_tiers.length > 0
              ? resolveTieredPrice(it.quantity, cp.quantity_tiers)
              : cp.custom_price
            return isDosage
              ? Math.round(calculatePricePerDosageUnit(base, it.article!.total_content!) * 100) / 100
              : base
          }
          // ROT/RUT-arbetsrader pekar på sin tjänsterads LOKALA id
          // (labor_for_item_id). Tjänsteraderna skapas först och får nya id:n,
          // arbetsraderna sist med kopplingen omskriven till det nya id:t.
          const draftIdMap = new Map<string, string>()
          const orderedDraftItems = [
            ...draftBillingItems.filter(i => !i.labor_for_item_id),
            ...draftBillingItems.filter(i => !!i.labor_for_item_id),
          ]
          for (const item of orderedDraftItems) {
            let createdItem: { id: string } | null = null
            if (item.item_type === 'service' && item.service_id) {
              createdItem = await CaseBillingService.addServiceToCase({
                case_id: finalCaseId,
                case_type: finalCaseType,
                customer_id: actualCustomerId || undefined,
                service_id: item.service_id,
                service_code: item.service_code || undefined,
                service_name: item.service_name || item.article_name,
                quantity: item.quantity,
                unit_price: item.unit_price,
                discount_percent: item.discount_percent || 0,
                vat_rate: item.vat_rate || 25,
                rot_rut_type: item.rot_rut_type ?? null,
                fastighetsbeteckning: item.rot_rut_type ? (item.fastighetsbeteckning ?? null) : null,
                labor_for_item_id: item.labor_for_item_id ? (draftIdMap.get(item.labor_for_item_id) ?? null) : null,
              })
            } else if (item.article_id) {
              createdItem = await CaseBillingService.addArticleToCase({
                case_id: finalCaseId,
                case_type: finalCaseType,
                customer_id: actualCustomerId || undefined,
                article_id: item.article_id,
                article_code: item.article_code || undefined,
                article_name: item.article_name,
                quantity: item.quantity,
                unit_price: item.unit_price,
                discount_percent: item.discount_percent || 0,
                vat_rate: item.vat_rate || 25,
                price_source: item.price_source,
                customer_unit_price: customerUnitPriceFor(item),
              })
            }
            if (createdItem) draftIdMap.set(item.id, createdItem.id)
            // Rabattmotivering från draft-läget följer med raden in i DB
            if (createdItem && (item.discount_percent || 0) > 0 && item.discount_motivation?.trim()) {
              await CaseBillingService.setDiscountMotivation(createdItem.id, item.discount_motivation)
            }
          }
          toast.success(`${draftBillingItems.length} rad${draftBillingItems.length > 1 ? 'er' : ''} tillagda`)
        } catch {
          toast.error('Kunde inte spara tjänster/artiklar')
        }
      }

      // Skicka SMS bokningsbekräftelse om valt
      if (formData.skicka_bokningsbekraftelse && formData.skicka_bokningsbekraftelse !== 'Nej') {
        const phoneNumber = formData.telefon_kontaktperson || contactFallback?.contact_phone
        if (phoneNumber) {
          const templateSlug = formData.skicka_bokningsbekraftelse.includes('Tidsspann')
            ? 'booking_timespan'
            : 'booking_first_time'

          const startDate = formData.start_date ? new Date(formData.start_date) : null
          const endDate = formData.due_date ? new Date(formData.due_date) : null
          const primaryTech = technicians.find(t => t.id === formData.primary_assignee_id)

          const fullName = formData.kontaktperson || contactFallback?.contact_person || customer?.company_name || ''
          const nameParts = fullName.trim().split(/\s+/)

          const variables: Record<string, string> = {
            kundnamn: fullName,
            fornamn: nameParts[0] || '',
            efternamn: nameParts.slice(1).join(' ') || '',
            adress: formData.adress || '',
            skadedjur: selectedService?.name || formData.skadedjur || '',
            tekniker: primaryTech?.name || '',
          }
          if (startDate) {
            variables.datum = startDate.toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' })
            variables.tid = startDate.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
            variables.starttid = startDate.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
          }
          if (endDate) {
            variables.sluttid = endDate.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
          }

          try {
            const smsRes = await fetch('/api/send-sms', {
              method: 'POST',
              headers: await getAuthHeaders(),
              body: JSON.stringify({ to: phoneNumber, templateSlug, variables })
            })
            if (smsRes.ok) {
              toast.success('Bokningsbekräftelse skickad via SMS')
            } else {
              toast.error('Kunde inte skicka SMS-bekräftelse')
            }
          } catch {
            toast.error('Kunde inte skicka SMS-bekräftelse')
          }
        }
      }

      setSubmitted(true);
      // Vänta in onSuccess (t.ex. fetchData i CoordinatorSchedule) innan
      // modalen stängs. Annars hinner inte schemats allCases-state uppdateras
      // före användaren klickar in på ärendet → stale data i EditCaseModal.
      setTimeout(async () => {
        await Promise.resolve(onSuccess());
        onClose();
      }, 1500);
    } catch (err: any) {
      if (isPaymentBlockError(err)) {
        setError(paymentBlockErrorText(err));
        toast.error('Kunden har betalningsspärr. Ärendet skapades inte.');
        return;
      }
      setError(`Fel: ${err.message}`);
      toast.error('Kunde inte spara ärendet.');
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (isoString: string) => new Date(isoString).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });

  if (submitted) {
    return (
      <Modal isOpen={isOpen} onClose={() => {}} title="Klart!" size="md" preventClose={true}>
        <div className="p-8 text-center"><Icon name="station.klar" className="w-16 h-16 text-green-500 mx-auto mb-4" /></div>
      </Modal>
    );
  }

  const footer = step === 'form' ? (
    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-4 py-2.5 border-t border-slate-700/50">
      <Button type="button" variant="secondary" onClick={onClose} disabled={loading} className="w-full sm:w-auto">Avbryt</Button>
      <Button type="submit" form="create-case-form" loading={loading} disabled={loading || paymentBlock.blocked} className="w-full sm:w-auto">
        <Icon name="station.klar" className="w-4 h-4 mr-1.5" />
        {initialCaseData ? 'Boka In Ärende' : 'Skapa & Boka Ärende'}
      </Button>
    </div>
  ) : null;
  

  // Dynamisk titel för modalen
  const getModalTitle = () => {
    if (titleOverride) return titleOverride;
    if (initialCaseData) return `Boka in: ${initialCaseData.title}`;
    if (step === 'selectType') return 'Välj ärendetyp';
    switch (caseType) {
      case 'private': return 'Nytt ärende: Engångsjobb Privatperson';
      case 'business': return 'Nytt ärende: Engångsjobb Företag';
      case 'contract': return 'Nytt ärende: Extrabesök Avtalskund';
      case 'inspection': return 'Ny stationskontroll';
      case 'establishment': return 'Ny etablering';
      case 'rondering': return 'Ny rondering: Trafikkontoret';
      case 'egenkontroll': return 'Nytt egenkontrollärende';
      default: return 'Nytt ärende';
    }
  };

  // Dynamisk storlek för modalen
  const getModalSize = () => {
    if (step === 'selectType') return 'max-w-2xl'; // Smalare för typval
    // Alla ärendetyper med tvåkolumnslayout behöver full bredd
    return 'max-w-4xl';
  };

  return (
      <Modal isOpen={isOpen} onClose={onClose} title={getModalTitle()} size={`w-full sm:w-[95%] ${getModalSize()}`} preventClose={loading} footer={footer} usePortal={true}>
        <div className="p-4 max-h-[80vh] overflow-y-auto">
          {step === 'selectType' && !initialCaseData && allowedCaseTypes && allowedCaseTypes.length > 0 && (
              <div className="space-y-3">
                <p className="text-sm text-slate-400">Kunden är befintlig avtalskund. Välj vilken typ av ärende det gäller.</p>
                <div className="flex flex-col md:flex-row gap-3">
                  {allowedCaseTypes.includes('contract') && (
                    <button type="button" onClick={() => selectCaseType('contract')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-emerald-500/30 cursor-pointer">
                      <Icon name="bokning.extrabesok" className="w-6 h-6 mx-auto mb-1.5 text-emerald-400" />
                      <h3 className="text-sm font-semibold">Extrabesök Avtalskund</h3>
                      <p className="text-xs text-slate-400 mt-1">Enstaka tjänst utöver avtalet</p>
                    </button>
                  )}
                  {allowedCaseTypes.includes('inspection') && (
                    <button type="button" onClick={() => selectCaseType('inspection')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-cyan-500/30 cursor-pointer">
                      <Icon name="arende.station" className="w-6 h-6 mx-auto mb-1.5 text-cyan-400" />
                      <h3 className="text-sm font-semibold">Stationskontroll Avtalskund</h3>
                      <p className="text-xs text-slate-400 mt-1">Enstaka kontroll av stationerna</p>
                    </button>
                  )}
                  {allowedCaseTypes.includes('establishment') && (
                    <button type="button" onClick={() => selectCaseType('establishment')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-lime-500/30 cursor-pointer">
                      <Icon name="bokning.etablering" className="w-6 h-6 mx-auto mb-1.5 text-lime-400" />
                      <h3 className="text-sm font-semibold">Etablering Avtalskund</h3>
                      <p className="text-xs text-slate-400 mt-1">Utplacering av stationer</p>
                    </button>
                  )}
                </div>
              </div>
          )}
          {step === 'selectType' && !initialCaseData && !(allowedCaseTypes && allowedCaseTypes.length > 0) && (
              <div className="space-y-3">
                {/* Rad 1: Engångsärenden */}
                <div className="flex flex-col md:flex-row gap-3">
                  <button type="button" onClick={() => selectCaseType('private')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer">
                    <Icon name="arende.privat" className="w-6 h-6 mx-auto mb-1.5 text-blue-400" />
                    <h3 className="text-sm font-semibold">Engångsjobb Privatperson</h3>
                    <p className="text-xs text-slate-400 mt-1">Faktureras separat - ROT/RUT</p>
                  </button>
                  <button type="button" onClick={() => selectCaseType('business')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer">
                    <Icon name="allman.foretag" className="w-6 h-6 mx-auto mb-1.5 text-green-400" />
                    <h3 className="text-sm font-semibold">Engångsjobb Företag</h3>
                    <p className="text-xs text-slate-400 mt-1">Faktureras separat</p>
                  </button>
                </div>

                {/* Rad 2: Avtalskundrelaterade ärenden */}
                <div className="pt-2 border-t border-slate-700">
                  <p className="text-xs text-slate-500 mb-2 uppercase tracking-wider">Avtalskunder</p>
                  <div className="flex flex-col md:flex-row gap-3">
                    <button type="button" onClick={() => selectCaseType('contract')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-emerald-500/30 cursor-pointer">
                      <Icon name="bokning.extrabesok" className="w-6 h-6 mx-auto mb-1.5 text-emerald-400" />
                      <h3 className="text-sm font-semibold">Extrabesök Avtalskund</h3>
                      <p className="text-xs text-slate-400 mt-1">Enstaka tjänst utöver avtalet - merförsäljning</p>
                      {contractCustomers.length > 0 && (
                        <p className="text-xs text-emerald-400 mt-1">{contractCustomers.length} kunder</p>
                      )}
                    </button>
                    <button type="button" onClick={() => selectCaseType('inspection')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-cyan-500/30 cursor-pointer">
                      <Icon name="arende.station" className="w-6 h-6 mx-auto mb-1.5 text-cyan-400" />
                      <h3 className="text-sm font-semibold">Stationskontroll Avtalskund</h3>
                      <p className="text-xs text-slate-400 mt-1">Enstaka kontroll - återkommande läggs i Rondering & Schema</p>
                      {contractCustomers.length > 0 && (
                        <p className="text-xs text-cyan-400 mt-1">{contractCustomers.length} kunder</p>
                      )}
                    </button>
                    <button type="button" onClick={() => selectCaseType('establishment')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-lime-500/30 cursor-pointer">
                      <Icon name="bokning.etablering" className="w-6 h-6 mx-auto mb-1.5 text-lime-400" />
                      <h3 className="text-sm font-semibold">Etablering Avtalskund</h3>
                      <p className="text-xs text-slate-400 mt-1">Utplacering av stationer vid avtalsstart</p>
                      {contractCustomers.length > 0 && (
                        <p className="text-xs text-lime-400 mt-1">{contractCustomers.length} kunder</p>
                      )}
                    </button>
                    <button type="button" onClick={() => selectCaseType('rondering')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-sky-500/30 cursor-pointer">
                      <Icon name="arende.rondering" className="w-6 h-6 mx-auto mb-1.5 text-sky-400" />
                      <h3 className="text-sm font-semibold">Rondering Trafikkontoret</h3>
                      <p className="text-xs text-slate-400 mt-1">Egenkontrollprogram</p>
                    </button>
                    <button type="button" onClick={() => selectCaseType('egenkontroll')} className="flex-1 p-3 text-center rounded-xl bg-slate-800 hover:bg-slate-700 transition-colors border-2 border-emerald-500/30 cursor-pointer">
                      <Icon name="rapport.bedomning" className="w-6 h-6 mx-auto mb-1.5 text-emerald-400" />
                      <h3 className="text-sm font-semibold">Egenkontroll</h3>
                      <p className="text-xs text-slate-400 mt-1">Stationsgranskning TK</p>
                    </button>
                  </div>
                </div>
              </div>
          )}
          {step === 'form' && (
            <form id="create-case-form" onSubmit={handleSubmit} className="space-y-3">
              {!initialCaseData && !initialCaseType && (
                <Button type="button" variant="ghost" size="sm" onClick={handleReset} className="flex items-center gap-2 text-slate-400 hover:text-white -ml-2"><Icon name="rapport.tillbaka" className="w-4 h-4" /> Byt kundtyp</Button>
              )}
              {bookingNotice}
              <PaymentBlockNotice
                status={paymentBlock}
                variant="stop"
                customerBasePath={customerRecordBasePath(typeof window !== 'undefined' ? window.location.pathname : '')}
              />
              {error && (<div className="bg-red-500/20 border border-red-500/40 p-3 rounded-xl flex items-center gap-3"><Icon name="rapport.avvikelse" className="w-4 h-4 text-red-400 flex-shrink-0" /><p className="text-sm text-red-400">{error}</p></div>)}

              {/* Engångsjobb hos en avtalskund: föreslå Extrabesök Avtalskund */}
              {contractMatch && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-start gap-2.5 flex-1 min-w-0">
                    <Icon name="rapport.avvikelse" className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-amber-300">{contractMatch.customer.company_name} har avtal med oss</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {contractMatch.reason === 'orgnr' ? 'Samma organisationsnummer. ' : contractMatch.reason === 'adress' ? 'Samma adress. ' : 'Samma namn. '}
                        Arbete hos en avtalskund som inte ingår i avtalet ska vara Extrabesök Avtalskund.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button type="button" onClick={() => setDismissedContractMatchId(contractMatch.customer.id)} className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-white transition-colors">
                      Det är ett engångsjobb
                    </button>
                    <Button type="button" variant="primary" size="sm" onClick={() => switchToContractVisit(contractMatch)}>
                      Byt till Extrabesök
                    </Button>
                  </div>
                </div>
              )}

              {/* Avtalskund-väljare (för contract, inspection, establishment, rondering) — sökbar dropdown */}
              {(caseType === 'contract' || caseType === 'inspection' || caseType === 'establishment' || caseType === 'rondering' || caseType === 'egenkontroll') && (
                <div className={`p-3 ${caseType === 'inspection' ? 'bg-cyan-500/10 border-cyan-500/30' : caseType === 'establishment' ? 'bg-lime-500/10 border-lime-500/30' : (caseType === 'rondering' || caseType === 'egenkontroll') ? 'bg-sky-500/10 border-sky-500/30' : 'bg-emerald-500/10 border-emerald-500/30'} border rounded-xl`}>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    {caseType === 'inspection' ? 'Välj kund med stationer *' : caseType === 'establishment' ? 'Välj avtalskund (nyetablering) *' : (caseType === 'rondering' || caseType === 'egenkontroll') ? 'Välj regionalkund *' : 'Välj avtalskund *'}
                  </label>
                  <div ref={customerDropdownRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setCustomerDropdownOpen(!customerDropdownOpen)}
                      className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-left flex items-center justify-between transition-colors hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
                    >
                      {selectedContractCustomer ? (
                        <span className="text-white text-sm truncate">
                          {(() => {
                            const c = contractCustomers.find(c => c.id === selectedContractCustomer);
                            if (!c) return 'Laddar...';
                            return `${c.company_name}${c.customer_number ? ` (${c.customer_number})` : c.organization_number ? ` (${c.organization_number})` : ''}`;
                          })()}
                        </span>
                      ) : (
                        <span className="text-slate-500 text-sm">
                          {caseType === 'inspection' ? 'Sök och välj kund med stationer...' : caseType === 'establishment' ? 'Sök och välj avtalskund...' : caseType === 'rondering' ? 'Sök och välj regionalkund...' : 'Sök och välj kund...'}
                        </span>
                      )}
                      <Icon name="allman.chevron" className={`w-4 h-4 text-slate-400 transition-transform flex-shrink-0 ${customerDropdownOpen ? '-rotate-90' : 'rotate-90'}`} />
                    </button>

                    {customerDropdownOpen && (
                      <div className="absolute z-50 w-full mt-1 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
                        <div className="p-2 border-b border-slate-700">
                          <div className="relative">
                            <Icon name="allman.sok" className="absolute left-2.5 top-1/2 transform -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                            <input
                              type="text"
                              value={customerSearchTerm}
                              onChange={(e) => setCustomerSearchTerm(e.target.value)}
                              placeholder="Sök företagsnamn, kundnummer, org.nr..."
                              className="w-full pl-8 pr-3 py-1.5 bg-slate-700/50 border border-slate-600 rounded-lg text-white text-sm placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#20c58f]"
                              autoFocus
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                        </div>
                        <div className="max-h-60 overflow-y-auto">
                          {filteredContractCustomers.length === 0 ? (
                            <div className="px-3 py-4 text-center text-sm text-slate-500">
                              Inga kunder matchar sökningen
                            </div>
                          ) : (
                            filteredContractCustomers.map(customer => (
                              <button
                                key={customer.id}
                                type="button"
                                onClick={() => {
                                  setSelectedContractCustomer(customer.id);
                                  setSelectedSiteId(null);
                                  setCustomerDropdownOpen(false);
                                  setCustomerSearchTerm('');
                                }}
                                className={`w-full px-3 py-2 text-left hover:bg-slate-700/50 transition-colors flex items-center justify-between ${
                                  selectedContractCustomer === customer.id ? 'bg-[#20c58f]/10' : ''
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className={`text-sm font-medium truncate ${selectedContractCustomer === customer.id ? 'text-[#20c58f]' : 'text-white'}`}>{customer.company_name}</div>
                                  <div className="text-xs text-slate-400 truncate">
                                    {customer.customer_number && <span className="mr-2">#{customer.customer_number}</span>}
                                    {customer.organization_number && <span>Org: {customer.organization_number}</span>}
                                  </div>
                                </div>
                                {selectedContractCustomer === customer.id && (
                                  <Icon name="station.klar" className="w-4 h-4 text-[#20c58f] flex-shrink-0 ml-2" />
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  {caseType === 'inspection' && customersWithStations.size === 0 && (
                    <p className="text-xs text-amber-400 mt-1">
                      Inga kunder med etablerade stationer hittades.
                    </p>
                  )}
                </div>
              )}

              {/* Site-väljare för multisite-kunder (contract, inspection, establishment) */}
              {(caseType === 'contract' || caseType === 'inspection' || caseType === 'establishment') && selectedContractCustomer && (
                (() => {
                  const selectedCustomer = contractCustomers.find(c => c.id === selectedContractCustomer);
                  if (selectedCustomer?.is_multisite && selectedCustomer?.organization_id) {
                    return (
                      <div className="p-3 bg-purple-500/10 border border-purple-500/30 rounded-xl">
                        <label className="block text-xs font-medium text-slate-400 mb-1 flex items-center gap-1.5">
                          <Icon name="sok.kund-foretag" className="w-4 h-4 text-purple-400" />
                          Välj anläggning/site *
                        </label>
                        <SiteSelector
                          organizationId={selectedCustomer.organization_id}
                          value={selectedSiteId}
                          onChange={setSelectedSiteId}
                          required={true}
                          placeholder="Välj anläggning..."
                          className="w-full"
                        />
                        <p className="text-xs text-slate-500 mt-1">
                          Välj vilken anläggning {caseType === 'inspection' ? 'stationskontrollen' : 'ärendet'} gäller
                        </p>
                      </div>
                    );
                  }
                  return null;
                })()
              )}

              {/* Region-väljare för rondering/egenkontroll — regionalkunder är alltid multisite */}
              {(caseType === 'rondering' || caseType === 'egenkontroll') && selectedContractCustomer && (
                (() => {
                  const selectedCustomer = contractCustomers.find(c => c.id === selectedContractCustomer);
                  if (selectedCustomer?.organization_id) {
                    return (
                      <div className="p-3 bg-sky-500/10 border border-sky-500/30 rounded-xl">
                        <label className="block text-xs font-medium text-slate-400 mb-1 flex items-center gap-1.5">
                          <Icon name="rapport.karta" className="w-4 h-4 text-sky-400" />
                          Välj region *
                        </label>
                        <SiteSelector
                          organizationId={selectedCustomer.organization_id}
                          value={selectedSiteId}
                          onChange={setSelectedSiteId}
                          required={true}
                          placeholder="Välj region..."
                          className="w-full"
                        />
                        <p className="text-xs text-slate-500 mt-1">
                          Välj vilken region {caseType === 'egenkontroll' ? 'egenkontrollen' : 'ronderingen'} gäller
                        </p>
                      </div>
                    );
                  }
                  return null;
                })()
              )}

              {/* Avtalsväljare: visas bara när kunden täcks av flera gällande
                  avtal. För de allra flesta kunder med ett avtal är UI:t
                  oförändrat — komponenten renderar ingenting då. */}
              {(caseType === 'contract' || caseType === 'inspection' || caseType === 'establishment') &&
               selectedContractCustomer && (
                <ContractCandidateSelector
                  candidates={contractCandidates}
                  value={selectedContractId}
                  onChange={setSelectedContractId}
                />
              )}

              {/* Avtalskarta 2: delen som enheten ligger i och vad som ingår i avtalet */}
              {selectedPart && (caseType === 'contract' || caseType === 'inspection' || caseType === 'establishment') && (
                <p className="text-xs text-slate-400 -mt-1">
                  <span className="text-slate-200">
                    {[selectedPart.part.position ? `Pos. ${selectedPart.part.position}` : null, selectedPart.part.name]
                      .filter(Boolean)
                      .join(' ')}
                  </span>
                  {coveredServiceNames.length > 0 && <> · ingår: {coveredServiceNames.join(', ')}</>}
                </p>
              )}

              {/* Offertinnehåll (visas om ärendet har Oneflow-koppling) */}
              {offerDetails && (
                <div className="p-3 bg-[#20c58f]/5 border border-[#20c58f]/20 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setOfferExpanded(v => !v)}
                    className="flex items-center gap-2 w-full text-left"
                  >
                    <Icon name="dok.offert" className="w-4 h-4 text-[#20c58f]" />
                    <span className="text-sm font-semibold text-white flex-1">Offertinnehåll</span>
                    {offerDetails.total_value && (
                      <span className="text-xs font-medium text-[#20c58f] mr-2">
                        {offerDetails.total_value.toLocaleString('sv-SE')} kr
                      </span>
                    )}
                    <Icon name="allman.chevron" className={`w-4 h-4 text-slate-400 transition-transform ${offerExpanded ? '-rotate-90' : 'rotate-90'}`} />
                  </button>
                  {offerExpanded && (
                    <div className="mt-3 space-y-3">
                      {/* Produkter/tjänster */}
                      {offerDetails.selected_products && offerDetails.selected_products.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-slate-400 mb-1.5">Produkter / Tjänster</p>
                          <div className="space-y-1">
                            {offerDetails.selected_products.map((group: any, gi: number) =>
                              (group.products || [group]).map((product: any, pi: number) => (
                                <div key={`${gi}-${pi}`} className="flex items-center justify-between px-3 py-1.5 bg-slate-800/40 rounded text-xs">
                                  <span className="text-slate-200">
                                    {product.quantity?.amount > 1 ? `${product.quantity.amount}× ` : ''}
                                    {product.name || 'Produkt'}
                                  </span>
                                  {product.price_1?.amount?.amount && (
                                    <span className="text-slate-400">
                                      {parseFloat(product.price_1.amount.amount).toLocaleString('sv-SE')} kr
                                    </span>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                      {/* Avtalstext */}
                      {offerDetails.agreement_text && (
                        <div>
                          <p className="text-xs font-medium text-slate-400 mb-1">Avtalstext</p>
                          <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed bg-slate-800/30 rounded p-2">
                            {offerDetails.agreement_text}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STATIONSKONTROLL: Tvåkolumnslayout med bokningsassistent */}
              {caseType === 'inspection' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {/* Vänster kolumn: Intelligent bokning */}
                  <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-3">
                    <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                      <Icon name="allman.blixt" className="w-4 h-4 text-cyan-400" />Intelligent Bokning
                    </h3>

                    {/* Adress (hämtas från kund) */}
                    <AddressAutocomplete
                      label="Adress"
                      value={typeof formData.adress === 'string' ? formData.adress : ''}
                      onChange={handleAddressChange}
                      placeholder="Fullständig adress..."
                    />
                    {addressFromParent && <AddressInheritedHint />}

                    {/* Account Manager-info */}
                    {accountManagerName && (
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 rounded-lg border border-amber-500/20">
                        <Icon name="allman.stjarna" className="w-3 h-3 text-amber-400" />
                        <span className="text-xs text-slate-400">Account Manager:</span>
                        <span className="text-xs text-amber-300 font-medium">{accountManagerName}</span>
                      </div>
                    )}

                    {/* Sökparametrar för bokningsassistent */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">Hitta tider från:</label>
                        <DatePicker
                          selected={searchStartDate}
                          onChange={(date) => handleDateChange(date, 'searchStartDate')}
                          locale="sv"
                          dateFormat="yyyy-MM-dd"
                          placeholderText="Välj startdatum..."
                          isClearable
                          className="w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">Tidsåtgång</label>
                        <Select
                          value={String(timeSlotDuration)}
                          onChange={(v) => setTimeSlotDuration(Number(v))}
                          options={[
                            { value: '60', label: '1 timme' },
                            { value: '90', label: '1.5 timmar' },
                            { value: '120', label: '2 timmar' },
                            { value: '180', label: '3 timmar' },
                            { value: '240', label: '4 timmar' },
                          ]}
                        />
                      </div>
                    </div>

                    {/* Teknikerval för sökning */}
                    <div>
                      <h4 className="text-xs font-medium text-slate-400 mb-2 flex items-center gap-1.5">
                        <Icon name="bokning.team" className="w-3.5 h-3.5" /> Sök bland valda tekniker
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {technicians.map(tech => (
                          <label key={tech.id} className="flex items-center gap-2 p-2 rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer transition-colors">
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded bg-slate-900 border-slate-600 text-[#20c58f] focus:ring-[#20c58f]"
                              checked={selectedTechnicianIds.includes(tech.id)}
                              onChange={() => handleTechnicianSelectionChange(tech.id)}
                            />
                            <span className="text-sm text-white truncate">{tech.name}</span>
                              {tech.id === accountManagerTechId && (
                                <span className="flex items-center gap-0.5 text-[11px] font-semibold text-amber-400 shrink-0">
                                  <Icon name="allman.stjarna" className="w-3 h-3" />AM
                                </span>
                              )}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Hitta tider-knapp */}
                    <Button
                      type="button"
                      onClick={handleSuggestTime}
                      loading={suggestionLoading}
                      className="w-full"
                      variant="primary"
                      disabled={!selectedContractCustomer}
                    >
                      <Icon name="allman.blixt" className="w-4 h-4 mr-1.5" /> Hitta bästa tid & tekniker
                    </Button>

                    {!selectedContractCustomer && (
                      <p className="text-xs text-amber-400 text-center">Välj en kund först för att använda bokningsassistenten</p>
                    )}

                    {/* Laddningsindikator */}
                    {suggestionLoading && (
                      <div className="text-center py-4">
                        <LoadingSpinner text="Analyserar rutter och hittar optimala tider..." />
                      </div>
                    )}

                    {/* Bokningsförslag */}
                    {suggestions.length > 0 && (
                      <div className="pt-4 border-t border-slate-700">
                        <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                          <Icon name="bokning.forslag" className="w-4 h-4 text-cyan-400" />
                          Bokningsförslag ({suggestions.length} st)
                        </h4>
                        <div className="max-h-[40vh] overflow-y-auto pr-1 -mr-1">
                          <BookingSuggestionList
                            suggestions={suggestions}
                            onSelect={applySuggestion}
                            accountManagerTechId={accountManagerTechId}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Höger kolumn: Bokning & Detaljer */}
                  <div className="p-3 bg-cyan-500/5 border border-cyan-500/20 rounded-xl space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-cyan-500/20 flex items-center justify-center">
                        <Icon name="arende.station" className="w-4 h-4 text-cyan-400" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-white">Bokning & Detaljer</h3>
                        <p className="text-xs text-slate-400">Verifiera kundinfo och välj tid för avtalat servicebesök</p>
                      </div>
                    </div>

                    {/* Tjänst */}
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1">Tjänst</label>
                      <ServiceArticleSelector
                        groupId={serviceGroupId}
                        serviceId={serviceId}
                        onGroupChange={(gid) => setServiceGroupId(gid)}
                        onServiceChange={(sid, svc) => { setServiceId(sid); setSelectedService(svc); }}
                        bookingOnly
                      />
                    </div>

                    {/* Kund & Kontakt */}
                    <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                        <Icon name="rapport.person" className="w-3.5 h-3.5" /> Kund & Kontakt
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Input
                          label="Kontaktperson"
                          name="kontaktperson"
                          value={formData.kontaktperson || ''}
                          onChange={handleChange}
                        />
                        <Input
                          label="Telefonnummer"
                          name="telefon_kontaktperson"
                          value={formData.telefon_kontaktperson || ''}
                          onChange={handleChange}
                        />
                      </div>
                      <Input
                        type="email"
                        label="E-post Kontaktperson"
                        name="e_post_kontaktperson"
                        value={formData.e_post_kontaktperson || ''}
                        onChange={handleChange}
                      />
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Input
                          label="Organisationsnummer"
                          name="org_nr"
                          value={formData.org_nr || ''}
                          onChange={handleChange}
                        />
                        <Input
                          label="Beställare"
                          name="bestallare"
                          value={formData.bestallare || ''}
                          onChange={handleChange}
                        />
                      </div>
                      {(workOrderNumberRequired || workObjectRequired || roomNumberRequired) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {workOrderNumberRequired && (
                            <Input
                              label="Arbetsorder nr *"
                              name="work_order_number"
                              value={(formData as any).work_order_number || ''}
                              onChange={handleChange}
                              required
                            />
                          )}
                          {workObjectRequired && (
                            <Input
                              label="Objekt *"
                              name="work_object"
                              value={(formData as any).work_object || ''}
                              onChange={handleChange}
                              required
                            />
                          )}
                          {roomNumberRequired && (
                            <RoomNumberFields
                              value={(formData as any).room_number || ''}
                              onChange={(v) => handleChange({ target: { name: 'room_number', value: v } } as React.ChangeEvent<HTMLInputElement>)}
                              required
                            />
                          )}
                        </div>
                      )}
                    </div>

                    {/* Bokning & Team */}
                    <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                        <Icon name="bokning.team" className="w-3.5 h-3.5" /> Bokning & Team
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1">Starttid *</label>
                          <DatePicker
                            selected={formData.start_date ? new Date(formData.start_date) : null}
                            onChange={(date) => handleDateChange(date, 'start_date')}
                            locale="sv"
                            showTimeSelect
                            timeFormat="HH:mm"
                            timeIntervals={15}
                            dateFormat="yyyy-MM-dd HH:mm"
                            timeCaption="Tid"
                            placeholderText="Välj starttid..."
                            isClearable
                            required
                            className="w-full"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1">Sluttid *</label>
                          <DatePicker
                            selected={formData.due_date ? new Date(formData.due_date) : null}
                            onChange={(date) => handleDateChange(date, 'due_date')}
                            locale="sv"
                            showTimeSelect
                            timeFormat="HH:mm"
                            timeIntervals={15}
                            dateFormat="yyyy-MM-dd HH:mm"
                            timeCaption="Tid"
                            placeholderText="Välj sluttid..."
                            minDate={formData.start_date ? new Date(formData.start_date) : undefined}
                            isClearable
                            required
                            className="w-full"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">Ansvarig tekniker *</label>
                        <Select
                          value={formData.primary_assignee_id || ''}
                          onChange={(v) => setFormData(prev => ({ ...prev, primary_assignee_id: v }))}
                          placeholder="Välj tekniker..."
                          options={technicians.map(t => ({ value: t.id, label: t.name }))}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">Extra tekniker (valfri)</label>
                        <Select
                          value={formData.secondary_assignee_id || ''}
                          onChange={(v) => setFormData(prev => ({ ...prev, secondary_assignee_id: v }))}
                          placeholder="Ingen vald"
                          options={[
                            { value: '', label: 'Ingen vald' },
                            ...technicians.filter(t => t.id !== formData.primary_assignee_id && t.id !== formData.tertiary_assignee_id).map(t => ({ value: t.id, label: t.name })),
                          ]}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">Extra tekniker 2 (valfri)</label>
                        <Select
                          value={formData.tertiary_assignee_id || ''}
                          onChange={(v) => setFormData(prev => ({ ...prev, tertiary_assignee_id: v }))}
                          placeholder="Ingen vald"
                          options={[
                            { value: '', label: 'Ingen vald' },
                            ...technicians.filter(t => t.id !== formData.primary_assignee_id && t.id !== formData.secondary_assignee_id).map(t => ({ value: t.id, label: t.name })),
                          ]}
                        />
                      </div>
                    </div>

                    {/* Ärendeinformation */}
                    <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                        <Icon name="arende.arende" className="w-3.5 h-3.5" /> Ärendeinformation
                      </h4>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          <Icon name="allman.anteckning" className="w-3 h-3 inline mr-1" />
                          Anteckningar till tekniker (valfritt)
                        </label>
                        <textarea
                          name="description"
                          value={formData.description || ''}
                          onChange={handleChange}
                          rows={Math.max(3, (formData.description || '').split('\n').length + 1)}
                          className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm"
                          placeholder="T.ex. portkod, speciella instruktioner..."
                        />
                      </div>
                    </div>

                    {/* Tjänster & fakturarader (valfritt) */}
                    <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <button
                        type="button"
                        onClick={() => setShowArticles(!showArticles)}
                        className="w-full flex items-center justify-between"
                      >
                        <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
                          <Icon name="sok.faktura" className="w-3.5 h-3.5" /> Tjänster & fakturarader
                          <span className="text-xs font-normal text-slate-500">(valfritt)</span>
                          {draftBillingItems.length > 0 && (
                            <span className="text-xs px-1.5 py-0.5 rounded-full bg-[#20c58f]/20 text-[#20c58f]">
                              {draftBillingItems.length}
                            </span>
                          )}
                        </h4>
                        <Icon name="allman.chevron" size={16} className={`text-slate-400 transition-transform ${showArticles ? '-rotate-90' : 'rotate-90'}`} />
                      </button>
                      {showArticles && (
                        initialCaseData?.id
                          ? <CaseServiceSelector
                              caseId={initialCaseData.id}
                              caseType={caseType === 'business' ? 'business' : 'private'}
                              customerId={(initialCaseData as any).customer_id || undefined}
                              primaryServiceId={initialCaseData.service_id || undefined}
                              onChange={handleDraftArticlesChange}
                            />
                          : <CaseServiceSelector
                              draftMode
                              caseType={caseType === 'business' ? 'business' : 'private'}
                              onChange={handleDraftArticlesChange}
                            />
                      )}
                    </div>

                    {/* Utskick */}
                    <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                        <Icon name="bokning.bekraftelse" className="w-3.5 h-3.5" /> Utskick
                      </h4>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-2">Skicka bokningsbekräftelse?</label>
                        <div className="flex gap-3">
                          {[
                            { value: 'Nej', label: 'Nej' },
                            { value: 'JA - Första Klockslaget', label: 'Ja, första klockslaget' },
                            { value: 'JA - Tidsspann', label: 'Ja, tidsspann' }
                          ].map(opt => (
                            <label key={opt.value} className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="skicka_bokningsbekraftelse"
                                value={opt.value}
                                checked={(formData.skicka_bokningsbekraftelse || 'Nej') === opt.value}
                                onChange={handleChange}
                                className="text-[#20c58f] focus:ring-[#20c58f]"
                              />
                              <span className="text-sm text-slate-300">{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Info-ruta */}
                    <div className="p-3 bg-slate-800/30 rounded-xl border border-slate-700">
                      <p className="text-xs text-slate-400">
                        <span className="font-medium text-cyan-400">Tips:</span> Det avtalade servicebesöket kommer automatiskt visa alla stationer (utomhus och inomhus) för den valda kunden.
                        Teknikern kan sedan gå igenom och kontrollera varje station i valfri ordning.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ÖVRIGA ÄRENDETYPER: Fullt formulär */}
              {caseType !== 'inspection' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-3 flex flex-col">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2"><Icon name="allman.blixt" className="w-4 h-4 text-blue-400" />Intelligent Bokning</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {caseType !== 'rondering' && caseType !== 'egenkontroll' && (
                      <div>
                        <AddressAutocomplete label="Adress *" value={typeof formData.adress === 'string' ? formData.adress : ''} onChange={handleAddressChange} placeholder="Fullständig adress..." required />
                        {addressFromParent && <AddressInheritedHint />}
                      </div>
                    )}
                    <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">Hitta tider från:</label>
                        <DatePicker selected={searchStartDate} onChange={(date) => handleDateChange(date, 'searchStartDate')} locale="sv" dateFormat="yyyy-MM-dd" placeholderText="Välj startdatum..." isClearable className="w-full" />
                    </div>
                  </div>
                  {/* Account Manager-info */}
                  {accountManagerName && (
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 rounded-lg border border-amber-500/20">
                      <Icon name="allman.stjarna" className="w-3 h-3 text-amber-400" />
                      <span className="text-xs text-slate-400">Account Manager:</span>
                      <span className="text-xs text-amber-300 font-medium">{accountManagerName}</span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1">Tjänst *</label>
                      <ServiceArticleSelector
                        groupId={serviceGroupId}
                        serviceId={serviceId}
                        onGroupChange={(gid) => setServiceGroupId(gid)}
                        onServiceChange={(sid, svc) => { setServiceId(sid); setSelectedService(svc); }}
                        bookingOnly
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1">Tidsåtgång</label>
                      <Select
                        value={String(timeSlotDuration)}
                        onChange={(v) => setTimeSlotDuration(Number(v))}
                        options={[
                          { value: '60', label: '1 timme' },
                          { value: '90', label: '1.5 timmar' },
                          { value: '120', label: '2 timmar' },
                          { value: '180', label: '3 timmar' },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-700 space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1">Antal tekniker som krävs</label>
                      <Select
                        value={String(numberOfTechnicians)}
                        onChange={(v) => setNumberOfTechnicians(Number(v))}
                        options={[
                          { value: '1', label: '1 tekniker (Hitta bästa individ)' },
                          { value: '2', label: '2 tekniker (Hitta bästa team)' },
                          { value: '3', label: '3 tekniker (Hitta bästa team)' },
                        ]}
                      />
                    </div>

                    {/* Checkbox för att välja tekniker (endast för single booking) */}
                    {numberOfTechnicians === 1 && (
                      <div>
                        <h4 className="text-xs font-medium text-slate-400 mb-2 flex items-center gap-1.5"><Icon name="bokning.team" className="w-3.5 h-3.5" /> Sök bland valda tekniker</h4>
                        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {technicians.map(tech => (
                            <label key={tech.id} className="flex items-center gap-2 p-2 rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer transition-colors">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded bg-slate-900 border-slate-600 text-[#20c58f] focus:ring-[#20c58f]"
                                checked={selectedTechnicianIds.includes(tech.id)}
                                onChange={() => handleTechnicianSelectionChange(tech.id)}
                              />
                              <span className="text-sm text-white truncate">{tech.name}</span>
                              {tech.id === accountManagerTechId && (
                                <span className="flex items-center gap-0.5 text-[11px] font-semibold text-amber-400 shrink-0">
                                  <Icon name="allman.stjarna" className="w-3 h-3" />AM
                                </span>
                              )}
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    <Button type="button" onClick={handleSuggestTime} loading={suggestionLoading} className="w-full" variant="primary"><Icon name="allman.blixt" className="w-4 h-4 mr-1.5" /> Hitta bästa tid & tekniker</Button>
                  </div>

                  {/* Resultat-sektion - under Intelligent Bokning i vänstra kolumnen */}
                  {suggestionLoading && (
                    <div className="text-center py-4">
                      <LoadingSpinner text="Analyserar rutter och hittar optimala tider..." />
                    </div>
                  )}

                  {/* Single technician suggestions */}
                  {suggestions.length > 0 && (
                    <div className="pt-3 border-t border-slate-700">
                      <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                        <Icon name="bokning.forslag" className="w-4 h-4 text-purple-400" />
                        Bokningsförslag ({suggestions.length} st)
                      </h4>
                      <div className="max-h-[50vh] overflow-y-auto pr-1 -mr-1">
                        <BookingSuggestionList
                          suggestions={suggestions}
                          onSelect={applySuggestion}
                          accountManagerTechId={accountManagerTechId}
                        />
                      </div>
                    </div>
                  )}

                  {/* Team suggestions */}
                  {teamSuggestions.length > 0 && (
                    <div className="pt-4 border-t border-slate-700 space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                        <Icon name="bokning.team" className="w-4 h-4 text-blue-400" />
                        Team-förslag ({numberOfTechnicians} tekniker)
                      </h4>
                      <div className="max-h-[50vh] overflow-y-auto space-y-3 pr-1 -mr-1">
                        {teamSuggestions.map((sugg, index) => {
                          const scoreInfo = getTeamEfficiencyInfo(sugg.efficiency_score);
                          const totalTravel = sugg.technicians.reduce((sum, tech) => sum + tech.travel_time_minutes, 0);
                          const isTopPick = index === 0;
                          return (
                            <div
                              key={index}
                              className={`
                                relative p-3 rounded-lg cursor-pointer transition-all duration-200
                                bg-slate-800/50 border ${isTopPick ? 'border-emerald-500/50' : 'border-slate-700 hover:border-slate-500'}
                                hover:shadow-lg hover:shadow-slate-900/30
                              `}
                              onClick={() => applyTeamSuggestion(sugg)}
                            >
                              {/* Statusrad: rang eller Bäst val, betyg och antal tekniker, utan piller */}
                              <div className="flex items-center gap-1.5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                {isTopPick ? (
                                  <span className="flex items-center gap-1 text-emerald-400">
                                    <Icon name="allman.stjarna" className="w-3 h-3" />
                                    Bäst val
                                  </span>
                                ) : (
                                  <span>Förslag {index + 1}</span>
                                )}
                                <span className="text-slate-600">·</span>
                                <span className={`flex items-center gap-1.5 ${scoreInfo.color}`}>
                                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                                  {scoreInfo.label}
                                </span>
                                <span className="text-slate-600">·</span>
                                <span>{sugg.technicians.length} tekniker</span>
                              </div>
                              <div className="mb-2">
                                <p className="text-lg font-bold text-white">
                                  {formatTime(sugg.start_time)} – {formatTime(sugg.end_time)}
                                </p>
                                <p className="text-xs text-slate-400">
                                  {new Date(sugg.start_time).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-blue-400 mb-2">
                                <Icon name="bokning.restid" className="w-3.5 h-3.5" />
                                <span>Total: {totalTravel} min restid</span>
                              </div>
                              <div className="pt-2 border-t border-slate-600/50 space-y-1">
                                {sugg.technicians.map(tech => (
                                  <div key={tech.id} className="flex items-center justify-between text-xs">
                                    <span className="text-slate-300 flex items-center gap-1">
                                      {tech.name}
                                      {tech.id === accountManagerTechId && (
                                        <span className="flex items-center gap-0.5 text-[11px] font-semibold text-amber-400">
                                          <Icon name="allman.stjarna" className="w-3 h-3" />AM
                                        </span>
                                      )}
                                    </span>
                                    <span className="text-slate-500">{tech.travel_time_minutes} min</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Höger kolumn: Bokning & Detaljer */}
                <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-3">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2"><Icon name="allman.kalender" className="w-4 h-4 text-green-400" />Bokning & Detaljer</h3>
                  <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2"><Icon name="rapport.person" className="w-3.5 h-3.5" /> Kund & Kontakt</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <Input label="Kontaktperson *" name="kontaktperson" value={formData.kontaktperson || ''} onChange={handleChange} required />
                          <Input label="Telefonnummer *" name="telefon_kontaktperson" value={formData.telefon_kontaktperson || ''} onChange={handleChange} required />
                      </div>
                      <Input type="email" label="E-post Kontaktperson" name="e_post_kontaktperson" value={formData.e_post_kontaktperson || ''} onChange={handleChange} />
                      {caseType === 'private' ? (
                          <Input label="Personnummer *" name="personnummer" value={formData.personnummer || ''} onChange={handleChange} required />
                      ) : (
                          <>
                            <Input label="Företagsnamn *" name="company_name" value={(formData as any).company_name || ''} onChange={handleChange} required />
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <Input label="Organisationsnummer" name="org_nr" value={formData.org_nr || ''} onChange={handleChange} />
                              <Input label="Beställare" name="bestallare" value={formData.bestallare || ''} onChange={handleChange} />
                            </div>
                            {/* Kundgruppen gäller bara engångsjobb företag. Avtalskunder har
                                redan grupp och kundnummer på kundraden, och ärendet sparar
                                inget val för dem. */}
                            {caseType === 'business' && (
                              <Select
                                label="Kundgrupp"
                                value={(formData as any).customer_group_id || ''}
                                onChange={(v) => setFormData(prev => ({ ...prev, customer_group_id: v || null } as any))}
                                options={customerGroups
                                  .filter(g => !g.is_private_default)
                                  .map(g => ({ value: g.id, label: `${g.name} (${g.series_start}–${g.series_end})` }))}
                                placeholder="Välj kundgrupp (Fortnox-nummerserie)"
                                required
                              />
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <Input label="Märkning faktura" name="markning_faktura" value={formData.markning_faktura || ''} onChange={handleChange} />
                              <Input type="email" label="E-post Faktura" name="e_post_faktura" value={formData.e_post_faktura || ''} onChange={handleChange} />
                            </div>
                            {(workOrderNumberRequired || workObjectRequired || roomNumberRequired) && (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {workOrderNumberRequired && (
                                  <Input label="Arbetsorder nr *" name="work_order_number" value={(formData as any).work_order_number || ''} onChange={handleChange} required />
                                )}
                                {workObjectRequired && (
                                  <Input label="Objekt *" name="work_object" value={(formData as any).work_object || ''} onChange={handleChange} required />
                                )}
                                {roomNumberRequired && (
                                  <RoomNumberFields value={(formData as any).room_number || ''} onChange={(v) => handleChange({ target: { name: 'room_number', value: v } } as React.ChangeEvent<HTMLInputElement>)} required />
                                )}
                              </div>
                            )}
                          </>
                      )}
                  </div>
                  <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2"><Icon name="bokning.team" className="w-3.5 h-3.5" /> Bokning & Team</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div><label className="block text-xs font-medium text-slate-400 mb-1">Starttid *</label><DatePicker selected={formData.start_date ? new Date(formData.start_date) : null} onChange={(date) => handleDateChange(date, 'start_date')} locale="sv" showTimeSelect timeFormat="HH:mm" timeIntervals={15} dateFormat="yyyy-MM-dd HH:mm" timeCaption="Tid" timeInputLabel="Tid:" placeholderText="Välj starttid..." isClearable required className="w-full" /></div>
                          <div><label className="block text-xs font-medium text-slate-400 mb-1">Sluttid *</label><DatePicker selected={formData.due_date ? new Date(formData.due_date) : null} onChange={(date) => handleDateChange(date, 'due_date')} locale="sv" showTimeSelect timeFormat="HH:mm" timeIntervals={15} dateFormat="yyyy-MM-dd HH:mm" timeCaption="Tid" timeInputLabel="Tid:" placeholderText="Välj sluttid..." isClearable required className="w-full" /></div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1.5">Tekniker</label>
                        <div className="flex items-center gap-2">
                          {([
                            { key: 'primary_assignee_id', label: 'Ansvarig' },
                            { key: 'secondary_assignee_id', label: 'Extra 1' },
                            { key: 'tertiary_assignee_id', label: 'Extra 2' }
                          ] as const).map((slot) => {
                            const techId = (formData as Record<string, string>)[slot.key] || ''
                            const tech = technicians.find(t => t.id === techId)
                            const initials = tech ? tech.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : ''
                            return (
                              <div key={slot.key} className="relative">
                                <div
                                  className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-all ${
                                    tech
                                      ? 'bg-[#20c58f]/20 border-2 border-[#20c58f]'
                                      : 'border-2 border-dashed border-slate-600 hover:border-slate-500'
                                  }`}
                                  title={tech ? `${tech.name} (${slot.label})` : slot.label}
                                >
                                  {tech ? (
                                    <span className="text-xs font-bold text-[#20c58f]">{initials}</span>
                                  ) : (
                                    <Icon name="allman.plus" className="w-3.5 h-3.5 text-slate-500" />
                                  )}
                                </div>
                                <select
                                  value={techId}
                                  onChange={handleChange}
                                  name={slot.key}
                                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                  title={slot.label}
                                >
                                  <option value="">Ingen</option>
                                  {technicians.map(t => (
                                    <option key={t.id} value={t.id}>{t.name}</option>
                                  ))}
                                </select>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                  </div>
                  <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                       <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2"><Icon name="arende.arende" className="w-3.5 h-3.5" /> Ärendeinformation</h4>
                       <div><label className="block text-xs font-medium text-slate-400 mb-1">Beskrivning till tekniker</label><textarea name="description" value={formData.description || ''} onChange={handleChange} rows={Math.max(3, (formData.description || '').split('\n').length + 1)} className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm" placeholder="Kort om ärendet, portkod, etc."/></div>
                  </div>
                  {/* Tjänster & fakturarader (valfritt) */}
                  <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <button
                        type="button"
                        onClick={() => setShowArticles(!showArticles)}
                        className="w-full flex items-center justify-between"
                      >
                        <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
                          <Icon name="sok.faktura" className="w-3.5 h-3.5" /> Tjänster & fakturarader
                          <span className="text-xs font-normal text-slate-500">(valfritt)</span>
                          {draftBillingItems.length > 0 && (
                            <span className="text-xs px-1.5 py-0.5 rounded-full bg-[#20c58f]/20 text-[#20c58f]">
                              {draftBillingItems.length}
                            </span>
                          )}
                        </h4>
                        <Icon name="allman.chevron" size={16} className={`text-slate-400 transition-transform ${showArticles ? '-rotate-90' : 'rotate-90'}`} />
                      </button>
                      {showArticles && (
                        initialCaseData?.id
                          ? <CaseServiceSelector
                              caseId={initialCaseData.id}
                              caseType={caseType === 'business' ? 'business' : 'private'}
                              customerId={(initialCaseData as any).customer_id || undefined}
                              primaryServiceId={initialCaseData.service_id || undefined}
                              onChange={handleDraftArticlesChange}
                            />
                          : <CaseServiceSelector
                              draftMode
                              caseType={caseType === 'business' ? 'business' : 'private'}
                              onChange={handleDraftArticlesChange}
                            />
                      )}
                  </div>
                  <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2"><Icon name="bokning.bekraftelse" className="w-3.5 h-3.5" /> Utskick</h4>
                      <div>
                          <label className="block text-xs font-medium text-slate-400 mb-2">Skicka bokningsbekräftelse?</label>
                          <div className="flex gap-3">
                            {[
                              { value: 'Nej', label: 'Nej' },
                              { value: 'JA - Första Klockslaget', label: 'Ja, första klockslaget' },
                              { value: 'JA - Tidsspann', label: 'Ja, tidsspann' }
                            ].map(opt => (
                              <label key={opt.value} className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="radio"
                                  name="skicka_bokningsbekraftelse"
                                  value={opt.value}
                                  checked={(formData.skicka_bokningsbekraftelse || 'Nej') === opt.value}
                                  onChange={handleChange}
                                  className="text-[#20c58f] focus:ring-[#20c58f]"
                                />
                                <span className="text-sm text-slate-300">{opt.label}</span>
                              </label>
                            ))}
                          </div>
                      </div>
                  </div>
                  {/* Bilder sektion */}
                  <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-3">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
                        <Icon name="rapport.bilder" className="w-3.5 h-3.5 text-cyan-400" /> Bilder (valfritt)
                      </h4>

                      {/* Visa befintliga bilder från kund */}
                      {existingImages.length > 0 && (
                        <div className="mb-2 p-3 bg-slate-800/30 rounded-xl border border-slate-700">
                          <div className="flex items-center gap-2 mb-2">
                            <Icon name="rapport.bilder" className="w-3 h-3 text-emerald-400" />
                            <span className="text-xs text-emerald-400 font-medium">
                              {existingImages.length} bild{existingImages.length > 1 ? 'er' : ''} från kund
                            </span>
                          </div>
                          <div className="flex gap-2 flex-wrap">
                            {existingImages.map((img) => (
                              <img
                                key={img.id}
                                src={img.url}
                                alt="Kundens bild"
                                className="w-20 h-20 object-cover rounded-lg border border-slate-600 hover:border-emerald-500 cursor-pointer transition-colors"
                                onClick={() => window.open(img.url, '_blank')}
                                title="Klicka för att öppna i ny flik"
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-xs text-slate-400">
                        Lägg till bilder som dokumenterar ärendet. Kategorisera som "Före", "Efter" eller "Övrigt".
                      </p>
                      <CaseImageSelector
                        selectedImages={selectedImages}
                        onImagesChange={setSelectedImages}
                        defaultCategory="before"
                        maxFiles={10}
                      />
                  </div>
                </div>
              </div>
              )}
            </form>
          )}
        </div>
      </Modal>
  );
}