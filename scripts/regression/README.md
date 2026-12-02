# Regressionsskript för avtalsfakturering

Steg 1 i `docs/planer/avtalsar-exakt-arsdag-teknik.md`. Körs före och efter varje följande steg för att visa att planerade perioder och matchningen mot befintliga fakturor är oförändrade, byte för byte.

Allt läser prod med service role från `.env` och skriver aldrig till databasen: bara SELECT och läsande SQL-funktioner (`contract_addon_ledger`, `contract_next_period_start`, `contract_next_unplanned_period`). `sync_addon_period_lines` och `sync_addon_article_lines` anropas inte; § 6-raderna läses som de ligger. Dumparna hamnar i `scripts/regression/out/`, som inte versionshanteras (kunddata).

## Planerade perioder

```bash
npx tsx --env-file=.env scripts/regression/plan-dump.mts --today=2026-10-30
```

Skriver `out/plan-<today>-<git sha>.json` och `.sha256` bredvid. Valfritt `--out-dir=<mapp>`.

Innehåll:
- `contracts`: alla levande avtal (`type = 'contract'`, status signed/active), med källor (premietrappa, § 4- och § 6-rader, aktiva tilläggsstationer), om cronen väljer avtalet och varför inte.
- `synth_customers`: kunder utan avtalsrad som cronen planerar ur kundraden.
- `rows`: en rad per planerad period (alla fält i `PlannedPeriod`) eller befintlig faktura utan plan, sorterad på ägare, typ och periodstart. Varje rad har
  - `generator`: vad Planera fakturor skulle göra (`buildDiff` i `contractInvoiceGenerator.ts`: keep, update, create, delete, locked, uncovered, consolidated, plus pseudoåtgärderna `samlad` för avtal som planeras på samlingsfakturan och `tackt_av_fortnox` för perioder som en F-import täcker till minst hälften),
  - `cron`: vad `generate-continuing-contracts` skulle göra (skapas, finns, finns_per_avtal, ej_dags, inga_rader, historisk, fortnox, samlad, inom_bindning_ej_rullad) och `refresh_invoice_id` när den skulle byta tilläggsrader på ett utkast,
  - `cron_planned`: cronens period när den skiljer sig från generatorns (annars null).

Matchningen (`buildContractDiff`, `monthKey`, `periodKey`, `coveredByFortnox`) importeras sedan steg 2 från `src/shared/contractInvoiceMatch.ts`, samma modul som generatorn, cronen och signeringen använder. Övriga delar (urval, källor, cronens flöde) är trogna kopior av koden i `src/` och `api/`, med rad för rad hänvisning i skriptet. Avvikelser med flit: sync-RPC:erna körs inte, fakturor ordnas på `created_at, id` (PostgREST lämnar ordningen öppen), och synth-kundernas generatorjämförelse görs på bindningsplanen.

## SQL-funktionerna

```bash
npx tsx --env-file=.env scripts/regression/sql-dump.mts
```

Samma sak som `sql-dump.sql` (som kan köras direkt i SQL-editorn): för alla levande avtal och sju fasta datum `contract_next_period_start`, `contract_next_unplanned_period` och `next_invoice_replik`. `contract_customer_view` kräver inloggad användare och kan inte anropas med service role; fältet `next_invoice` räknas därför med funktionens eget uttryck. `meta.md5` ska vara lika med kontrollsumman längst ned i `.sql`-filen.

## Jämföra

```bash
node scripts/regression/compare.mjs out/plan-A.json out/plan-B.json
```

Skriver skillnader per avtal: tillagda, borttagna och ändrade perioder med fält. Exitkod 0 vid identiska, 1 vid skillnader. `git_sha` och `today` i meta räknas inte som skillnad.

## Vad det bevisar

Samma sha och samma `--today` ger samma hash. Efter en ändring i koden (samma `--today`, ny sha) visar `compare.mjs` exakt vilka perioder, belopp och åtgärder som ändrats. Databasen ändras mellan körningarna (cronen, fakturor som skickas), så jämför körningar som gjorts nära varandra i tid, eller kör båda versionerna samma dag.

## Periodregeln, TS mot SQL (steg 6)

```bash
npx tsx --env-file=.env scripts/regression/periods-twin.mts
```

Jämför `periodContaining` i `src/shared/contractPeriods.ts` (exakt avtalsdag) med SQL-funktionen `contract_period_on_pure` för 400 fasta kombinationer (20 startdagar, fyra frekvenser, fem frågedatum, fast frö). `--starts=N` ger fler. Exitkod 0 vid noll skillnader. Funktionen är ren och läser ingen tabell.

`avtalsar-perioder.test.sql` provar SQL-grenarna för exakt läge på FEV:s avtal i ett block som alltid rullas tillbaka (raise exception med resultatet).

