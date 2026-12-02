# Försäljning och marknad: datakontrakt

Datalagret för sidan Försäljning och marknad. Sidan anropar två funktioner och summerar ingenting själv. Allt i kronor är exkl. moms, före ROT/RUT-avdrag, avrundat till hela kronor. Krediter är negativa och dras på kreditens eget fakturadatum.

Talen stämmer med handavstämningen 2026-12-02 för 2026-10-05 till 2026-12-01 (se Avstämning längst ned).

## Flödet

1. `api/cron/fortnox-fakturaspegel.ts` körs 04:50 UTC (efter `google-ads-statistik` 04:30). Den läser Fortnox fakturor som är nya eller ändrade sedan förra körningen och sparar dem i `fortnox_fakturor`. Bara läsning i Fortnox.
2. Samma körning anropar `forsaljning_klassa()`, som skriver om `forsaljning_fakturaklass` (en rad per ej makulerad faktura från 2026-02-02).
3. Sidan anropar `forsaljning_oversikt(p_fran, p_till)` och `forsaljning_manader(p_fran, p_till)`.

Manuell omläsning: `GET /api/cron/fortnox-fakturaspegel?fran=ÅÅÅÅ-MM-DD` med `Authorization: Bearer $CRON_SECRET`. Hinner körningen inte klart på 240 sekunder svarar den `partial` och `spegel.nasta_fran`; kör igen med det datumet. Lokalt: `node --env-file=.env scripts/fortnox/backfill-fakturaspegel.mjs [--fran ÅÅÅÅ-MM-DD] [--klassa]`.

## Behörighet

Båda läsfunktionerna kräver `har_marknadsbehorighet()` (profiles.can_view_marketing, samma som `marknad_oversikt`) eller service role. Utan behörighet: fel med kod `42501` och texten "Kräver behörigheten Marknadsansvarig". Ogiltig period (null, till före från, längre än 800 dagar för översikten och 1 200 för månaderna): "Ogiltig period".

```ts
const { data, error } = await supabase.rpc('forsaljning_oversikt', { p_fran: '2026-10-05', p_till: '2026-12-01' })
const { data: manader } = await supabase.rpc('forsaljning_manader', { p_fran: '2026-01-01', p_till: '2026-12-31' })
```

Datum skickas som `ÅÅÅÅ-MM-DD` i svensk tid. Båda gränserna ingår.

## Grupper

Nycklarna i `grupper` är alltid alla sju, i den här ordningen på sidan:

| Nyckel | Betyder |
|---|---|
| `engang_ny` | Engång, ny kund: ingen faktura eller portalpost mer än 45 dagar före affärens start. |
| `engang_aterkommande` | Engång, återkommande kund. |
| `engang_ramkund` | Ramkund med arbetsorder (AO-nummer på raderna eller kunden märkt ramkund). |
| `merforsaljning` | Engångsjobb till avtalskund. |
| `avtal_nytt` | Första fakturan på ett nytt avtal (signerat högst 92 dagar före, inte inlagt i efterhand). |
| `avtal_lopande` | Övriga avtalsfakturor. |
| `ovrigt` | Inte tjänsteförsäljning (i dag bara en bonusfaktura). |

Annonsdriven försäljning = `engang_ny + engang_aterkommande + avtal_nytt`. Det är huvudtalet mot annonskostnaden.

Kanal: `portal` = fakturan finns i portalens `invoices` med samma `fortnox_document_number`; `fortnox` = skapad för hand i Fortnox.

Kundtyp: ur kundnumrets serie i `customer_groups` (Privatperson 10001 till 99999 ger `privat`, övriga serier `foretag`). Utan serie: Fortnox kundtyp, sedan organisationsnumret, annars `okand`.

## forsaljning_oversikt(p_fran date, p_till date)

Ett objekt. Fälten i perioden:

