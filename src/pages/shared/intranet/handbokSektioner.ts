// src/pages/shared/intranet/handbokSektioner.ts
// Handbokens ordning: ämnen i den ordning man lär sig jobbet, och guiderna inom
// varje ämne i läsordning. Tekniker- och kontorsversionen av samma uppgift står
// bredvid varandra i listan; var och en ser bara sin roll, så ordningen blir rätt
// för båda. En guide som inte står här hamnar under Fler guider.

import type { IconName } from '../../../components/icons/Icon'

export interface HandbokSektion {
  id: string
  titel: string
  text: string
  ikon: IconName
  slugs: string[]
}

export const HANDBOK_SEKTIONER: HandbokSektion[] = [
  {
    id: 'kom-igang',
    titel: 'Kom igång',
    text: 'Börja här. Menyn, din dag, sökrutan, tickets till kollegor och vad du gör om något händer.',
    ikon: 'guide.var',
    slugs: [
      'guide-roller-och-vyer', 'guide-roller-och-vyer-kontor',
      'guide-din-dag', 'guide-mitt-konto',
      'guide-sokrutan-tekniker', 'guide-sokrutan-kontor', 'guide-sokrutan-saljare',
      'guide-ticket-systemet', 'guide-ticket-systemet-kontor',
      'guide-rapportera-tillbud', 'guide-rapportera-tillbud-kontor',
    ],
  },
  {
    id: 'arenden',
    titel: 'Ärenden och besök',
    text: 'Dina ärenden och schemat, ett besök steg för steg, stänga ärendet, skicka rapporten i efterhand, nästa besök, nytt skadedjur hos samma kund och när kunden avbokar.',
    ikon: 'arende.arende',
    slugs: [
      'guide-mina-arenden', 'guide-schema-tekniker', 'guide-utfora-arende', 'guide-fakturering', 'guide-skicka-rapport-efterhand',
      'guide-skapa-arenden', 'guide-schemavyn',
      'guide-aterbesok', 'guide-aterbesok-kontor',
      'guide-foljearenden', 'guide-foljearenden-kontor',
      'guide-avbryta-arenden', 'guide-avbryta-arenden-kontor',
    ],
  },
  {
    id: 'stationer',
    titel: 'Stationer och kontroller',
    text: 'Hos avtalskunderna: sätta ut stationer, tillägg, återkommande kontroller och rapporterna till kunden.',
    ikon: 'arende.station',
    slugs: [
      'guide-stationskontroll', 'guide-kontrollrapport', 'guide-placera-stationer',
      'guide-kundkortet-avtalet-kontor',
      'guide-tillaggsstationer', 'guide-tillaggsstationer-koordinator',
      'guide-stationer-sidan', 'guide-aterbesok-avtal', 'guide-aterkommande-schema', 'guide-manadens-kontroller',
      'guide-avetablering', 'guide-saga-upp-avtal-kontor',
      'guide-specialrapporter', 'guide-specialrapporter-kontor',
    ],
  },
  {
    id: 'ekonomi',
    titel: 'Pris och fakturering',
    text: 'Rätt pris i ärendet, fakturaraderna, delfakturor och vägen från ärende till betald faktura.',
    ikon: 'sok.faktura',
    slugs: [
      'guide-prissattning', 'guide-delfakturering', 'guide-provision',
      'guide-fakturering-kontor', 'guide-avtalsfakturor-kontor', 'guide-avtal-i-delar-kontor', 'guide-merforsaljning-avtal-kontor', 'guide-fakturaarkiv-kontor', 'guide-betalningssparr-kontor','guide-prissattning-kontor', 'guide-besluta-tillagg-kontor', 'guide-tillaggsstationer-fakturering',
    ],
  },
  {
    id: 'forsaljning',
    titel: 'Försäljning',
    text: 'Offerter, avtal för signering och leads, från tipset till vunnen affär, och försäljningen mot annonskostnaden.',
    ikon: 'dok.offert',
    slugs: [
      'guide-skapa-avtal-offert', 'guide-rot-rut-offert-tekniker', 'guide-skapa-avtalsforslag', 'guide-dokumentsignering-tekniker', 'guide-min-kundresa', 'guide-leads-tekniker',
      'guide-dokumentsignering-saljare', 'guide-skapa-avtalsforslag-kontor', 'guide-rot-rut-offert-kontor', 'guide-leads-saljare',
      'guide-dokumentsignering', 'guide-boka-in', 'guide-leads-kontor',
      'guide-forsaljning-mot-annonskostnad',
    ],
  },
]

export const ROLL_NAMN: Record<string, string> = {
  technician: 'tekniker',
  koordinator: 'koordinator',
  admin: 'admin',
  'säljare': 'säljare',
}
