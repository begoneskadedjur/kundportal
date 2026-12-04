# Etapp 4: FEV och WBAB blir ett avtal vardera (torrkörning)

Framtaget 2026-12-04. Ingenting är ändrat i databasen. Skriptet har provkörts två gånger i ett block som alltid rullas tillbaka, och kontrollen efteråt visar att allt är som före (inga delar, de fem avtalen aktiva, triggrarna påslagna).

Skript: `supabase/scripts/avtalskarta2_etapp4_sammanslagning.sql` (förval `v_torr = true`). Körs skarpt först efter Christians ja, genom att ändra raden till `false` och köra hela filen.

## Vad som pekar på ett avtal

Kartlagt i `pg_constraint`, i `information_schema` och med en sökning över alla uuid-kolumner efter de sju avtals-id:na.

| Tabell och kolumn | FEV (4 avtal) | WBAB (3 avtal) | Hanteras |
|---|---|---|---|
| contract_sites.contract_id | 1+1+1+6 | 6+20+30 | flyttas, får part_id |
| cases.contract_id | 16+7+7+19 | 19+4+107 | flyttas, får contract_part_id |
| case_billing_items (case_type contract, case_id) | 10+4+4+20 | 8+4+55 | flyttas, bärande rader blir andelsrader |
| equipment_placements.contract_id och addon_contract_id | 8+3+3+10 | 8+1+45 | flyttas |
| indoor_stations.addon_contract_id | 6+0+0+9 | 0+0+2 | flyttas |
| station_inspection_sessions.contract_id | 14+7+7+19 | 17+3+82 | flyttas |
| recurring_schedules.contract_id | 1+1+1+5 | 3+1+27 | flyttas, egen takt orörd |
| addon_station_coverage.contract_id | 14+3+3+19 | 8+1+47 | flyttas |
| contract_premium_events | 1+1+1+1 | 1+1+1 | behållna stegets belopp blir summan |
| invoices.contract_id | 3+2+2+2 | 5+1+3 | F-importer pekas om, 2027 års utkast slås ihop |
| invoice_items.contract_id | 8+3+3+12 | 9+2+32 | pekas om |
| contract_events.contract_id | 33+22+24+34 | 26+15+42 | ligger kvar som historik |
| forsaljning_fakturaklass.avtal_id | 11 rader | | byggs om av klassningsjobbet, rörs inte |

Tomma för alla sju (skriptet avbryter om något dyker upp): contract_parts, contract_files, leads, coordinator_case_actions, contract_additions, document_call_logs, contract_addon_billing_groups, contract_index_addon_uplifts, contract_billing_items, customers.created_from_contract_id, web_inquiries.offert_contract_id. Inga JSON- eller textkolumner innehåller id:na.

F-642 (WBAB) och F-643 (FEV) är samlade premiefakturor med `contract_id` null och rader utan `contract_id`. De matchas på kund och period och behöver inte pekas om.

## Plan

### Vilket avtal behålls
- FEV: `bca4c235` Skadedjursavtal reningsverk (blir Pos. 9).
- WBAB: `d86fbf4e` Reningsverk, vattenverk och vattentorn (blir Pos. 3).

Motivering: de bär mest historik (WBAB:s 107 ärenden, 82 kontrollrundor och 27 scheman stannar orörda), så färre rader flyttas. För WBAB löser valet också krocken med de tre tryckstegringarna: om avfallsavtalet behölls skulle dess stängda rader för Gräsberg, Gudmundberg och Johan Grots krocka med det unika indexet (contract_id, customer_id) när tryckstegringsavtalets rader flyttas in. Radering går inte (execute_sql nekar DELETE och etappen ska inte radera). F-642 och F-643 pekar inte på något avtal och styr inte valet. Avtals-id, start, slut, option och uppsägningstid är lika på alla sju.

