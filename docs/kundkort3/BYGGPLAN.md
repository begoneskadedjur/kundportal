# Byggplan: kundkort 3 (admin-kundkortet efter Fables skiss)

Internt arbetsdokument för utvecklare och agenter. Skrivet 2026-12-21.
Underlag: Fables skiss (`skiss.html`, tre kundtyper, FUNKTIONER-listan med 58 funktioner), Fables bedömning (dagens kort 5/10, skissen 8/10), den tidigare UX-granskningen (5/10), koden i `src/components/admin/customers/record/**`, skärmdumparna och textdumparna `nu*.txt` från 2026-12-21 och SELECT-frågor mot databasen (bara läsning).

**Ändring från Christian 2026-12-21:** ingen funktionsflagga och inget gammalt och nytt kundkort parallellt. Nya kortet ersätter det gamla etapp för etapp. Varje etapp lämnar ett komplett fungerande kundkort på main. När en funktion flyttas tas den gamla vägen bort eller länkas om i samma leverans. Klicktestlistan körs direkt efter push. Gamla `?tab=`- och `?urval=`-länkar och notiser fungerar för alltid.

## Beslut 2026-12-21 (Christian) som gäller före allt annat i planen

| Fråga | Beslut |
|---|---|
| 1 Versionsnummer | Enligt rekommendationen: 3.169.0 och uppåt för etapp 1 till 3, 4.0.0 för ramen. |
| 2 Ordningen | Talen först. Laddningen rättas också, men Christian upplever den inte som långsam: lägg inte mer tid där än planen anger. |
| 3, 4 URL och bakåtknapp | Enligt rekommendationen. |
| 5 Tilläggsstationer | **Merförsäljning.** Avtalsintäkt är bara årspremien. Merförsäljning är tillägg och arbete utöver avtalet. Gäller överallt (Fakturering, Intäkter, Översikt). |
| 6 Utkast | **En faktura räknas som fakturerad först när den är skickad.** Annars är den väntande och visas på egen rad. |
| 7 Datum | Enligt rekommendationen: ÅÅÅÅ-MM-DD. |
| 8 Fortnox-fakturor | **Inga fler importerade fakturor.** Finns underlaget i Fortnox ska portalen skapa en motsvarande faktura, exakt som våra egna (samma tabeller och rader, kopplad till Fortnox-dokumentet så att statusändringar som betald och förfallen följer med dynamiskt), så att den ser ut att komma från vårt system. Finns underlaget inte i Fortnox är det fakturerat i ett gammalt system och är "importerad historik". Etapp 3 görs om enligt detta (se etapp 3 nedan). Att skapa fakturorna är en datakörning: torrkör, visa listan och få Christians ja innan något skrivs. |
| 9 till 13 | Enligt rekommendationerna. Migrationer (schema) får köras. Datakörningar kräver ja. |
| 14 Klicktest | Orkestreraren eller en agent klicktestar, utan massor av skärmdumpar. Lätta klicktester efter var tredje etapp (efter 3, 6, 9, 12) och ett genomgående klicktest när allt är byggt. Högst 1 till 3 agenter samtidigt. |

**Etapp 3 (ändrad):** Mål: alla fakturor som finns i Fortnox för kunder i portalen finns också som portalfakturor. 1) En tjänst som för en Fortnox-faktura som saknas i `invoices` skapar en faktura med `invoice_items` på samma sätt som våra egna utkast (kund, avtal och period när det går att avgöra, annars som merförsäljning på kunden), med `fortnox_document_number` satt så att befintlig statussynk (betald, delbetald, förfallen, krediterad) fungerar, och markerad som skapad ur Fortnox i en kolumn eller ett fält som inte syns som "importerad". 2) Torrkörning som listar alla 196 (och nya framåt) med föreslagen koppling, för Christians ja. 3) Efter ja: körningen, och ett nattligt steg som gör samma sak för nya Fortnox-fakturor som saknas. 4) "Importerad" används bara för historik som inte finns i Fortnox. Kundkortet visar då inga särskilda "Skickad direkt i Fortnox"-rader, eftersom fakturorna finns som vanliga fakturor.

---

## Innehåll

1. Mål, avgränsning och mätning
2. Nuläge mot målbild: alla 58 funktioner
3. Arkitektur
4. Etapper (13 stycken)
5. Datakorrekthet: orsak och lösning per fel
6. Agentbriefar
7. Utbildning, dokumentation och ordlista
8. Risker och öppna frågor till Christian

---

## 1. Mål, avgränsning och mätning

### Mål

- Admin-kundkortet (`/admin/befintliga-kunder/:id`, även `/koordinator/...`) byggs om efter Fables godkända skiss: meny efter ansvar, raden **Du tittar på** med sökbar väljare i stället för trädet, en sammanslagen **Att göra** med siffror i menyn, egna avsnitt för Enheter, Priser, Löptid och Fakturering.
- Samma tal överallt. Ett belopp, ett datum eller ett antal räknas på ett ställe och visas likadant i huvudet, menyn, Översikt och avsnitten.
- Kortet laddar snabbt och säger ifrån när något inte gick att hämta. Ingen snurra utan slut.
- Ingen befintlig funktion försvinner. Alla 58 funktioner i avsnitt 2 har en plats och en etapp.

### Avgränsning

- Gäller admin- och koordinatorns kundkort (`CustomerRecordPage` + `CustomerRecordContent` i `density='full'`).
- **Peek-panelen** i kundlistan (`CustomerPeekPanel.tsx:89`, `density='peek'`) behåller sitt utseende. Den använder bara huvudet och avtalskorten (`CustomerRecordContent.tsx:598`). Den får de rättade talen från etapp 1 men inget nytt utseende.
- Säljarens kundsida (`App.tsx:420`, `CustomerDetails`) rörs inte.
- Kundportalen, multisite-portalerna (`/organisation`, `/regional`) och teknikerns vyer rörs inte.
- Databasen: en ny läsfunktion för Fortnox-spegeln (etapp 3) är den enda planerade schemaändringen. Inga datakörningar ingår i planen. Behövs en senare är det en egen punkt med torrkörning och Christians ja.

### Hur vi mäter att vi nått 8/10

Samma UX-granskning som gav 5/10 körs efter etapp 3, 7, 11 och 13 av en granskningsagent (typ `ui-ux-validator`) på samma fyra kunder, desktop 1440 px och mobil 390 px, ljust och mörkt tema. Granskningen får bara koden och skärmdumparna, inte planen, så den inte bekräftar det vi väntar oss.

| Mått | Nu | Mål efter etapp 13 | Hur det mäts |
|---|---|---|---|
| UX-betyg (samma mall) | 5/10 | 8/10 eller högre | Granskningsagenten, samma frågor |
| Motsägande tal mellan avsnitt (belopp, datum, antal) | minst 5 kända (avsnitt 5) | 0 | Regressionstest `kundkortTal.test.ts` + klicktest: jämför huvud, meny, Översikt och avsnitt |
| Datumformat i kortet | tre (`1 feb. 2027`, `31 juli 2027`, `2026-10-11`) | ett: ÅÅÅÅ-MM-DD | grep efter `formatDateSv` och `toLocaleDateString` i `record/**` |
| Tid till huvud och meny | 12 till 40 s (hela kortet väntar) | under 2 s | `performance.mark` i dev, fyra kunder, kall cache |
| Tid till varje avsnitt färdigt | okänd, snurror som aldrig blir klara | under 4 s, felruta med Försök igen efter 15 s | samma mätning |
| Ställen där samma sak finns | fakturering på fem, tillägg att besluta på tre, tre Att göra-listor | ett ställe per sak, övriga ställen länkar dit | funktionstabellen i avsnitt 2 |
| Röd Säg upp-knapp synlig på alla avsnitt | ja | nej, bara under Löptid och uppsägning | klicktest |
| Funktioner som saknas jämfört med dagens kort | 0 | 0 | funktionstabellen, en klickrad per funktion |

---

## 2. Nuläge mot målbild: alla 58 funktioner

Ordningen följer `FUNKTIONER` i skissen. "Etapp" är den leverans som flyttar funktionen till sitt nya avsnitt. I samma leverans tas den gamla vägen bort eller blir en länk dit. Etapp 4 flyttar allt in i den nya ramen med de befintliga panelerna. Etapperna 5 till 12 bygger om innehållet avsnitt för avsnitt.

Förkortningar: `R/` = `src/components/admin/customers/record/`, `K2/` = `R/kundkort2/`.

