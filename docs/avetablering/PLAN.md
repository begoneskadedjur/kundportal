# Avetablering: plan och beslut

Utredd och planerad med Christian 2026-12-09. Byggd samma dag (se Byggt längst ner), inte pushad och inte klicktestad. Datakörningar mot databasen torrkörs och körs bara efter ja per steg.

## Syfte
När en kund eller en enhet sägs upp ska ett ärende för att hämta tillbaka stationerna bokas automatiskt på rätt dag, och ärenden efter avtalets slut ska bort. Teknikern gör en sista kontroll med åtgång och hämtar sedan upp stationerna. Kunden ser vad som hämtats.

## Beslut
1. **Ny ärendetyp "Avetablering"** i `cases` (`service_type = 'decommission'`, etikett "Avetablering"). Ingen databasmigration behövs för själva typen (`cases.service_type` saknar CHECK).
2. **Kan inte bokas manuellt.** Typen läggs inte till i Nytt ärende, Boka in, `CreateCaseModal` eller valen för webbförfrågningar. Den syns i schemat, öppnas i samma modal som avtalsärenden och kan dras till annan dag eller tekniker.
3. **Vanliga ärenden påverkas inte.** All skillnad styrs av en egen flagga för avetablering, som etableringen har i dag.
4. **Skapas automatiskt vid uppsägning**, i båda uppsägningsvägarna, och vid uppsägning av en enskild enhet. Ångras uppsägningen tas avetableringen bort.
5. **Bara om det finns utplacerade avtalsstationer** (inomhus eller utomhus) på kunden eller enheten. Bara tilläggsstationer ger ingen avetablering för avtalet.
6. **En avetablering per enhet.** Varje enhet är ett eget besök på en egen adress.
7. **Datum: första vardagen efter sista giltiga dag**, utan krock med något i teknikerns schema och inte på helgdag. Teknikern är den som äger kundens schema. Koordinatorn kan flytta ärendet.
8. **Två besök.** Den sista ordinarie kontrollen före sista dagen ligger kvar. Avetableringen är ett eget besök.
9. **Åtgång först, sedan upphämtning.** Kunden har betalat till och med sista dagen, så teknikern registrerar åtgång och fångst på varje station innan den hämtas. Avetableringen är i praktiken en sista kontroll där stationerna hämtas efter kontrollen.
10. **Pris: tjänst 133 "Avetablering avtal"** på ärendet. Står en summa i avtalet tas den, annars är avetableringen gratis. Fältet "Avetableringsavgift" på avtalet anges för hand (0 kr som standard) tills avtalen är strukturerade. Koordinatorn kan ändra priset i ärendet som vanligt.
11. **Inget fritt datum.** Sista dagen räknas alltid fram ur uppsägningstid och bindningstid och kan inte ändras. Därför behövs aldrig någon kredit.
12. **Tilläggsstationer löper utanför avtalet.**
    - De ingår inte i avtalets avetablering.
    - De hämtas först när deras betalda period (betald till och med) har löpt ut, första vardagen efter.
    - Faller den dagen samman med avtalets avetablering blir det ett besök, annars ett eget senare besök för tilläggen (grupperat per datum).
    - De kontrolleras med schemats vanliga frekvens tills de hämtas upp. De kontrollerna gäller bara tilläggsstationerna.
    - De faktureras inte vidare efter avtalets slut.
13. **Kundportalen listar upphämtade stationer som borttagna**, med datum. De döljs inte.

## Uppsägning av en enskild enhet
Görs i den nya avtalskartan (kundkortet, `kundkort2`), med enheten vald i trädet: i enhetens Inställningar och i menyn på enheten.

| Enhetens del | Kan sägas upp | Premien |
|---|---|---|
| Premie per enhet (`contract_parts.pricing_model = 'per_unit'`) | Ja | Delens premie minskar med enhetens pris från dagen efter sista dagen |
| Fast premie, enheten ensam i delen | Ja | Delen avslutas och dess premie försvinner |
| Fast premie med flera enheter (det vanliga avtalet) | Nej | Knappen gråad: "Enheten ingår i avtalets premie. Säg upp hela avtalet, eller ändra avtalet." |
| Avrop (ingen egen premie) | Ja | Ingen premie påverkas |

