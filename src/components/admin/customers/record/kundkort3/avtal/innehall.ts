// src/components/admin/customers/record/kundkort3/avtal/innehall.ts
// Avtalets tjänsterader för gruppen Innehåll och läsvyn Det här ingår
// (kundkort 3, etapp 6). Samma urval och regler på båda ställena.

import { formatKr } from '../../../../../../hooks/useCustomerRecord'
import type { CaseBillingItemWithRelations } from '../../../../../../types/caseBilling'
import { billingModelOf, isAddonLabourLine, MODEL_LABEL, siteOf } from '../../ContractEquipmentSection'
import type { ContractContent } from '../../ContractContentSection'

/** Tjänsteraderna som visas: premiens rader först, sedan det som debiteras utöver */
export function synligaTjanster(services: CaseBillingItemWithRelations[]): CaseBillingItemWithRelations[] {
  const addonServices = services.filter(
    (s) => billingModelOf(s) !== 'premium' && !(siteOf(s) && Number(s.quantity) === 0) && !(isAddonLabourLine(s) && !(Number(s.addon_labour_hours ?? 0) > 0))
  )
  const premiumServices = services.filter((s) => billingModelOf(s) === 'premium')
  return [...premiumServices, ...addonServices]
}

/** En rad i läsvyn Det här ingår (kundkort 3, Avtal och innehåll) */
export interface InnehallsRad {
  id: string
  namn: string
  /** Enheten raden gäller, när den gäller en enhet */
  enhet: string | null
  antal: number
  /** "bär premien", "25 %" eller beloppet */
  prisEllerAndel: string
  /** "Ingår i premien", "Per styck och år" ... */
  faktureras: string
  iPremien: boolean
}

/** Samma rader och regler som gruppen Innehåll, som läsbar tabell */
export function innehallsRader(d: { content: Pick<ContractContent, 'services'>; unitNameOf: (unitId: string) => string }): InnehallsRad[] {
  return synligaTjanster(d.content.services).map((s) => {
    const model = billingModelOf(s)
    const site = siteOf(s)
    const isCarrier = !!s.is_premium_carrier
    const isLabour = isAddonLabourLine(s)
    const iPremien = isCarrier || model === 'premium'
    const share = s.premium_share != null ? Math.round(Number(s.premium_share) * 100) : 0
    const label = MODEL_LABEL[model]
    return {
      id: s.id,
      namn: isLabour
        ? `Arbetstid för att hantera tilläggen · ${Number(s.addon_labour_hours ?? 0).toLocaleString('sv-SE')} h`
        : (s.service_name ?? s.article_name ?? 'Tjänst'),
      enhet: site ? d.unitNameOf(site) : null,
      antal: isCarrier ? 1 : Number(s.quantity ?? 1),
      prisEllerAndel: isCarrier ? 'bär premien' : iPremien ? `${share} %` : formatKr(Number(s.unit_price ?? 0)),
      faktureras: iPremien ? 'Ingår i premien' : isLabour ? 'Per år' : label.charAt(0).toUpperCase() + label.slice(1),
      iPremien,
    }
  })
}