### Delar
| Del | Prismodell | Pris | Takt (från gamla avtalet) | Referens | Enheter |
|---|---|---|---|---|---|
| FEV Pos. 6 Avfallsanläggning | fast | 6 842 kr | varje kvartal | 4019 | 1 |
| FEV Pos. 7 Kraftvärmeverket | fast | 5 688 kr | varje halvår | 5037 | 1 |
| FEV Pos. 8 Huvudkontor | fast | 5 688 kr | varje halvår | 8315 | 1 |
| FEV Pos. 9 Reningsverk | fast | 16 896 kr | varje halvår | 3099 | 6 |
| WBAB Pos. 1 Avfallsanläggningar | fast | 19 698 kr | varje kvartal | YX301 | 3 |
| WBAB Pos. 2 Tryckstegringsstationer | per enhet | 1 446 kr × 20 | varje kvartal | YX201 | 20 |
| WBAB Pos. 3 Reningsverk, vattenverk och vattentorn | fast | 25 973 kr | varje kvartal | ingen | 30 |

Prislista sätts inte på delarna (alla sju avtal har samma lista, den ärvs från avtalet).

### § 4: en bärande rad per del
Det unika indexet `cbi_one_premium_carrier_per_contract` tillåter en bärande rad per avtal, och `resolvePremiumShares` behandlar den första bärande raden som restpost. Därför:
- Behållna avtalets rad förblir bärande (restposten blir Pos. 9 respektive Pos. 3).
- De fem flyttade avtalsraderna får `is_premium_carrier = false` och `premium_share = delens pris / summan` (12 decimaler), och `contract_parts.carrier_item_id` pekar på dem.
- Fördelning av 35 114 kr: 0,194851056559 ger 6 842,00, 0,161986671983 ger 5 688,00 två gånger, resten 16 896,00. Av 74 591 kr: 0,264080116904 ger 19 698,00, 0,387714335510 ger 28 920,00, resten 25 973,00.
- Flyttade bärrader får texten "Skadedjursavtal generell, Pos. N Namn" så att fakturaraden "…, andel av årspremien" blir läsbar.

### Premietrappan
Varje avtal har ett startsteg. Behållna avtalets steg får summan (35 114 kr och 74 591 kr) med oförändrat datum (2026-09-04 och 2026-09-08). Övriga steg ligger kvar på de avslutade avtalsraderna. Planeraren använder första steget även för perioden före stegets datum, så både 2026-06-30 och 2027-06-30 planeras med summan. Triggern räknar om `contracts.annual_value`, och `total_value` sätts till summan.

### § 6 och stationer
Alla § 6-rader flyttas som de är. Synktriggern `station_sync_addon_lines` och notistriggern `addon_pending` stängs av under stationsflytten (ALTER TABLE i samma transaktion, slås på igen före slutet; vid fel rullas även det tillbaka). Utan avstängning kunde synken mitt i flytten sätta antal 0 och makulera rader (addon_rules v2) eller prissätta om dem, och notistriggern gav i första torrkörningen fyra nya notiser om WBAB:s två stationer utan ärende.

### Gamla avtalsrader
Status `ended` med källan `replaced` (samma väg som `contract_mark_replaced`), `termination_reason` satt, `terminated_at` och `effective_end_date` orörda. Effekter:
- Spärren `contracts_status_guard` släpper igenom källan replaced.
- Uppsägningsflödet triggas inte (det bygger på terminated_at).
- `contract_end_addon_lines` makulerar väntande tilläggsrader på avtal som avslutas, men alla rader är redan flyttade (0 rader påverkas, verifierat med hash).
- Importrestlogiken gäller template_id imported, som inga av avtalen har.
- `contract_is_live` blir falskt, så kundens årsvärde räknas på det enda levande avtalet.
- Händelseloggen får "Status ändrad" av triggern och en egen rad "Blev del i sammanslaget avtal".