- Bara avtalsdelens andel stryks. Tilläggen på enheten löper vidare enligt beslut 12.
- Rutan visar konsekvensen före bekräftelse: sista dag, antal kontroller som tas bort, hur premien ändras per år, avetableringens datum och tekniker, tilläggens avetablering om den blir senare.
- Samma serverfunktion som vid uppsägning av hela avtalet, begränsad till enheten. Avtalet och övriga enheter löper vidare.
- Gamla avtalskartans dra-gest (släpp en § 1-rad på panelen, `endCoverage` i `ContractMapSection.tsx`, som bara sätter `contract_sites.active_to` med fritt datum) byggs om till samma funktion eller tas bort.

## Ärenden vid uppsägning

| Ärende | Vad händer |
|---|---|
| Utförda | Rörs inte |
| Bokade till och med sista dagen | Ligger kvar |
| Bokade efter sista dagen, inga tillägg betalda längre | Tas bort (status Borttaget, kan ångras) |
| Bokade efter sista dagen, tillägg betalda längre | Ligger kvar fram till tilläggens avetablering, bara för tilläggsstationerna. Efter den tas de bort |
| Avetableringen | Skyddas, rensningen får aldrig ta bort den |
| Återkommande scheman | Pausas vid uppsägningen. Löper tillägg längre än avtalet lägger uppsägningen ut schemats kontroller för dem fram till deras avetablering |

Luckor i dagens rensning (`cancelVisitsAfterEnd` i `src/services/terminationVisits.ts`) som ska täppas till:
- Den tar bara ärenden med ett kopplat kontrollbesök (`station_inspection_sessions` med status scheduled). Fristående avtalsärenden efter sista dagen (extrabesök, kontroll utan kontrollbesök, rondering, egenkontroll, etablering) ligger kvar.
- I avtalsvägen filtreras på `contract_id`, så äldre besök utan avtalskoppling missas.
- Kontrollbesök med status in_progress berörs inte.

Nattjobbet kontrollerar varje natt fram till sista dagen: placeras avtalsstationer ut efter uppsägningen skapas avetableringen, hämtas alla upp före datumet tas den bort.

## Uppsägningen i dag och vad som ändras
- **Per avtal**: `TerminateModal` i `ContractMapSection.tsx` → `ContractScopeService.terminateContract` (`src/services/contractScopeService.ts`). Förslaget räknas rätt med `terminationLastDay` (`src/shared/scheduleHorizon.ts`), men datumet går att ändra fritt. Låses.
- **Per organisation**: `TerminateContractModal.tsx` från kundlistan. Räknar sista dag utan avtalets start och uppsägningstid (alltid 2 månader). Rättas och låses.
- **Ångra**: `reactivateContract` återställer scheman och besök. Ska också ta bort avetableringen.
- Logiken för avetablering och rensning läggs i en serverfunktion (RPC eller API), inte i klienten, för att slippa RLS-problemen som fick `rensa_schemats_framtida_besok` att flyttas till servern.
- `api/cron/expire-contracts.ts` avslutar avtalet efter sista dagen som i dag.

## Teknikern
- `EditContractCaseModal` får flaggan för avetablering och steget "Gå till avetablering" (som "Gå till utplacering" för etablering).
- Avetableringsläget på kundens stationer (byggs på `StationArk.tsx` "Hämta upp" och kontrollrundans "Kontrollera + hämta upp"):
  - Varje station: registrera åtgång, sedan hämta upp. Status `removed`, historiken (kontroller och giftåtgång) finns kvar.
  - "Hämta upp alla" som massåtgärd, med samma spärrar och faktureringssynk som enstaka upphämtning.
  - Avtalsstationer får i dag inte hämtas av tekniker ("Kontakta kontoret"). Spärren släpps, men bara i ett avetableringsärende.
  - Tilläggsstationer i avtalets avetablering syns men är inte valbara ("Tillägg, löper utanför avtalet"), om de inte avetableras samma dag.
  - Stationer som inte finns på plats markeras Saknas.