| # | Funktion (skissen) | I dag: komponent och fil | Målavsnitt | Ram (etapp 4) | Ombyggd i etapp |
|---|---|---|---|---|---|
| 1 | Se läget: årsvärde, nästa besök, senaste faktura, öppna ärenden | `R/CustomerPulseRow.tsx` (fakturor rad 60, besök rad 52), anropas `R/CustomerRecordContent.tsx:994` | Översikt, Läget | ja | 5 (talen i 1) |
| 2 | Att göra: uppgifter som väntar på kontoret | `K2/AttGora.tsx`, `K2/todos.ts:24`; Kräver handling i `R/ContractCasesSection.tsx:1533`; Läge i `R/contractCompleteness.ts:147` | Översikt, Att göra + siffra i menyn | ja | 5 |
| 3 | Välja kund, del, region eller enhet och söka enhet | `K2/ContractTree.tsx`, `K2/selection.ts` (`buildTree`, `parseSelection`) | Raden Du tittar på | 4 | 4 |
| 4 | Enhetens eller regionens översikt | `K2/ScopeOverview.tsx:187` `UnitCard`, `R/CustomerRecordContent.tsx:1072` | Översikt, vald enhet eller region | ja | 5 |
| 5 | Regionens karta | `K2/RegionMapCard.tsx`, `K2/useRegionMap.ts` | Översikt, vald region | ja | 5 |
| 6 | Tidslinje över avtalshändelser och kommande fakturor | `R/ContractTimeline.tsx`, `R/ContractTimelineList.tsx`, `R/CustomerRecordContent.tsx:1040` | Avtal och innehåll, Historik och tidslinje | ja | 6 (datum i 1) |
| 7 | Avtalets grundfakta | `K2/AvtalsGrupper.tsx:209` `AvtaletGrupp` | Avtal och innehåll, Grundfakta | ja | 6 |
| 8 | Omfattning, lägg till enheter i avtalet | `K2/AvtalsGrupper.tsx:403` `OmfattningGrupp`, `K2/LaggTillEnheter.tsx` | Avtal och innehåll, Omfattning | ja | 6 |
| 9 | Vad som ingår: tjänster, läge, andel, interna kostnader | `K2/AvtalsGrupper.tsx:729` `InnehallGrupp`, `R/ContractContentSection.tsx` | Avtal och innehåll, Det här ingår | ja | 6 |
| 10 | Besökstakt för avtalet och per enhet | `K2/AvtalsGrupper.tsx:562` `UppfoljningGrupp` | Avtal och innehåll, Besök och takt | ja | 6 |
| 11 | Så går avtalet: marginal, TB, fakturerat, dagar till beslut | `K2/AvtalsPuls.tsx` | Avtal och innehåll, Så går avtalet | ja | 6 |
| 12 | Historik och markera som kontrollerat | `K2/AvtalsGrupper.tsx:865` (Kontrollerat), `R/ContractHistoryModal.tsx` | Avtal och innehåll, Historik | ja | 6 |
| 13 | Nytt avtal (tomt, av kundkortets avtalsfält, av importrest) | `K2/NyttAvtalModal.tsx`, knapp `R/CustomerRecordContent.tsx:1032`, `:1220`, `:969` | Avtal och innehåll, Fler avtal | ja | 6 |
| 14 | Avslutade avtal, förnya, importrester, nolla avtalsfält | `R/CustomerRecordContent.tsx:937` till `:990`, `:1168`, `:1185` | Avtal och innehåll, Fler avtal | ja | 6 |
| 15 | Lägg till, redigera, avaktivera enhet | `R/UnitsSection.tsx` (i Inställningar, `R/CustomerRecordContent.tsx:1321`) | Enheter och regioner | ja | 8 |
| 16 | Lägg till region, hantera regioner med gränser | `R/UnitsSection.tsx` → `ManageRegionsModal` | Enheter och regioner | ja | 8 |
| 17 | Ny del och Dela upp i delar | `K2/NyDel.tsx`, startas från § 1 i `K2/AgreementDocument.tsx` (`onNewPart`, `onSplit`) | Enheter och regioner, Ny del | ja | 8 |
| 18 | Enhetens inställningar: del, takt, Er referens, kontakt, prislista | `K2/SettingsTab.tsx:592` `UnitSettings` | Enheter och regioner, vald enhet | ja | 8 |
| 19 | Delens eller regionens inställningar | `K2/SettingsTab.tsx:376` `PartSettings` | Enheter och regioner, vald del eller region | ja | 8 |
| 20 | Enhetens kod, märkning på fakturan | `K2/AvtalsGrupper.tsx:917` `ReferenserGrupp`, `UnitSettings` | Enheter och regioner, kolumnen Kod | ja | 8 |
| 21 | Årspremie och premietrappa, nytt steg, indexjustering | `K2/AvtalsGrupper.tsx:865` `FaktureringGrupp` (`R/ContractPremiumSection.tsx`) | Priser och prislista, Premien | ja | 9 |
| 22 | Korrigera pris | `K2/AvtalsInstallningar.tsx:290` | Priser och prislista, Premien | ja | 9 |
| 23 | Prisjustering: justeras inte, manuellt, AKI, gränser, mejla kunden | `R/ContractIndexPanels.tsx` i `FaktureringGrupp` | Priser och prislista, Prisjustering | ja | 9 |
| 24 | Indexera alla avtal | `K2/KundensAvtalsfakturering.tsx` | Priser och prislista, Prisjustering | ja | 9 |
| 25 | Prislista för avrop och tillägg, styck och timme, byt prislista | `K2/AvtalsGrupper.tsx:473` `PrislistaGrupp`, `R/ContractPriceListSection.tsx` | Priser och prislista, Prislistan | ja | 9 |
| 26 | Delens prismodell och pris | `K2/SettingsTab.tsx:376` `PartSettings` | Priser och prislista, Premien per del | ja | 9 |
| 27 | Enhetens eller delens egen prislista | `UnitSettings`, `PartSettings` | Priser och prislista, Vilken prislista gäller | ja | 9 |
| 28 | Löptid: start, slut, uppsägningstid, förlängning, option, påminnelser | `K2/AvtalsGrupper.tsx:989` `LoptidGrupp`, `K2/AvtalsTidslinje.tsx` | Löptid och uppsägning | ja | 7 (datum i 1) |
| 29 | Säg upp avtalet och ångra | knappen `R/CustomerRecordContent.tsx:714` till `:787`, `R/AvtalUppsagning.tsx` | Löptid och uppsägning, Säg upp hela avtalet | 4 (knappen flyttas) | 7 |
| 30 | Säg upp en enhet medan avtalet löper | `UnitSettings` (längst ned), `OmfattningGrupp` (Avsluta täckning) | Löptid och uppsägning, Säg upp en enhet | ja | 7 |
| 31 | Avetableringsavgift | `K2/SettingsTab.tsx:292` till `:302` | Löptid och uppsägning, Avetablering | ja | 7 |
| 32 | Radera avtalet | `K2/AvtalsInstallningar.tsx:521` | Löptid och uppsägning, Radera avtalet | ja | 7 |
| 33 | Ärendetyper, ärendeflöde, läsvy | `R/CustomerCasesSection.tsx`, `R/ContractCasesSection.tsx`, `R/CaseDetailPanel.tsx` | Ärenden och kontroller | ja | 10 |
| 34 | Kontroller mot avtalet: bokat, utfört, försenat, att boka | `R/ContractCasesSection.tsx` (Kräver handling, Ronden) | Ärenden och kontroller | ja | 10 |
| 35 | Skapa schema ur avtalet | `R/ScheduleFromFollowupPanel.tsx` via `UppfoljningGrupp` | Ärenden och kontroller, Enheter utan schema | ja | 10 |
| 36 | Rumsanalys | `R/RoomAnalysisSection.tsx` | Ärenden och kontroller | ja | 10 |
| 37 | Besluta tilläggsstationer | `R/AddonDecisionModal.tsx`, `R/CustomerRecordContent.tsx:425` till `:456`, `:652` | Stationer och tillägg, Att besluta | ja | 10 |
| 38 | Tilläggsstationer beslutas av kontoret eller direkt | `K2/TillaggBeslutas.tsx` | Stationer och tillägg, Att besluta | ja | 10 |
| 39 | Stationer per enhet, karta, planritning | `R/CustomerEquipmentSection.tsx` | Stationer och tillägg, Beståndet | ja | 10 |
| 40 | Tillägg och utfall, betald till och med, registrera Fortnox-faktura, efterskänk | `K2/TillaggUtfall.tsx`, `R/AddonCoveragePanel.tsx` | Stationer och tillägg, Tillägg och utfall | ja | 10 |
| 41 | Avtalat antal stationer mot på plats | `UnitSettings`, `PartSettings` (`agreed_station_counts`) | Stationer och tillägg, Avtalat mot på plats | ja | 10 |
| 42 | Så faktureras kunden: frekvens, ankarmånad, avtalsår | `FaktureringGrupp` | Fakturering och intäkter, Så faktureras kunden | ja | 11 |
| 43 | Samlingsfaktura eller en per avtal | `K2/KundensAvtalsfakturering.tsx` | Fakturering, Så faktureras kunden | ja | 11 |
| 44 | Ärenden per ärende eller samlat per månad | `R/AdhocGroupingRow.tsx` (två ställen) | Fakturering, Så faktureras kunden | ja | 11 |
| 45 | Tilläggsregler och faktureringsgrupper | `FaktureringGrupp`, `R/AddonBillingGroupsPanel.tsx` | Fakturering, Så faktureras kunden | ja | 11 |
| 46 | Fakturaväg: e-post, e-faktura, brev | `src/components/admin/invoicing/InvoiceDeliveryPanel.tsx` | Fakturering, Så faktureras kunden | ja | 11 |
| 47 | Referenser på fakturan: Er referens, diarienummer | `R/ContractReferencesSection.tsx`, `ReferenserGrupp` | Fakturering, Så faktureras kunden | ja | 11 |
| 48 | Kontrollera fakturorna (fakturaplanen) | `K2/useFakturaKontroll.tsx` | Fakturering, knappen Kontrollera fakturorna | ja | 11 |
| 49 | Kommande fakturor med förhandsvisning | `R/BillingChainSection.tsx:259`, `R/useUpcomingInvoices.ts`, `R/PlannedInvoicePreviewModal.tsx` | Fakturering, Kommande | ja | 11 |
| 50 | Fakturor, importerad historik, koppla Fortnox-faktura till period | `R/BillingChainSection.tsx` `InvoiceGroup`, `R/LinkFortnoxInvoiceModal.tsx` (i `K2/AvtalsInstallningar.tsx:81`) | Fakturering, Fakturor | ja | 3 (manuella Fortnox) + 11 |
| 51 | Makulerad faktura, dubbel täckning, station utan ärende, avtalsdag att kontrollera | `K2/UppgiftModal.tsx`, `R/WorkItemActionModals.tsx` (öppnas från Att göra) | Fakturering, Att rätta överst + Att göra | ja | 5 + 11 |
| 52 | Intäkter: total, avtal, merförsäljning, per år, per enhet | `R/RevenueSection.tsx`, `R/WorkChainSection.tsx`, `src/utils/customerRevenue.ts` | Fakturering och intäkter, Intäkter | ja | 11 (talen i 1) |
| 53 | Betalningsspärr: sätt, häv, pausa, undanta | `R/PaymentBlockSection.tsx`, remsan `PaymentBlockStrip` | Fakturering och intäkter, Betalningsspärr | ja | 11 |
| 54 | Kundnummer, org.nr, Fortnox-status, Er referens | `R/RecordHeader.tsx`, `R/CustomerRecordContent.tsx:1276` | Kunduppgifter | ja | 12 |
| 55 | Redigera kund | länken Redigera kund i `R/RecordHeader.tsx` (öppnar kundlistan) | Kunduppgifter, Redigera kunduppgifter | ja | 12 |
| 56 | Kundens inloggningar, roller, kontohistorik | `R/AccessAccountsSection.tsx` | Kundens inloggning | ja | 12 |
| 57 | Gör om kunden till en kund med flera enheter | `R/UnitsSection.tsx` (visas för HK utan enheter, `R/CustomerRecordContent.tsx:1158`) | Enheter och regioner, Plats och adress | ja | 8 |
| 58 | Anteckningar: ny, viktigt, uppföljning, klar | `K2/Anteckningar.tsx`, `K2/notes.ts` | Anteckningar | ja | 12 |

Kontroll: 58 rader, varje rad har målavsnitt och etapp. Etapp 13 lägger till en automatisk täckningskontroll (test som läser funktionslistan och kräver en sökträff i `Hitta i kundkortet` per rad).

---

## 3. Arkitektur

### 3.1 Ny ram

```
src/components/admin/customers/record/
  CustomerRecordContent.tsx      behålls som ingång (peek + full). Full-läget lämnar över till KundkortRam från etapp 4.
  kundkort3/
    KundkortRam.tsx              layout: huvud, Du tittar på, meny till vänster, avsnittet till höger
    KundkortContext.tsx          data, urval, avsnitt, öppna rutor, handlingar (select, openSection, decideAddons ...)
    Meny.tsx                     menyn efter ansvar med siffror; på mobil bakom menyknappen
    Urvalsrad.tsx                "Du tittar på" + sökbar väljare (ersätter ContractTree)
    HittaIKundkortet.tsx         sök bland funktionerna (etapp 5)
    avsnitt.ts                   avsnittens id, rubriker, grupper, mappning från gamla ?tab= och ?panel=
    avsnitt/
      Oversikt.tsx  AvtalInnehall.tsx  Enheter.tsx  Priser.tsx  Loptid.tsx
      Arenden.tsx   Stationer.tsx      Fakturering.tsx
      Kunduppgifter.tsx  Inloggning.tsx  Anteckningar.tsx
src/shared/kundkortTal.ts        EN källa för tal (fakturor, intäkter, datum, antal, Att göra)
src/shared/kundkortTal.test.ts
src/shared/kundkortUrl.ts        läs och skriv URL:en, alla gamla former (ersätter readInitialView)
src/shared/kundkortUrl.test.ts
```

Principer:

- **Varje avsnitt är en egen fil** och läser allt via `useKundkort()` (contexten). Då kan agenter bygga om olika avsnitt parallellt utan att röra samma fil. `CustomerRecordContent.tsx` krymper till state, datahämtning och contexten.
- **Befintliga komponenter återanvänds.** Etapp 4 lägger dem som de är i rätt avsnitt. `AvtalsInstallningar` tar redan en grupp (`group`-propen, `R/CustomerRecordContent.tsx:1250`). Ett avsnitt visar en fast uppsättning grupper i stället för grupplistan.
- **Menyn efter ansvar** (skissen): Översikt; Avtalet: Avtal och innehåll, Enheter och regioner, Priser och prislista, Löptid och uppsägning; Löpande arbete: Ärenden och kontroller, Stationer och tillägg, Fakturering och intäkter; Kunden: Kunduppgifter, Kundens inloggning, Anteckningar.
- **Avsnitt monteras vid första besöket och ligger sedan kvar dolda med `hidden`.** Det följer regeln att flikpaneler aldrig avmonteras (minnet: ärendemodal-redesign) men slutar montera allt vid start, vilket är en stor del av laddtiden.
- **Plats och avtal skiljs åt** (skissen). Urvalet är en kundrad (kund, region, del, enhet). Avtalet väljs med avtalsväljaren överst i de avsnitt som gäller ett avtal, bara när kunden har fler än ett avtal.
- **Liten kund** (en kundrad, ett avtal): ingen urvalsrad, ingen avtalsväljare.

### 3.2 URL och omdirigeringar

Ny form: `?avsnitt=<id>&urval=<urval>&avtal=<contractId>&under=<underflik>`.

- `urval=` behåller dagens namn och format (`enhet:<id>`, `del:<id>`, `avtal:<id>`), eftersom det redan finns i länkar och i `selection.test.ts`. Förslag i fråga 3.
- `readInitialView` (`K2/selection.ts:534`) flyttas till `src/shared/kundkortUrl.ts` och utökas. Alla gamla former läses för alltid:

| Gammal länk | Ny plats |
|---|---|
| `?tab=oversikt`, `?tab=avtalskarta`, `?tab=avtal` | `avsnitt=oversikt` (med `avtal=` om `contract=` finns) |
| `?tab=anteckningar` | `avsnitt=anteckningar` |
| `?tab=arenden` | `avsnitt=arenden` |
| `?tab=utrustning` | `avsnitt=stationer` |
| `?tab=fakturering` | `avsnitt=fakturering&under=fakturor` |
| `?tab=intakter` | `avsnitt=fakturering&under=intakter` |
| `?tab=installningar&panel=avtalet,omfattning,innehall,uppfoljning` | `avsnitt=avtal` med gruppen öppen |
| `?tab=installningar&panel=prislista` | `avsnitt=priser` |
| `?tab=installningar&panel=fakturering` | `avsnitt=priser` (premie) eller `fakturering&under=sa` när `todo=anchor_verify` |
| `?tab=installningar&panel=referenser` | `avsnitt=fakturering&under=sa` |
| `?tab=installningar&panel=loptid` | `avsnitt=loptid` |
| `?tab=installningar` utan panel, kunden vald | `avsnitt=kund` |
| `?tab=installningar` med enhet eller del vald, `?tab=enheter` | `avsnitt=enheter` |
| `?tab=atkomst` | `avsnitt=inloggning` |
| `?todo=addon_decide` | `avsnitt=stationer` och beslutsrutan öppnas |
| `?todo=<annan uppgift>` | uppgiftens ruta öppnas ovanpå avsnittet den hör till |

Länkar som skapas i koden i dag och som byts till den nya formen i etapp 4 (de gamla fortsätter fungera för notiser som redan ligger i databasen och i mejl):

- `src/shared/contractWorkItems.ts:96` till `:114` (arbetslistan, notiser, kundlistan)
- `R/PaymentBlockSection.tsx:82`, `:296`, `src/components/shared/PaymentBlockNotice.tsx:32`
- `src/components/communication/NotificationBell.tsx:142`, `NotificationModal.tsx:184`
- `src/components/admin/invoicing/InvoiceDetailModal.tsx:181`

URL:en skrivs med `replaceState` som i dag (`R/CustomerRecordContent.tsx:519` till `:531`). Byte av avsnitt blir `pushState` så bakåtknappen fungerar (fråga 4).

### 3.3 En källa för tal: `src/shared/kundkortTal.ts`

Rena funktioner med tester. Alla avsnitt, huvudet, menyn och peek läser härifrån.

**Fakturor.** En klassning per faktura:

- `slag`: `premie` | `tillagg` | `arbete` (dagens `invoiceKind` finns i två varianter: `R/BillingChainSection.tsx:95` lägger tilläggsstationer i merförsäljning, `src/utils/customerRevenue.ts:84` lägger dem i avtalsintäkt).
- `lage`: `utkast` (`pending_approval`, `draft`) | `skickad` | `delbetald` | `betald` | `forfallen` | `makulerad`. Regeln för förfallen finns redan i `R/BillingChainSection.tsx:68` och flyttas hit.
- `ursprung`: `portalen` | `fortnox_import` (F-nummer, `is_historical`) | `import_antagande` (INV-nummer med `is_historical`, skapad av importen, se `R/BillingChainSection.tsx:567`) | `fortnox_direkt` (finns bara i Fortnox-spegeln, etapp 3) | `underlag` (bara i `contract_billing_items`).

`summeraFakturor()` ger: fakturerat (skickat, delbetalt, betalt, förfallet; aldrig utkast eller makulerat), varav premie, tillägg, arbete, utkast som väntar, förfallet, historik. **Utkast räknas aldrig som fakturerat eller intäkt.** I dag räknas de med (`R/BillingChainSection.tsx:159`, `src/utils/customerRevenue.ts:97`), se avsnitt 5.

