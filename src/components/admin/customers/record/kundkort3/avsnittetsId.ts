// src/components/admin/customers/record/kundkort3/avsnittetsId.ts
// Avsnittet som en del ligger i (KundkortRam sätter det runt varje avsnitt).
// Avtalets inställningsgrupper (AvtalsGrupperFor i delar.tsx) monteras bara
// medan deras avsnitt visas, så att avtalets underlag och fakturaplanen inte
// hämtas en gång per besökt avsnitt och läses om i dolda avsnitt efter varje
// ändring.

import { createContext } from 'react'
import type { AvsnittId } from './avsnitt'

export const AvsnittetsId = createContext<AvsnittId | null>(null)