| Fält | Typ | Innehåll |
|---|---|---|
| `fran`, `till` | datum | Perioden som efterfrågades. |
| `belopp` | tal | All fakturering i perioden. |
| `antal_fakturor` | tal | Debetfakturor (krediter räknas inte). |
| `antal_krediter` | tal | Kreditfakturor. |
| `unika_kunder` | tal | Distinkta Fortnox-kundnummer bland debetfakturorna. |
| `snittfaktura` | tal | Snitt per debetfaktura. |
| `grupper.<grupp>.belopp` | tal | Belopp i gruppen, krediter inräknade. |
| `grupper.<grupp>.antal_fakturor` / `antal_krediter` / `antal_kunder` / `snitt` | tal | Som ovan, per grupp. |
| `grupper.<grupp>.portal` / `.fortnox` | `{belopp, antal_fakturor}` | Gruppen per kanal. |
| `grupper.<grupp>.sparat_webb` | `{belopp, antal}` | Del av gruppen som hör till en webbförfrågan (`web_inquiry_fakturor`). `antal` räknar även krediter. |
| `grupper.<grupp>.sparat_google_ads` | `{belopp, antal}` | Del av det spårade där förfrågan har gclid, gbraid eller wbraid. |
| `grupper.<grupp>.fran_offert` | `{belopp, antal_fakturor}` | Fakturor på ett ärende med signerad offert (contracts type offer, booked_case_id eller source_id). |
| `engang_totalt` | `{belopp, antal_fakturor, antal_kunder}` | Alla tre engångsgrupper. |
| `annonsdrivet.belopp` | tal | Engång ny + engång återkommande + avtal nytt. |
| `kanal.portal` / `kanal.fortnox` | `{belopp, antal_fakturor, antal_kunder, engang_belopp}` | Portalen mot Fortnox. De avrundas var för sig, så summan kan skilja en krona mot `belopp`. |
| `kundtyp.privat` / `foretag` / `okand` | `{belopp, antal_fakturor, antal_kunder, engang_belopp}` | |
| `sparat.webb` / `sparat.google_ads` | `{belopp, antal}` | Alla grupper. |
| `offerter` | `{belopp, antal_fakturor, ny_kund, aterkommande}` | Intäkter från signerade offerter. `ny_kund` och `aterkommande` är `{belopp, antal_fakturor, antal_kunder}`; ny kund = fakturan är engång ny (eller nytt avtal hos kund utan tidigare affär). |
| `kundgrupper` | lista | En post per kundgrupp med fakturering, i seriens ordning: `{kundgrupp_id, namn, kundtyp, belopp, antal_fakturor, antal_kunder, engang_belopp, avtal_belopp, merforsaljning_belopp}`. Kundnummer utan serie får `kundgrupp_id: null`, `namn: "Utan kundgrupp"`. |
| `annonskostnad` | tal | Summa `google_ads_kampanj_dag.kostnad_sek` i perioden. |
| `kvot_annonsdrivet_per_annonskrona` | tal eller null | `annonsdrivet.belopp / annonskostnad`, två decimaler. Null utan annonskostnad. |
| `kvot_engang_per_annonskrona` | tal eller null | `engang_totalt.belopp / annonskostnad`. |
| `serie_manad` | lista | Se nedan. Går alltid över hela kalenderåret runt perioden (januari i från-året till december i till-året, men inte längre än innevarande månad), oavsett vald period. |
| `serie_vecka` | lista | ISO-veckor (måndag först) som överlappar perioden, klippta mot perioden. |
| `datakallor` | objekt | Se nedan. |

En post i `serie_manad`:

| Fält | Innehåll |
|---|---|
| `manad` | `ÅÅÅÅ-MM` |
| `fran`, `till` | Månadens första och sista dag. |
| `i_perioden` | true om månaden överlappar vald period. |
| `belopp` | All fakturering i månaden. |
| `grupper` | `{<grupp>: belopp}` för alla sju. |
| `kanal` | `{portal: belopp, fortnox: belopp}` |
| `annonsdrivet`, `sparat_webb`, `annonskostnad` | tal |
| `niva` | `"A"`, `"B"`, `"C"` eller null (se forsaljning_manader). |

En post i `serie_vecka`: `vecka` (`ÅÅÅÅ-Vvv`), `fran`, `till`, `hel_vecka` (false när veckan klipps av perioden), `belopp`, `grupper`, `kanal`, `annonsdrivet`, `sparat_webb`, `annonskostnad`.

`datakallor`:

| Fält | Innehåll |
|---|---|
| `spegel.senaste_korning` | När spegeln senast kördes (nattjobbet eller skriptet). |
| `spegel.senaste_lage` | `success`, `partial` eller `failed`. |
| `spegel.senaste_fel` | Felmeddelande eller null. |
| `spegel.vattenstampel` | Fakturor ändrade efter den här tiden (minus tio minuter) hämtas nästa natt. |
| `spegel.antal_fakturor`, `forsta_fakturadatum`, `senaste_fakturadatum` | Spegelns innehåll, makulerade inräknade. |
| `klassning.senaste`, `klassning.antal_fakturor` | Senaste `forsaljning_klassa()`. |
| `google_ads.senaste_hamtning`, `forsta_dag`, `sista_dag` | Ur `google_ads_kampanj_dag`. Dagarna 2026-09-25 till 2026-10-04 saknas. |
| `fortnox_historik_fran` | Alltid `2026-02-02`. |
| `kundmarkningar` | Antal rader i `forsaljning_kundmarkning`. |

### Exempel

Riktigt svar för 2026-10-05 till 2026-12-01 (2026-12-02), förkortat: två av sju grupper visas fullt, `kundgrupper` har två av fjorton poster, serierna en post var.

```json
{
  "fran": "2026-10-05",
  "till": "2026-12-01",
  "belopp": 2426703,
  "antal_fakturor": 237,
  "antal_krediter": 19,
  "unika_kunder": 144,
  "snittfaktura": 11035,
  "grupper": {
    "engang_ny": {
      "belopp": 489898, "antal_fakturor": 73, "antal_krediter": 3, "antal_kunder": 62, "snitt": 7324,
      "portal": { "belopp": 259003, "antal_fakturor": 47 },
      "fortnox": { "belopp": 230895, "antal_fakturor": 26 },
      "sparat_webb": { "belopp": 80513, "antal": 21 },
      "sparat_google_ads": { "belopp": 22945, "antal": 6 },
      "fran_offert": { "belopp": 58509, "antal_fakturor": 7 }
    },
    "avtal_nytt": {
      "belopp": 101464, "antal_fakturor": 8, "antal_krediter": 0, "antal_kunder": 8, "snitt": 12683,
      "portal": { "belopp": 101464, "antal_fakturor": 8 },
      "fortnox": { "belopp": 0, "antal_fakturor": 0 },
      "sparat_webb": { "belopp": 16800, "antal": 2 },
      "sparat_google_ads": { "belopp": 16800, "antal": 2 },
      "fran_offert": { "belopp": 0, "antal_fakturor": 0 }
    },
    "engang_aterkommande": { "belopp": 193330, "...": "..." },
    "engang_ramkund": { "belopp": 32098, "...": "..." },
    "merforsaljning": { "belopp": 277339, "...": "..." },
    "avtal_lopande": { "belopp": 1312575, "...": "..." },
    "ovrigt": { "belopp": 20000, "...": "..." }
  },
  "engang_totalt": { "belopp": 715326, "antal_fakturor": 133, "antal_kunder": 86 },
  "annonsdrivet": { "belopp": 784692 },
  "kanal": {
    "portal": { "belopp": 1253423, "antal_fakturor": 129, "antal_kunder": 88, "engang_belopp": 355346 },
    "fortnox": { "belopp": 1173281, "antal_fakturor": 108, "antal_kunder": 62, "engang_belopp": 359980 }
  },
  "kundtyp": {
    "privat": { "belopp": 449324, "antal_fakturor": 78, "antal_kunder": 66, "engang_belopp": 429354 },
    "foretag": { "belopp": 1977379, "antal_fakturor": 159, "antal_kunder": 78, "engang_belopp": 285972 },
    "okand": { "belopp": 0, "antal_fakturor": 0, "antal_kunder": 0, "engang_belopp": 0 }
  },
  "sparat": {
    "webb": { "belopp": 97313, "antal": 23 },
    "google_ads": { "belopp": 39745, "antal": 8 }
  },
  "offerter": {
    "belopp": 90851,
    "antal_fakturor": 8,
    "ny_kund": { "belopp": 58509, "antal_fakturor": 7, "antal_kunder": 7 },
    "aterkommande": { "belopp": 32342, "antal_fakturor": 1, "antal_kunder": 1 }
  },
  "kundgrupper": [
    { "kundgrupp_id": "fe3a43b8-2cc9-468d-b9fd-0d84e7dde53f", "namn": "BRF / Samfällighet", "kundtyp": "foretag",
      "belopp": 599656, "antal_fakturor": 17, "antal_kunder": 16, "engang_belopp": 14910, "avtal_belopp": 581346, "merforsaljning_belopp": 3400 },
    { "kundgrupp_id": "9514c13a-9ac0-4283-9363-65eacfd3eab5", "namn": "Privatperson", "kundtyp": "privat",
      "belopp": 449324, "antal_fakturor": 78, "antal_kunder": 66, "engang_belopp": 429354, "avtal_belopp": 19970, "merforsaljning_belopp": 0 }
  ],
  "annonskostnad": 144830,
  "kvot_annonsdrivet_per_annonskrona": 5.42,
  "kvot_engang_per_annonskrona": 4.94,
  "serie_manad": [
    { "manad": "2026-10", "fran": "2026-10-01", "till": "2026-10-31", "i_perioden": true, "belopp": 1309122,
      "grupper": { "engang_ny": 291546, "engang_aterkommande": 108620, "engang_ramkund": 11559, "merforsaljning": 108555,
                   "avtal_nytt": 58900, "avtal_lopande": 729943, "ovrigt": 0 },
      "kanal": { "portal": 659533, "fortnox": 649590 },
      "annonsdrivet": 459066, "sparat_webb": 28319, "annonskostnad": 82309, "niva": "A" }
  ],
  "serie_vecka": [
    { "vecka": "2026-V41", "fran": "2026-10-05", "till": "2026-10-11", "hel_vecka": true, "belopp": 67694,
      "grupper": { "engang_ny": 48309, "engang_aterkommande": 7704, "engang_ramkund": 0, "merforsaljning": 11681,
                   "avtal_nytt": 0, "avtal_lopande": 0, "ovrigt": 0 },
      "kanal": { "portal": 26185, "fortnox": 41509 },
      "annonsdrivet": 56013, "sparat_webb": 0, "annonskostnad": 21375 }
  ],
  "datakallor": {
    "spegel": { "senaste_korning": "2026-12-02T22:23:20.544+00:00", "senaste_lage": "success", "senaste_fel": null,
                "vattenstampel": "2026-12-02T22:23:20.544+00:00", "antal_fakturor": 1286,
                "forsta_fakturadatum": "2026-02-02", "senaste_fakturadatum": "2026-12-02" },
    "klassning": { "senaste": "2026-12-02T22:29:52.984166+00:00", "antal_fakturor": 1269 },
    "google_ads": { "senaste_hamtning": "2026-12-02T19:47:54.278105+00:00", "forsta_dag": "2026-07-09", "sista_dag": "2026-12-01" },
    "fortnox_historik_fran": "2026-02-02",
    "kundmarkningar": 13
  }
}
```