`intakter()` = fakturerat + utförda ärenden från tiden före portalen (dagens `buildRevenueEntries` med beloppsspärren, `src/utils/customerRevenue.ts:148`) + underlag utan faktura. Samma funktion ger Fakturerings summarad, Intäkter, Översiktens Läget och Avtal och innehålls Så går avtalet. `R/BillingChainSection.tsx:158` till `:197` räknar i dag egna summor utan beloppsspärren och slutar göra det.

`senasteFaktura()` = senaste fakturan som nått kunden (skickad eller betald), efter fakturadatum, oavsett ursprung. Används i Läget (`R/CustomerPulseRow.tsx:60`).

**Datum.**

- `nastaSistaUppsagningsdag` (`src/shared/avtalsTidslinje.ts:168`) blir den enda källan för sista uppsägningsdag. `lastNoticeDate` (`src/hooks/useCustomerRecord.ts:1169`) och dess användning i `R/ContractTimelineList.tsx:102` tas bort.
- Avtalets sista dag visas alltid som sista dagen (dagen före `contract_end_date` när slutet lagras exklusivt), som Löptid redan gör (`src/shared/avtalsTidslinje.ts:190`).
- Avtalsåret: ett uttryck `avtalsaretBorjar(contract)` som följer `billing_anchor_month` och avtalsdagen likadant i Löptid, Avtal och Fakturering.
- Ett datumformat i kortet: `datum(iso)` ger `ÅÅÅÅ-MM-DD`, `manad(iso)` ger `2026-11` eller `nov 2026` (fråga 7). Den delade `formatDateSv` i `useCustomerRecord.ts:1148` ändras inte (används utanför kortet), kortet slutar använda den.

**Antal.**

- `raknaEnheter(root, units)` ger `{ regioner, enheter, totalt }`. Regioner räknas aldrig som enheter. Används av huvudet (`R/RecordHeader.tsx:97`), urvalsraden och menyn. Dagens träd räknar `tc.units.length` med regioner (`K2/ContractTree.tsx:293` till `:295`).
- `avtalForEnhet(unit, contracts, contractSites)` räknar avtal som täcker enheten: eget avtal, `contract_sites` och `covers_all_sites`. Samma logik som `coveredByContracts` (`src/hooks/useCustomerRecord.ts:739`). Ersätter `contracts.filter((c) => c.customer_id === unit.id)` i `R/UnitsSection.tsx:174` som ger "Avtal 0".

**Att göra.** `byggAttGora()` slår ihop fyra källor till en lista med en nyckel per sak, så inget visas två gånger:

1. arbetslistan (`contract_work_items`, `src/hooks/useContractWorkItems.ts`)
2. avtalets kompletthet (`R/contractCompleteness.ts:147` till `:179`)
3. Kräver handling för kontroller (`R/ContractCasesSection.tsx:1307`, predikatet delas redan med rad `:1157`)
4. anteckningar med viktigt eller passerad uppföljning (`K2/notes.ts` `noteTodos`)

Varje punkt bär `avsnitt` så menyn kan visa siffran per avsnitt och Översikt hela listan.

### 3.4 Laddning: varför 12 till 40 s och vad vi gör

**Vad som körs i dag när kortet öppnas** (uppmätt i koden):

1. `useCustomerRecord` (`src/hooks/useCustomerRecord.ts:471`): kundraden, sedan föräldern, sedan enheterna, i följd. Därefter 14 frågor parallellt (`:514` till `:648`). Därefter i följd: multisite-roller och deras profiler (`:653`), inloggningsstatistik och kontohändelser (`:697`), ärendeuppslag i tre tabeller för arbetsraderna (`:860`). Sidan visar bara en snurra tills allt är klart (`src/pages/admin/CustomerRecordPage.tsx:21`).
2. När kortet ritats startar i `R/CustomerRecordContent.tsx`: fakturaplaneraren `useUpcomingInvoices` (`:326`, `ContractInvoiceGenerator.planCombinedForCustomer` med egna frågor per avtal), `useContractPartsFor`, `useStationInfo`, `useContractLines`, `useFrameworkAgreements`, `useAddonBricks`, `useContractWorkItems`, `useCustomerNotes`, `useRegionShapes`, `useFakturaKontroll`, betalningsspärrens remsa och sektion (läser `invoices` igen, `R/PaymentBlockSection.tsx:158`), `InvoiceDeliveryPanel`.
3. Alla flikpaneler utom Utrustning är monterade dolda (`R/CustomerRecordContent.tsx:1461`). Inställningar monterar `AvtalsInstallningar` med egna läsningar (`K2/AvtalsInstallningar.tsx:150`, `:249`) och `SettingsTab` (`K2/SettingsTab.tsx:51`), Ärenden monterar `ContractCasesSection` (2 029 rader).
4. Stationerna läses fyra gånger med sidindelning: `useStationInfo` och `useAddonData` (`K2/useKundkortData.ts:105`, `:236`), `useAddonBricks` (`src/hooks/useAddonBricks.ts:140`), `useRegionMap` (`K2/useRegionMap.ts:75`).
5. `useContractWorkItems` hämtar arbetslistan för ALLA kunder (`p_root_customer_id: null`, `src/hooks/useContractWorkItems.ts:40`) och filtrerar i webbläsaren (`R/CustomerRecordContent.tsx:392`). Mätt i databasen: 0,63 s för alla mot 0,17 s för WBAB ensam, plus realtidskanalen.

**Varför snurror aldrig blir klara och listor blir tomma.** Rollen `authenticated` har `statement_timeout=8s`. Fel i sekundärdata sväljs och blir tomma listor utan meddelande: `invoicesRes.error ? [] :` (`src/hooks/useCustomerRecord.ts:844`), likaså tillägg, premie, omfattning (`:724` till `:726`), ärenden (`:779`), scheman (`:843`), arbetsrader (`:849`). En fråga som slår i taket ger alltså ett kort som ser tomt ut. Planerarens snurra (`R/BillingChainSection.tsx:274`, `R/CustomerRecordContent.tsx:1042`) har ingen tidsgräns. Fable fick `TIMEOUT ready` för Rågstackens Översikt, Fakturering, Intäkter och Inställningar (`log_cap1.txt`, `log_cap2.txt`).

**Plan (etapp 2):**

1. **Felrutor i stället för tomma listor.** `useCustomerRecord` returnerar `errors: Partial<Record<Datamängd, string>>`. Varje avsnitt som visar en mängd som felat visar rutan "Kunde inte hämta fakturor. Försök igen." med knapp som läser om just den mängden. Konsolloggen behålls.
2. **Kärnan först.** Kundraden, föräldern och enheterna hämtas i en fråga (`or(id.eq.X,parent_customer_id.eq.X)` när raden är huvudkontor, annars två). Avtal, omfattning och premietrappa i första vågen. Huvudet och menyn ritas när kärnan finns. Övrigt (fakturor, underlag, ärenden, kontroller, arbetsrader, åtkomst) hämtas parallellt efteråt och varje avsnitt visar sitt eget laddläge.
3. **Avsnitt monteras vid första besöket** (gäller från etapp 4, i etapp 2 görs samma sak för flikpanelerna: montera vid första klick, sedan `hidden`).
4. **En stationsläsning.** `useStationer(familyIds)` läser `equipment_placements`, `floor_plans`, `indoor_stations` en gång och ger det som `useStationInfo`, `useAddonData`, `useAddonBricks` och `useRegionMap` behöver.
5. **Arbetslistan per kund.** Kortet använder `fetchContractWorkItems(root.id)` (`src/hooks/useContractWorkItems.ts:57`) och lyssnar på samma realtidskanal. Den globala storen lämnas orörd för arbetslistans sida.
6. **Tidsgräns på snurror.** 15 s, sedan felruta med Försök igen.
7. **Mätning.** `performance.mark` per datamängd och avsnitt, utskrift i konsolen i dev. Före och efter för Rågstacken, WBAB, Lomma och Stockholms Kommun skrivs in i leveransen.
8. **Cache mellan avsnitt.** Ingen ny beroendemodul (react-query finns inte). En enkel minnescache per `root.id` i contexten räcker, med ogiltigförklaring efter skrivningar (dagens `reloadKey`).
9. **Utreds i etappen:** frågan mot `invoices` med `invoice_items` inbäddat kör fyra RLS-policyer per rad (`pg_policies`: `inv_internal_all`, `inv_customer_read`, `inv_technician_select`, rabattpolicyn). Mät den som admin för WBAB med `EXPLAIN ANALYZE` i en session med användarens JWT. Om den är långsam: läsfunktion med `SECURITY DEFINER` och egen behörighetskontroll, som `contract_work_items`.

### 3.5 Ingen funktionsflagga

Christians beslut. Konsekvenser som planen tar hand om:

- Etapp 4 (ramen) är den stora flytten. Allt flyttar in i menyn i samma leverans, med befintliga paneler, och flikraden, trädet och den röda knappen i huvudet tas bort i samma leverans. Det ger ett komplett kort direkt.
- Etapperna 5 till 12 byter bara innehåll i ett avsnitt i taget. Gamla komponenter som slutar användas tas bort i samma leverans eller i etapp 13 om de fortfarande importeras någon annanstans.
- Klicktestlistan körs direkt efter push. Fel rättas i en rättningsleverans (tredje siffran i versionen) samma dag innan nästa etapp börjar.
- Före etapp 4 tas en skärmdump och textdump av dagens kort för de fyra kunderna (Fables `cap1.mjs` till `cap3.mjs` kan återanvändas) så det finns facit att jämföra mot.

---

## 4. Etapper

Gemensamt för alla etapper:

- **Kontroller:** `node scripts/type-check.mjs` (inga nya fel), `npx vitest run` (grönt), `npx eslint <ändrade filer>` (inga nya fel), `npm run build`.
- **Changelog:** en post eller punkt i `src/constants/changelog.ts` samma leverans. Versionsförslag: 3.169.0 till 3.171.0 för etapp 1 till 3, 4.0.0 för ramen (ny generation enligt filens egna regler), sedan 4.1.0 och uppåt (fråga 1).
- **Commit och push till main** efter gröna kontroller, av orkestreraren.
- **Klicktest direkt efter push** på de fyra kunderna: Rågstacken #91 (premiekund, ett avtal, en enhet), WBAB #5007 (53 enheter, delar, 157 ärenden), Lomma #5008 (regionskund, 4 regioner, 5 enheter, avropsavtal som täcker alla), Stockholms Kommun #6001 (regioner och förvaltningar med eget avtal och eget kundnummer). Plus en kund utan avtal och en kund med avslutat avtal.
- **Text:** svensk UI-text utan tankstreck, datum ÅÅÅÅ-MM-DD, inga piller (platt text med statuspunkt), ikoner framför textknappar (egna SVG i `src/components/icons/Icon.tsx`), modalstandarden, temasystemet (ljust och mörkt). Döp inte om och gör inte om sådant som etappen inte nämner.
- **(i)-förklaringarna** i `K2/installningarHjalp.ts` (83 st) följer med när en inställning flyttar. Ingen förklaring får försvinna.

### Översikt

| Etapp | Namn | Storlek | Beror på | Parallellt med |
|---|---|---|---|---|
| 1 | Talen stämmer | M | | 2 (se villkor) |
| 2 | Laddning och felrutor | M | | 1 |
| 3 | Fakturor skickade direkt i Fortnox | M | 1 | |
| 4 | Ny ram: meny, Du tittar på, URL | L | 1, 2 | |
| 5 | Översikt och en Att göra | M | 4 | 8, 10, 12 |
| 6 | Avtal och innehåll | M | 4 | 8, 10, 12 |
| 7 | Löptid och uppsägning | S till M | 6 | 8, 10, 12 |
| 8 | Enheter och regioner | L | 4 | 5, 6, 7, 10, 12 |
| 9 | Priser och prislista | M | 6, 8 | 10, 12 |
| 10 | Ärenden och kontroller, Stationer och tillägg | M | 4 | 5, 6, 7, 8, 9, 12 |
| 11 | Fakturering och intäkter | L | 3, 9 | 12 |
| 12 | Kunduppgifter, Kundens inloggning, Anteckningar | S till M | 4 | 5 till 11 |
| 13 | Liten kund, mobil, städning, slutgranskning | M | alla | |

Storlek: S = under en dag, M = en till två dagar, L = två till fyra dagar agentarbete inklusive tester.

Parallellt bara i disjunkta filer. Delade filer som bara orkestreraren rör: `src/constants/changelog.ts`, `kundkort3/avsnitt.ts`, `kundkort3/KundkortContext.tsx`. Behöver en parallell etapp något nytt i contexten lämnar agenten ett förslag i rapporten och orkestreraren lägger in det.

---

### Etapp 1: Talen stämmer

**Mål.** Samma belopp, datum och antal i hela dagens kort, innan något flyttas. Rättar felen i avsnitt 5 (utom tomma listor, som är etapp 2, och manuella Fortnox-fakturor, som är etapp 3).

**Filer.**
- Ny: `src/shared/kundkortTal.ts`, `src/shared/kundkortTal.test.ts`.
- Ändras: `R/ContractTimelineList.tsx` (rad 102: använd `nastaSistaUppsagningsdag`; option visar Beslut om option senast), `R/RecordHeader.tsx` (antal via `raknaEnheter`, datum via `datum()`), `K2/ContractTree.tsx` (rad 293 till 295: enheter utan regioner), `R/UnitsSection.tsx` (rad 174: `avtalForEnhet`), `R/BillingChainSection.tsx` (summor och klassning från `kundkortTal`, utkast som egen rad "Väntar på godkännande", etiketten "från Fortnox" bara för F-nummer), `src/utils/customerRevenue.ts` (`invoiceKind` och utkast via `kundkortTal`, underlagsraders slag efter artikel och ärende, inte "engång"), `R/RevenueSection.tsx` (rubriker: Årspremie, Tillägg, Arbete utöver avtalet), `R/CustomerPulseRow.tsx` (`senasteFaktura`, datumformat), `K2/AgreementDocument.tsx:533` (avtalstidens sista dag), `K2/AvtalsTidslinje.tsx:205` (avtalsåret enligt `avtalsaretBorjar`).
- Rör inte `src/hooks/useCustomerRecord.ts` i denna etapp om etapp 2 körs parallellt. `lastNoticeDate` får ligga kvar oanvänd och tas bort i etapp 2.

