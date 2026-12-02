# Datakontrakt: offerter och avtal, åtgärder mot Google Ads, förfrågningarnas nya fält

Gäller sidan Försäljning och marknad, flikarna Offerter och avtal, Åtgärder och Förfrågningar. Allt hämtas med `supabase.rpc(...)`. Exemplen är riktiga svar från databasen 2026-12-02 (perioden 2026-10-05 till 2026-12-02), förkortade där listor upprepar sig.

Gemensamt för alla funktioner:

- Datum in och ut är `ÅÅÅÅ-MM-DD` i svensk tid. Tidpunkter är ISO med tidszon.
- Belopp är kronor exklusive moms, avrundade till hela kronor.
- Procent är heltal 0 till 100, eller `null` när nämnaren är 0.
- Fel kastas som Postgres-fel med svensk text i `message`. Saknad behörighet har `code = '42501'`.

## 1. `dokument_statistik(p_fran date, p_till date)` → jsonb

Alla skickade offerter och avtalsförslag (inte bara de som hör till webbförfrågningar).

**Behörighet:** alla med tillgång till Leads (`is_web_inquiry_staff()`: admin, koordinator, säljare). Kronor kräver behörigheten Marknadsansvarig (`har_marknadsbehorighet()`); utan den är varje fält vars namn innehåller `varde` eller `belopp` `null`, och `kronor_synliga` är `false`. Antal, procent och dagar syns alltid.

**Regler** (samma som crm.json, `regel_for_nya_sidan`):

- Skickat förslag: `contracts` med riktig Oneflow-mall (template_id bara siffror), inte import (oneflow_contract_id börjar inte på `local-`, `import`, `pdf-im`), inte legacy-arkiverat, status inte `draft` eller `trashed`. Skickad dag = `created_at` i svensk tid.
- Status: `signed`/`active`/`ended` = signerad, `pending` = väntar, `overdue` = förfallen, `declined` = avböjd.
- Slag: `avtal`, `offert_privat` (mallen för privatperson), `offert_foretag`, `offert_okand` (mallen saknar kategori, i dag 0). `offert` = alla offerter. `offert_rot_rut` = offerter på mall med ROT/RUT (en delmängd av privat).
- Värde: offert = total_value; ROT/RUT-offert från guiden delas med 1,25; äldre ROT/RUT-offert tar fakturans belopp på det bokade ärendet om det finns. Avtal: första året = annual_value (annars total_value), hela avtalstiden = total_contract_value (annars första året gånger antal år).
- Ansvarig: personallistan (`technicians`) med samma e-post som `begone_employee_email`, skiftlägesokänsligt.

### Fält

| Fält | Typ | Innehåll |
|---|---|---|
| `fran`, `till` | datum | Perioden som skickades in |
| `serie_fran` | `ÅÅÅÅ-MM` | Första månaden i serien (2026-05, eller p_fran om tidigare) |
| `kronor_synliga` | bool | `false` = alla belopp är `null` |
| `summor` | objekt | En post per slag: `offert`, `offert_privat`, `offert_foretag`, `offert_okand`, `offert_rot_rut`, `avtal`. Dokument skickade i perioden |
| `serie_per_manad` | lista | En post per månad från `serie_fran` till p_tills månad, även tomma månader |
| `per_ansvarig` | lista | En post per ansvarig med minst ett skickat förslag i perioden, sorterad på antal skickade |
| `avstamning_dokumentsignering` | lista | Per person: antal enligt statistikens regel mot antal i personens Dokumentsignering, och vilka dokument som skiljer |
| `ursprung` | objekt | `webbforfragan`, `webbforfragan_via_arende`, `b2b_lead`, `arende`, `manuell` |
| `efter_signering` | objekt | Vad som hänt med de signerade i perioden: `offerter` och `avtal` |
| `atgardslistor` | objekt | Åtta listor med läget i dag (alla förslag sedan 2026-05-01, oberoende av perioden) |
| `osakerheter` | objekt | Antal dokument i perioden med osäkert underlag |

#### `summor.<slag>`