## forsaljning_manader(p_fran date, p_till date)

En lista, en post per kalendermånad från månaden för `p_fran` till månaden för `p_till`. Varje post har samma fält som periodfälten i översikten (`belopp`, `antal_fakturor`, `antal_krediter`, `unika_kunder`, `snittfaktura`, `grupper`, `engang_totalt`, `annonsdrivet`, `kanal`, `kundtyp`, `sparat`, `offerter`, `kundgrupper`, `annonskostnad`, `kvot_annonsdrivet_per_annonskrona`, `kvot_engang_per_annonskrona`, `fran`, `till`), plus:

| Fält | Innehåll |
|---|---|
| `manad` | `ÅÅÅÅ-MM` |
| `status` | `klar` (månaden är slut), `pagar` (innehåller i dag), `kommande`, eller `ingen_historik` (före 2026-02, inga fakturor i Fortnox-API:et). |
| `dagar_med_data` | Kalenderdagar från månadens början till och med i dag eller månadens slut. 0 för kommande. |
| `niva` | Hur långt klassningen håller: `"A"` från 2026-10, `"B"` 2026-05 till 2026-09, `"C"` 2026-02 till 2026-04, null före. |
| `niva_text` | Förklaringen i klartext, att visa i statuskolumnen. |

Nivåerna: A full klassning. B full klassning, men ny eller återkommande prövas bara mot historik från 2026-02-02, och sajt- och annonsdata saknas före juli. C bara engång, merförsäljning och avtal är pålitliga; ny eller återkommande är opålitligt eftersom nästan alla kunder ser nya ut.

Exempel (2026-12, förkortat):