- "Färdig med avetablering" går bara när alla stationer i ärendet är upphämtade eller saknade. Ärendet avslutas och avetableringsrapporten skapas.
- Typen registreras i teknikerns vyer: `teknikerDagService.ts`, `besokTyp.ts` (ny ikon i `icons/set/bokning.tsx`), `schemaLogik.ts`, `stegKonfig.ts`, `rapportLogik.ts` med test, `arendeMappning.ts`, `arendeAvslutService.ts`.

## Kundportalen

| Plats | Ändring |
|---|---|
| Kommande besök | "Avetablering" med datum |
| Ärendet | Avetableringsrapport: sista kontrollen och hämtade stationer (som etableringsrapporten i `CaseDetailsModal.tsx`) |
| Fällor och stationer | Upphämtade listas som borttagna med datum och visas genomstrukna på karta och planritning som i dag. Rubriken visar till exempel "Inga aktiva stationer, 24 upphämtade 2027-06-07" i stället för "(0 stationer)" |
| Välkomstrutan | Visar i dag "Terminated" på engelska (`PremiumWelcomeHero.tsx`). Blir "Avtalet upphör 2027-06-06" och därefter "Avtalet har upphört" |
| Avtalet | "Uppsagt" till sista dagen, därefter borta ur portalen, som i dag |
| Etiketter | "Avetablering" i `CompletedCasesView`, `ServiceAssessmentSummary`, `CaseDetailsModal` och multisiteportalen |

## Schemat (koordinatorn)
Visning: `adaptCaseToBeGoneRow`, `handleOpenCaseModal` och `CONTRACT_CASE_TYPES` i `src/pages/coordinator/CoordinatorSchedule.tsx`, färg i `scheduleConstants.ts`, ikon i kortet. Etiketter och kategori i `src/constants/caseTypeLabels.ts` och `src/utils/caseCategory.ts` (annars räknas avetablering som merförsäljning).

## Byggordning
1. Typen, schemat och etiketterna. Ärendet syns och kan flyttas men inte bokas manuellt.
2. Serverfunktionen: skapa avetableringar (avtalsstationer och tillägg per datum), låst sista dag, den bredare rensningen, ångra, nattjobbets kontroll. Rättning av organisationsuppsägningens datum.
3. Uppsägning av enskild enhet i nya avtalskartan, med premieregeln ovan.
4. Teknikerns avetableringsläge, "Hämta upp alla", spärren för avtalsstationer, "Färdig med avetablering".
5. Avetableringsrapporten och kundportalen.
6. Fältet Avetableringsavgift på avtalet och tjänst 133 med priset.
7. Guide i intranätet, uppdateringsloggen, utbildningsmaterialet.

## Byggt
Byggt 2026-12-09 i ett svep, release 3.150.0. Inte pushat och inte klicktestat. Commits på main:

| Steg | Vad | Var | Commit |
|---|---|---|---|
| 1 | Typen `decommission` med etikett Avetablering, orange i schemat med egen ikon (`bokning.avetablering`), öppnas i avtalsärendets modal, kan dras. Inte i Nytt ärende eller Boka in. Kategori Avetablering (räknas inte som merförsäljning). Ren logik med tester | `src/shared/avetablering.ts` (+ test), `caseTypeLabels.ts`, `caseCategory.ts`, `CoordinatorSchedule.tsx`, `scheduleConstants.ts`, schemakorten, `teknikerDagService.ts`, `besokTyp.ts`, `schemaLogik.ts`, `rapportLogik.ts`, `arendeMappning.ts` | d94d62c6 |
| 2 | Serverfunktionen: torrkörning, uppsägning och ångra för avtal, organisation och enhet. Låst sista dag (organisationen räknar nu per avtal). Bredare rensning (alla bokade ärenden efter sista dagen, även fristående och utan avtalskoppling, och kontrollbesök i gång), skydd för avetableringen, kontroller kvar för tillägg betalda längre. Avetablering per enhet första vardagen efter, utan krock, hos schemats tekniker, tilläggen per betalt datum. Journal med värdet före för exakt ångra. Nattjobbets kontroll i `expire-contracts` | `api/avetablering.ts`, `api/_lib/avetablering.ts`, `api/cron/expire-contracts.ts`, `src/services/avetableringService.ts`, `TerminateContractModal.tsx`, `ContractMapSection.tsx` (TerminateModal och dra-gesten), `contractScopeService.ts`, `AvetableringKonsekvens.tsx`, `SagUppEnhetModal.tsx`, migration `20261209_avetablering.sql` | 56d03e96 |
| 3 | Säg upp enheten i nya avtalskartan (enhetens Inställningar, delen Uppsägning), gråad med förklaring vid fast premie med flera enheter, Ångra uppsägningen. Premiesteget från dagen efter sista dagen (admin) | `kundkort2/SettingsTab.tsx`, `kundkort2/selection.ts` (`activeTo`) | 56cd14d8 |
| 4 | Teknikerns avetableringsläge: Gå till avetablering, sista kontrollen med Kontrollera + hämta upp för avtalsstationer, listan med Hämta upp, Saknas och Hämta upp alla, tillägg utanför ärendet syns men går inte att välja, Klarmarkera spärrad tills allt är upphämtat eller saknat. Spärren för avtalsstationer i databasen (trigger) och RPC:n som släpper den i en avetablering | `EditContractCaseModal.tsx`, `StationInspectionPanel.tsx`, `AvetableringPanel.tsx`, `avetableringScope.ts`, `arendeAvslutService.ts`, `stegKonfig.ts` | 9d233c5c |
| 5 | Avetableringsrapporten i kundens ärende, rubriken "Inga aktiva stationer, 24 upphämtade 2027-06-07", välkomstrutan "Avtalet upphör ÅÅÅÅ-MM-DD" och "Avtalet har upphört", etiketter i kundportalen och multisite | `AvetableringRapport.tsx`, `CaseDetailsModal.tsx`, `CustomerEquipmentView.tsx`, `PremiumWelcomeHero.tsx`, `CompletedCasesView.tsx`, `ServiceAssessmentSummary.tsx`, `CaseList.tsx`, `ServiceExcellenceDashboard.tsx`, `MultisiteDashboardView.tsx`, `OrganisationServiceActivityTimeline.tsx` | 58c3fe19 |
| 6 | Fältet Avetableringsavgift i avtalets inställningar (nya avtalskartan), tjänst 133 med priset på avetableringen | `contracts.decommission_fee`, `SettingsTab.tsx`, `contractScopeService.setDecommissionFee`, `api/_lib/avetablering.ts` | a7b638c4 |
| 7 | Uppdateringsloggen 3.150.0, två guider i kod, SQL för guiderna i databasen | `changelog.ts`, `guider/guide-avetablering.tsx`, `guider/guide-saga-upp-avtal-kontor.tsx`, `handbokSektioner.ts`, `supabase/scripts/avetablering_guider.sql` | se steg 7 i loggen |

**Migration tillämpad i produktion:** `20261209_avetablering` (kolumnerna `contracts.decommission_fee` och `cases.decommission_scope`, tabellen `contract_terminations` med RLS, funktionerna `decommission_set_station_status`, `contract_terminations_is_office`, `guard_contract_station_pickup` och triggern `guard_contract_station_pickup` på `equipment_placements` och `indoor_stations`). Inga befintliga rader är ändrade.

### Komplettering 3.150.1 (Christians beslut 2026-12-09)
Inte pushat och inte klicktestat. Committat på main.

