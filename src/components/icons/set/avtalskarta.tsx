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
  // Säg upp avtalet: avtalsblad med förbudsring (kundkortets knapp vid flikraden)
  'avtalskarta.sagupp': (
    <>
      <path d="M11 20.5H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1H14l4 4v3.5" />
      <path d="M14 3.5V7.5h4M8.5 10h6M8.5 13h3" />
      <circle cx="17" cy="17" r="3.5" />
      <path d="M14.6 19.4l4.8-4.8" />
    </>
  ),
  // Ångra uppsägningen: avtalsblad med böjd pil tillbaka
  'avtalskarta.angrauppsagning': (
    <>
      <path d="M11 20.5H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1H14l4 4v3.5" />
      <path d="M14 3.5V7.5h4M8.5 10h6M8.5 13h3" />
      <path d="M15.4 13.6l-2 2 2 2" />
      <path d="M13.4 15.6h4.3a2.4 2.4 0 0 1 0 4.9h-1.2" />
    </>
  ),
} satisfies Record<`avtalskarta.${string}`, ReactNode>
