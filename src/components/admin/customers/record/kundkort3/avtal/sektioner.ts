// src/components/admin/customers/record/kundkort3/avtal/sektioner.ts
// Sektionerna i avsnittet Avtal och innehåll (kundkort 3, etapp 6) i skissens
// ordning, och förklaringarna bakom (i) i deras rubriker.

import { GRUPP_HJALP } from '../../kundkort2/installningarHjalp'

/** Avsnittets sektioner i skissens ordning */
export const AVTAL_SEKTIONER = [
  { id: 'puls', rubrik: 'Så går avtalet' },
  { id: 'grundfakta', rubrik: 'Grundfakta' },
  { id: 'omfattning', rubrik: 'Omfattning' },
  { id: 'ingar', rubrik: 'Det här ingår' },
  { id: 'besok', rubrik: 'Besök och takt' },
  { id: 'historik', rubrik: 'Historik och tidslinje' },
  { id: 'fler', rubrik: 'Fler avtal' },
] as const

export type AvtalsSektionId = (typeof AVTAL_SEKTIONER)[number]['id']

/** Förklaringarna bakom (i) i sektionernas rubriker */
export const SEKTION_HJALP: Record<AvtalsSektionId, string> = {
  puls: GRUPP_HJALP.puls,
  grundfakta: GRUPP_HJALP.avtalet,
  omfattning: GRUPP_HJALP.omfattning,
  ingar: GRUPP_HJALP.innehall,
  besok: GRUPP_HJALP.uppfoljning,
  historik:
    'Avtalets händelser över tid: start, signering, prisändringar, tillägg, ändrad omfattning och kommande fakturor. Hela historiken med ändringar visar också vem som ändrat vad. Markera avtalet som kontrollerat när premie, period och kundnummer stämmer med det signerade avtalet och Fortnox.',
  fler: 'Kundens andra avtal. Nytt avtal startar avtalsguiden. Ett avslutat avtal kan förnyas, och då fylls guiden i med det gamla avtalets uppgifter. Importrester från gamla systemet görs om till riktiga avtal härifrån.',
}