### Fakturor
- F-importer med contract_id (F-648, F-961, F-745, F-862, F-896, F-897, F-980, F-1257) pekas om. Överlappsspärren och det unika indexet undantar F-nummer.
- 2027 års tilläggsutkast (en per gammalt avtal, period 2027-06-30 till 2028-06-29) kan inte ligga på samma avtal (unikt index per avtal, period och typ). Raderna flyttas till behållna avtalets utkast, summorna läggs ihop och de tomma utkasten makuleras med en anteckning. FEV: INV-202609-0338 blir 82 094 kr exkl. moms (14 rader). WBAB: INV-202610-13179 blir 128 178 kr exkl. moms (31 rader). Makuleras: INV-202609-0335, 0336, 0337, INV-202610-13177, 13178.
- Samlade premieutkast 2027 (INV-202609-0334 35 114 kr, INV-202610-13176 74 591 kr) behåller belopp och rader; radernas contract_id pekas om.

### Takt
Delen får det gamla avtalets takt. Kundvyn (`contract_customer_view`), kundkortets ärendeflik och schemaguiden läser i dag enhet och sedan avtal, inte delen. Därför skriver skriptet (flagga `v_takt_pa_enhet`) delens takt på enheten där den skiljer sig från avtalets. Det gäller bara FEV:s Återvinningscentralen (varje kvartal mot avtalets varje halvår), 1 rad. Scheman (`recurring_schedules.frequency`) rörs inte.

## Resultat av torrkörningen

Rader som ändras:

| Tabell | Rader |
|---|---|
| contract_parts (nya) | 7 |
| case_billing_items, bärande till andel | 5 |
| case_billing_items, flyttade | 30 |
| contract_sites, flyttade med del | 26 |
| contract_sites, del på behållna avtalets enheter | 36 |
| contract_sites, takt på enheten | 1 |
| cases (avtal och del) | 179 |
| equipment_placements | 23 |
| indoor_stations | 6 |
| station_inspection_sessions | 48 |
| recurring_schedules | 7 |
| addon_station_coverage | 29 |
| contract_premium_events | 2 |
| contracts (namn, total_value på 2, status på 5) | 7 |
| invoices, F-importer | 8 |
| invoices, utkast makulerade | 5 (plus 2 utkast med nya summor) |
| invoice_items, contract_id | 16 (dessutom flyttas de makulerade utkastens rader till behållna utkast) |
| contract_events (nya) | 5 statuslogg + 7 egna |

Premie före och efter:

| | Före | Efter |
|---|---|---|
| FEV, summa levande avtal | 35 114 kr (4 avtal) | 35 114 kr (1 avtal) |
| WBAB, summa levande avtal | 74 591 kr (3 avtal) | 74 591 kr (1 avtal) |
| customers.annual_value | 35 114 och 74 591 | oförändrat |
| Väntande tillägg per år | 210 272 kr | 210 272 kr |
| 2027 års tilläggsutkast | 210 272 kr | 210 272 kr |

Kontroller som passerade: hash över § 4/§ 6-raderna (allt utom case_id, bärarflagga, andel och text), över stationerna (allt utom avtalsfälten) och över fakturorna (datum, belopp, status utom 2027 års tilläggsutkast) är lika före och efter. Inga notiser skapades. Inget kvar på de gamla avtalen utom historik och WBAB:s tre stängda rader.

Vad kundvyn visar per enhet efter (takt): FEV Pos. 6 varje kvartal (1), Pos. 7, 8 och 9 varje halvår (1, 1, 6); WBAB Pos. 1, 2 och 3 varje kvartal (3, 20, 30). Samma takt per enhet som före. Kundvyn visar ett avtal med namnet "Skadedjursavtal GNU 2026/60", 59 enheter och premien i kraft 35 114 kr respektive 74 591 kr. Ett levande avtal per kund gör att `contract_for_unit_unique` och triggern på ärenden hittar avtalet för alla enheter.

## Planeraren (plan-dump)

Kört före: `scripts/regression/out/etapp4-fore/plan-2026-12-05-927265db.json` (172 avtal, 526 rader, sha256 8b1347218f1e…). En körning efter går inte utan att committa ändringarna, eftersom plan-dump läser databasen via REST.

