// src/services/enhetsradService.ts
// Skapandet av en enhetsrad i customers, en kod för alla ställen som lägger
// till en enhet: SiteModal (multisite-administrationen och kundkortets
// Ändra uppgifter) och kundkortets Lägg till enhet i tre steg.
//
// Formulärets fält (namn, kontakt, adress, märkning, region ...) byggs av
// anroparen. Här läggs det till som gör raden till en enhet under
// huvudkontoret: organisation, förälder, multisite, site_type, regionflaggan,
// avtalstyp, status och huvudkontorets kundansvariga. Avtalsdatum kopieras
// INTE från huvudkontoret: avtalet bor i contracts och enheten kommer in via
// § 1 Omfattning.

import { supabase } from '../lib/supabase'

/** Huvudkontorets uppgifter som följer med till en ny enhet */
export interface EnhetsradForalder {
  organization_id?: string | null
  contract_type?: string | null
  /** Regionskund: en ny enhet är alltid en vanlig enhet (is_regional false) */
  is_regional?: boolean | null
  assigned_account_manager?: string | null
  account_manager_email?: string | null
  sales_person?: string | null
  sales_person_email?: string | null
}

/**
 * Raden som skrivs för en ny enhet: formulärets fält plus enhetens fasta
 * fält. kundansvarig = huvudkontorets kundansvariga (utelämnas när de inte är
 * kända, då skrivs inga sådana fält).
 */
export function nyEnhetsrad(
  formValues: Record<string, unknown>,
  parentCustomerId: string,
  parent: { organization_id: string | null; contract_type: string | null },
  kundansvarig: EnhetsradForalder | null
): Record<string, unknown> {
  return {
    ...formValues,
    organization_id: parent.organization_id,
    parent_customer_id: parentCustomerId,
    is_multisite: true,
    site_type: 'enhet',
    // Under en regionskund är en ny enhet alltid en vanlig enhet, aldrig en region
    ...(kundansvarig?.is_regional ? { is_regional: false } : {}),
    contract_type: parent.contract_type,
    contract_status: 'signed',
    is_active: true,
    source_type: 'oneflow' as const,
    // Kundansvarig och säljare från huvudkontoret när de är kända
    ...(kundansvarig && {
      assigned_account_manager: kundansvarig.assigned_account_manager,
      account_manager_email: kundansvarig.account_manager_email,
      sales_person: kundansvarig.sales_person,
      sales_person_email: kundansvarig.sales_person_email,
    }),
  }
}

/** Databasfelet i klartext (dubblett av kundnummer eller enhet) */
export function beskrivEnhetsfel(error: { code?: string; message?: string }): Error | { code?: string; message?: string } {
  if (error.code === '23505') {
    if (error.message?.includes('customer_number')) {
      return new Error('Kundnumret sitter redan på en annan kundrad i portalen')
    }
    return new Error('En enhet med samma uppgifter finns redan')
  }
  return error
}

export class EnhetsradService {
  /**
   * Skapar enhetsraden och returnerar dess id. Huvudkontorets organisation och
   * avtalstyp läses när enheten skapas.
   */
  static async skapa(
    formValues: Record<string, unknown>,
    parentCustomerId: string,
    kundansvarig: EnhetsradForalder | null
  ): Promise<string> {
    const { data: parentOrg, error: parentError } = await supabase
      .from('customers')
      .select('organization_id, contract_type')
      .eq('id', parentCustomerId)
      .single()

    if (parentError || !parentOrg) {
      throw new Error('Kunde inte hämta organisationsinformation')
    }

    const insertData = nyEnhetsrad(formValues, parentCustomerId, parentOrg as { organization_id: string | null; contract_type: string | null }, kundansvarig)

    const { data: inserted, error } = await supabase
      .from('customers')
      .insert(insertData as never)
      .select('id')
      .single()

    if (error || !inserted) throw beskrivEnhetsfel(error ?? { message: 'Enheten kunde inte skapas' })
    return (inserted as { id: string }).id
  }
}