## Överlappsmatchningen (steg 7)

`plan-dump.mts` kör sedan steg 7 också en kontroll som skrivs till `out/match-check-<today>-<sha>.json` (dumpen påverkas inte):

- `match.legacy_differences`: varje `buildDiff`-anrop i gamla läget jämförs med en fryst kopia av månadsnyckeln före steg 7. Ska vara 0.
- `match.plan_variant_differences`: hur många anrop planens variant (överlapp först, sedan månadsreserv) hade ändrat. Bara information; varianten byggdes inte.
- `guard.stops`: simulering av överlappsvakten mot generatorns create (efter delete och update) och cronens skapas. Ska vara tom.

`--exact=<id-prefix>,<id-prefix>` (eller `--exact=all`) sätter `billing_anchor_mode = 'start_day'` på de avtalen i minnet, aldrig i databasen. Använd en egen `--out-dir`.

```bash
npx tsx --env-file=.env scripts/regression/plan-dump.mts --today=2026-10-30 --out-dir=scripts/regression/out/steg7/exakt --exact=bca4c235,72818957
```

`overlap-share-twin.mts` jämför `periodOverlapShare` i TS med SQL-funktionen `contract_period_overlap_share` (som överlappsvakten anropar) för 400 fasta par (`--pairs=N` ger fler). `overlap-share.test.sql` provar vakten på riktigt kring gränsen hälften i ett block som alltid rullas tillbaka.

## Pro rata version 2 (steg 9)

`prorata-compare.sql` kör `sync_addon_prorata_line` (och `_legacy` när den finns) för alla anrop som förekommer i dag, varje anrop i en deltransaktion som rullas tillbaka, och skriver md5 per funktion. Före och efter migrationen ska md5 vara lika (avtal utan `addon_rules = 'v2'` går den gamla vägen). Svaret beror på dagens datum.

`prorata-v2.test.sql` provar version 2 på Falu kommun i målbilden (exakt avtalsdag, option, v2), ledtidsregeln på FEV, reservtriggern och teknikerns RLS, i ett block som alltid rullas tillbaka.

## Tilläggsregler version 2 (steg 11)

`tillaggsregler-v2.test.sql` provar SQL-delen i två block som alltid rullas tillbaka: glappen för Falu kommun i målbilden (`addon_gap_candidates`, tilläggens takt, efterskänkt del, öppet ärende, utan v2), arbetslistans glapprad och överlappsvakten med `marking_key` på FEV (T1 till T3), och läget efter drop-raderna från steg 5 på en temp-kopia av invoices (T4).

`addon-v2-prov.mts` sätter exakt avtalsdag och `addon_rules = 'v2'` i minnet på FEV:s fyra avtal, WBAB:s tre och Falu kommun och visar tilläggsfakturorna (märkning, perioder, rader, belopp, åtgärd mot befintliga fakturor) i dagens läge och i läget efter drop-raderna. `--refs=beslut` lägger referenserna enligt beslut 8 i datadokumentet i minnet. Bara läsning.

```bash
npx tsx --env-file=.env scripts/regression/addon-v2-prov.mts --today=2026-10-30 [--refs=beslut]
```

Sedan steg 0 (2026-11-03, 3.116.0) är också Maserfrakts två avtal med i provet, och tilläggens egna månadsfakturor (§ 6-rader per månad, `plan.monthly`) visas som `equipment_monthly`. `tillaggsregler-v2.test.sql` T5 och `prorata-v2.test.sql` T14 provar månadstakten i SQL (nästa månadsstart för stationer per månad).

Faktureringsgrupper (2026-11-03, 3.117.0): `faktureringsgrupper.test.sql` provar grupperna på Maserfrakt i ett block som alltid rullas tillbaka (fyrpartsvarianten av `contract_addon_next_period_start`, gruppbyte på rader och stationer, pro rata till gruppens nästa periodstart, vakten och gamla unika indexet). `addon-v2-prov.mts --grupper=prov` ger Maserfrakt en månadsgrupp och en kvartalsgrupp i minnet och visar gruppernas fakturor (`out/steg11/addon-v2-prov-<today>-grupper.json`). `prorata-compare.sql` räknar inte med kolumnen `addon_billing_group_id` (annars ändras md5 bara av att kolumnen finns).

Efter drop av de gamla unika indexen (2026-11-03, 3.117.1) provar det andra blocket i `faktureringsgrupper.test.sql` en delad § 6-rad (T8), två grupper med samma märkning och period (T9) och att förhandsvisningen i Besluta tillägg (`addon_group_prorata_preview`) ger samma första faktura och belopp som pro rata-raden som sparas (T10).

