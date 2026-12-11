// src/shared/bokningNotis.ts
// Bokningsnotiser (typerna booking_assigned/booking_rescheduled/booking_unassigned)
// skapas av databasfunktionen queue_technician_notification. Notisen har
// case_id + case_type för ett enskilt ärende. Kontrollrundor utan ärende och
// ihopslagna notiser (flera besök hos samma kund) saknar case_id och öppnar
// bara schemat.

export function bokningsLank(n: { case_id?: string | null; case_type?: string | null }): string {
  if (!n.case_id) return '/technician/schedule'
  const typ = n.case_type ? `&caseType=${n.case_type}` : ''
  return `/technician/schedule?openCase=${n.case_id}${typ}&comm=0`
}

// Ny etablering från en tekniker (establishment_created): koordinatorns
// ärendelista med etableringen öppen. Ärendelistan slår upp ärendet på id
// oavsett filter, schemat hittar bara ärenden i sitt datumfönster.
export function etableringsLank(n: { case_id?: string | null }): string {
  if (!n.case_id) return '/koordinator/arenden'
  return `/koordinator/arenden?openCase=${n.case_id}&caseType=contract`
}