| Punkt | Vad | Var |
|---|---|---|
| Tilläggens kontroller | Tillägg som är betalda längre än avtalet kontrolleras med schemats frekvens fram till sin avetablering. Uppsägningen lägger ut kontrollerna (ärende och kontrollbesök i par med schemats id, som nattjobbet) från där schemats utlagda kontroller slutar (`generated_until`, aldrig före i dag) till och med tilläggens sista betalda dag. Samma datumgenerator som nattjobbet. Teknikerns kalender och avetableringarna räknas som krockar, och perioder där en kontroll redan ligger kvar dubbleras inte. Varje kontroll tar de tillägg som är betalda den dagen, så varje grupp kontrolleras till sin avetablering. Torrkörningen visar dem (`plan.addonControls`, rutan före uppsägningen), journalen sparar dem (`addon_control_case_ids`, `addon_control_session_ids`) och Ångra tar bort dem (Borttaget och cancelled). Inga kontroller efter tilläggens avetablering | `src/shared/avetablering.ts` (`addonControlWindow`, `addonControlDates`, `addonsControlledOn` med tester), `api/_lib/avetablering.ts`, `AvetableringKonsekvens.tsx`, testskriptet |
| Statistiken | Avetableringens sista kontroll räknas som en kontroll. Månadens kontroller räknade den redan (alla kontrollbesök utan typfilter, och en kontroll utförd i dag syns). Rättat: stationstotalen sjönk till 0 när stationerna hämtades upp (databasens totalsynk och panelens synk hoppar nu över avetableringen). Kundportalens och organisationens nyckeltal och nästa kontroll räknar avetableringen (`countsAsControl`), kundens ärende visar kontrollresultatet, ärendelistan visar förloppet och kundkortets rumsvy räknar den som kontroll. Rapporttexten räknar de upphämtade stationerna i databasen | migration `20261209_avetablering_kontrollstatistik` (`sync_inspection_session_totals`), `StationInspectionPanel.tsx`, `ServiceExcellenceDashboard.tsx`, `MultisiteDashboardView.tsx`, `CaseDetailsModal.tsx`, `CaseList.tsx`, `RoomAnalysisSection.tsx`, `avetableringService.ts` |
| Bokningsbekräftelse | Kunden får ingen. Den enda vägen som skickar kundens bekräftelse är Nytt ärende (`CreateCaseModal`, SMS-mallarna), och där finns inte avetablering. Flytt i schemat och i ärendemodalen skickar inget. Databasens triggers på cases och kontrollbesök köar bara teknikerns aviseringar (kontrollerat i produktion 2026-12-09: inga triggers med net.http, SMS eller mejl). Avetableringen och tilläggens kontroller skapas med `send_booking_confirmation = false`. Testet säkrar detta | `src/shared/avetablering.bokningsbekraftelse.test.ts` |

Stationerna i tilläggens kontroller: kontrollen visar kundens aktiva stationer. Avtalsstationerna hämtas vid avtalets avetablering, så efter den är bara tilläggen aktiva. Kontrollbesökets antal sätts till tilläggen.

Demo AB (torrkörning 2026-12-09): tilläggen är inte betalda längre än avtalet (sista dag 2028-12-30), så inga extra kontroller läggs ut. Provet kontrollerar det.

**Väntar på ja:** `supabase/scripts/avetablering_guider.sql` (två nya guider och en mening i guide-tillaggsstationer).

**Prov:** `npx tsx --env-file=.env --env-file=.env.local scripts/regression/avetablering-demo-ab.live.mts` (torrkörning, skriver inget) och med `--kor` (säger upp Demo AB, kontrollerar, ångrar och jämför med före-läget).

### Rättningar efter klicktestet, 3.151.0 (2026-12-09)
Inte pushat och inte klicktestat. Committat på main.

| Punkt | Vad | Var |
|---|---|---|
| Listan uppdateras | Spara och hämta upp i kontrollarket meddelar värden (`onStationerAndrade`), som räknar upp `laddaOmNyckel` på avetableringslistan. Listan läser om antal kvar, status per station och texten om Klarmarkera utan att tömmas. Upphämtning och Saknas i listan monterar om kontrollen som förut | `StationInspectionPanel.tsx`, `AvetableringPanel.tsx`, `EditContractCaseModal.tsx` (båda vyerna) |
| Mobil | Namn och plats radbryts i stället för att kapas, "Tillägg" står på egen rad bredvid statusen, Saknas och Hämta upp på egen rad (44 px) | `AvetableringPanel.tsx` |
| Knappen i kundkortet | Säg upp avtalet (röd ton, ikon `avtalskarta.sagupp`) eller Ångra uppsägningen (neutral, `avtalskarta.angrauppsagning`) till höger om flikraden, bara admin och koordinator. Avtalet följer urvalet i trädet. Kunden vald med flera avtal: rutan låter välja bland avtalen som kan sägas upp (signerade eller aktiva, inte uppsagda) | `CustomerRecordContent.tsx`, `icons/set/avtalskarta.tsx` |
| Samma ruta | Uppsägningsrutan och ångra flyttade till en gemensam fil som både gamla avtalskartan och knappen använder (Modal.tsx) | `record/AvtalUppsagning.tsx`, `ContractMapSection.tsx` |
| Ångra med bekräftelse | Bekräftelseruta före ångra i båda vyerna. Servern läser journalen (`undoCheck`, skriver inget): pågår kontrollbesöket eller har stationer i avetableringens omfattning hämtats upp eller markerats saknade sedan besöket startade (annars sedan uppsägningen) visas en varning att de inte återställs automatiskt. Avslutade avetableringar nämns | `api/_lib/avetablering.ts` (`checkUndo`), `api/avetablering.ts`, `avetableringService.ts` |

