-- 3.158.0 (2026-12-17): Besluta tillägg i nya kundkortet. Guidetexterna i intranet_documents.
-- EJ KÖRD. Körs först efter Christians ja. Ingen schemaändring, bara intranet_documents.
--
-- Modulerna (skärmarna) är redan ändrade i koden:
--   src/pages/shared/intranet/guider/guide-besluta-tillagg-kontor.tsx  (5 steg i visningen i stället för 6)
--   src/pages/shared/intranet/guider/guide-kundkortet-avtalet-kontor.tsx
-- Texterna nedan ska följa skärmarna:
--   guide-besluta-tillagg-kontor     var, kortsvar, visningen (5 steg), felsök och bra att veta skrivs om.
--   guide-kundkortet-avtalet-kontor  felsöket "En rad i Att göra öppnar gamla avtalskartan" får ny text.
--
-- Idempotent: raderna ändras bara när den gamla texten finns kvar.

begin;

-- ─── 1. Besluta tilläggsstationer och skapa fakturan ───────────────────────

update public.intranet_documents
set content = $json$[
    {"type":"intro","roller":["admin","koordinator"],"var":"Notisen N tilläggsstationer att besluta, eller kundkortet › Översikt › Att göra › Tillägg att besluta","tar":"4 min","behover":"Behörigheten Faktureringsansvarig","enhet":"dator"},
    {"type":"kortsvar","text":"Tryck på notisen, så öppnas rutan Besluta tillägg i kundkortet. Kontrollera priset och läs Så faktureras det. Tryck [[Godkänn och skapa faktura]], så skapas fakturan för tiden från utsättningen fram till nästa avtalsår direkt. Rutan visar sedan beloppet och fakturans nummer."},
    {"type":"visning","steg":[
      {"text":"Tryck på notisen 2 tilläggsstationer att besluta · Exempel AB.","ser":"Kundkortet öppnas på Översikt och rutan Besluta tillägg öppnas direkt. Under Vad teknikern satte ut står stationerna med årspris från prislistan och arbetstiden med teknikerns förslag."},
      {"text":"Kontrollera årspriset per station och timmarna. Ändra om det behövs.","ser":"Per år räknas om direkt."},
      {"text":"Läs Så faktureras det.","ser":"Första raden: Från utsättningsdagen till och med dagen före nästa avtalsår, Faktureras direkt när du godkänner, beloppet en gång. Sista raden: Därefter enligt avtal, med årsfakturan för tilläggen, varje avtalsår."},
      {"text":"Tryck [[Godkänn och skapa faktura]].","ser":"Rutan visar Tillägget är beslutat: från utsättningsdagen t.o.m. dagen före nästa avtalsår, beloppet exkl. moms, därefter beloppet per år. Under står fakturans nummer och att den väntar på attest. Raden under Att göra är borta."},
      {"text":"Tryck [[Öppna utkastet]].","ser":"Fakturan öppnas. Den väntar på attest. Stäng den för att komma tillbaka till rutan."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Knappen heter bara Godkänn","svar":"Ingen faktura skapas direkt. Antingen läggs beloppet på ett öppet ärende, då står det Läggs på ärende och numret i Så faktureras det, eller så har du valt Lägg till i avtalet eller en faktureringsgrupp."},
      {"fraga":"Det står Fakturan kunde inte skapas direkt","svar":"Beslutet är sparat. Nattens planering skapar fakturan. Står den inte i fliken Fakturering nästa dag, skriv i Teams-chatten Systemet."},
      {"fraga":"Det står Pris saknas i prislistan på en eller flera rader. Ange pris.","svar":"Skriv årspriset per station i rutan, eller lägg in priset i kundens prislista först."},
      {"fraga":"Det står Det finns inga tilläggsstationer att besluta just nu.","svar":"Stationerna är redan beslutade, eller så ligger enheten inte i något avtal. Titta under Att göra och i trädet. Står enheten utan avtal, fråga admin."},
      {"fraga":"Knappen heter Försök igen","svar":"Ett av besluten kunde inte sparas. De som blev klara ligger kvar beslutade. Tryck [[Försök igen]] för att fortsätta med resten."}
    ]},
    {"type":"bra","items":[
      "Samma ruta öppnas från notisen, från raden Tillägg att besluta under Att göra, från Besluta tillägg i § 3 och från Kräver åtgärd i kundlistan.",
      "Perioden räknas från utsättningsdagen, inte från dagen beslutet tas. Beloppen är exklusive moms.",
      "Tillägg utöver avtalet rör inte premien och slutar när avtalet slutar. Lägg till i avtalet höjer årspremien från datumet i Gäller från och lägger kostnaden i § 4. Då skapas ingen egen tilläggsfaktura, och rutan visar premiehöjningen.",
      "Stationer per månad står på egen rad i Så faktureras det. Väljer du en Faktureringsgrupp räknas första fakturan med gruppens takt.",
      "Tillägg och utfall under fliken Utrustning visar alla tillägg per del och enhet med intäkt, fakturerat, inköp och när utrustningen är återbetald."
    ]},
    {"type":"interactive","component":"tillagg-regler"},
    {"type":"ovning","uppdrag":"Teknikern har satt ut 2 mekaniska fällor hos Exempel AB Lager. Priset och timmarna stämmer. Besluta dem som tillägg utöver avtalet, skapa fakturan och öppna utkastet."},
    {"type":"quiz","fragor":[
      {"fraga":"Teknikern satte ut 2 fällor 2026-11-02 och du beslutar 2026-11-20. Från vilken dag räknas fakturan?","alternativ":["2026-11-20","2026-11-02","Från nästa avtalsår"],"ratt":1,"forklaring":"Perioden räknas från utsättningsdagen, inte från dagen beslutet tas."},
      {"fraga":"Du väljer Lägg till i avtalet. Vad händer?","alternativ":["Fakturan från utsättningen skapas direkt","Årspremien höjs och kostnaden läggs i § 4","Ingenting förrän nästa år"],"ratt":1,"forklaring":"Lägg till i avtalet höjer premien från Gäller från. Ingen egen tilläggsfaktura skapas."},
      {"fraga":"Etableringsärendet är fortfarande öppet. Vad står det i Så faktureras det?","alternativ":["Faktureras direkt när du godkänner","Läggs på ärende och numret, och faktureras när det stängs","Ingenting"],"ratt":1,"forklaring":"Beloppet följer med ärendets faktura. Knappen heter då Godkänn."}
    ]},
    {"type":"avslut","lankar":[
      {"slug":"guide-kundkortet-avtalet-kontor","label":"Hitta rätt i kundkortet och avtalet","description":"Trädet, avtalet och inställningarna."},
      {"slug":"guide-tillaggsstationer-koordinator","label":"Boka etablering för tilläggsstationer","description":"Rätt ärende på rätt enhet."},
      {"slug":"guide-avtalsfakturor-kontor","label":"Skicka avtalsfakturor i tid","description":"Attest och utskick."}
    ],"fraga":"Admin, eller skriv i Teams-chatten Systemet."}
  ]$json$::jsonb,
  summary = 'Besluta tilläggsstationerna i kundkortet, läs Så faktureras det och skapa fakturan från utsättningsdagen direkt.',
  version = version + 1,
  source_updated_at = now()
where slug = 'guide-besluta-tillagg-kontor'
  and content::text like '%Kundkortet öppnas på gamla avtalskartan med arbetslistan överst.%';

-- ─── 2. Hitta rätt i kundkortet och avtalet ───────────────────────────────

update public.intranet_documents
set content = replace(content::text,
      '"svar": "Uppgifterna från arbetslistan görs fortfarande där. En enhet utan schema eller som inte är etablerad öppnas i stället i trädet."',
      '"svar": "Uppgifterna från arbetslistan görs fortfarande där, utom Tillägg att besluta som öppnar rutan Besluta tillägg här i kundkortet. En enhet utan schema eller som inte är etablerad öppnas i stället i trädet."')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-kundkortet-avtalet-kontor'
  and content::text like '%"svar": "Uppgifterna från arbetslistan görs fortfarande där. En enhet utan schema eller som inte är etablerad öppnas i stället i trädet."%';

commit;
