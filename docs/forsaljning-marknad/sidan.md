# Försäljning och marknad: sidan, flikarna och byggstenarna

Sidan ersätter fliken Statistik i Leads (Webb) och sidan Marknad. Den nås på `/admin/forsaljning-marknad`
och `/koordinator/forsaljning-marknad` (menyn Försäljning, under Leads (Webb)). Säljare har inte sidan
(beslut 2026-12-03): `/saljare/forsaljning-marknad` och de gamla länkarna leder till Leads (Webb).

Sidan: `src/pages/admin/ForsaljningMarknad.tsx`. Allt för flikarna ligger i `src/components/admin/forsaljning/`.

## Flikarna

| Flik | Fil | Läge |
|---|---|---|
| Översikt | `FlikOversikt.tsx`, `oversikt/` | klar |
| Förfrågningar | `FlikForfragningar.tsx`, `forfragningar/` | klar; Räkna med i värdet står i Från förfrågan till affär |
| Offerter och avtal | `FlikDokument.tsx`, `dokument/` | klar |
| Annonser | `FlikAnnonser.tsx`, `annonser/` | klar |
| Åtgärder | `FlikAtgarder.tsx`, `atgarder/` | klar; etiketten visar antalet väntande förslag (`useVantandeForslag`) |

Varje flik är en default-export som tar `FlikProps` och laddas med `lazy()` först när den öppnas. Fliken hämtar
sina data själv. Varje flik ligger i en felgräns (`FlikFelgrans` i sidan): ett fel när fliken ritas ger en felruta i
fliken, sidhuvudet och de andra flikarna fungerar, och Uppdatera nollställer den.

## Props till varje flik (`typer.ts`)

```ts
interface FlikProps {
  urval: Urval            // urval.ts
  behorighet: Behorighet  // behorighet.ts
  omladdning: number      // räknas upp av Uppdatera i sidhuvudet, lägg i beroendelistan för hämtningen
}

interface Urval {
  flik: FlikId                 // 'oversikt' | 'forfragningar' | 'dokument' | 'annonser' | 'atgarder'
  period: PeriodVal            // '7' | '30' | '90' | 'manad' | '12m' | 'sedan' | 'egen'
  fran: string; till: string   // ÅÅÅÅ-MM-DD, båda med
  dagar: number
  giltig: boolean              // fran <= till; sidan visar ingen flik när den är falsk
  jamfor: boolean              // Jämför med föregående period
  fore: { fran; till } | null  // föregående period lika lång, null när jämförelsen är av
  avtal: 'ar1' | 'hela'        // Avtal räknas med första året eller hela avtalstiden
  gran: 'dag' | 'vecka' | 'manad'  // efter periodens längd: upp till 31 dagar dag, upp till 184 vecka, annars månad
}

interface Behorighet {
  marknadsansvarig: boolean
  belopp: boolean     // kronor får visas
  annonser: boolean
  atgarder: boolean
  flikar: FlikId[]    // flikarna som visas
}
```

Perioden: snabbvalen slutar i går (den sista hela dagen). Denna månad är från den första till i går (den första
i månaden bara i dag). 12 månader är hela månader. Sedan 2026-10-05 startar jämförelsen avstängd.

Adressen: `?flik=&period=&fran=&till=&jamfor=&avtal=`. Standardvärden skrivs inte ut (30 dagar, avtal ar1,
jämförelse enligt perioden). `fran` och `till` står bara med Egen period. Ändra urvalet med `skrivUrval` i
`urval.ts`, aldrig genom att skriva parametrarna för hand.

Gamla adresser: `leads-webb?flik=statistik` (med `period`, `pfran`, `ptill`) går till fliken Förfrågningar med
samma period (`adressFranGammal`), `leads-webb/marknad` går till fliken Annonser.

## Behörighet (`behorighet.ts`)

Kronor, annonser och åtgärder kräver Marknadsansvarig (`profiles.can_view_marketing`, samma flagga som
`har_marknadsbehorighet()` i databasen). Utan den visas bara Förfrågningar och Offerter och avtal, utan belopp;
Översikt, Annonser och Åtgärder visas inte alls och sidan landar på Förfrågningar. Använd `behorighet.belopp` för
att dölja kronor. I en komponent utanför fliksnittet: `useForsaljningBehorighet()`. Databasen är spärren: nya
läsfunktioner med belopp ska kontrollera `har_marknadsbehorighet()`.

## Byggstenar

Regler från Christian: inga KPI-kort (rutnät av rutor med ett tal i varje), inga piller (platt text med
statuspunkt), bara portalens ikoner via `Icon` och bara där de säger något, förklarande text bakom (i),
brandfärgen sparsamt (aktiv flik, primärknapp och serien Google Ads), svenska format.

| Byggsten | Fil | Användning |
|---|---|---|
| `Sektion` | `Sektion.tsx` | `<Sektion titel ikon? under? info? hoger?>innehåll</Sektion>`. `under` är högst en rad, `info` fälls ut bakom (i). |
| `InfoKnapp`, `Forklaring` | `Sektion.tsx` | (i)-knappen och rutan den fäller ut, för (i) utanför en sektion. Med `useInfo()` i `useInfo.ts`. |
| `Statusrad` | `Sektion.tsx` | `<Statusrad ton="ok" \| "varning" \| "fel" \| "neutral">text</Statusrad>`: punkt och text. |
| `Vaxlar` | `Sektion.tsx` | Understrukna val, till exempel Kundgrupp eller Källa. |
| `Tomt`, `Fel` | `Sektion.tsx` | Tomt läge och felruta. |
| `Nyckeltalstabell` | `Nyckeltalstabell.tsx` | Rader `{ namn, varde, underlag?, fore?, forandring?: { nu, fore, satt?: 'pe', omvand?, neutral? }, trend?: number[], under? }`. Kolumnerna Föregående period och Förändring visas med `jamfor`. |
| `Trendlinje`, `ForandringText` | `Nyckeltalstabell.tsx` | Liten linje och förändring som text, var för sig. |
| `DeladStapel`, `Teckenforklaring` | `DeladStapel.tsx` | Liggande delad stapel med antal i fälten och förklarad teckenförklaring. |