### Tidslinjen och klicktestets fel, 3.152.0 (2026-12-09)
Inte pushat och inte klicktestat. Committat på main.

| Punkt | Vad | Var |
|---|---|---|
| Avtalets tidslinje | Löptid i nya kundkortets Översikt, en per avtal (kunden vald) eller för valt avtal. Fyra lägen: bindning (år X av Y, kvar, sista uppsägningsdag, förlängningsår streckade), förlängningsår (vilket år, månader in, nästa sista uppsägningsdag och vad som händer om den missas), uppsagt (sista dag, avetablering, tilläggens senare avetablering, Ångra uppsägningen), tills vidare (sista dagen vid uppsägning i dag). Lägesberäkningen är ren logik med tester. Avetableringarna läses ur ärendena (`decommission_scope.contract_id`). Mobil: linjen utan etiketter, datumen i faktaraden | `src/shared/avtalsTidslinje.ts` (+ test), `kundkort2/AvtalsTidslinje.tsx`, `CustomerRecordContent.tsx` |
| Snabbare uppsägningsruta | Torrkörningen läser stationerna för alla enheter i block, tilläggens betalda datum tio åt gången, tekniker, bokningar och frånvaro parallellt före slotsökningen. Samma plan som förut (jämfört JSON för fyra avtal i produktion), 4 till 7 gånger snabbare lokalt (53 enheter: 6,6 s till 1,0 s). Funktionen körs i Vercels standardregion långt från databasen (eu-north-1), så varje fråga kostar mer där. Region nära databasen (arn1) är inte ändrad, kräver ja | `api/_lib/avetablering.ts` |
| Saknas | Etiketten Försvunnen heter Saknas överallt. Kundens rubrikantal och typräkning räknar inte saknade | `types/database.ts`, `types/indoor.ts`, `CustomerEquipmentView.tsx` |
| Upphämtare inomhus | `decommission_set_station_status` sparar profilens id i `indoor_stations.status_updated_by` (FK mot profiles) | migration `20261209_avetablering_rattningar` (körd) |
| addon_removed_on | Triggern `addon_station_dates` sätter datumet bara på tillägg. Gamla rader (6 ute, 1 inne, inga med addon_contract_id) rättas av `supabase/scripts/avetablering_addon_removed_on.sql`, **väntar på ja** | migration `20261209_avetablering_rattningar` (körd) |
| Tjänst 133 och priset | Tjänsteväljaren visar vald tjänst även när den inte bokas manuellt. Orört pris (null) sparas inte som 0 | `ServiceArticleSelector.tsx`, `EditContractCaseModal.tsx` |
| Pausat schema | Räknas som schema i Att göra och trädets punkt. Kommande fakturor läses om när avtalet sägs upp eller ångras | `kundkort2/selection.ts` (+ test), `useUpcomingInvoices.ts` |
| Schemats färg | Avetablering fuchsia (Bokad är bärnsten), i färgförklaringen | `scheduleConstants.ts`, schemakorten |
| Spärren först | Stäng hela ärendet kör avslutskontrollen före sparandet och stoppar utan att spara. Hinder som formuläret kan ha löst (rapporten, tiden) väntar tills det sparats. Vidare och Jag är framme stoppar på tidsspärren innan något sparas | `KlartSteg.tsx`, `EditContractCaseModal.tsx` |