| Fält | Typ | Innehåll |
|---|---|---|
| `skickade`, `signerade`, `forfallna`, `avbojda`, `vantar` | `{antal, varde}` | Antal och värde (första året för avtal) |
| `vinstandel_av_avgjorda_pct` | heltal | signerade / (signerade + förfallna + avböjda) |
| `vinstandel_av_skickade_pct` | heltal | signerade / skickade |
| `median_dagar_till_signering` | decimal, 1 decimal | Median från skickad till signerad |
| `vantande_alder_dagar` | objekt eller null | `median`, `aldsta` (dagar, 1 decimal), `over_7`, `over_14` (antal). null om inga väntar |
| `utan_belopp` | heltal | Dokument utan värde |
| `hela_avtalstiden` | objekt eller null | Bara för `avtal`: `skickat_varde`, `signerat_varde`, `forfallet_varde`, `vantande_varde` |

```json
"avtal": {
  "skickade":  { "antal": 25, "varde": 502943 },
  "signerade": { "antal": 9,  "varde": 179760 },
  "forfallna": { "antal": 13, "varde": 275014 },
  "avbojda":   { "antal": 0,  "varde": 0 },
  "vantar":    { "antal": 3,  "varde": 48169 },
  "vinstandel_av_avgjorda_pct": 41,
  "vinstandel_av_skickade_pct": 36,
  "median_dagar_till_signering": 1.1,
  "vantande_alder_dagar": { "median": 12.6, "aldsta": 34.4, "over_7": 3, "over_14": 1 },
  "utan_belopp": 2,
  "hela_avtalstiden": { "skickat_varde": 1364257, "signerat_varde": 486104, "forfallet_varde": 747246, "vantande_varde": 130907 }
},
"offert": {
  "skickade":  { "antal": 29, "varde": 367395 },
  "signerade": { "antal": 17, "varde": 216811 },
  "forfallna": { "antal": 8,  "varde": 125484 },
  "avbojda":   { "antal": 0,  "varde": 0 },
  "vantar":    { "antal": 4,  "varde": 25100 },
  "vinstandel_av_avgjorda_pct": 68,
  "vinstandel_av_skickade_pct": 59,
  "median_dagar_till_signering": 0.8,
  "vantande_alder_dagar": { "median": 1.8, "aldsta": 12.6, "over_7": 1, "over_14": 0 },
  "utan_belopp": 0,
  "hela_avtalstiden": null
}
```

#### `serie_per_manad[]`

`manad` (`ÅÅÅÅ-MM`) plus en post per slag `offert`, `offert_privat`, `offert_foretag`, `avtal` med `skickade`, `skickat_varde`, `signerade`, `signerat_varde`, `forfallna`, `forfallet_varde`, `avbojda`, `vantar`, `vinstandel_av_skickade_pct`, `vinstandel_av_avgjorda_pct`. `avtal` har också `signerat_hela_varde`. Dokumenten räknas i den månad de skickades, med dagens status.

```json
{
  "manad": "2026-11",
  "avtal": { "skickade": 11, "skickat_varde": 195737, "signerade": 5, "signerat_varde": 133944, "forfallna": 4,
             "forfallet_varde": 30043, "avbojda": 0, "vantar": 2, "vinstandel_av_skickade_pct": 45,
             "vinstandel_av_avgjorda_pct": 56, "signerat_hela_varde": 360656 },
  "offert": { "skickade": 19, "skickat_varde": 180751, "signerade": 11, "signerat_varde": 84120, "forfallna": 6,
              "forfallet_varde": 83964, "avbojda": 0, "vantar": 2, "vinstandel_av_skickade_pct": 58, "vinstandel_av_avgjorda_pct": 65 },
  "offert_privat": { "skickade": 15, "skickat_varde": 120823, "signerade": 11, "...": "..." },
  "offert_foretag": { "skickade": 4, "skickat_varde": 59928, "signerade": 0, "...": "..." }
}
```

#### `per_ansvarig[]`

`technician_id` (uuid eller null), `namn`, och tre delar `totalt`, `offerter`, `avtal` (en del är `null` om personen inte har några av det slaget). Varje del: `skickade`, `signerade`, `forfallna`, `avbojda`, `vantar`, `vinstandel_av_avgjorda_pct`, `vinstandel_av_skickade_pct`, `signerat_varde`, `forfallet_varde`, `vantande_varde`, `skapade_av_annan` (dokument där skaparen inte är den ansvarige). `avtal` har också `signerat_hela_varde`.