**Får inte ändras.** Fakturaplaneraren och cronen (`src/shared/contractPlanner.ts`, `src/services/contractInvoiceGenerator.ts`), hur fakturor skapas, Fortnox-flödet, peek-panelens utseende, den delade `formatDateSv`.

**Risker.** `customerRevenue.ts` används också av Ärenden och andra vyer: kör `grep -rn "customerRevenue"` och kontrollera varje anropare. Att utkast slutar räknas som intäkt ändrar siffror som personalen är van vid: changelog-texten säger det rakt.

**Tester.** `kundkortTal.test.ts`: fakturaklassning (premie, tillägg, arbete, utkast, makulerad, förfallen bara när skickad), summering utan utkast, beloppsspärren för ärenden, sista uppsägningsdag för Rågstackens data (`contract_end_date 2026-11-01`, 3 mån, rullande, i dag 2026-12-21 ger 2027-08-01 oavsett tidszon och sommartid; kör testet med `TZ=Europe/Stockholm` och `TZ=UTC`), option ger ingen sista uppsägningsdag, `raknaEnheter` för Lomma (4 regioner, 5 enheter), `avtalForEnhet` med `covers_all_sites`. Befintliga `avtalsTidslinje.test.ts` och `selection.test.ts` ska vara gröna.

**Klicktest.**
- Rågstacken: huvudet säger sista uppsägningsdag 2027-08-01, samma som Löptid och tidslinjen. Avtalstid i § står med sista dag 2026-10-31. Avtalsåret säger samma sak i Löptid och Inställningar Fakturering.
- Rågstacken: Fakturering och Intäkter visar samma totala belopp för skickat och betalt. "Från Fortnox" står bara vid F-951.
- WBAB: Fakturering och Intäkter visar samma totalsumma. Utkasten (premien 74 591 kr och tilläggen) står som Väntar på godkännande och räknas inte som fakturerat.
- Lomma: huvudet och trädet säger 5 enheter och 4 regioner. Enhetslistan visar avtal 1 för enheter som täcks av avropsavtalet. Huvudet visar ingen sista uppsägningsdag (option) utan Beslut om option senast, eller ingenting om datum saknas.
- Stockholms Kommun: förvaltningar med eget avtal visar rätt antal avtal.
- Alla datum i huvudet och Läget står som ÅÅÅÅ-MM-DD.

**Changelog (buggfix).** "Kundkortet visar samma sista uppsägningsdag överallt", "Enheter och regioner räknas lika i huvudet och listan", "Fakturor som väntar på godkännande räknas inte längre som fakturerat", "Fakturering och Intäkter visar samma belopp".

---

### Etapp 2: Laddning och felrutor

**Mål.** Huvudet syns under 2 s. Inget avsnitt är tomt utan att säga varför. Ingen snurra utan slut.

**Filer.** `src/hooks/useCustomerRecord.ts` (fasad laddning, `errors`, ta bort `lastNoticeDate`), `src/pages/admin/CustomerRecordPage.tsx` (snurra bara tills kärnan finns), `R/CustomerRecordContent.tsx` (flikpaneler monteras vid första klick, felrutor, arbetslistan per kund), ny `K2/useStationer.ts` som ersätter de fyra stationsläsningarna i `K2/useKundkortData.ts`, `src/hooks/useAddonBricks.ts`, `K2/useRegionMap.ts`, ny `kundkort3/Felruta.tsx`, `R/useUpcomingInvoices.ts` (tidsgräns).

**Får inte ändras.** Datamängdernas innehåll (samma kolumner), `useContractWorkItems` globala store för arbetslistans sida, realtidsprenumerationerna, peek-panelen (den använder samma krok och ska fortsätta fungera).

**Risker.** Avsnitt som i dag förutsätter att allt finns när de ritas kan krascha på `undefined`. Varje mängd får ett tydligt "laddar" eller "fel" i typen, inte `[]`. Fasningen får inte ge två olika urval innan träd och data finns (dagens `rawUrval` sätts från `data.customer`).

**Tester.** Enhetstest för felhanteringen (mockad Supabase som felar på `invoices` ger `errors.invoices`, inte tom lista). Test för `useStationer` att varje tabell läses en gång. `vitest` för `selection.test.ts` oförändrat grönt.

**Klicktest.**
- Öppna de fyra kunderna med tom cache (hård omladdning). Huvud och flikrad syns inom 2 s. Mätvärdena från konsolen skrivs in i leveransrapporten, före och efter.
- Simulera fel (blockera `rest/v1/invoices` i webbläsarens nätverksverktyg): Fakturering och Intäkter visar "Kunde inte hämta fakturor. Försök igen." Försök igen läser om och visar fakturorna.
- Utrustning, Tillägg och utfall, regionkartan (Lomma, välj Bjärred) och Besluta tillägg visar samma stationsantal som före.
- Arbetslistans sida (`/admin/...` arbetslistan) visar samma uppgifter som före.

**Changelog (andring).** "Kundkortet visar huvudet direkt och laddar resten i bakgrunden", "Går något inte att hämta står det vad, med knappen Försök igen".

---

### Etapp 3: Fakturor skickade direkt i Fortnox

**Mål.** Fakturor som skickats för hand i Fortnox och inte finns i portalen syns i kundkortet, märkta "Skickad direkt i Fortnox", räknas in i fakturerat och intäkter, och kan kopplas till rätt avtalsperiod.

**Bakgrund (SELECT 2026-12-21).** Spegeln `fortnox_fakturor` (nattjobb `api/cron/fortnox-fakturaspegel.ts`, data från 2026-02-02) har 1 352 fakturor som inte är makulerade. 503 finns i `invoices`. **196 fakturor på 2 566 173 kr netto tillhör kundnummer som finns i portalen men saknas i `invoices`** och syns därför inte i något kundkort. 653 till tillhör kundnummer som inte finns i portalen (privatkunder och andra). För Rågstacken och WBAB finns däremot alla Fortnox-fakturor redan i `invoices` (se avsnitt 5.1).

**Filer.**
- Migration `supabase/migrations/2026MMDD_kundkort_fortnox_fakturor.sql`: läsfunktion `kundkort_fortnox_fakturor(p_root uuid)` med `SECURITY DEFINER`, behörighetskontroll som `contract_work_items` (admin, koordinator), som returnerar spegelns fakturor för familjens kundnummer (via `customers.customer_number` och `fortnox_customer_numbers` för enheter med egna nummer) som inte matchar någon rad i `invoices` (`fortnox_document_number`, `F-<nr>` eller nummer). Inga kundnamn i funktionen. Ingen skrivning.
- `src/hooks/useCustomerRecord.ts` (ny datamängd `fortnoxDirekt`), `src/shared/kundkortTal.ts` (ursprung `fortnox_direkt`), `R/BillingChainSection.tsx` (gruppen "Skickade direkt i Fortnox" med förklaringen "Fakturan finns i Fortnox men skapades inte i portalen. Koppla den till en period så räknas perioden som fakturerad."), `R/LinkFortnoxInvoiceModal.tsx` (förvald faktura när den öppnas från raden), `R/RevenueSection.tsx`.

**Får inte ändras.** Spegelns tabell och nattjobb, `ContractInvoiceImportService` (kopplingen sparar som i dag en historisk F-faktura), Fortnox-skrivningar.

**Risker.** Dubbelräkning om matchningen missar ett format (kontrollera mot de 503 som matchar i dag). Krediter (`kredit = true`, 64 av de saknade) ska dra av, inte läggas till. Spegeln är upp till ett dygn gammal: visa "Hämtad från Fortnox <datum>". Kundnummer på enheter (Stockholms Kommun) måste mappas rätt.

**Tester.** Test i `kundkortTal.test.ts` att en spegelfaktura som redan finns som `F-<nr>` inte räknas två gånger, att kredit drar av. SQL-test i torrkörning: funktionen för WBAB och Rågstacken ger 0 rader (allt matchat), för en kund bland de 196 ger rätt rader.

**Datakörning.** Ingen. Migrationen är schema. Christians ja krävs ändå för att köra migrationen (minnet: godkänn varje steg för databas).

**Klicktest.**
- Rågstacken och WBAB: ingen rad "Skickade direkt i Fortnox", samma summor som efter etapp 1.
- En kund ur listan med saknade (orkestreraren tar fram tre kundnummer med SELECT): raderna syns, summan stämmer med Fortnox, Koppla till period öppnar rutan med fakturan förvald, efter kopplingen flyttar raden till Årspremie som F-faktura.
- Kunden i kundlistan utan fakturor alls: inget nytt syns.

**Changelog (nyhet).** "Fakturor som skickats direkt i Fortnox syns i kundkortet och kan kopplas till rätt period".

---

### Etapp 4: Ny ram: meny efter ansvar, Du tittar på, ny URL

**Mål.** Kortet får skissens ram i en leverans: menyn efter ansvar till vänster (med Avtalet, Löpande arbete och Kunden som grupper), raden Du tittar på med sökbar väljare, avsnitten till höger. Alla 58 funktioner ligger i sitt målavsnitt med de befintliga panelerna. Flikraden, trädet, brödsmulorna och den röda Säg upp-knappen ovanför flikarna tas bort i samma leverans.

**Filer.**
- Nya: `kundkort3/KundkortRam.tsx`, `KundkortContext.tsx`, `Meny.tsx`, `Urvalsrad.tsx`, `avsnitt.ts`, `avsnitt/*.tsx` (elva filer), `src/shared/kundkortUrl.ts` + test.
- Ändras: `R/CustomerRecordContent.tsx` (full-läget renderar `KundkortRam`; state och handlingar flyttar till contexten; peek-läget orört), `K2/selection.ts` (`readInitialView` flyttar, `RECORD_TABS` ersätts av avsnitten), länkskaparna i 3.2.
- Tas bort i samma leverans: flikraden (`R/CustomerRecordContent.tsx:1432` till `:1459`), trädet i layouten (`:1398` till `:1401`), brödsmulorna (`:1406` till `:1428`), knappen `uppsagningKnapp` (`:733`), som flyttar till avsnittet Löptid och uppsägning med samma rutor (`SagUppAvtaletModal`, `AngraUppsagningModal`). `K2/ContractTree.tsx` ligger kvar som fil tills etapp 13 (väljaren återanvänder `buildTree` och sökningen).

**Innehåll per avsnitt i denna etapp (befintliga paneler, flyttade):**

| Avsnitt | Innehåll i etapp 4 |
|---|---|
| Översikt | `renderOverview()` som i dag (Läget, avtalet som papper, Att göra, Anteckningar-rutan, tidslinjen) |
| Avtal och innehåll | `AgreementDocument` + `AvtalsInstallningar` med grupperna Avtalet, Omfattning, Innehåll och utrustning, Uppföljning; `AvtalsPuls`; avslutade avtal, importrester, Nytt avtal, Förnya |
| Enheter och regioner | `UnitsSection`; vald enhet: `UnitSettings`; vald del eller region: `PartSettings`; Ny del och Dela upp |
| Priser och prislista | `AvtalsInstallningar` grupperna Fakturering (premien, korrigera pris, prisjustering) och Prislista; `KundensAvtalsfakturering` (Indexera alla) |
| Löptid och uppsägning | `AvtalsTidslinje`, gruppen Löptid, Säg upp avtalet och Ångra, avetableringsavgiften, Radera avtalet |
| Ärenden och kontroller | `CustomerCasesSection` |
| Stationer och tillägg | `CustomerEquipmentSection`, `TillaggUtfall`, Besluta tillägg |
| Fakturering och intäkter | underflikar Så faktureras kunden (`KundensAvtalsfakturering`, `AdhocGroupingRow`, `InvoiceDeliveryPanel`, gruppen Referenser), Fakturor och kommande (`BillingChainSection`), Intäkter (`RevenueSection`), Betalningsspärr (`PaymentBlockSection`) |
| Kunduppgifter | sektionen Kunden (kundnummer, org.nr, Er referens) + Redigera kund-länken |
| Kundens inloggning | `AccessAccountsSection` |
| Anteckningar | `Anteckningar` |

Gruppen Fakturering i `AvtalsGrupper` innehåller både premie och faktureringsregler. I denna etapp visas hela gruppen under Priser, och Fakturering länkar dit med texten "Frekvens, ankarmånad och avtalsår ställs in under Priser och prislista tills avsnittet byggts om". Delningen görs i etapp 9 och 11.

**Får inte ändras.** Panelernas innehåll och beteende, rutorna (modaler), peek-panelen, avtalsdokumentet, alla (i)-förklaringar, uppgifternas rutor från `?todo=`.

**Risker.** Störst i planen. Allt state i `CustomerRecordContent` (rad 141 till 186) flyttar till contexten: risk att en ruta inte öppnas från en ny plats. Gå igenom varje `set...`-anrop i filen och ge det en handling i contexten. `hidden`-mönstret: avsnitt monteras vid första besök, avmonteras aldrig. Länkar från notiser måste landa rätt: testa varje rad i tabellen i 3.2.

**Tester.** `kundkortUrl.test.ts` med varje gammal länkform i tabellen 3.2 (minst 20 fall), inklusive `?todo=addon_decide&contract=&unit=`, `?tab=avtalskarta&panel=innehall`, `?tab=installningar&panel=fakturering&todo=anchor_verify`. `selection.test.ts` grönt. Ett test som kräver att varje avsnitt i `avsnitt.ts` har en komponent och varje gammal flik en mappning.