Fakturautkasten under uppsägning: planeraren ger båda utkasten (jan 2027, jan 2028) som "keep" för Demo AB uppsagt till 2028-12-30 (provat i minnet, inget skrivet), och utkasten raderades inte. Felet kunde inte återskapas i koden. Rättat det som kunde orsaka det: kommande fakturor räknades bara om när antalet avtal eller fakturor ändrades, nu också vid uppsägning och ångra. Behöver klicktestas igen, gärna med skärmbild om det kvarstår.

### Klicktest två, 3.152.1 (2026-12-09)
Inte pushat och inte klicktestat. Committat på main.

| Punkt | Vad | Var |
|---|---|---|
| Samma sista dag | 19 avtal utan Oneflow-koppling (bl.a. Demo AB, start 2026-01-01, `contract_end_date` 2028-12-31) ändras inte i databasen (Christians beslut). Tidslinjen räknar nu med uppsägningens funktion (`terminationLastDay`): sista giltiga dag är dagen före periodskiftet (Demo AB 2028-12-30), sista uppsägningsdag är densamma, "kvar" räknas till sista dagen (2 år och 21 dagar den 2026-12-09, före och efter uppsägning), "Missas den" visar sista dagen. Ny rad "Sägs avtalet upp i dag är sista dagen ..." med samma datum som uppsägningsrutan. § 5 "senast" använder samma funktion (`nastaSistaUppsagningsdag`) i stället för egen Date-räkning. Avtalstid i fritext tolkas som i `scheduleHorizon` (`contractLengthMonths`). `terminationLastDay` och data är orörda | `src/shared/avtalsTidslinje.ts` (+ test), `kundkort2/AvtalsTidslinje.tsx`, `kundkort2/AgreementDocument.tsx` |
| Förlängningsårets namn | Året heter efter året det mest gäller (`arsNamn`, mittpunkten): 2028-12-31 till 2029-12-31 heter 2029. Ingressen: "En uppsägning gäller tidigast från bindningstidens slut." | `avtalsTidslinje.ts`, `AvtalsTidslinje.tsx` |
| Kommande fakturor | Laddningsmarkering (`allman.laddar`) i kundkortets tidslinje, under § 4 Nästa faktura och i Fakturering. Planen räknas en gång per kundkort (Fakturering-fliken fick egen parallell räkning av samma plan, fliken är monterad men dold). Planeraren läser oberoende saker parallellt: avtalen per kund och enhet, betalvillkor, källor, kund, befintliga fakturor och tilläggens uppräkningar. Samma plan som förut | `useUpcomingInvoices.ts`, `CustomerRecordContent.tsx`, `BillingChainSection.tsx`, `AgreementDocument.tsx`, `services/contractInvoiceGenerator.ts` |
| Flikraden | Säg upp avtalet / Ångra uppsägningen flyttad till brödsmulornas rad (höger). Flikarna radbryts på smala skärmar i stället för att kapas. Datum i faktaraden radbryts inte | `CustomerRecordContent.tsx`, `AvtalsTidslinje.tsx` |
| Spärren syns | Stoppar avslutskontrollen Stäng hela ärendet kommer en toast med vad som saknas och rutan med hindren scrollas fram och får fokus | `technician/ny/steg/KlartSteg.tsx` |
| Schemat | Avetablering rose (rosa röd) i stället för fuchsia, i korten och färgförklaringen. Färgförklaringen radbryts hellre än att trycka ut Sök ärende. Teknikerns Hämta upp: knapparna i full bredd på mobil och radbryts inte | `scheduleConstants.ts`, `StatusLegend.tsx`, `ScheduleHeader.tsx`, `ScheduleSearch.tsx`, schemakorten, `AvetableringPanel.tsx` |

Tidsvinsten för kommande fakturor är inte mätt i produktion (ingen körning mot databasen, planeraren kör synk-RPC:er). Tiden bör klicktestas igen.

