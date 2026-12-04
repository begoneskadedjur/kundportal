# Avtalskarta 2: plan och beslut

Beslutad med Christian 2026-12-04. Skiss: https://claude.ai/artifact/XDMXJygYvyNLtQjqjG1FKm (sida "Försök 3": Kundkort.dc.html och Notis.dc.html; sida "Försök 2": NyDel, Ingar, Tillagg, Enheter, Enkelt, Begrepp).

## Klart
- Etapp 0 (3.142.1): fem fel. `contract_for_unit_unique`, trigger `b_cases_contract_from_unit`, säker `trg_station_avtal_fran_arende`, rätt räkning av obeslutade tillägg, glappfaktura per startdag med `invoice_items.period_from/period_to`. Backfyllnad körd: 778 ärenden, 30 scheman, 253 kontrollrundor.
- Etapp 3a (3.145.0): kundkortets nya skal i `src/components/admin/customers/record/kundkort2/`. Trädet (kund, avtal, delar, enheter, avrop), `?urval=` och filtren i `selection.ts` (testade), Översikt som avtal § 1–5 med Att göra, enhetskort, Inställningar per nivå med källa per fält. Gamla avtalskartan nås via länken "Gamla avtalskartan" och via gamla länkar `?tab=avtalskarta` (panelen och arbetslistan läser `?panel=`/`?todo=`/`?contract=`/`?unit=` som förut). Cache för delens prislista i PriceListService. Kvar till 3b: Ny del i tre steg, Tillägg och utfall, avtalat antal mot på plats (markerade med "Etapp 3b" i koden).
- Etapp 3b (3.146.0): Ny del i tre steg och Dela upp i delar (`NyDel.tsx`, `ContractPartWizardService`, `planPartChange` i `src/utils/contractPartPremium.ts`, testad): delens premie som § 4-rad med andel, nya andelar på övriga delars rader, nytt steg i premietrappan från nästa period via Korrigera pris (bara admin) och konsekvensen (ny premie, nästa årsfakturas rader) innan sparande. Tillägg och utfall (`TillaggUtfall.tsx`, `tillagg.ts`, testad) under Utrustning och från § 3, obeslutade till Besluta tillägg i gamla avtalskartan. Avtalat antal mot på plats per typ i Inställningar för del och enhet. Etapp 3c (samma version): Ny del, uppdelning, delens pris och enhetens del i Inställningar sparas i en transaktion via RPC `contract_part_apply_change` (migration `20261205_avtalskarta2_etapp3c_delandring_rpc.sql`, admin eller koordinator, bara admin när premien ändras, idempotent per anrop). Inställningar visar samma konsekvens som Ny del innan pris eller del ändras. Premiesteget (Korrigera pris) och omräkningen av utkasten körs efter RPC:n i klienten med Försök igen.
- Etapp 4 (3.147.0, körd 2026-12-05): FEV:s fyra avtal blev ett avtal (bca4c235, Pos. 6 till 9) och WBAB:s tre ett avtal (d86fbf4e, Pos. 1 till 3), båda med namnet "Skadedjursavtal GNU 2026/60". Premien oförändrad (35 114 och 74 591 kr), årspremien får en rad per del, de fem tomma tilläggsutkasten för 2027 makulerade. Kundvyn, ronden, gamla avtalskartans uppföljning och schemaförvalet läser takten enhet, del, avtal (takten skrivs inte på enheten). Resultat och plan-dump i `etapp4-torrkorning.md` under "Körd 2026-12-05". Kvar: 2026 års premie visas som saknad i Planera fakturor för FEV och WBAB (F-642/F-643 utan avtal på raderna, beslut behövs), och WBAB:s scheman mot kvartalstakten (torrkörning i `wbab-scheman.md`, beslut behövs).
- Etapp 1 (3.143.0): notisen "N tilläggsstationer att besluta · kund", Besluta tillägg med "Så faktureras det", `ContractInvoiceGenerator.createGapInvoicesNow`.

