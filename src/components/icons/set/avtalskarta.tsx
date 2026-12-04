// src/components/icons/set/avtalskarta.tsx
// Ritningar för kundkortets träd i Avtalskarta 2 (etapp 3a): enhet, del,
// avrop och öppen gren. Godkända i skissen Kundkort.dc.html 2026-12-04.
// Bara path-fragment: streckbredd och svg-attribut sätts i Icon.tsx.

import type { ReactNode } from 'react'

export const avtalskartaIcons = {
  // Enhet: kartnål med ring
  'avtalskarta.enhet': (
    <path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11z M14.3 10a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0" />
  ),
  // Avrop: ruta med pil ut (beställs vid behov)
  'avtalskarta.avrop': (
    <path d="M16.5 13.5v5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h5 M10.5 13.5 20.5 3.5 M14.5 3.5h6v6" />
  ),
  // Del: avtalsblad med position (två staplade blad)
  'avtalskarta.del': (
    <path d="M8 3.5h8.5a1 1 0 0 1 1 1V17a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z M4.5 7v12.5a1 1 0 0 0 1 1H14 M10 8h4.5 M10 11h4.5 M10 14h2.5" />
  ),
  // Öppen gren: chevron nedåt
  'avtalskarta.oppen': <path d="M6 9l6 6 6-6" />,
  // Stängd gren: chevron åt höger
  'avtalskarta.stangd': <path d="M9.5 6l6 6-6 6" />,
} satisfies Record<`avtalskarta.${string}`, ReactNode>