## Färgkartan

`farger.ts`: `useSerieFarger()` ger färgerna för diagramserier i ljust och mörkt tema, `serieFarger(true)` samma sak
utan React (rapporten). Namngivna serier: `googleAds` och `sparat` (brandfärgen), `ovrigaKallor`, `annonskostnad`,
`fakturerat`, `utfall.{vunnen, pagar, forlorad, aldrigBokad}`, `dokument.{signerad, vantar, forfallen, avbojd, ovrigt}`,
`grupp.<intäktsgrupp>` (de sju grupperna och `offert_ater`), `kanal.{portal, fortnox}`, `samtycke.{godkant, nekat, delvis}`,
`trendlinje`, `tomt`, plus `kategori[0..7]`, `rutnat`, `axel`, `yta` från grunden (`marknad/useDiagramFarger.ts`).
`oversikt/gruppFarger.ts` och `dokument/dokumentFarger.ts` läser härifrån. `textPa(hex)` ger mörk eller vit text
ovanpå en färg. Tailwind-klasserna `slate-*` byter tema själva; färgkartan behövs för SVG och inline-stil.

## Orden

Samma ord för samma sak i alla flikar och i rapporten: Annonskostnad (aldrig bara Kostnad), Fakturerat, Ny försäljning,
Spårat, Kronor per annonskrona, Offert, Avtalsförslag, Ansvarig.

## Data

- `src/services/forsaljningMarknadService.ts`: `fm_forfragningar_tillagg` (samtycke och Google Ads per grupp,
  skräp och samtycke per tidshink), `fm_annonser_per_kampanj`, `fm_annonser_per_tjanst`, `fm_datakallor`
  (läget i sidhuvudet) och förfrågningarna från befintliga avtalskunder. Migrationen
  `supabase/migrations/20261203_fm_forsaljning_marknad.sql`.
- Förfrågningar: `webLeadStatistikService.hamta` (web_inquiry_statistik) och `hamtaDokument`
  (web_inquiry_dokumentstatistik).
- Google Ads: `marknadService` (marknad_oversikt, marknad_utfall, marknad_soktermer, marknad_samtycke,
  marknad_retargeting).

## Söktermer som uteslutande sökord

Raden i Topp söktermer (fliken Annonser) har knappen Föreslå som uteslutande sökord (ikonen `allman.uteslut-sokord`).
Efter bekräftelse (ConfirmModal) anropas `fm_ads_forslag_fran_sokterm(p_sokterm, p_fran, p_till)`
(`supabase/migrations/20261203_fm_ads_forslag_fran_sokterm.sql`). Den räknar talen för perioden ur
`google_ads_sokterm_vecka` och `web_inquiries` och lägger ett förslag i `ads_forslag` med status `vantar`, skapat `manuell`,
typ `sökterm`. Bara med `har_marknadsbehorighet()`. Ett öppet förslag för samma sökterm ger fel i stället för en dubblett.
Funktionen gör ingenting i Google Ads.

## Rapporten (PDF)

Knappen Ladda ned rapport (PDF) i sidhuvudet (bara Marknadsansvarig). Allt ligger i `rapport/`:

- `rapportData.ts`: hämtar samma data som flikarna (`hamtaOversiktData` i `oversikt/useOversiktData.ts`, förfrågningarna per
  månad, `dokument_statistik`, `fm_annonser_per_tjanst`, `ads_atgarder`). Varje del får fallera för sig.
- `rapportInnehall.ts`: bygger avsnitten utan att rita, med flikarnas rena funktioner (`oversiktData`, `berakning`, `serier`,
  `statistikData`, `forfragningarData`, `dokumentVisning`, `perTjanstRad`, `atgarderVisning`). Ny försäljning följer
  användarens egna kryss (`lasKryss`). Testad i `rapportInnehall.test.ts`.
- `rapportPdf.ts`: ritar med jsPDF enligt standarden för interna dokument (logga `public/images/begone-logo-dokument.jpeg`).

Avsnitten: perioden i sammanfattning, intäkter och annonskostnad per månad, portalen och Fortnox, förfrågningar, offerter och
avtalsförslag, Google Ads per tjänst, åtgärder mot Google Ads och Så räknas talen. Inga kundnamn. Filnamn
`Forsaljning_och_marknad_ÅÅÅÅ-MM-DD_till_ÅÅÅÅ-MM-DD.pdf`. Provritning med påhittade tal:
`RAPPORT_PDF=fil.pdf npx vitest run src/components/admin/forsaljning/rapport`.

## Guiden

`guide-forsaljning-mot-annonskostnad` (Följ försäljningen mot annonskostnaden) i handboken under Försäljning:
`src/pages/shared/intranet/guider/guide-forsaljning-mot-annonskostnad.tsx` och
`supabase/migrations/20261203_guide_forsaljning_mot_annonskostnad.sql`. Ändras sidan ändras guiden i samma leverans.