Förväntade skillnader efter, bara för de sju avtalen:
- `contracts`: fem avtal försvinner (inte levande). Behållna avtal får premiesteg 35 114 kr respektive 74 591 kr, fem respektive tre premierader i `premium_items` (en bärande plus andelar) och alla tilläggsrader (FEV 14, WBAB 31).
- Premierader per avtal ("samlad", 2026-06-30 och 2027-06-30): de fem gamla avtalens rader försvinner, behållna avtalens belopp går från 16 896 till 35 114 kr och från 25 973 till 74 591 kr.
- Samlade rader på kundnivå: oförändrade (35 114 och 74 591 kr, 2026 täckt av Fortnox, 2027 keep mot befintligt utkast).
- Tilläggsrader 2027: fem rader försvinner, behållna avtalens rad matchar det sammanslagna utkastet (82 094 och 128 178 kr exkl. moms). Väntat utfall keep, möjligen update om radtexterna jämförs.
- Övriga 165 avtal: identiska.

## Risker

1. Fakturatext. Bärande raden skrivs som "Årspremie <avtalets namn>, period" med hela restbeloppet, och andelsraderna som "Skadedjursavtal generell, Pos. N Namn, andel av årspremien". Delarnas namn på fakturan behöver kod i `contractInvoiceRows.ts` innan 2027 års premiefaktura skickas (utkastet ska ut 2027-06). Befintligt utkast behåller sina gamla radtexter tills det synkas om.
2. Utkastsynken kan vilja skriva om de två samlade och de två sammanslagna utkasten (nya radtexter och signatur). Belopp ändras inte.
3. ALTER TABLE i skriptet tar ett kort exklusivt lås på equipment_placements och indoor_stations under transaktionen (någon sekund).
4. updated_at ändras på flyttade rader (ärenden, stationer, avtal). Inga affärsdatum ändras.
5. Vyer som bara läser avtalets takt (inte delen) visar fel takt för en enhet om flaggan `v_takt_pa_enhet` slås av.
6. Två samlingsfakturor för en kund med ett enda avtal: kunden står kvar i läget "samlad". Planeraren hanterar det i dag, men bör bekräftas med plan-dump efter körning.
7. Befintlig avvikelse som inte rörs: WBAB:s avtal säger varje kvartal men 29 av 31 scheman går varje halvår, FEV:s scheman följer avtalen.

## Frågor till Christian

1. Nytt namn på de sammanslagna avtalen: skriptet föreslår "Skadedjursavtal GNU 2026/60" för båda (rad `v_name_fev`, `v_name_wbab`; null behåller "Skadedjursavtal reningsverk" respektive "Reningsverk, vattenverk och vattentorn").
2. Ska delens takt skrivas på enheten där den skiljer sig från avtalets (FEV Återvinningscentralen), eller ska kundvyn och kundkortet först lära sig läsa delen?
3. WBAB:s scheman går varje halvår men avtalen säger varje kvartal. Ska scheman ändras i en egen åtgärd?
4. Är det rätt att makulera de fem tomma tilläggsutkasten för 2027 (i stället för att radera dem)?

## Körd 2026-12-05

Beslut av Christian 2026-12-05: namnet "Skadedjursavtal GNU 2026/60" på båda, takten läses från delen och skrivs inte på enheten (`v_takt_pa_enhet = false`), de fem tomma tilläggsutkasten makuleras, WBAB:s scheman rörs inte (se `wbab-scheman.md`).

Före körningen (commit 95b17cf6, 3.147.0): kundvyn (`contract_customer_view`, migration `20261205_avtalskarta2_etapp4_takt_fran_del.sql`), kundkortets rond under Ärenden, uppföljningen och takten i gamla avtalskartan, förvalet i schemaläggningen från uppföljningen och reserven i `useContractVisitFrequency` läser takten enhet, del, avtal. Skriptet rättades: positionen lagras som siffra ("6", inte "Pos. 6"), eftersom fakturaraden själv lägger till "Pos.", och skriptet kontrollerar att alla sju delar har en egen § 4-rad (`carrier_item_id`).