```json
{
  "technician_id": "6a10fe98-d4d4-4e38-82a4-c4ecdf33a82c",
  "namn": "Kim Wahlberg",
  "totalt":   { "skickade": 11, "signerade": 7, "forfallna": 3, "avbojda": 0, "vantar": 1, "vinstandel_av_avgjorda_pct": 70,
                "vinstandel_av_skickade_pct": 64, "signerat_varde": 186338, "forfallet_varde": 12495, "vantande_varde": 4200, "skapade_av_annan": 2 },
  "offerter": { "skickade": 4, "signerade": 2, "forfallna": 1, "avbojda": 0, "vantar": 1, "vinstandel_av_avgjorda_pct": 67,
                "vinstandel_av_skickade_pct": 50, "signerat_varde": 43166, "forfallet_varde": 12495, "vantande_varde": 4200, "skapade_av_annan": 1 },
  "avtal":    { "skickade": 7, "signerade": 5, "forfallna": 2, "avbojda": 0, "vantar": 0, "vinstandel_av_avgjorda_pct": 71,
                "vinstandel_av_skickade_pct": 71, "signerat_varde": 143172, "forfallet_varde": 0, "vantande_varde": 0,
                "skapade_av_annan": 1, "signerat_hela_varde": 429516 }
}
```

#### `avstamning_dokumentsignering[]`

Vyns urval är teknikerns Dokumentsignering (`OfferFollowUpService.getDashboardData`): ansvarig = personens e-post, och för den som ser alla dokument (`ser_alla_dokument`: admin, koordinator, säljare) även dokument personen skapat åt någon annan. Utan utkast, skapade i perioden.

| Fält | Typ | Innehåll |
|---|---|---|
| `technician_id`, `namn` | | Personen |
| `ser_alla_dokument` | bool | Personen ser även dokument hon eller han skapat åt andra |
| `antal_statistik` | heltal | Antal enligt statistikens regel (personen är ansvarig) |
| `antal_vyn` | heltal | Antal i personens Dokumentsignering |
| `status_statistik`, `status_vyn` | objekt | `vantar`, `forfallna`, `avbojda`, `signerade` |
| `skillnader[]` | lista | `id` (contracts.id), `typ` (offert/avtal), `status`, `skapad`, `finns_i` (`statistiken` eller `vyn`), `skal` |

```json
{
  "technician_id": "c8443d62-286e-4b2b-8542-6efc24f0da2f",
  "namn": "Peter Bergqvist",
  "ser_alla_dokument": true,
  "antal_statistik": 0,
  "antal_vyn": 1,
  "status_statistik": { "vantar": 0, "forfallna": 0, "avbojda": 0, "signerade": 0 },
  "status_vyn": { "vantar": 0, "forfallna": 1, "avbojda": 0, "signerade": 0 },
  "skillnader": [
    { "id": "30ed22b4-25c9-43a7-8f09-43d9410702be", "typ": "avtal", "status": "overdue", "skapad": "2026-11-03",
      "finns_i": "vyn", "skal": "Skapat av personen åt en annan ansvarig: syns i personens vy, räknas på den ansvarige" }
  ]
}
```

Möjliga skäl: import (inlagt i efterhand), skapat åt annan ansvarig, e-posten skiljer i stora och små bokstäver, avslutat avtal, aktivt avtal utan skapare, annat.

#### `ursprung.<nyckel>`

`antal`, `offerter`, `avtal`, `signerade`, `vinstandel_av_skickade_pct`, `skickat_varde`, `signerat_varde`.

```json
"webbforfragan": { "antal": 20, "offerter": 14, "avtal": 6, "signerade": 9, "vinstandel_av_skickade_pct": 45, "skickat_varde": 216273, "signerat_varde": 69099 },
"arende":        { "antal": 15, "offerter": 10, "avtal": 5, "signerade": 7, "vinstandel_av_skickade_pct": 47, "skickat_varde": 179916, "signerat_varde": 68197 },
"manuell":       { "antal": 19, "offerter": 5, "avtal": 14, "signerade": 10, "vinstandel_av_skickade_pct": 53, "skickat_varde": 474149, "signerat_varde": 259275 },
"b2b_lead":      { "antal": 0, "...": "..." },
"webbforfragan_via_arende": { "antal": 0, "...": "..." }
```