### Så fungerar det
- Webben anropar `POST /api/avetablering` med `preview`, `terminate` eller `undo`. Bara admin och koordinator. Logiken körs med service role.
- Allt uppsägningen ändrar sparas i `contract_terminations.journal` med värdet före. Ångra återställer bara rader som fortfarande har uppsägningens värde. Misslyckas en uppsägning halvvägs backas det som hann göras direkt.
- Avetableringen är ett `cases`-ärende med kontrollbesök (`station_inspection_sessions`, utan schema) och tjänst 133 (`case_billing_items`). `cases.decommission_scope` säger om avtalsstationerna ingår och vilka tillägg ärendet tar.
- Planerade fakturor tas bort av webben efter serverns svar (som förut). Premiesteget vid uppsägning av en enhet skrivs av webben (`ContractIndexService.correctPrice`, bara admin) och backas vid ångra.

## Öppet
Egna beslut under bygget (ändra om de är fel):
- **Bara tillägg på en enhet:** inget besök för avtalet (beslut 5), men tilläggen hämtas ändå vid ett eget besök efter sin betalda period (beslut 12). Tillägg utan betalt framåt följer med avtalets dag.
- **Tid och längd:** avetableringen läggs på schemats klockslag och längd (annars 08:00 och 60 minuter) och prövas i steg om 30 minuter inom teknikerns arbetstid. Hittas ingen ledig tid inom 60 dagar bokas första vardagen ändå och rutan säger att den krockar.
- **Tilläggens kontroller läggs ut vid uppsägningen**, inte av nattjobbet (schemat är pausat). Ändras tilläggens betalda period efteråt läggs inga nya kontroller ut. Har enheten inget aktivt schema får tilläggen inga kontroller (varning i rutan).
- **Teknikerns rapportfilter** (`rapportLogik.ts`): avetableringen ligger kvar under avtalsärenden och inte under Stationskontroll, eftersom den har en egen avetableringsrapport.
- **Ett avtal som sades upp med hela organisationen** ångras från avtalskartan genom att organisationens uppsägning ångras (alla dess avtal).
- **Enhet utan del i ett avtal med en enda enhet** kan inte sägas upp ensam: "Enheten är avtalets enda. Säg upp hela avtalet."
- **Premie 0 kr efter uppsägning av en enhet** skrivs inte som premiesteg (det kräver mer än noll). Rutan säger att hela avtalet ska sägas upp.
- **Avetablering i gamla arbetsvyn** visas i modalen efter Gå till avetablering (samma kontroll och lista som steget Arbetet i nya vyn). Fristående `/technician/inspection/:id` har inget avetableringsläge.
- **Menyn på enheten** i nya avtalskartans träd finns inte i dag. Uppsägningen ligger bara i enhetens Inställningar.
- **Spärren för avtalsstationer** gäller nu i databasen för alla vägar (även gamla utrustningsvyn) för rollen tekniker. Kontoret berörs inte.
- **Ångra efter att teknikern avslutat avetableringen** lämnar den avslutade avetableringen kvar (med varning). Upphämtade stationer läggs inte tillbaka.
- **Uppsägningar gjorda före journalen** ångras som förut (gamla vägen), utan avetablering.

- **§ 5 Avtalstid och kortets huvud** visar fortfarande `contract_end_date` som det står i databasen ("2026-01-01 till 2028-12-31" för Demo AB). Bara "senast" i § 5 följer uppsägningen. Ska Avtalstid också visa sista giltiga dag (2028-12-30)?
- **Avetableringens färg** i schemat är rose (Bokad bärnsten, Avtal lila, Stängt röd står inte i färgförklaringen). Kundportalen och tidslinjen visar avetableringen orange som förut.
- **Flikarna** radbryts på smala skärmar (två eller tre rader på mobil) i stället för att scrolla.

Frågor:
- Bildspel och filmer som blir inaktuella (inte ändrade): Genomgang_tekniker_2026-11-26 (alla versioner) där avtalsstationer aldrig hämtas av tekniker, Klipp_kontrollrundan_2026-10-27.mp4 (Kontrollera + hämta upp gäller bara tillägg) och teknikerutbildningens material om uppsägning om sådant finns.