```json
{ "manad": "2026-12", "fran": "2026-12-01", "till": "2026-12-31", "status": "pagar", "dagar_med_data": 2,
  "niva": "A", "niva_text": "Full klassning.",
  "belopp": 244354, "antal_fakturor": 16, "antal_krediter": 3, "unika_kunder": 14, "snittfaktura": 16383,
  "grupper": { "engang_aterkommande": { "belopp": -4400, "antal_fakturor": 0, "antal_krediter": 1, "...": "..." }, "...": "..." },
  "annonsdrivet": { "belopp": -1608 }, "annonskostnad": 2021,
  "kvot_annonsdrivet_per_annonskrona": -0.8, "kvot_engang_per_annonskrona": -0.8 }
```

Kvoten blir negativ när krediter överstiger försäljningen; sidan bör visa den som "ej meningsfull" när annonsdrivet belopp är under noll.

## Tabeller

| Tabell | Innehåll | Åtkomst |
|---|---|---|
| `fortnox_fakturor` | En rad per Fortnox-faktura, även makulerade: `dokumentnummer`, `fakturadatum`, `kundnummer`, `netto`, `totalt`, `moms`, `kredit`, `makulerad`, `kreditreferens`, `ert_ordernummer`, `anmarkning` (fram till "Med vänlig hälsning"), `rader` (jsonb), `fakturatyp`, `avtalsreferens`, `skattereduktion`, `andrad_i_fortnox`, `senast_sedd`. Inga namn eller adresser; namnet finns i `fortnox_customer_numbers`. | Bara service role. |
| `fortnox_fakturaspegel_lage` | En rad: vattenstämpel, senaste körning, läge och fel. | Bara service role. |
| `forsaljning_kundmarkning` | `kundnummer`, `markning` (`avtal_i_fortnox` eller `ramkund`), `anteckning`, `skapad_av`, `skapad_av_namn`, `skapad_at`, `uppdaterad_at`. Unik per kundnummer och märkning. | Läsa och skriva med marknadsbehörighet (RLS). |
| `forsaljning_fakturaklass` | En rad per ej makulerad faktura från 2026-02-02 med `grupp`, `kanal`, `kundtyp`, `kundgrupp_id`, `ny_kund`, `befintlig_avtalskund`, `sparad_forfragan`, `web_inquiry_id`, `sparad_google_ads`, `fran_offert`, `offert_id`, `avtal_id`, `portalfaktura_id`, `originalfaktura` och `original_gissad` (krediter), `osaker` och `skal` (klartext). | Läsa med marknadsbehörighet. |

Märkningen går före textreglerna. `avtal_i_fortnox`: kunden räknas som avtalskund från första fakturan (engångsjobb blir merförsäljning, fakturor med avtalstext blir avtal löpande). `ramkund`: alla fakturor som inte är avtalsavgifter blir engång ramkund, även portalens adhoc-fakturor. En ändrad märkning slår igenom vid nästa klassning (natten, eller `select forsaljning_klassa()` som service role).

För en lista "fakturor bakom talet" kan sidan läsa `forsaljning_fakturaklass` direkt (RLS släpper igenom marknadsbehöriga) och slå upp kundnamnet i `fortnox_customer_numbers` (läsbar för admin och koordinator).

## Avstämning 2026-12-02

`scripts/regression/forsaljning-avstamning.test.ts` (`AVSTAMNING=1 npx vitest run scripts/regression/forsaljning-avstamning.test.ts`) jämför mot handavstämningen. Alla 1 269 fakturor har samma grupp, kanal, belopp och spårning som handklassningen, utom de som kundmärkningen flyttar. I perioden 2026-10-05 till 2026-12-01 är det en faktura: 1060 (kund 5006, 1 554 kr) går från merförsäljning till ramkund. Före perioden flyttar märkningen 6502:s och 6001:s engångsfakturor till merförsäljning och 5006:s adhoc-fakturor i augusti och september till ramkund; månadernas summor är oförändrade.

Kundtypen följer kundgruppens serie, inte Fortnox-kortets typ som handavstämningen använde. 19 kundnummer i Privatperson-serien har kortet typat som företag i Fortnox (flera av dem har personnummer, så Fortnox-typen är inte heller säker), och ett i Företag-serien är typat som privat. I perioden ger det privat 449 324 kr och företag 1 977 379 kr (handavstämningen: 343 744 och 2 082 959).