**Klicktest (direkt efter push).**
- Alla fyra kunderna: varje menypunkt öppnar sitt avsnitt utan fel i konsolen. Gå igenom de 58 raderna i avsnitt 2 och bocka av att funktionen finns i sitt avsnitt.
- WBAB: Du tittar på, sök "Burens", välj, alla avsnitt visar bara Burens. Visa hela kunden återställer.
- Lomma: välj regionen Bjärred, Översikt visar kartan och regionens enheter.
- Stockholms Kommun: välj en förvaltning med eget avtal, Avtal och innehåll visar förvaltningens avtal.
- Gamla länkar: klistra in `?tab=installningar&panel=loptid&contract=<id>`, `?tab=utrustning`, `?tab=intakter`, `?todo=addon_decide` och en notis från klockan. Alla landar rätt.
- Säg upp-knappen finns bara under Löptid och uppsägning. Öppna rutan och stäng med Escape, säg inte upp något.
- Bakåtknappen går till förra avsnittet.

**Changelog (nyhet, 4.0.0).** "Kundkortet har fått en meny efter ansvar: Avtalet, Löpande arbete och Kunden", "Välj enhet, del eller region i raden Du tittar på", "Säg upp avtalet finns under Löptid och uppsägning", "Gamla länkar och notiser leder till rätt ställe".

---

### Etapp 5: Översikt och en Att göra

**Mål.** Översikt enligt skissen: Läget, en sammanslagen Att göra (fyra källor, se 3.3), siffror i menyn per avsnitt, enhetens och regionens översikt, regionkartan. Hitta i kundkortet (sök bland funktionerna) i huvudet.

**Filer.** `kundkort3/avsnitt/Oversikt.tsx`, `kundkort3/HittaIKundkortet.tsx`, `src/shared/kundkortTal.ts` (`byggAttGora`), `kundkort3/Meny.tsx` (siffror, via orkestreraren om etapp körs parallellt), `K2/AttGora.tsx` (återanvänds för listan), `R/ContractCasesSection.tsx` (Kräver handling slutar visa det som nu står i Att göra, och länkar dit), `R/contractCompleteness.ts` (Läget i Inställningar visas inte längre som egen lista).

**Får inte ändras.** Arbetslistans RPC och rutorna, kompletthetsreglerna (bara var de visas), `K2/notes.ts`.

**Risker.** Dubbletter eller tappade punkter när fyra källor slås ihop. Varje källa får en nyckel och testet räknar.

**Tester.** `byggAttGora` med WBAB-liknande data (22 rader i dag) ger en lista utan dubbletter, grupperad per avsnitt; antal per avsnitt stämmer med menyns siffror.

**Klicktest.** WBAB: Att göra visar grupper, siffrorna i menyn summerar till listans antal, varje rad öppnar rätt ruta eller avsnitt. Rågstacken: tillägg att besluta står en gång. Lomma, välj region: kartan och enhetstabellen. Hitta i kundkortet: sök "uppsägning", "prislista", "spärr", "inloggning" leder rätt.

**Changelog (nyhet).** "En enda Att göra-lista i kundkortet, med antal i menyn", "Hitta i kundkortet: sök efter en funktion".

---

### Etapp 6: Avtal och innehåll

**Mål.** Avsnittet enligt skissen: Grundfakta, Omfattning, Det här ingår, Besök och takt, Så går avtalet, Historik och tidslinje, Fler avtal. Avtalsväljaren överst när kunden har flera avtal.

**Filer.** `kundkort3/avsnitt/AvtalInnehall.tsx`, återanvänder `AvtaletGrupp`, `OmfattningGrupp`, `InnehallGrupp`, `UppfoljningGrupp` ur `K2/AvtalsGrupper.tsx` (exporteras redan), `K2/AvtalsPuls.tsx`, `R/ContractTimeline.tsx`, `K2/NyttAvtalModal.tsx`. Tidslinjen flyttar från Översikt (`R/CustomerRecordContent.tsx:1040`) hit; Översikt visar bara nästa händelse.

**Får inte ändras.** Gruppernas logik och sparfunktioner (`ContractScopeService`), avtalsdokumentet i peek.

**Risker.** `AvtalsInstallningar` äger gruppernas gemensamma data (`GruppData`). Bygg avsnittet ovanpå `AvtalsInstallningar` med flera grupper öppna samtidigt i stället för att skriva om datan.

**Tester.** Rendertest att varje grupp finns. Befintliga tester gröna.

**Klicktest.** Rågstacken: alla fem delar, markera kontrollerat (avbryt), Nytt avtal (avbryt). WBAB: omfattning med delar. Lomma: täcker hela verksamheten. Kund med avslutat avtal: Förnya. Kund med importrest: Skapa avtal av.

**Changelog (andring).** "Avtal och innehåll samlar grundfakta, omfattning, innehåll, besök och historik".

---

### Etapp 7: Löptid och uppsägning

**Mål.** Löptiden med stapel (start, i dag, sista uppsägningsdag, slut), Säg upp hela avtalet och Säg upp en enhet sida vid sida med "Det här händer", avetablering, radera avtalet. Arvsstege för uppsägning enhet → region eller del → avtal → kund.

**Filer.** `kundkort3/avsnitt/Loptid.tsx`, `K2/AvtalsTidslinje.tsx`, `R/AvtalUppsagning.tsx`, `LoptidGrupp`, avetableringsavgiften ur `K2/SettingsTab.tsx:292` (flyttas, `ContractSettings` slutar visa den), uppsägning av enhet ur `UnitSettings` (flyttas, länk kvar i Enheter).

**Får inte ändras.** `api/avetablering.ts`, uppsägningens regler (`src/utils/contractLifecycle.ts`, minnet: uppsägning styr avtalsstatus, Oneflow rör aldrig statusen), `AvetableringKonsekvens`.

**Risker.** Säg upp är oåterkalleligt i praktiken. Klicktest öppnar bara rutorna. Ingen uppsägning på riktiga kunder.

**Tester.** Rendertest för uppsagt men löpande avtal (Ångra visas), option (ingen sista uppsägningsdag), rullande.

**Klicktest.** Rågstacken: stapeln visar 2027-08-01 som sista uppsägningsdag, samma som huvudet. Öppna Säg upp hela avtalet och Säg upp en enhet, läs Det här händer, stäng. Lomma: option, besked senast. Ett uppsagt avtal (ta fram med SELECT): Ångra uppsägningen syns.

**Changelog (andring).** "Löptid och uppsägning: säg upp hela avtalet eller en enhet, med vad som händer".

---

### Etapp 8: Enheter och regioner

**Mål.** Eget avsnitt med sök, filter (saknar schema, saknar kod, uppsagd, tillägg att besluta) och gruppering (per del, region), kolumnerna Kod, Takt, Stationer, Ärenden, Avtal. Lägg till enhet i tre steg med "Det här händer". Lägg till region. Ny del och Dela upp. Vald enhet, del eller region visar sina inställningar med arvsstegen (enhet → region eller del → avtal → kund) och var värdet kommer ifrån. Gör om till kund med flera enheter.

**Filer.** `kundkort3/avsnitt/Enheter.tsx`, `R/UnitsSection.tsx` (listan byggs om här), `K2/SettingsTab.tsx` (`UnitSettings`, `PartSettings`, utan prisdelarna som etapp 9 tar), `K2/NyDel.tsx`, `K2/useUnitEffective.ts` och `K2/unitGroups.ts` (arvet och grupperingen finns redan), ny `kundkort3/LaggTillEnhet.tsx` (tre steg, återanvänder skapandet i `UnitsSection`).

**Får inte ändras.** `ManageRegionsModal` och regiontriggrarna (3.161 till 3.168), märkningskedjan enhet → region → huvudkund (`src/shared/siteHierarchy.ts`, minnet: resolve-funktionerna, aldrig kolumnen rått), skapandet av enhetsrader och deras användare. Läs skillen `multisite-organisation` först.

**Risker.** WBAB har 53 enheter: listan måste vara snabb och grupperad. Regionskunder: regioner är kundrader men inte enheter (etapp 1:s `raknaEnheter`).

**Tester.** `unitGroups.test.ts` grönt, nya test för filtren, arvsstegen för Lomma (enhet ärver referens från region).

**Klicktest.** WBAB: sök, filtrera Saknar schema, gruppera per del. Lomma: Lägg till enhet, gå igenom stegen till sista, avbryt. Lägg till region (avbryt). Stockholms Kommun: förvaltning visar eget kundnummer. En HK utan enheter: Gör om till kund med flera enheter syns.

**Changelog (nyhet).** "Enheter och regioner: sök, filter och gruppering", "Lägg till enhet i tre steg".

---

### Etapp 9: Priser och prislista

**Mål.** Tre sorters pris enligt skissen: premien (årspremie, trappa, korrigera pris, premie per del), prisjustering (läge, AKI, gränser, mejla kunden, indexera alla), prislistan (avrop och tillägg, styck och timme) med arvsstege för vilken prislista som gäller (enhet → del → avtal → kund).

**Filer.** `kundkort3/avsnitt/Priser.tsx`, premie- och indexdelarna ur `FaktureringGrupp` (`K2/AvtalsGrupper.tsx:865`) delas ut till en ny komponent `K2/PremieGrupp.tsx` (resten av gruppen tas i etapp 11), `PrislistaGrupp`, `R/ContractIndexPanels.tsx`, `R/ContractPremiumSection.tsx`, prisdelarna i `PartSettings` och `UnitSettings`.

**Får inte ändras.** `marginEngine` och premieberäkningen (minnet: avtalsraden bär premien, § 7 äger priset), `PremiumReviewService`, prisregler (rabatt, prisguiden).

**Risker.** Delningen av `FaktureringGrupp` får inte tappa korrigera pris eller kontrollerat-markeringen. Bara admin får korrigera pris.

**Tester.** Rendertest att korrigera pris, trappa, prisjustering och prislista finns. `contractPlanEntries.test.ts` grönt.

**Klicktest.** Rågstacken: trappan 119 000 kr till 126 247 kr, korrigera pris (avbryt), prisjustering Ej bestämt. Lomma: prislistan med timpris per tjänsterad (3.167.0). WBAB: del med egen prismodell. En enhet med egen prislista: arvsstegen visar varifrån.

**Changelog (andring).** "Priser och prislista: premien, prisjusteringen och prislistan på ett ställe".

---

### Etapp 10: Ärenden och kontroller, Stationer och tillägg

**Mål.** Ärenden grupperade (öppna, kontroller mot avtalet, avslutade per månad) så WBAB:s 157 ärenden går att läsa. Kontroller: bokat, utfört, försenat, att boka. Enheter utan schema med Skapa schema. Rumsanalys. Stationer: Att besluta överst (enda stället där tillägg beslutas, övriga länkar hit), beståndet per enhet, tillägg och utfall, avtalat mot på plats.

**Filer.** `kundkort3/avsnitt/Arenden.tsx`, `kundkort3/avsnitt/Stationer.tsx`, `R/CustomerCasesSection.tsx`, `R/ContractCasesSection.tsx` (gruppering), `R/ScheduleFromFollowupPanel.tsx`, `R/RoomAnalysisSection.tsx`, `R/CustomerEquipmentSection.tsx`, `K2/TillaggUtfall.tsx`, `K2/TillaggBeslutas.tsx`. Besluta tillägg i `InnehallGrupp` blir en länk hit.

**Får inte ändras.** Ärendemodalerna och läsvyn `CaseDetailPanel`, `AddonDecisionCore`, automatiskt beslut (3.161.0), ronden. Läs skillen `egenkontroll-rondering`. Minnet: ärendet styr kontrollen.

**Risker.** `ContractCasesSection.tsx` är 2 029 rader. Ändra grupperingen, inte innehållet.

**Tester.** Grupperingsfunktion med test. `tillagg.test.ts` grönt.

**Klicktest.** WBAB: ärenden grupperade, öppna ett ärende i läsvyn. Rågstacken: Besluta tillägg (3 stationer), öppna rutan, stäng utan beslut. WBAB: avtalat mot på plats för en del. Lomma: kartan på en enhet.

**Changelog (andring).** "Ärenden och kontroller grupperade", "Tilläggsstationer beslutas på ett ställe: Stationer och tillägg".

---

### Etapp 11: Fakturering och intäkter

**Mål.** Avsnittet börjar med en mening ("Kunden faktureras årsvis i november, en faktura per avtal, ärenden per ärende, via e-post.") och reglerna med Varför. Underflikar: Så faktureras kunden, Kommande (med Varför per rad), Fakturor (portalens, importerade, skickade direkt i Fortnox, alla märkta), Intäkter, Betalningsspärr. Att rätta överst (makulerad faktura, dubbel täckning, station utan ärende, avtalsdag att kontrollera). Kontrollera fakturorna som knapp.

**Filer.** `kundkort3/avsnitt/Fakturering.tsx`, faktureringsdelen av `FaktureringGrupp` (frekvens, ankarmånad, avtalsår, tilläggsregler) som ny `K2/FaktureringsRegler.tsx`, `K2/KundensAvtalsfakturering.tsx`, `R/AdhocGroupingRow.tsx` (ett ställe), `R/AddonBillingGroupsPanel.tsx`, `InvoiceDeliveryPanel`, `R/ContractReferencesSection.tsx`, `R/BillingChainSection.tsx`, `R/RevenueSection.tsx`, `R/PaymentBlockSection.tsx`, `K2/useFakturaKontroll.tsx`, `R/useUpcomingInvoices.ts` (Varför-texten byggs ur planerarens period och regel).

**Får inte ändras.** Fakturaplaneraren, cronen, utkastens omräkning, Fortnox-skick, betalningsspärrens regler. Läs skillen `fakturering-prislistor` och minnet om billing-arkitektur.

**Risker.** Fakturering finns i dag på fem ställen. Efter etappen ska det finnas på ett: kontrollera att Översikt, Priser och Löptid bara länkar.

**Tester.** Test för meningen (frekvens, ankarmånad, samlingsfaktura, ärenden, fakturaväg) och för Varför-texten per planerad period.

**Klicktest.** Rågstacken: meningen säger årsvis i november. Kommande visar nästa period med Varför. Fakturor visar fyra premiefakturor och F-951, summan stämmer med Intäkter och Översikt. WBAB: utkasten under Väntar på godkännande, Att rätta överst om arbetslistan har sådant. Betalningsspärr: öppna, ändra inget. En kund med manuella Fortnox-fakturor: märkningen och Koppla till period.