#### `efter_signering`

```json
{
  "offerter": {
    "signerade": 17, "signerat_varde": 216811, "bokade": 11, "fakturerade": 7,
    "fakturerat_belopp": 58509, "offertvarde_for_fakturerade": 58509,
    "fakturerat_mot_offert": { "antal": 3, "offert_varde": 22569, "fakturerat_belopp": 22569 },
    "fakturerat_pa_ursprungsarendet": { "antal": 0, "belopp": 0 },
    "signerat_ej_bokat": { "antal": 6, "varde": 136090 },
    "bokat_ej_fakturerat": { "antal": 4, "varde": 22212 }
  },
  "avtal": { "signerade": 9, "forsta_aret_varde": 179760, "med_kund_kopplad": 9, "fakturerade": 6, "fakturerat_belopp": 60504 }
}
```

`fakturerat_mot_offert` jämför bara offerter där offertens värde inte självt kommer från fakturan.

#### `atgardslistor.<nyckel>`

Nycklar: `vantar_svar_over_7_dagar`, `frist_inom_3_dagar` (signeringsfristen går ut inom 3 dagar, även passerad), `forfallna_senaste_30_dagarna`, `signerat_ej_bokat` (offert), `bokat_ej_fakturerat` (offert), `avtal_signerat_ej_fakturerat`, `utkast_aldre_an_3_dagar`, `aldrig_oppnad` (väntar, inte öppnad av kunden, minst 5 dagar). Varje lista: `antal`, `varde` och `dokument[]` sorterad på värde.

| Fält i `dokument[]` | Innehåll |
|---|---|
| `id` | contracts.id (länka till dokumentet) |
| `oneflow_contract_id` | Oneflow-id |
| `slag`, `status` | Som ovan, status är contracts.status |
| `kund` | Företagsnamn, annars kontaktperson |
| `ansvarig`, `technician_id` | Den ansvarige |
| `varde` | Värde exkl. moms (första året för avtal) |
| `skapad`, `frist` | Skickad dag och signeringsfrist |
| `dagar` | Hela dagar sedan dokumentet skapades |
| `bokat_arende_id` | Bokat ärende, eller null |
| `fakturerat_varde` | Fakturerat på dokumentet |

```json
"vantar_svar_over_7_dagar": {
  "antal": 4,
  "varde": 50988,
  "dokument": [
    { "id": "ff7bedad-b15c-45e4-a200-1b7986f3d3dc", "oneflow_contract_id": "16929747", "slag": "avtal", "status": "pending",
      "kund": "BRF Betselbo", "ansvarig": "Kristian Agnevik", "technician_id": "8846933d-abac-47b5-b73c-b3fe6a6f3df5",
      "varde": 24950, "skapad": "2026-11-20", "frist": "2026-12-04", "dagar": 12, "bokat_arende_id": null, "fakturerat_varde": 0 }
  ]
}
```

Dagens tal: väntar över 7 dagar 4 (50 988 kr), frist inom 3 dagar 2 (27 769 kr), förfallna senaste 30 dagarna 16 (318 338 kr), signerat ej bokat 38 (621 326 kr), bokat ej fakturerat 5 (61 452 kr), avtal signerat ej fakturerat 7 (186 746 kr), utkast äldre än 3 dagar 6, aldrig öppnad 2 (23 219 kr).

#### `osakerheter`

```json
{ "utan_belopp": 2, "saknar_skapare": 6, "okand_mallkategori": 0, "rot_rut_varde_fran_faktura": 4,
  "rot_rut_utan_enhetligt_varde": 4, "ansvarig_saknas_eller_ej_i_personallistan": 0,
  "signerade_som_inte_syns_i_dokumentsignering": 0 }
```

## 2. `ads_atgarder(p_fran date, p_till date)` → jsonb