## Modellen
- **Ett avtal = en karta.** Ett signerat Oneflow-avtal blir 1:1 en karta med EN del. Delar och avrop syns först när avtalet behöver dem. Kunder med flera separata Oneflow-avtal behåller flera avtal (trädet visar alla).
- **Avtalsdel** = prispost: position, namn, prismodell (`fixed` fast pris per år, `per_unit` pris per enhet och år, `none` ingen egen premie), pris, takt, valfri prislista, valfri referens och kontakt.
- **Avrop** = enheter utan premie (`contract_sites.service_mode = 'on_demand'`, `part_id` null). Debiteras per ärende enligt prislistan.
- **Varje enhet ligger i exakt en del eller på avrop** inom ett avtal.
- **Premie = summan av delarna.** Årspremiefakturan blir en faktura med en rad per del. Delens premie bärs av en § 4-rad med andel (befintlig mekanik `is_premium_carrier`/`premium_share`, `resolvePremiumShares`), så planeraren och fakturaraderna fungerar som i dag.
- **Avtalsår och index ärvs från avtalet** (en trappa per avtal). INGA befintliga datum ändras någonstans (avtal, enheter, stationer, fakturor). Arv fyller bara tomma fält. Indexering slås inte på i det här arbetet (eget beslut).
- **Prislista**: en per avtal, med möjlighet per del och per enhet. Uppslag enhet → del → avtal → kund (befintlig ordning bevaras för allt som finns i dag; del-steget är nytt och tomt för befintliga).
- **Arv av referens och kontakt**: enhet → del → avtal → kund. Bygger på `resolveSiteContact` (src/utils/multisiteHelpers.ts). Visa källan per fält ("ärvd från Pos. 9" / "eget värde").
- **Takt**: enhet → del → avtal (`contract_sites.visit_frequency` vinner, sedan delens, sedan avtalets).
- **Ingår i avtalet** = EN lista per avtal: § 4 "Ingår i premien" (tjänsterader, `ContractCoverageService`). Inga avvikelser per del.
- **Stationer**: teknikern markerar tillägg som i dag, oförändrat. Nytt: **avtalat antal stationer** per enhet eller del (förifyllt ur Oneflow-texten via `src/components/technician/ny/utrustning/avtaletsStationer.ts`, rättbart för hand) och en jämförelse avtalat mot på plats som bara informerar.
- **Tillägg** faktureras per station/enhet som i dag (påverkas inte av delar). Beslutsflödet gäller även avropsavtal (ingen automatik).
- **Ärenden** får avtal och del från enheten (trigger), oavsett väg.

## Kundkortet (etapp 3)
- Trädet till vänster: kunden+avtalet → delar → enheter → avrop (flera avtal: ett avtal per gren). Orange punkt där något ska göras.
- Samma flikar överst: Översikt, Ärenden, Utrustning, Fakturering, Intäkter, Inställningar, Åtkomst. Allt filtreras på urvalet (kund, avtal, del, enhet). Brödsmulor.
- Översikten på avtalsnivå läser som ett avtal: § 1 Omfattning och pris (delar + avrop + premie), § 2 Ingår i premien, § 3 Tillägg utöver avtalet, § 4 Fakturering, § 5 Löptid, signaturrad. Att göra bredvid.
- Inställningar per nivå: kund (kundnr, fakturaväg, betalningsspärr), avtal (ramavtal, löptid, uppsägning, index, prislista, årsfaktura), del (namn, position, prismodell, pris, takt, prislista, avtalat antal), enhet (del, egen takt, referens, kontakt, prislista, avtalat antal) med "ärvs från" per fält.
- Ny del i tre steg (namn och pris, takt, enheter) som i skissen NyDel.dc.html. "Dela upp i delar" på ett avtal med en del.
- Tillägg och utfall: per del och enhet, antal, pris per år, intäkt, inköp, återbetald, flöde utsättning → beslut → glappfaktura → årsfaktura.
- Stil: som teknikervyn (src/components/technician/ny/, `besokUi.tsx`, `utrustningUi.ts`): mörka kort `rounded-2xl bg-slate-900 border border-slate-700/60`, knappar 52 px `rounded-xl`, primär `#20c58f` med text `#04281c`, status som punkt + text (aldrig piller), ikoner bara ur `src/components/icons/Icon.tsx` (egna SVG-ritningar i `set/*.tsx`, nya ritningar läggs där), aldrig lucide i nya vyer, aldrig emoji.
- Befintliga flikkomponenter återanvänds med ett urvalsfilter (BillingChainSection, RevenueSection, CustomerCasesSection, CustomerEquipmentSection, AccessAccountsSection). ContractMapSection.tsx (5 845 rader) bryts upp; avtalsöversikten bygger på PaperContract + Contract*Section.

## Etapp 4: FEV och WBAB slås ihop
Bara de två (övriga kunder med flera avtal har separata Oneflow-avtal). Allt i en transaktion, torrkörning först, körs efter Christians ja. Behåll ett avtal per kund, gör de andra till delar, flytta contract_sites, § 4/§ 6-rader, premietrappa (summera), stationers contract_id/addon_contract_id, ärenden, scheman, kontrollrundor, täckning, faktureringsgrupper, uplifts och fakturarader/utkast (2027). WBAB: Gräsberg, Gudmundberg och Johan Grots tryckstegringar bara under Tryckstegringar. WBAB:s takt varje kvartal behålls. Jämför `scripts/regression/plan-dump.mts` före och efter.

## Etapp 5
Guider och interaktiva genomgångar i src/pages/shared/intranet/ (tilläggsflödet, avtalskartan, kundkortet) enligt docs/handbok/guidemallen.md.

## Regler för bygget
- Svensk UI-text utan tankstreck, datum ÅÅÅÅ-MM-DD, belopp "12 345 kr".
- Schemaändringar (nya tabeller, kolumner, funktioner, triggers) får köras direkt med `apply_migration`; aldrig DROP i apply_migration (nekas). Inga ändringar av befintliga rader utan Christians ja.
- `node scripts/type-check.mjs` (inga nya fel), eslint på ändrade filer, `npx vitest run --exclude ".claude/**"`. Ändringar i planeraren: plan-dump före och efter, identisk för befintliga avtal.
- Uppdateringslogg i src/constants/changelog.ts per leverans. Commit och push till main efter gröna kontroller, bara egna filer stagas.