Steg 0c (2026-11-03, 3.117.2): det tredje blocket i `faktureringsgrupper.test.sql` (T11 till T14) provar startdagen när en rad byter grupp, makuleringen av tomma rader utan historik och att pro rata och förhandsvisningen räknar till första periodstart planeraren fakturerar (`addon_first_billable_start`). Glappen för alla v2-avtal och `addon_prorata_v2_end` för alla v2-stationer jämförs med md5 före och efter (avsnittet Steg 0c i strul-dokumentet).

`plan-dump.mts` speglar inte version 2 (inget avtal har `addon_rules` satt); provet ovan använder samma delade kod som Planera fakturor.

## Löpande avtal i exakt läge (datasteg 18, STRUL 1)

```bash
npx tsx --env-file=.env scripts/regression/rolling-twin.mts
```

Jämför på alla levande avtal och åtta datum `contract_next_period_start` med `nextPeriodStart` och (avtal i exakt läge) `contract_period_on` med `periodContaining`. Krav: noll skillnader, exitkod 0. Skriver också ut, som information, där `contract_next_unplanned_period` (kompletthetens "Fakturaplan") skiljer sig från planerarens bindningsfönster: funktionen kräver att perioden ryms i fönstret (`v_full`) medan planeraren använder mittpunkten, i båda lägena.

## Nattjobbet mot Planera fakturor (2026-11-02)

Nattjobbet bygger sedan 3.114.2 sina rader med samma kod som Planera fakturor (`contractSourcesFromRows` och `buildContractInvoiceRows` i `src/shared/contractInvoiceRows.ts`). Två skript visar det:

```bash
# Nattjobbets torrkörning med skrivspärr, valfritt flyttat datum
npx tsx --env-file=.env scripts/regression/cron-dry.mts --today=2027-01-15 --out=scripts/regression/out/x.json

# Nattjobbets rader mot Planera fakturor (generatorn i provläge) per faktura
sh scripts/regression/cron-vs-plan.sh scripts/regression/out/jamfor 2026-12-23 2027-01-15
```

`cron-dry.mts` skriver per läge (skarp och v2) antal, `would_create` och `would_refresh` med summa, märkning, anteckning och rader. `CRON_MOD=<sökväg>` kör en annan kopia av nattjobbet (t.ex. en worktree på en äldre commit), så före och efter kan köras samma minut.

`cron-vs-plan.mts` körs med vite-node (generatorn läser `import.meta.env`); skalskriptet sätter service role-nyckeln ur `.env`. För varje faktura som nattjobbet skulle skapa eller uppdatera jämförs raderna (text, antal, à-pris, summa, moms, rabatt, artikel, radtyp, stationer), märkningen och anteckningen med Planera fakturor för samma period. Kunder utan avtalsrad (synth) planeras inte med avtalsvägen i Planera fakturor och visas som "saknas i Planera fakturor". Exitkod 0 när allt är identiskt. Båda skripten stoppar alla skrivningar (bara GET och läsande RPC:er släpps); `sync_addon_*` stoppas, så § 6-raderna läses som de ligger.

## Avtalsstatus: logg och spärr (3.118.0)

`avtalsstatus-vakt.test.sql` provar triggarna `contracts_status_guard` och `contracts_status_log` och RPC:erna `contract_mark_replaced` och `contract_set_status_manual` (migration `20261103_avtalsstatus_vakt.sql`) i ett block som alltid rullas tillbaka: otillåtna övergångar från signed/active till ended/trashed/declined stoppas, Säg upp, expire-contracts, ersatt av nytt avtal och administratörens rättelse går igenom, och varje statusändring loggas i `contract_events`. Reglerna för nattsynken och webhooken ligger i `src/shared/contractStatusGuard.ts` med vitest bredvid.

## Utkasten i fas (3.134)

Nattjobbet räknar sedan 3.134 om redigerbara utkast för alla levande avtal (`syncAllDrafts`, rutinen i `src/shared/contractDraftSyncRunner.ts`). `cron-dry.mts` skriver därför också `draft_sync` (antal prövade, oförändrade, skulle räknas om, lämnade som handändrade och övriga, med listor) och `index_steps`. Utkasten som skulle räknas om ligger som förut i `would_refresh`.

Kör före och efter en ändring som rör planen eller fakturaraderna:

```bash
npx tsx --env-file=.env scripts/regression/cron-dry.mts --today=2026-12-03 --out=fore.json   # med CRON_MOD=<gammal kopia>
npx tsx --env-file=.env scripts/regression/cron-dry.mts --today=2026-12-03 --out=efter.json
```

`draft_sync.left` listar utkast som lämnas med orsak (`hand_edited`: skiljer sig från planen och är ändrat för hand eller saknar signatur; `no_plan`: planen saknar perioden). För avtal där inget ändrats ska `would_refresh` vara oförändrad. Beslutsreglerna har vitest-tester i `src/shared/contractDraftSync.test.ts`.