Allt till fliken Åtgärder. **Behörighet:** Marknadsansvarig (`har_marknadsbehorighet()`), annars fel 42501.

| Fält | Typ | Innehåll |
|---|---|---|
| `fran`, `till` | datum | Perioden |
| `antal` | objekt | `vantar`, `vanta`, `godkand`, `avslagen`, `genomford` (alla förslag oavsett period), `andringar_i_perioden` |
| `vantande` | lista | Förslag med status `vantar` (väntar på svar), sorterade på nummer |
| `vanta` | lista | Förslag som väntar på ett datum eller villkor |
| `besvarade` | lista | Godkända, avslagna och genomförda förslag som besvarades i perioden, senaste först |
| `genomforda` | lista | Ändringar i Google Ads (ads_andringar) med datum i perioden, senaste först, med uppföljning |

### Förslag (posterna i `vantande`, `vanta`, `besvarade`)

| Fält | Typ | Innehåll |
|---|---|---|
| `id` | uuid | Används i `ads_forslag_svara` |
| `nummer` | heltal | Löpnummer att visa |
| `rubrik`, `typ`, `kampanj`, `kampanj_id` | text | `kampanj_id` är null för hela kontot |
| `underlag` | text | Talen och perioden bakom förslaget |
| `fore`, `efter` | text | Läget i dag och föreslagen ändring |
| `forvantad_effekt`, `risk`, `kravs` | text | Förväntad effekt, risk, vad som krävs innan |
| `tal` | objekt | Talen i maskinläsbar form (regelförslag: se nedan; manuella: källa och nummer) |
| `rekommendation` | text eller null | Analytikerns rekommendation, till exempel `Vänta` |
| `status` | text | `vantar`, `godkand`, `avslagen`, `vanta`, `genomford` |
| `svar_av_namn`, `svar_at` | text, tid | Vem som svarade och när |
| `motivering` | text | Fritexten vid svaret |
| `vanta_till`, `vanta_villkor` | datum, text | Vid vänta |
| `aterkom_at` | tid | När ett vänta-förslag kom tillbaka |
| `andring_id`, `andring` | uuid, objekt | Kopplad genomförd ändring: `{id, nummer, datum, utfall}` |
| `skapad_av` | text | `manuell` eller `regel` |
| `regel`, `regel_nyckel`, `regel_matt` | | Regelförslag: `sokterm_utan_forfragan` eller `visningsandel_budget` |
| `skapad_at`, `uppdaterad_at` | tid | |

`tal` för regelförslagen:

- `sokterm_utan_forfragan`: `fran`, `till`, `sokterm`, `kostnad`, `klick`, `visningar`, `google_konv`, `forfragningar` (alltid 0).
- `visningsandel_budget`: `fran`, `till`, `tappad_andel_budget_pct`, `kostnad`, `intakt_per_krona_90`, `kontots_intakt_per_krona_90`, `fakturerat_90`, `kostnad_90`.

```json
{
  "id": "d10cbf28-6617-4cfe-a522-e4ce009fd6a1",
  "nummer": 1,
  "rubrik": "Budtaket läcker i Råttor: en fjärdedel av kostnaden går till klick över 150 kr",
  "typ": "bud",
  "kampanj": "Christian | Sök | Råttor",
  "kampanj_id": "24321036648",
  "underlag": "2026-11-03 till 2026-12-01: sökordsdagar med snittklickpris över 150 kr kostade 7 385 kr på 23 klick i Råttor, ...",
  "fore": "Maximera konverteringar med tak 60 kr.",
  "efter": "Beslutas när orsaken är känd (till exempel Maximera klick med tak 60 kr i Råttor).",
  "forvantad_effekt": "Om pengarna i stället köper klick till kampanjens snittpris (43 kr) blir det cirka 170 klick till på fyra veckor, ...",
  "risk": "De dyra klicken kan vara de som ger förfrågningar ...",
  "kravs": "Kontrollera först varför taket inte håller ... Sedan provkörd ändringsfil och Christians ja.",
  "tal": { "nr": 1, "kalla": "ads.json 2026-12-02 (analys av Google Ads-kontot och portalen)" },
  "rekommendation": null,
  "status": "vantar",
  "svar_av_namn": null, "svar_at": null, "motivering": null,
  "vanta_till": null, "vanta_villkor": null, "aterkom_at": null,
  "andring_id": null, "andring": null,
  "skapad_av": "manuell", "regel": null, "regel_nyckel": null, "regel_matt": null,
  "skapad_at": "2026-12-02T21:06:00+00:00", "uppdaterad_at": "2026-12-02T22:40:29.487448+00:00"
}
```