**Changelog (nyhet).** "Fakturering och intäkter börjar med hur kunden faktureras och varför", "Kommande fakturor förklarar sig själva".

---

### Etapp 12: Kunduppgifter, Kundens inloggning, Anteckningar

**Mål.** Kunduppgifter mot Fortnox (kundnummer, org.nr, Fortnox-status, Er referens, kontakt, kundgrupp) med Redigera kunduppgifter i kortet i stället för att hoppa till kundlistan. Kundens inloggning med personer, roller, användning och kontohistorik. Anteckningar som i dag.

**Filer.** `kundkort3/avsnitt/Kunduppgifter.tsx`, `kundkort3/avsnitt/Inloggning.tsx`, `kundkort3/avsnitt/Anteckningar.tsx`, `R/RecordHeader.tsx` (Redigera kund öppnar avsnittet), `R/AccessAccountsSection.tsx`, `K2/Anteckningar.tsx`. Redigeringsrutan återanvänds från kundlistan (sök var Redigera kund öppnar den i dag).

**Får inte ändras.** Minnet: Fortnox gäller för kunduppgifter och juridiska namn. Redigering som skriver till Fortnox följer dagens flöde.

**Klicktest.** Rågstacken: kunduppgifterna stämmer med huvudet, Redigera öppnas i kortet (avbryt). WBAB: inloggningar per enhet. Anteckningar: skapa, markera viktig, ta bort testanteckningen (på Demo-kund, inte riktig kund).

**Changelog (andring).** "Kunduppgifter redigeras direkt i kundkortet".

---

### Etapp 13: Liten kund, mobil, städning och slutgranskning

**Mål.** Liten kund utan urvalsrad och avtalsväljare. Mobil 390 px med menyknapp och avsnittet i full bredd, inga vågräta rullningar. Ljust och mörkt tema genomgånget. Döda filer bort. Funktionstäckningstest. Sista UX-granskningen.

**Filer.** `kundkort3/KundkortRam.tsx`, `Meny.tsx`, `Urvalsrad.tsx`. Tas bort om de inte importeras (kontrollera med grep, 2026-12-21 importeras de bara av varandra): `R/ContractMapSection.tsx` (4 940 rader, monteras inte sedan 3.159.0), `R/ContractSettingsDrawer.tsx`, `R/ContractWorkList.tsx`, `K2/ContractTree.tsx` (om väljaren inte längre använder den), `RECORD_TABS`. Exporter som används på andra ställen (t.ex. ur `ContractPremiumSection`) flyttas inte, filerna ligger kvar.

**Får inte ändras.** Omdirigeringarna i `kundkortUrl.ts` ligger kvar för alltid.

**Tester.** Täckningstest: varje rad i funktionslistan (flyttad från skissen till `kundkort3/funktioner.ts`) ger träff i Hitta i kundkortet och pekar på ett avsnitt som finns.

**Klicktest.** Alla fyra kunderna plus en liten kund på mobil och desktop, båda temana. Gå igenom alla 58 funktioner en sista gång.

**Changelog (andring).** "Kundkortet fungerar i mobilen med menyknapp", "Små kunder ser kortet utan väljare".

---

## 5. Datakorrekthet: orsak och lösning per fel

### 5.1 Fakturering och Intäkter visar olika belopp (WBAB 178 303 kr mot 435 771 kr)