Torrkörningen gjordes om först och gav samma radantal som ovan (utom takten på enheten, som inte skrivs): 7 delar, 5 bärande rader till andelar, 30 flyttade § 4/§ 6-rader, 26 flyttade enheter och 36 med del på behållna avtalen, 179 ärenden, 23 stationer ute, 6 inne, 48 kontrollrundor, 7 scheman, 29 täckningsrader, 2 premiesteg, 8 F-importer, 5 makulerade utkast, 16 fakturarader med nytt avtal, 5 avslutade avtal. Inga nya ärenden eller stationer hade tillkommit. Den skarpa körningen gjordes direkt efter i en transaktion med samma kontroller (hashar, belopp, notiser).

Resultat:

| | Före | Efter |
|---|---|---|
| FEV, premie levande avtal | 35 114 kr (4 avtal) | 35 114 kr (1 avtal, 4 delar) |
| WBAB, premie levande avtal | 74 591 kr (3 avtal) | 74 591 kr (1 avtal, 3 delar) |
| Väntande tillägg per år | 210 272 kr | 210 272 kr |
| 2027 års tilläggsutkast | 210 272 kr | 210 272 kr (INV-202609-0338 82 094 kr, 14 rader; INV-202610-13179 128 178 kr, 31 rader) |
| Samlade premieutkast 2027 | INV-202609-0334 35 114 kr, INV-202610-13176 74 591 kr | oförändrade |

Makulerade (status cancelled med anteckning, inga rader kvar, fakturahuvudet behåller sitt gamla belopp): INV-202609-0335, 0336, 0337, INV-202610-13177, 13178.

Alla sju delar har `carrier_item_id`. Årspremiens rader för 2027 blir en per del: "Årspremie Pos. 6 Avfallsanläggning, 2027-06-30 t.o.m. 2028-06-29 (GNU 2026/60)" 6 842 kr, Pos. 7 5 688 kr, Pos. 8 5 688 kr, Pos. 9 Reningsverk 16 896 kr; WBAB Pos. 1 19 698 kr, Pos. 2 28 920 kr, Pos. 3 25 973 kr (byggt med radbyggaren mot databasen efter körningen).

Kundvyn (`contract_customer_view` anropad som admin): FEV 1 enhet varje kvartal (Pos. 6) och 8 varje halvår (Pos. 7, 8, 9), WBAB 53 enheter varje kvartal. Samma takt per enhet som före. `contract_for_unit_unique` ger det sammanslagna avtalet för alla 62 aktiva enheter.

### Plan-dump efter
`scripts/regression/out/etapp4-efter/plan-2026-12-05-95b17cf6.json` (167 avtal, 507 rader) mot `etapp4-fore` (172 avtal, 526 rader):
- Övriga 165 avtal och deras rader: identiska.
- De fem gamla avtalen och deras rader är borta. Tilläggsraderna 2027 för de behållna avtalen matchar de sammanslagna utkasten (82 094 och 128 178 kr, keep).
- AVVIKELSE mot förväntan: kunderna är inte längre "samlad" (en grupp med ett avtal planeras per avtal, läget `per_avtal_via_samlingskund`). Premieraderna på kundnivå försvinner och planeras på avtalet i stället. 2027: `consolidated`, alltså täckt av befintligt samlat utkast (INV-202609-0334 respektive INV-202610-13176), inget nytt utkast skapas. 2026: `uncovered` ("Passerad period utan faktura i portalen. Importera från Fortnox."), eftersom F-642 och F-643 har `contract_id` null och rader utan `contract_id`, och avtalsläget letar samlingsfakturor via radernas avtal. Före var 2026 `tackt_av_fortnox`. Ingen faktura skapas automatiskt (passerad period, cronen väljer inte perioden), men Planera fakturor visar 2026 som saknad för FEV och WBAB. Rättning kräver beslut: antingen sätta `invoice_items.contract_id` på F-642/F-643 till det sammanslagna avtalet (dataändring), eller låta planeraren räkna en samlad F-import på kunden som täckning även i avtalsläget (kod, plan-dump före och efter).