### Genomförda ändringar (`genomforda[]`)

| Fält | Typ | Innehåll |
|---|---|---|
| `id`, `nummer` | | `nummer` = raden i docs/begone-se/ads/andringslogg.jsonl |
| `tid`, `datum` | tid, datum | När ändringen gjordes (datum i svensk tid) |
| `beskrivning`, `godkand_av`, `antal` | | Ur ändringsloggen |
| `operationer` | objekt | `per_typ` (antal per operationstyp), `resultat` (antal svar från Google), `logg` (rad i andringslogg.jsonl där hela operationen finns) |
| `omfattning` | text | `kampanj` (uppföljningen gäller `kampanj_ids`) eller `konto` (hela kontot) |
| `kampanj_ids`, `kampanjnamn` | listor | |
| `dag14`, `dag28` | objekt | Uppföljningen, se nedan |
| `utfall` | text eller null | Utlåtandet dag 28 (null medan det är för tidigt) |
| `uppfoljd_at` | tid | Senaste omräkning |
| `forslag` | lista | Förslag som ledde till ändringen: `{id, nummer, rubrik}` |

`dag14` och `dag28`: `utlatande` (`För tidigt`, `För lite data`, `Ingen säker skillnad`, `Bättre`, `Sämre`), `z` (testvärdet, null om inget test), `fore_fran`, `fore_till`, `efter_fran`, `efter_till`, `fore` och `efter` med måtten, `samtidiga` (nummer på andra ändringar i samma kampanjer inom fönstret), `beraknad_at`. Vid `För tidigt` finns bara `klar_dag` och fönstren.

Måtten i `fore` och `efter`: `kostnad`, `klick`, `visningar`, `cpc`, `google_konv`, `google_konv_per_kategori`, `forfragningar` (portalen, utan skräp, befintlig kund och arkiverade), `bokade`, `fakturerat`, `kostnad_per_forfragan`, `dagar_med_data` (dagar med kostnadsdata i fönstret; under fönstrets längd betyder att data saknas).

Utlåtandet: `För lite data` när någon sida har under 30 klick eller under 3 förfrågningar, eller när kostnadsdata saknas. Annars jämförs förfrågningar per annonskrona före och efter: `Bättre` eller `Sämre` när skillnaden är säker (|z| ≥ 1,96), annars `Ingen säker skillnad`.

```json
{
  "nummer": 53, "datum": "2026-10-29", "tid": "2026-10-29T15:54:48.643+00:00",
  "beskrivning": "Omgång 5 (...): 13 namn som gav visningar utan klick i Företag och avtal till Konto | Konkurrenter (fras), ...",
  "godkand_av": "Christian 2026-10-29 (\"Ja, kör\")", "antal": 14,
  "operationer": { "per_typ": { "sharedCriterionOperation.create": 14 }, "resultat": 14, "logg": "docs/begone-se/ads/andringslogg.jsonl rad 53" },
  "omfattning": "konto", "kampanj_ids": [], "kampanjnamn": [],
  "dag28": {
    "utlatande": "Ingen säker skillnad", "z": 1.89,
    "fore_fran": "2026-10-01", "fore_till": "2026-10-28", "efter_fran": "2026-10-30", "efter_till": "2026-11-26",
    "fore":  { "kostnad": 76554, "klick": 3668, "visningar": 118145, "cpc": 20.9, "google_konv": 43,
               "google_konv_per_kategori": { "PHONE_CALL_LEAD": 20, "SUBMIT_LEAD_FORM": 23, "QUALIFIED_LEAD": 0 },
               "forfragningar": 36, "bokade": 20, "fakturerat": 18549, "kostnad_per_forfragan": 2126, "dagar_med_data": 24 },
    "efter": { "kostnad": 56788, "klick": 2201, "visningar": 20586, "cpc": 25.8, "google_konv": 45,
               "google_konv_per_kategori": { "PHONE_CALL_LEAD": 11, "SUBMIT_LEAD_FORM": 34 },
               "forfragningar": 41, "bokade": 20, "fakturerat": 21196, "kostnad_per_forfragan": 1385, "dagar_med_data": 28 },
    "samtidiga": [1, 2, 3, "...", 52],
    "beraknad_at": "2026-12-02T22:43:37.661501+00:00"
  },
  "dag14": { "utlatande": "Ingen säker skillnad", "...": "..." },
  "utfall": "Ingen säker skillnad",
  "forslag": []
}
```