**Vad Christian trodde:** fakturor som skickats för hand i Fortnox och inte finns i portalen. **Vad SELECT visar 2026-12-21:** för Rågstacken (#91) och WBAB (#5007) finns varje faktura i spegeln `fortnox_fakturor` också i `invoices` (2 av 2 för #91, 21 av 21 för #5007, matchade på `fortnox_document_number` eller `F-<nr>`). Manuellt skickade fakturor förklarar alltså inte skillnaden för just dessa två. De förklarar däremot tomrum hos andra kunder: 196 Fortnox-fakturor på 2,57 Mkr tillhör kunder i portalen men saknas i `invoices` (etapp 3).

**Alla tre ställena läser samma källa.** Fakturering (`R/BillingChainSection.tsx:153`, `:158`), Intäkter (`R/RevenueSection.tsx:61` → `src/utils/customerRevenue.ts:97`) och Översiktens Senaste faktura (`R/CustomerPulseRow.tsx:60`) får alla `data.invoices` från samma fråga (`src/hooks/useCustomerRecord.ts:623` till `:633`) och `data.billingItems` från `contract_billing_items` (`:538`). Skillnaderna kommer av fyra saker:

1. **Fakturorna saknades helt när Fakturering lästes.** WBAB:s Fakturering visade Årspremie 0 kr och Merförsäljning 0 kr, och alla 178 303 kr som "Importerad historik". 178 303 kr är exakt summan av alla 52 underlagsrader i `contract_billing_items` (17 672 + 74 591 + 86 040). Underlagsrader räknas som föräldralösa när ingen faktura har samma kund och periodstart (`R/BillingChainSection.tsx:173` till `:181`). När `invoices` är tom blir alla föräldralösa. Med fakturorna på plats är bara 39 290 kr föräldralösa (SELECT). Alltså var `data.invoices` tom i den laddningen, medan Intäkter i en annan laddning fick fakturorna (Avtalsintäkt 375 167 kr = 335 876 kr avtalsfakturor + 39 290 kr underlag; Merförsäljning 60 604 kr = adhoc-fakturorna). **Trolig orsak:** frågan mot `invoices` felade (8 s statement_timeout eller annat fel) och felet sväljs till en tom lista (`src/hooks/useCustomerRecord.ts:844`). Fable fick `TIMEOUT ready` på flera av Rågstackens flikar. **Måste verifieras** i etapp 2 med felrutan och mätningen. Lösning: etapp 2 (felruta, fasad laddning, mätning av RLS-kostnaden för `invoices` med inbäddade rader).
2. **Tilläggsstationer klassas olika.** Fakturering lägger `contract_invoice_kind` equipment i Merförsäljning (`R/BillingChainSection.tsx:95` till `:100`), Intäkter lägger alla `invoice_type = 'contract'` i Avtalsintäkt (`src/utils/customerRevenue.ts:84` till `:86`). För WBAB är det 186 694 kr som hamnar på olika rader. Lösning: etapp 1, tre slag (premie, tillägg, arbete) i båda (fråga 6).
3. **Utkast räknas som fakturerat och intäkt.** Båda räknar allt som inte är makulerat (`R/BillingChainSection.tsx:159`, `src/utils/customerRevenue.ts:97`). WBAB har 128 656 kr i `pending_approval` (premien 74 591 kr, tillägg 50 417 kr och 3 647 kr) som inte nått kunden. Lösning: etapp 1, utkast på egen rad.
4. **Ärenden före portalen räknas olika.** Intäkter har beloppsspärren som tar bort ärenden med samma belopp som en faktura (`src/utils/customerRevenue.ts:148` till `:166`). Fakturering saknar den (`R/BillingChainSection.tsx:165` till `:168`). Underlagsrader klassas i Intäkter som avtalsintäkt om artikelnamnet inte innehåller "engång" (`src/utils/customerRevenue.ts:131`), så "Sanering Råtta" blir avtalsintäkt. Lösning: etapp 1, en funktion.

### 5.2 Rågstackens Fakturering tom

**Ej återskapat 2026-12-21.** Fables dump i mobil (`nu2_mob_rag_fakturering.txt`) visar Fakturerat totalt 535 683 kr och fem fakturor. Rågstacken har fem rader i `invoices` (tre importerade INV-premier 2023 till 2025, F-951 från Fortnox, INV-202610-0039 skickad och betald) och 0 underlagsrader. Desktopdumpen fick `TIMEOUT ready`, och Intäkter visade ingenting efter "Visar allt för kunden" (`nu_rag_intakter.txt`). **Trolig orsak:** samma som 5.1 punkt 1, fakturafrågan felar ibland och sväljs, och Fakturering visar då "Inga fakturor registrerade för kunden." (`R/BillingChainSection.tsx:214`) eller bara planerarens snurra. **Att utreda i etapp 2:** återskapa med nätverksverktyget, logga `invoicesRes.error`, mät frågans tid som admin. Sekundär möjlighet: urvalet. Med en enhet vald filtreras fakturorna med `filterInvoices` (`K2/selection.ts:394`). För Rågstacken är kundraden både kund och enhet, och premiefakturan på kundraden tas med via `touchesUnit`, så filtret ska inte tömma listan, men det testas i etapp 1 med Rågstackens data.

Två fel till i Rågstackens Fakturering som rättas i etapp 1: "Varav historik 409 436 kr från Fortnox" räknar de tre importerade INV-premierna som Fortnox fast de skapades av importen (raderna själva säger Import, `R/BillingChainSection.tsx:567`), och Översiktens "Senaste faktura 1 nov. 2026" använder periodstart, inte fakturadatum (Fortnox 2026-11-02).

### 5.3 Uppsägningsdatum skiljer (31 juli 2027 mot 2027-08-01)

**Orsak, verifierad.** Rågstacken: `contract_end_date 2026-11-01`, 3 månaders uppsägning, rullande. Huvudet och Översiktens tidslinje tar datumet från `lastNoticeDate` (`src/hooks/useCustomerRecord.ts:1169`): `new Date('2027-11-01')` tolkas som UTC midnatt, `setMonth(-3)` flyttar i lokal tid över sommartid, och `toISOString().slice(0, 10)` (`R/ContractTimelineList.tsx:105`) ger `2027-07-31`. Löptid använder `nastaSistaUppsagningsdag` (`src/shared/avtalsTidslinje.ts:168`) med ren datumaritmetik och får 2027-08-01. Rå `toISOString()` bryter mot projektets tidszonsregel.

**Fler datumfel av samma slag:**
- Lomma (option, `renewal_mode = 'option'`): huvudet säger "sista uppsägningsdag 11 juli 2028" eftersom `lastNoticeDate` inte undantar option, medan Löptid säger att optionsavtal inte har någon (`src/shared/avtalsTidslinje.ts:170`).
- Avtalstiden i § står "2023-03-01 till 2026-11-01" (`K2/AgreementDocument.tsx:533`, rått slutdatum) medan Löptid säger "Bindningens sista dag 2026-10-31".
- "Avtalsåret börjar 1 mar" (`K2/AvtalsTidslinje.tsx:205`, från startdatum) medan fakturorna går från november och Inställningar säger "Börjar den 1:a" med ankarmånad november.
- Tre datumformat: `formatDateSv` (`src/hooks/useCustomerRecord.ts:1148`) ger "1 feb. 2027", tidslinjen "31 juli", avtalsdokumentet ÅÅÅÅ-MM-DD.

**Lösning (etapp 1).** En funktion för sista uppsägningsdag och ett datumformat, se 3.3. `lastNoticeDate` tas bort i etapp 2.

### 5.4 Enhetsantalet skiljer (Lomma 5 mot 9, "Avtal 0")

**Orsak, verifierad.** Lomma har 9 kundrader under huvudkontoret: 4 regioner och 5 enheter (SELECT). Huvudet räknar regioner och enheter var för sig (`R/RecordHeader.tsx:97`, `plainUnits = unitsCount - regionsCount`). Trädet räknar alla kundrader i avtalet (`K2/ContractTree.tsx:293` till `:295`, `tc.units.length`) och skriver "9 enheter".

"Avtal 0" på enheter som ingår i ett täcker-alla-avtal: enhetslistan räknar bara avtal där enheten själv är avtalets kund (`R/UnitsSection.tsx:174`, `contracts.filter((c) => c.customer_id === unit.id)`) och missar `covers_all_sites` och `contract_sites`.

**Lösning (etapp 1).** `raknaEnheter` och `avtalForEnhet` i `kundkortTal.ts`.

### 5.5 Övriga fel som rättas på vägen

- Långa ogrupperade listor (WBAB 157 ärenden, 22 Att göra-rader): etapp 5 och 10.
- Snurror utan slut: etapp 2.
- Röd Säg upp-knapp på alla flikar: etapp 4.

---

## 6. Agentbriefar

Varje brief ges ordagrant till en Opus 5.5-agent (`model: "opus"`). Orkestreraren fyller i `<...>`. Gemensamt block som står först i varje brief:

> **Regler för dig (läs först).**
> - Svara och skriv UI-text på svenska. Inga tankstreck (varken korta eller långa) i UI-text, kommentarer eller rapport. Datum ÅÅÅÅ-MM-DD.
> - Radera aldrig något utanför repot `c:\Users\chris\begone-kundportal`. Inga personuppgifter (kundnamn, e-post, telefon, org.nr) till externa tjänster.
> - Inga datakörningar (INSERT, UPDATE, DELETE) mot databasen. SELECT är tillåtet. En migration skriver du som fil men kör den inte. DROP och DELETE i migrationer är förbjudna.
> - Committa inte och pusha inte. Orkestreraren levererar. Rör inte `src/constants/changelog.ts`, skriv changelog-texten i rapporten.
> - Ändra bara filerna i din uppgift. Döp inte om och gör inte om något annat. Behöver du ändra en fil utanför listan: stanna och skriv det i rapporten.
> - Läs `CLAUDE.md`, `docs/kundkort3/BYGGPLAN.md` (avsnitt 3 och din etapp) och skillarna `ui-designsystem` och `supabase-databas` innan du börjar. Följ temasystemet (ljust och mörkt), inga piller (platt text med statuspunkt), ikoner framför textknappar (egna SVG i `src/components/icons/Icon.tsx`), modalstandarden (aldrig `Card` i modaler).
> - Kör innan du lämnar: `node scripts/type-check.mjs` (inga nya fel), `npx vitest run` (grönt), `npx eslint <dina filer>` (inga nya fel), `npm run build`.
> - Rapportera: ändrade filer, vad du gjorde, testresultat, mätvärden om etappen har sådana, changelog-text, saker du inte hann eller inte är säker på, och klicktestlistan för etappen så som den ser ut efter din ändring.

### Brief etapp 1: Talen stämmer

> Du ska se till att kundkortet visar samma belopp, datum och antal överallt. Inget ska flyttas eller se annorlunda ut utöver talen och datumformatet.
>
> Gör så här:
> 1. Skapa `src/shared/kundkortTal.ts` med rena funktioner enligt BYGGPLAN 3.3: fakturaklassning (slag premie, tillägg, arbete; läge utkast, skickad, delbetald, betald, förfallen, makulerad; ursprung portalen, fortnox_import, import_antagande, underlag), `summeraFakturor`, `intakter` (flytta logiken ur `src/utils/customerRevenue.ts`, behåll beloppsspärren), `senasteFaktura`, `raknaEnheter`, `avtalForEnhet` (samma regel som `coveredByContracts` i `src/hooks/useCustomerRecord.ts:739`), `datum(iso)` som ger ÅÅÅÅ-MM-DD, `avtalsaretBorjar(contract)`. Sista uppsägningsdag tas ALLTID från `nastaSistaUppsagningsdag` i `src/shared/avtalsTidslinje.ts:168`.
> 2. Skriv `src/shared/kundkortTal.test.ts` med fallen i BYGGPLAN etapp 1, Tester. Rågstackens sista uppsägningsdag ska bli 2027-08-01 både med `TZ=UTC` och `TZ=Europe/Stockholm`.
> 3. Byt till de nya funktionerna i: `R/ContractTimelineList.tsx:102` (sluta använda `lastNoticeDate`, option ger ingen sista uppsägningsdag), `R/RecordHeader.tsx`, `K2/ContractTree.tsx:293`, `R/UnitsSection.tsx:174`, `R/BillingChainSection.tsx` (summor, utkast som egen rad Väntar på godkännande, etiketten från Fortnox bara för F-nummer), `src/utils/customerRevenue.ts` (behåll exporterna, låt dem anropa `kundkortTal`), `R/RevenueSection.tsx`, `R/CustomerPulseRow.tsx`, `K2/AgreementDocument.tsx:533`, `K2/AvtalsTidslinje.tsx:205`.
> 4. Rör INTE `src/hooks/useCustomerRecord.ts` (etapp 2 körs parallellt). Rör inte fakturaplaneraren, cronen eller `formatDateSv`.
> 5. Kör `grep -rn "customerRevenue\|buildRevenueEntries\|sumRevenue"` och kontrollera att varje anropare utanför kundkortet fortfarande ger samma resultat eller skriv i rapporten vad som ändras.
>
> Verifiera med SELECT mot Rågstacken (`015ba19e-b856-400d-921a-e863403701d1`), WBAB (`67ffdb9f-ff14-450e-94ee-cf5095906d80`) och Lomma (`6f432528-9790-4cf5-ada4-4e35fa4c80f8`) att dina summor stämmer med databasen. Skriv summorna i rapporten.

### Brief etapp 2: Laddning och felrutor

> Kundkortet tar 12 till 40 s och visar tomma listor när en fråga felar. Du ska få huvudet att synas under 2 s, ge varje datamängd en felruta med Försök igen och sluta läsa samma data flera gånger. Läs BYGGPLAN 3.4 noga, där står varje fråga med fil och rad.
>
> Gör så här:
> 1. Lägg in `performance.mark` per datamängd i `src/hooks/useCustomerRecord.ts` och i krokarna i `R/CustomerRecordContent.tsx`. Mät FÖRE ändringen på de fyra kunderna (logga in lokalt som admin, `npm run dev`) och skriv värdena i rapporten.
> 2. `useCustomerRecord`: fasa laddningen (kärna: kundrad, förälder, enheter, avtal, omfattning, premietrappa; sedan resten parallellt), returnera `errors` per datamängd i stället för `[]` vid fel, ta bort `lastNoticeDate` om ingen längre använder den (grep först).
> 3. `CustomerRecordPage.tsx`: snurra bara tills kärnan finns.
> 4. Ny `R/kundkort3/Felruta.tsx` (texten "Kunde inte hämta <mängd>. Försök igen." och en knapp med ikon). Visa den i flikarna som använder en mängd som felat.
> 5. Ny `K2/useStationer.ts` som läser stationerna en gång. Låt `useStationInfo`, `useAddonData`, `useAddonBricks` och `useRegionMap` använda den. Samma resultat som i dag.
> 6. Kortet hämtar arbetslistan per kund med `fetchContractWorkItems(root.id)` och lyssnar på samma realtidsändringar. Den globala storen i `src/hooks/useContractWorkItems.ts` ändras inte.
> 7. Flikpanelerna monteras vid första klick och göms sedan med `hidden` (avmontera aldrig).
> 8. Tidsgräns 15 s på planerarens snurra i `R/useUpcomingInvoices.ts`, sedan felruta.
> 9. Mät frågan mot `invoices` med inbäddade `invoice_items` för WBAB med `EXPLAIN ANALYZE` (bara SELECT). Skriv resultatet i rapporten. Bygg ingen ny databasfunktion, föreslå den i rapporten om frågan är långsam.
> 10. Mät EFTER på samma fyra kunder.
>
> Om etapp 1 körs parallellt: rör inte `src/shared/kundkortTal.ts`, `R/BillingChainSection.tsx`, `R/RevenueSection.tsx`, `src/utils/customerRevenue.ts`, `R/RecordHeader.tsx`, `K2/ContractTree.tsx`, `R/UnitsSection.tsx`, `R/ContractTimelineList.tsx`.

### Brief etapp 3: Fakturor skickade direkt i Fortnox

> Fakturor som skickats för hand i Fortnox utan att skapas i portalen syns inte i kundkortet. Spegeln `fortnox_fakturor` har dem (data från 2026-02-02, nattjobb `api/cron/fortnox-fakturaspegel.ts`). 196 sådana fakturor på 2,57 Mkr tillhör kunder som finns i portalen. Du ska visa dem i kundkortets Fakturering och Intäkter, märkta "Skickad direkt i Fortnox", räkna in dem i talen och låta kontoret koppla dem till rätt period med den befintliga rutan `R/LinkFortnoxInvoiceModal.tsx`.
>
> Gör så här:
> 1. Skriv migrationen `supabase/migrations/<datum>_kundkort_fortnox_fakturor.sql` med läsfunktionen `kundkort_fortnox_fakturor(p_root uuid)` (`SECURITY DEFINER`, `search_path` satt, behörighet som i `contract_work_items`: aktiv profil med admin eller koordinator). Den returnerar spegelns fakturor för familjens kundnummer (huvudkontor och enheter, även `fortnox_customer_numbers`) som inte matchar en rad i `invoices` på `fortnox_document_number`, `invoice_number = 'F-' || nr` eller `invoice_number = nr`. Kör den INTE. Skriv i rapporten hur den torrkörs.
> 2. Lägg till datamängden i `src/hooks/useCustomerRecord.ts` (som sekundärdata med felruta från etapp 2).
> 3. Lägg till ursprunget `fortnox_direkt` i `src/shared/kundkortTal.ts`. Krediter drar av.
> 4. `R/BillingChainSection.tsx`: en grupp "Skickade direkt i Fortnox" med förklaringen i BYGGPLAN etapp 3, raden visar fakturadatum, nummer, belopp, och knappen Koppla till period (ikon + text) som öppnar `LinkFortnoxInvoiceModal` med fakturan förvald. `R/RevenueSection.tsx` räknar in dem.
> 5. Test i `kundkortTal.test.ts`: ingen dubbelräkning mot F-nummer, kredit drar av.
>
> Rör inte spegelns tabell, nattjobbet eller `ContractInvoiceImportService`.

### Brief etapp 4: Ny ram

> Kundkortet ska få skissens ram i EN leverans. Ingen funktionsflagga: när du är klar ska kortet fungera fullt ut med meny, Du tittar på och avsnitt, och flikraden, trädet, brödsmulorna och den röda Säg upp-knappen i huvudet ska vara borta. Alla 58 funktioner i BYGGPLAN avsnitt 2 ska finnas i sitt målavsnitt. Du flyttar befintliga paneler, du bygger inte om deras innehåll.
>
> Läs först: BYGGPLAN 3.1, 3.2 och etapp 4, skissen `C:\Users\chris\AppData\Local\Temp\claude\f813024fa4926d08\e9c6d3b8-a202-4ee2-b50f-90b65e8b4a1c\scratchpad\fable\skiss.html` (meny, urvalsrad, mobil) och bilderna `bilder\k_multi_valjare.png`, `k_multi_valjare_sok.png`, `m_multi_meny.png`. Finns inte skissen kvar: fråga orkestreraren.
>
> Gör så här:
> 1. Skapa `kundkort3/KundkortContext.tsx` och flytta allt state och alla handlingar ur `R/CustomerRecordContent.tsx` (rad 141 till 186 och funktionerna 622 till 705) dit. Gör en lista över varje `set...` och varje ruta, och kontrollera att varje ruta går att öppna från sitt nya avsnitt.
> 2. Skapa `kundkort3/avsnitt.ts` (avsnittens id, rubrik, grupp, ikon) och `src/shared/kundkortUrl.ts` med `readInitialView` flyttad från `K2/selection.ts:534` och utökad med alla former i BYGGPLAN 3.2. Skriv `kundkortUrl.test.ts` med minst 20 fall.
> 3. Skapa `KundkortRam.tsx`, `Meny.tsx`, `Urvalsrad.tsx` (sökbar väljare som använder `buildTree` och sökningen från `K2/ContractTree.tsx`) och de elva filerna i `kundkort3/avsnitt/` med innehållet i tabellen i etapp 4.
> 4. Avsnitt monteras vid första besöket och göms sedan med `hidden`.
> 5. Byt länkskaparna i BYGGPLAN 3.2 till den nya formen. De gamla formerna ska fortsätta fungera.
> 6. Peek-läget (`density='peek'`) får inte ändras.
>
> Ingen ny logik för tal: använd `src/shared/kundkortTal.ts`. Kör klicktestlistan i etapp 4 själv i `npm run dev` så långt du kan och skriv vad du såg.

### Brief etapp 5: Översikt och en Att göra

> Bygg om `kundkort3/avsnitt/Oversikt.tsx` enligt skissen (bilderna `d_multi_oversikt.png`, `d_liten_oversikt.png`, `k_multi_del_oversikt.png`, `k_region_norra_oversikt.png`): Läget, en enda Att göra, enhetens och regionens översikt, regionkartan. Skriv `byggAttGora` i `src/shared/kundkortTal.ts` som slår ihop arbetslistan, avtalets kompletthet (`R/contractCompleteness.ts`), Kräver handling (`R/ContractCasesSection.tsx:1307`) och anteckningar (`K2/notes.ts` `noteTodos`) utan dubbletter, varje punkt med sitt avsnitt. Ge orkestreraren funktionen för menyns siffror (rör inte `Meny.tsx` om du körs parallellt). Bygg `kundkort3/HittaIKundkortet.tsx` (skissens `k_hitta.png`) med funktionslistan i `kundkort3/funktioner.ts`. I samma leverans: Kräver handling i `ContractCasesSection` visar inte längre punkter som står i Att göra, och Inställningarnas Läge-lista visas inte längre som egen lista. Test för `byggAttGora`.

### Brief etapp 6: Avtal och innehåll

> Bygg om `kundkort3/avsnitt/AvtalInnehall.tsx` enligt skissen (`d_multi_avtal.png`, `d_liten_avtal.png`, `k_region_avtal2.png`): Grundfakta, Omfattning, Det här ingår, Besök och takt, Så går avtalet, Historik och tidslinje, Fler avtal, avtalsväljaren när kunden har flera avtal. Återanvänd grupperna i `K2/AvtalsGrupper.tsx` och `K2/AvtalsInstallningar.tsx` (flera grupper öppna samtidigt i stället för en i taget). Flytta tidslinjen från Översikt hit och låt Översikt visa bara nästa händelse. Ändra ingen sparlogik.

### Brief etapp 7: Löptid och uppsägning

> Bygg om `kundkort3/avsnitt/Loptid.tsx` enligt skissen (`d_multi_loptid.png`, `k_liten_loptid.png`, `k_region_enhet_uppsagning.png`): löptidsstapeln, Säg upp hela avtalet och Säg upp en enhet sida vid sida med Det här händer, avetableringsavgiften (flyttas från `K2/SettingsTab.tsx:292`), Radera avtalet. Använd `R/AvtalUppsagning.tsx` och `K2/AvtalsTidslinje.tsx`. Uppsägning av enhet flyttas från `UnitSettings`, Enheter får en länk hit. Rör inte `api/avetablering.ts` eller uppsägningsreglerna. Säg aldrig upp något på riktiga kunder när du testar, öppna och stäng bara rutorna.

### Brief etapp 8: Enheter och regioner

> Bygg om `kundkort3/avsnitt/Enheter.tsx` enligt skissen (`d_multi_enheter.png`, `k_multi_enheter_filter.png`, `k_region_norra_enheter.png`, `k_region_ny_region.png`, `k_liten_plats.png`): sök, filter, gruppering, kolumner, Lägg till enhet i tre steg med Det här händer (`kundkort3/LaggTillEnhet.tsx`, återanvänd skapandet i `R/UnitsSection.tsx`), Lägg till region, Ny del, vald enhet, del eller region med arvsstegen. Läs skillen `multisite-organisation`. Använd `K2/useUnitEffective.ts`, `K2/unitGroups.ts` och `src/shared/siteHierarchy.ts`. Rör inte `ManageRegionsModal` eller regiontriggrarna. Prisdelarna i `UnitSettings` och `PartSettings` lämnas till etapp 9.

### Brief etapp 9: Priser och prislista

> Bygg om `kundkort3/avsnitt/Priser.tsx` enligt skissen (`d_multi_priser.png`, `k_region_priser.png`, `k_liten_priser.png`): Premien (trappa, korrigera pris, premie per del), Prisjustering (inklusive Indexera alla från `K2/KundensAvtalsfakturering.tsx`), Prislistan med arvsstegen. Dela `FaktureringGrupp` (`K2/AvtalsGrupper.tsx:865`): premie och prisjustering till ny `K2/PremieGrupp.tsx`, faktureringsreglerna lämnas kvar för etapp 11. Läs skillen `fakturering-prislistor`. Ändra ingen beräkning.

### Brief etapp 10: Ärenden och kontroller, Stationer och tillägg

> Bygg om `kundkort3/avsnitt/Arenden.tsx` och `kundkort3/avsnitt/Stationer.tsx` enligt skissen (`d_multi_arenden.png`, `k_multi_arenden.png`, `d_multi_stationer.png`, `k_multi_besluta.png`). Gruppera ärendena (öppna, kontroller mot avtalet, avslutade per månad) med en testad grupperingsfunktion. Att besluta överst i Stationer, enda stället där tillägg beslutas; `InnehallGrupp` och Översikt länkar hit. Läs skillen `egenkontroll-rondering`. Ändra inte innehållet i `R/ContractCasesSection.tsx` utöver grupperingen.

### Brief etapp 11: Fakturering och intäkter

> Bygg om `kundkort3/avsnitt/Fakturering.tsx` enligt skissen (`k_multi_fakt_så.png`, `k_multi_fakt_kommande.png`, `k_multi_fakt_fakturor.png`, `k_multi_fakt_intäkter.png`, `k_multi_fakt_betalningsspärr.png`): meningen överst, reglerna med Varför, underflikarna, Att rätta överst, Kontrollera fakturorna som knapp. Flytta faktureringsreglerna ur `FaktureringGrupp` till ny `K2/FaktureringsRegler.tsx`. `AdhocGroupingRow` ska finnas på ett ställe. Varför-texten för Kommande byggs ur planerarens period och regel. Alla tal från `src/shared/kundkortTal.ts`. Läs skillen `fakturering-prislistor` och minnet om billing-arkitektur. Rör inte planeraren, cronen eller Fortnox-skicket.

### Brief etapp 12: Kunduppgifter, Kundens inloggning, Anteckningar

> Bygg om `kundkort3/avsnitt/Kunduppgifter.tsx`, `Inloggning.tsx` och `Anteckningar.tsx` enligt skissen (`d_liten_kund.png`, `k_liten_kund_redigera.png`, `d_multi_inloggning.png`, `k_liten_anteckningar.png`). Redigera kund öppnas i kortet med samma redigeringsruta som kundlistan använder i dag (sök upp den). Fortnox gäller för kunduppgifter: ändra inte hur uppgifterna sparas. Testa anteckningar bara på en demokund.

### Brief etapp 13: Liten kund, mobil, städning

> Gör kortet färdigt för liten kund (ingen urvalsrad, ingen avtalsväljare) och mobil 390 px (menyknapp, skissens `m_*.png`), gå igenom ljust och mörkt tema. Ta bort filer som inte längre importeras (grep före varje borttagning): `R/ContractMapSection.tsx`, `R/ContractSettingsDrawer.tsx`, `R/ContractWorkList.tsx`, `K2/ContractTree.tsx` om oanvänd, `RECORD_TABS`. Behåll omdirigeringarna. Skriv täckningstestet för de 58 funktionerna. Lista i rapporten varje borttagen fil och varje export som fanns kvar.

---

## 7. Utbildning och dokumentation

Guiderna ligger som sidor i `src/pages/shared/intranet/guider/` och följer `docs/handbok/guidemallen.md` (en uppgift och en roll per guide, knappnamn exakt, Tryck, inga tankstreck). Minnet säger att guider och bildspel följer varje ändrat flöde i samma leverans som flödet ändras.

| Etapp | Guider som ändras | Vad |
|---|---|---|
| 1 | `guide-saga-upp-avtal-kontor.tsx`, `guide-betalningssparr-kontor.tsx` | datumformat, att utkast inte räknas som fakturerat |
| 3 | ny `guide-koppla-fortnox-faktura-kontor.tsx` | Koppla en faktura som skickats direkt i Fortnox till en period |
| 4 | `guide-kundkortet-avtalet-kontor.tsx` (beskriver `RECORD_TABS` och brödsmulorna), `guide-besluta-tillagg-kontor.tsx`, `guide-saga-upp-avtal-kontor.tsx`, `guide-betalningssparr-kontor.tsx`, `guide-avtal-i-delar-kontor.tsx`, `guide-prissattning-kontor.tsx`, `guide-tillaggsstationer-fakturering.tsx`, `guide-tillaggsstationer-koordinator.tsx`, `guide-aterkommande-schema.tsx`, `guide-sokrutan-kontor.tsx` | var saker finns: menyn och Du tittar på i stället för flikar och träd |
| 5 | `guide-kundkortet-avtalet-kontor.tsx` | Att göra och Hitta i kundkortet |
| 7 | `guide-saga-upp-avtal-kontor.tsx` | Säg upp hela avtalet eller en enhet |
| 8 | ny `guide-lagg-till-enhet-kontor.tsx`, `guide-avtal-i-delar-kontor.tsx` | Lägg till enhet i tre steg, Ny del |
| 9 | `guide-prissattning-kontor.tsx` | Priser och prislista |
| 10 | `guide-besluta-tillagg-kontor.tsx`, `guide-tillaggsstationer-*.tsx`, `guide-aterkommande-schema.tsx` | Stationer och tillägg, Skapa schema |
| 11 | `guide-tillaggsstationer-fakturering.tsx`, `guide-betalningssparr-kontor.tsx` | Fakturering och intäkter |
| 13 | alla ovan | mobilbilder |

Guidernas databasrader och skärmkit (som `guide-besluta-tillagg-kontor.tsx` hänvisar till) uppdateras i samma leverans. Bildspel och filmer om kundkortet (Fables tidslinjefilm, utbildningsbildspelen) listas av orkestreraren före etapp 4 och görs om efter etapp 13.

**(i)-förklaringarna** (`K2/installningarHjalp.ts`, 83 stycken) följer med varje inställning. Nya förklaringar behövs för: Du tittar på, Att göra, arvsstegen, Skickad direkt i Fortnox, Väntar på godkännande.

### Ordlista: vardagsord i UI:t

Orden används i UI-text, (i)-förklaringar och guider. Där ett ord har en vardagligare form skrivs den först och fackordet förklaras i (i).

| Ord i UI:t | Betyder | Används i |
|---|---|---|
| Avrop | Ett jobb som beställs vid behov och faktureras per gång enligt prislistan, utanför premien | Priser, Ärenden, Enheter |
| Avropsavtal | Avtal utan fast årspremie, allt faktureras per avrop | Avtal och innehåll |
| Avtalsdag | Dagen avtalet startade, till exempel 1 mars. Avtalsåret kan börja den dagen | Löptid, Fakturering, Priser |
| Avtalsår | Tolv månader som faktureringen och prisjusteringen räknas på. Börjar på avtalsdagen eller den 1:a i ankarmånaden | Fakturering |
| Ankarmånad | Månaden avtalsåret börjar i när det börjar den 1:a, till exempel november | Fakturering |
| Årspremie | Det kunden betalar per år för avtalet | Priser, Översikt |
| Premietrappa | Premiens steg över tid: start, indexering, nya priser | Priser |
| Prisjustering | Hur premien ändras varje år: justeras inte, manuellt eller följer AKI | Priser |
| AKI | Arbetskostnadsindex från SCB som premien kan följa | Priser |
| Prislista | Priserna för avrop och tillägg, per styck och per timme | Priser |
| Tilläggsstation | Station utöver avtalet som teknikern satt ut. Beslutas av kontoret: ingår i premien eller faktureras | Stationer och tillägg |
| Att besluta | Tilläggsstationer som väntar på kontorets beslut | Stationer, Att göra |
| Er referens | Kundens märkning som står på fakturan, ofta ett kostnadsställe | Kunduppgifter, Enheter, Fakturering |
| Kod | Enhetens märkning på fakturan. Blir Er referens på enhetens fakturor | Enheter |
| Diarienummer | Kundens nummer för avtalet, oftast hos kommuner | Fakturering |
| Samlingsfaktura | En faktura för alla avtal i stället för en per avtal | Fakturering |
| Fakturaväg | Hur fakturan skickas: e-post, e-faktura eller brev | Fakturering |
| Kontrollera fakturorna | Gå igenom fakturaplanen så nästa period ligger som utkast | Fakturering |
| Väntar på godkännande | Faktura som är skapad i portalen men inte skickad till Fortnox | Fakturering |
| Skickad direkt i Fortnox | Faktura som skickats i Fortnox utan att skapas i portalen | Fakturering |
| Bindningstid | Den första perioden då avtalet inte kan sägas upp | Löptid |
| Sista uppsägningsdag | Sista dagen att säga upp för att avtalet ska sluta vid nästa periodslut | Löptid |
| Option | Kunden kan förlänga, men avtalet förlängs inte av sig själv | Löptid |
| Avetablering | Att ta bort stationerna när avtalet eller enheten slutar | Löptid |
| Del | En grupp enheter i avtalet med eget pris eller egen takt | Enheter, Priser |
| Region | En grupp enheter hos en regionskund, med egen gräns på kartan | Enheter |
| Arvsstege | Var ett värde kommer ifrån: enheten, regionen eller delen, avtalet eller kunden | Enheter, Priser, Löptid |
| Täcker hela verksamheten | Avtalet gäller alla enheter, även nya | Avtal och innehåll |
| Takt | Antal besök per år | Avtal och innehåll, Enheter |
| Betalningsspärr | Spärr som stoppar nya jobb när kunden har förfallna fakturor | Fakturering |

---

## 8. Risker och öppna frågor till Christian

### Risker

| # | Risk | Åtgärd |
|---|---|---|
| R1 | Etapp 4 är stor och har ingen flagga att falla tillbaka på | Skärmdumpar och textdumpar av dagens kort före (facit), klicktest av alla 58 funktioner direkt efter push, rättningsleverans samma dag. `git revert` av etappens commit är reservplanen |
| R2 | Talen ändras och personalen tror att något är fel (utkast räknas inte längre) | Changelog-texten säger det rakt, Väntar på godkännande syns som egen rad |
| R3 | Felet i Rågstackens och WBAB:s Fakturering är inte återskapat | Etapp 2 gör felen synliga och mäter. Visar mätningen något annat skrivs avsnitt 5 om innan etapp 4 |
| R4 | Parallella agenter skriver i samma fil | Disjunkta fillistor per brief, orkestreraren äger contexten, `avsnitt.ts`, `Meny.tsx` och changelog |
| R5 | Gamla länkar i notiser och mejl leder fel | `kundkortUrl.test.ts` med alla former, klicktest av en notis i varje etapp |
| R6 | Fortnox-spegeln är upp till ett dygn gammal | Visa hämtdatum, rekommendation i fråga 8 |
| R7 | `customerRevenue.ts` används utanför kundkortet | Grep och kontroll i etapp 1 |
| R8 | Peek-panelen går sönder när `CustomerRecordContent` delas upp | Peek-läget orört, klicktest i kundlistan i etapp 1, 2 och 4 |

### Öppna frågor (med rekommendation)

1. **Versionsnummer.** Ska ramen (etapp 4) bli 4.0.0 som ny generation? *Rekommendation:* ja, 3.169.0 till 3.171.0 för etapp 1 till 3, 4.0.0 för ramen, sedan 4.1.0 och uppåt.
2. **Ordningen.** Vill du ha talen och laddningen (etapp 1 till 3) ute före den nya ramen? *Rekommendation:* ja. Då jämför vi ramen mot rätt tal, och klicktestet efter etapp 4 handlar bara om var saker finns.
3. **URL-namnet.** Behålla `urval=` och lägga till `avsnitt=` i stället för `tab=`? *Rekommendation:* ja, inget namnbyte på `urval`, `tab=` läses för alltid.
4. **Bakåtknappen.** Ska byte av avsnitt ge ett steg i webbläsarens historik? *Rekommendation:* ja för avsnitt, nej för urval och underflik.
5. **Tilläggsstationer i talen.** Är tilläggsstationer avtalsintäkt eller merförsäljning? I dag säger Fakturering merförsäljning och Intäkter avtalsintäkt. *Rekommendation:* tre rader överallt: Årspremie, Tillägg, Arbete utöver avtalet, och summan Avtalet = premie + tillägg.
6. **Utkast i talen.** Får fakturor som väntar på godkännande sluta räknas som fakturerat och intäkt? *Rekommendation:* ja, de visas på egen rad.
7. **Datum i listor.** Fakturalistan visar i dag månad ("nov. 2026"). Ska den också bli `2026-11`, eller fullt datum? *Rekommendation:* fakturadatum `2026-11-02` på fakturor, period `2026-11-01 till 2027-10-31` i Varför.
8. **Manuella Fortnox-fakturor.** Ska de räknas in i talen innan de kopplats till en period? *Rekommendation:* ja, märkta Skickad direkt i Fortnox, och en punkt i Att göra "Fortnox-faktura utan period" tills de kopplats. Ska kontoret få en samlad lista över alla 196 i portalen (utanför kundkortet)? *Rekommendation:* ja, som en sida under Fakturering, i en egen leverans efter etapp 3.
9. **Redigera kund i kortet.** Ska Redigera kund öppnas i kundkortet i stället för i kundlistan? *Rekommendation:* ja (etapp 12).
10. **Röd knapp.** Säg upp avtalet blir en vanlig knapp under Löptid och uppsägning, röd först i bekräftelserutan. *Rekommendation:* ja, enligt skissen.
11. **Peek-panelen.** Ska kundlistans peek också få skissens stil senare? *Rekommendation:* nej nu, ta det efter etapp 13.
12. **Säljarens kundsida.** `/saljare/befintliga-kunder/:id` använder en annan komponent. Ska den på sikt använda nya kortet med begränsade avsnitt? *Rekommendation:* utred efter etapp 13.
13. **Etapp 2, långsam fakturafråga.** Om mätningen visar att RLS på `invoices` gör frågan långsam: får vi lägga en läsfunktion med `SECURITY DEFINER` för kundkortet? *Rekommendation:* ja, samma mönster som `contract_work_items`, via migration efter ditt ja.
14. **Klicktest.** Vem klicktestar direkt efter varje push, du eller en agent med webbläsare som du sedan granskar? *Rekommendation:* agenten kör listan och tar skärmdumpar, du klicktestar Säg upp, fakturering och Lägg till enhet själv.
