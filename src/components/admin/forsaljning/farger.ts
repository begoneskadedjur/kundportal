// Samlad färgkarta för diagramserierna i Försäljning och marknad, i ljust och mörkt tema.
// Bygger på dataviz-paletten (marknad/useDiagramFarger.ts) och ger varje serie ett namn, så att samma
// sak har samma färg i alla flikar och i rapporten (PDF). Färgen följer entiteten, aldrig
// rangordningen. Brandfärgen används bara för serien Google Ads och spårat (plus aktiv flik och
// primärknapp i gränssnittet).
//
// Använd så här:  const f = useSerieFarger();  <rect fill={f.utfall.vunnen} />
// Utan React (rapporten): serieFarger(true) ger det ljusa temat.
// Tailwind-klasser (text-slate-*, bg-slate-*) byter själva tema; färgerna här är för SVG och
// inline-stil där en klass inte räcker.

import { diagramFargerFor, useDiagramFarger } from '../marknad/useDiagramFarger'
import type { GruppId } from '../../../services/forsaljningOversiktService'

export function serieFarger(ljust: boolean) {
  const d = diagramFargerFor(ljust)
  const k = d.kategori
  const utfall = {
    vunnen: k[0]!,
    pagar: k[3]!,
    forlorad: k[7]!,
    aldrigBokad: ljust ? '#cbd5e1' : '#94a3b8',
  }
  /** Intäktsgrupperna (forsaljning_oversikt): kategoriplatserna i fast ordning, dämpat för löpande avtal och övrigt. */
  const grupp: Record<GruppId | 'offert_ater', string> = {
    engang_ny: k[0]!,
    engang_aterkommande: k[1]!,
    engang_ramkund: k[4]!,
    merforsaljning: k[3]!,
    avtal_nytt: k[6]!,
    avtal_lopande: d.dampad,
    ovrigt: ljust ? '#cbd5e1' : '#94a3b8',
    // Offertintäkterna hör till återkommande kunder: samma ton (ritas ljusare)
    offert_ater: k[1]!,
  }
  return {
    ...d,
    /** Google Ads som källa eller serie. Alltid brandfärgen. */
    googleAds: d.brand,
    /** Övriga källor när Google Ads står mot resten. */
    ovrigaKallor: d.dampad,
    /** Annonskostnad: neutral, så att intäkten bredvid syns. */
    annonskostnad: ljust ? '#475569' : '#cbd5e1',
    /** Fakturerat eller intäkt i allmänhet (när det inte är Google Ads). */
    fakturerat: k[0]!,
    /** Spårat till webbförfrågan. */
    sparat: d.brand,
    /** Vad förfrågningarna har blivit. */
    utfall,
    /** Offerter och avtalsförslag: signerad som vunnen, väntar som pågår, avböjd som förlorad, förfallen dämpad. */
    dokument: {
      signerad: utfall.vunnen,
      vantar: utfall.pagar,
      forfallen: d.dampad,
      avbojd: utfall.forlorad,
      ovrigt: utfall.aldrigBokad,
    },
    grupp,
    /** Från portalen mot för hand i Fortnox. */
    kanal: { portal: k[0]!, fortnox: k[3]! },
    /** Cookiesamtycke. */
    samtycke: {
      godkant: k[0]!,
      nekat: d.dampad,
      delvis: k[3]!,
    },
    /** Tunn trendlinje i tabeller. */
    trendlinje: ljust ? '#64748b' : '#94a3b8',
    /** Tom del av en stapel eller ruta. */
    tomt: ljust ? '#e2e8f0' : '#273449',
  }
}

export function useSerieFarger() {
  const d = useDiagramFarger()
  return serieFarger(d.ljust)
}

export type SerieFarger = ReturnType<typeof serieFarger>

/** Mörk eller vit text ovanpå en färg (#rrggbb), efter vilken som ger bäst kontrast. */
export function textPa(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return '#0f172a'
  const lin = (c: string) => {
    const v = parseInt(c, 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const l = 0.2126 * lin(m[1]!) + 0.7152 * lin(m[2]!) + 0.0722 * lin(m[3]!)
  // Kontrast mot #0f172a (L ≈ 0,0086) jämfört med vitt (L = 1)
  return (l + 0.05) / (0.0086 + 0.05) >= (1.05) / (l + 0.05) ? '#0f172a' : '#ffffff'
}