## 3. `ads_forslag_svara(p_id uuid, p_svar text, p_text text default null, p_vanta_till date default null)` → jsonb

Sparar Christians svar på ett förslag. **Gör ingenting i Google Ads.** En godkänd ändring genomförs av Ads-specialisten och registreras sedan (status `genomford`, kopplad ändring).

- `p_svar`: `godkand`, `avslagen` eller `vanta`.
- `p_text`: motivering (sparas i `motivering`); vid `vanta` även villkoret (`vanta_villkor`).
- `p_vanta_till`: datum framåt i tiden vid `vanta`. `vanta` kräver datum eller text.
- Bara förslag med status `vantar` eller `vanta` kan besvaras.
- Returnerar hela förslagsraden efter svaret (samma fält som ovan, plus `svar_av`).
- Fel: `Kräver behörigheten Marknadsansvarig` (42501), `Svaret ska vara godkand, avslagen eller vanta`, `Förslaget finns inte`, `Förslaget är redan besvarat`, `Ange ett datum eller ett villkor att vänta på`, `Datumet att vänta till måste ligga framåt i tiden`.

Ett avslaget förslag från en regel kommer inte tillbaka på 60 dagar om inte måttet ändrats mer än hälften. Ett vänta-förslag går tillbaka till `vantar` natten efter `vanta_till`.

## 4. Förfrågningarna: nya fält

Gäller när migrationen `20261203_web_inquiries_statusregel.sql` är körd.

### `web_inquiry_statistik(p_fran, p_till, p_gran)`

- Arkiverade förfrågningar (`archived_at`) räknas inte någonstans. `skrap` och `befintliga` räknas också utan arkiverade.
- Ny toppnivå: `arkiverade` (antal arkiverade som kom in i perioden) och `dubbletter` (förfrågningar i perioden som är dubbletter, utan skräp och befintlig kund).
- Nya fält på varje rad i `rader`: `dubbletter` (antal i gruppen som är dubbletter) och `n_utan_dubbletter` (nämnaren för konverteringen). `n` är oförändrat alla förfrågningar. Konvertering = `bokade / n_utan_dubbletter` och `vunna / n_utan_dubbletter`.
- `varde` för vunna gäller nu även vunna utan kopplat första ärende.

```json
{ "fran": "2026-08-04", "till": "2026-12-02", "gran": "manad", "skrap": 27, "befintliga": 3, "arkiverade": 7, "dubbletter": 4,
  "rader": [ { "g": "totalt", "k": "", "b": null, "n": 153, "n_utan_dubbletter": 149, "dubbletter": 4, "vunna": 21, "varde": 100105, "...": "..." } ] }
```

### `marknad_utfall(p_fran, p_till)`

- `genomfort` = vunna förfrågningar, `genomfort_varde` = samma värde som `web_inquiry_statistik` (alla fakturor som räknas till förfrågan). Google Ads 2026-09-03 till 2026-12-01: 42 537 kr (förut 16 070 kr).
- Nytt fält `dubbletter` i `alla` och `google_ads`. Arkiverade räknas inte.

### Tabellen `web_inquiry_dubbletter`

Läsbar för personalen (`is_web_inquiry_staff()`): `inquiry_id` (dubbletten), `forsta_id` (den första förfrågan i kedjan), `via` (`telefon`, `epost`, `idnr`), `aktiv` (false när förfrågan inte längre är dubblett), `beraknad_at`. Läs bara rader med `aktiv = true`. Räknas om varje natt.
