-- Avtalskarta 2, etapp 5 (2026-12-04): guiderna för nya kundkortet, tilläggsbeslutet och avtalsdelar.
-- KÖRD 2026-12-05 efter Christians ja. Ingen schemaändring, bara intranet_documents.
--
-- Nya guider (guidemallen 2026-10-16, modulerna i src/pages/shared/intranet/guider/):
--   guide-kundkortet-avtalet-kontor  Hitta rätt i kundkortet och avtalet          admin, koordinator
--   guide-besluta-tillagg-kontor     Besluta tilläggsstationer och skapa fakturan  admin, koordinator
--   guide-avtal-i-delar-kontor       Lägg upp ett avtal i delar                    admin
-- Nya interaktiva delar: nyvy/AvtalsBegrepp och nyvy/ArvKedja (interactive/nyvy/, registreras automatiskt).
-- Placering i handboken: handbokSektioner.ts (Stationer och kontroller, Pris och fakturering).
--
-- Ändringar i befintliga rader (version höjs bara när texten faktiskt ändras):
--   guide-tillaggsstationer-fakturering  avpubliceras (is_published = false), ersätts av guide-besluta-tillagg-kontor.
--                                        Modulen och raden ligger kvar orörda.
--   guide-avtalsfakturor-kontor, guide-aterkommande-schema, guide-tillaggsstationer-koordinator
--                                        länken Läs också pekar på den nya guiden.
--   guide-tillaggsstationer-koordinator  notisens nya namn och var beslutet tas.
--   guide-betalningssparr-kontor         Betalningsspärr ligger under fliken Inställningar (kunden vald), inte Fakturering.
--   guide-fakturering-kontor             Fakturaväg ligger under fliken Inställningar, inte Fakturering.
--
-- Idempotent: insert ... on conflict skriver om de nya guiderna, replace-raderna körs bara
-- när den gamla texten finns kvar.

begin;

-- ─── 1. Hitta rätt i kundkortet och avtalet ───────────────────────────────

insert into public.intranet_documents
  (slug, title, summary, section, category, content, version, requires_acknowledgement,
   is_published, sort_order, source_updated_at, audience_roles)
values (
  'guide-kundkortet-avtalet-kontor',
  'Hitta rätt i kundkortet och avtalet',
  'Trädet till vänster, avtalet i Översikt, enhetens kort och inställningar, och var de gamla flikarna Avtal, Avtalskarta och Enheter finns nu.',
  'handbok', 'guide',
  $json$[
    {"type":"intro","roller":["admin","koordinator"],"var":"Befintliga kunder › kunden › Öppna som sida","tar":"5 min","behover":"Inget","enhet":"dator"},
    {"type":"kortsvar","text":"Trädet till vänster styr allt i kundkortet. Välj kunden, en del, Avrop eller en enhet, så visar alla flikar bara det. Avtalet läser du i Översikt, paragraf för paragraf, och inställningarna för varje nivå står i Inställningar."},
    {"type":"visning","steg":[
      {"text":"Tryck på kunden i Befintliga kunder och sedan [[Öppna som sida]].","ser":"Kundkortet öppnas. Till vänster står trädet Välj vad du tittar på: kunden och avtalet överst, sedan delarna, enheterna och Avrop. Orange punkt betyder att något ska göras."},
      {"text":"Läs avtalet i Översikt. Tryck sedan på Exempel AB Lager i trädet.","ser":"Översikten visade § 1 Omfattning och pris till § 5 Löptid med Att göra bredvid. Nu visas enhetskortet: Del, Takt, Nästa kontroll, Er referens, Kontakt, Stationer och läget. Bredvid värdet står varifrån det kommer, till exempel ärvd från Pos. 1 Fastigheter."},
      {"text":"Tryck på fliken Ärenden.","ser":"Bara enhetens ärenden visas, och det står Visar bara Exempel AB Lager. Brödsmulorna överst visar var i avtalet du är."},
      {"text":"Tryck på fliken Inställningar.","ser":"Inställningar för Exempel AB Lager: Del, Takt, Er referens, Kontakt, Prislista och Avtalat antal stationer. Det står Ett tomt fält ärvs i ordningen enhet, del, avtal, kund."},
      {"text":"Tryck på kunden överst i trädet.","ser":"Inställningar visar nu avtalets inställningar, Kunden, Fakturaväg, Betalningsspärr och Enheter. Det som förut låg i fliken Enheter står här."},
      {"text":"Tryck på fliken Översikt.","ser":"Avtalet visas igen. Under § 3 Tillägg utöver avtalet står tilläggsstationer som väntar på beslut."},
      {"text":"Tryck Gamla avtalskartan längst ner i avtalet.","ser":"Gamla avtalskartan öppnas med texten Gamla avtalskartan, kvar under övergången. [[Tillbaka till översikten]] tar dig tillbaka."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Jag hittar inte flikarna Avtal, Avtalskarta och Enheter","svar":"De finns inte längre. Avtalet står i Översikt när kunden eller avtalet är valt i trädet. Enheterna står i trädet och under Inställningar när kunden är vald. Gamla avtalskartan öppnas med länken Gamla avtalskartan längst ner i avtalet."},
      {"fraga":"Listan är kortare än jag väntade mig","svar":"Trädet styr alla flikar. Står det Visar bara och ett namn är en enhet vald. Tryck på kunden överst i trädet för att se allt."},
      {"fraga":"Det står Enheten ligger inte i något avtal.","svar":"Enheten står under kunden med texten utan avtal. Den ingår inte i något avtal. Fråga admin om den ska läggas in."},
      {"fraga":"Det står Inga aktiva avtal","svar":"Kunden har inget avtal i portalen. Tryck [[Öppna avtalskartan]] för att lägga upp avtalet i gamla avtalskartan."},
      {"fraga":"En rad i Att göra öppnar gamla avtalskartan","svar":"Uppgifterna från arbetslistan görs fortfarande där. En enhet utan schema eller som inte är etablerad öppnas i stället i trädet."}
    ]},
    {"type":"bra","items":[
      "Varje enhet ligger i exakt en del eller på avrop inom ett avtal.",
      "Er referens, kontakt och prislista ärvs i ordningen enhet, del, avtal, kund. Takten ärvs i ordningen enhet, del, avtal. Ett eget värde går alltid före.",
      "Har kunden flera avtal står varje avtal som en egen gren i trädet. Har kunden ett avtal står det ihop med kundens namn överst.",
      "I telefonen blir trädet en väljare överst, Välj vad du tittar på.",
      "Orange punkt i trädet: något ska göras, till exempel tilläggsstationer att besluta eller en enhet som saknar schema eller inte är etablerad."
    ]},
    {"type":"interactive","component":"nyvy/AvtalsBegrepp"},
    {"type":"ovning","uppdrag":"Kunden Exempel AB är öppen. Ta reda på varifrån Exempel AB Lager får sin referens: öppna enhetens inställningar."},
    {"type":"quiz","fragor":[
      {"fraga":"Var hittar du avtalets uppsägningstid?","alternativ":["I Översikt, § 5 Löptid","I fliken Fakturering","I fliken Åtkomst"],"ratt":0,"forklaring":"§ 5 Löptid visar avtalstid, förlängning, uppsägning och prisjustering."},
      {"fraga":"Enheten har ingen egen referens. Delen har 4471 och avtalet 1000. Vilken referens gäller?","alternativ":["1000","4471","Ingen"],"ratt":1,"forklaring":"Ett tomt fält ärvs från närmaste nivå: enhet, del, avtal, kund. Det står ärvd från och delens namn."},
      {"fraga":"Vad betyder Avrop i trädet?","alternativ":["Enheter som beställer vid behov och debiteras per ärende","Enheter som har sagt upp avtalet","Stationer som väntar på beslut"],"ratt":0,"forklaring":"Avrop har ingen fast premie och ingen fast takt. Varje ärende debiteras enligt prislistan."}
    ]},
    {"type":"avslut","lankar":[
      {"slug":"guide-besluta-tillagg-kontor","label":"Besluta tilläggsstationer och skapa fakturan","description":"När trädet visar tillägg att besluta."},
      {"slug":"guide-aterkommande-schema","label":"Lägg upp ett återkommande schema","description":"När en enhet saknar schema."}
    ],"fraga":"Admin, eller skriv i Teams-chatten Systemet."}
  ]$json$::jsonb,
  1, false, true, 42, now(), array['admin','koordinator']
)
on conflict (slug) do update set
  title = excluded.title, summary = excluded.summary, section = excluded.section, category = excluded.category,
  content = excluded.content, requires_acknowledgement = excluded.requires_acknowledgement,
  is_published = excluded.is_published, sort_order = excluded.sort_order,
  source_updated_at = excluded.source_updated_at, audience_roles = excluded.audience_roles;

-- ─── 2. Besluta tilläggsstationer och skapa fakturan ───────────────────────

insert into public.intranet_documents
  (slug, title, summary, section, category, content, version, requires_acknowledgement,
   is_published, sort_order, source_updated_at, audience_roles)
values (
  'guide-besluta-tillagg-kontor',
  'Besluta tilläggsstationer och skapa fakturan',
  'Besluta tilläggsstationerna från notisen, läs Så faktureras det och skapa fakturan från utsättningsdagen direkt.',
  'handbok', 'guide',
  $json$[
    {"type":"intro","roller":["admin","koordinator"],"var":"Notisen N tilläggsstationer att besluta, eller kundkortet › Översikt › § 3 Tillägg utöver avtalet › Besluta tillägg","tar":"4 min","behover":"Behörigheten Faktureringsansvarig","enhet":"dator"},
    {"type":"kortsvar","text":"Tryck på notisen och sedan [[Tillägg utöver avtalet]] på raden Tillägg att besluta. Kontrollera priset och läs Så faktureras det. Tryck [[Godkänn och skapa faktura]], så skapas fakturan för tiden från utsättningen fram till nästa avtalsår direkt och väntar på attest."},
    {"type":"visning","steg":[
      {"text":"Tryck på notisen 2 tilläggsstationer att besluta · Exempel AB.","ser":"Under rubriken står enheten, stationerna, vem som satte ut dem, ärendet och vad de ger per år. Kundkortet öppnas på gamla avtalskartan med arbetslistan överst."},
      {"text":"Tryck [[Tillägg utöver avtalet]] på raden Tillägg att besluta.","ser":"Rutan Besluta tillägg öppnas. Under Vad teknikern satte ut står stationerna med årspris från prislistan och arbetstiden med teknikerns förslag."},
      {"text":"Kontrollera årspriset per station och timmarna. Ändra om det behövs.","ser":"Per år räknas om direkt."},
      {"text":"Läs Så faktureras det.","ser":"Första raden: Från utsättningsdagen till och med dagen före nästa avtalsår, Faktureras direkt när du godkänner, beloppet en gång. Sista raden: Därefter enligt avtal, med årsfakturan för tilläggen, varje avtalsår."},
      {"text":"Tryck [[Godkänn och skapa faktura]].","ser":"Det står att stationerna ligger som tillägg utöver avtalet, och Faktura med nummer och belopp är skapad, exkl. moms, och väntar på attest. Arbetslistan visar Alla tillägg beslutade."},
      {"text":"Tryck på fliken Fakturering.","ser":"Fakturan Tillägg från utsättning står i listan och väntar på attest."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Knappen heter bara Godkänn","svar":"Ingen faktura skapas direkt. Antingen läggs beloppet på ett öppet ärende, då står det Läggs på ärende och numret i Så faktureras det, eller så har du valt Lägg till i avtalet eller en faktureringsgrupp."},
      {"fraga":"Det står Fakturan kunde inte skapas direkt","svar":"Beslutet är sparat. Nattens planering skapar fakturan. Står den inte i fliken Fakturering nästa dag, skriv i Teams-chatten Systemet."},
      {"fraga":"Det står Pris saknas i prislistan på en eller flera rader. Ange pris.","svar":"Skriv årspriset per station i rutan, eller lägg in priset i kundens prislista först."},
      {"fraga":"Det står Timpris saknas i kundens prislista (tjänst 135). Lägg in det innan arbetstiden ändras.","svar":"Lägg in tjänst 135 i kundens prislista, eller lämna timmarna som de är."},
      {"fraga":"Knappen heter Försök igen","svar":"Ett av besluten kunde inte sparas. De som blev klara ligger kvar beslutade. Tryck [[Försök igen]] för att fortsätta med resten."}
    ]},
    {"type":"bra","items":[
      "Perioden räknas från utsättningsdagen, inte från dagen beslutet tas. Beloppen är exklusive moms.",
      "Tillägg utöver avtalet rör inte premien och slutar när avtalet slutar. Lägg till i avtalet höjer årspremien från datumet i Gäller från och lägger kostnaden i § 4. Då skapas ingen egen tilläggsfaktura.",
      "Stationer per månad står på egen rad i Så faktureras det och faktureras med nästa månadsperiod, sedan varje månad.",
      "Väljer du en Faktureringsgrupp räknas första fakturan med gruppens takt, och Så faktureras det visas inte. Texten under Tillägg utöver avtalet säger då vad som faktureras nu.",
      "Tillägg faktureras per station och enhet, oavsett avtalsdel. Tillägg och utfall under fliken Utrustning visar alla tillägg per del och enhet med intäkt, fakturerat, inköp och när utrustningen är återbetald."
    ]},
    {"type":"interactive","component":"tillagg-regler"},
    {"type":"ovning","uppdrag":"Teknikern har satt ut 2 mekaniska fällor hos Exempel AB Lager. Priset och timmarna stämmer. Besluta dem som tillägg utöver avtalet och skapa fakturan."},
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
  1, false, true, 44, now(), array['admin','koordinator']
)
on conflict (slug) do update set
  title = excluded.title, summary = excluded.summary, section = excluded.section, category = excluded.category,
  content = excluded.content, requires_acknowledgement = excluded.requires_acknowledgement,
  is_published = excluded.is_published, sort_order = excluded.sort_order,
  source_updated_at = excluded.source_updated_at, audience_roles = excluded.audience_roles;

-- ─── 3. Lägg upp ett avtal i delar ─────────────────────────────────────────

insert into public.intranet_documents
  (slug, title, summary, section, category, content, version, requires_acknowledgement,
   is_published, sort_order, source_updated_at, audience_roles)
values (
  'guide-avtal-i-delar-kontor',
  'Lägg upp ett avtal i delar',
  'Ny del i tre steg och Dela upp i delar: eget pris och egen takt per del, vad delarna ärver och hur premien och årsfakturan ändras.',
  'handbok', 'guide',
  $json$[
    {"type":"intro","roller":["admin"],"var":"Kundkortet › Översikt › § 1 Omfattning och pris › Ny del eller Dela upp i delar","tar":"6 min","behover":"Admin när premien ändras. Avtalet måste ha en avtalstyp i § 4.","enhet":"dator"},
    {"type":"kortsvar","text":"Tryck [[Ny del]] under § 1 i avtalet. Fyll i namn och pris, takt och vilka enheter som ingår, och läs konsekvensen innan du trycker [[Spara del]]. Har avtalet ingen del än delas det först upp: del 1 får dagens premie och avtalets enheter."},
    {"type":"visning","steg":[
      {"text":"Välj avtalet i trädet och tryck [[Ny del]] under § 1 Omfattning och pris.","ser":"Rutan Ny del öppnas med stegen 1 · Delen och priset, 2 · Takt och 3 · Enheter. Har avtalet ingen del står det att avtalet först delas upp och att del 1 får dagens premie."},
      {"text":"Skriv Namn på delen och Position. Välj under Hur är delen prissatt? och skriv priset.","ser":"Fast pris per år, Pris per enhet och år eller Ingen egen premie. Med Ingen egen premie behövs inget pris."},
      {"text":"Tryck [[Nästa]].","ser":"Steg 2 · Takt. Lämnar du Takt för delens enheter tom ärvs avtalets takt. Under Vad ingår i delen? står samma tjänster som avtalet i övrigt."},
      {"text":"Välj takt om delen har en egen och tryck [[Nästa]].","ser":"Steg 3 · Enheter med avtalets enheter och var de ligger i dag."},
      {"text":"Kryssa i enheterna som ingår i delen.","ser":"En enhet som redan ligger i en annan del eller på avrop får texten flyttas från och var den ligger. Under listan står konsekvensen: delens premie, Premie per år före och efter, från vilket datum, och raderna på nästa årsfaktura, en rad per del."},
      {"text":"Tryck [[Spara del]].","ser":"Det står att delen är skapad. Delen står i trädet och i § 1 med antal enheter och premie."},
      {"text":"Välj delen i trädet och tryck på fliken Inställningar. Kontrollera Avtalat antal stationer och tryck [[Spara delen]].","ser":"Det står Delen sparad. Avtalat mot på plats visar per stationstyp hur många som är avtalade och hur många som står på plats."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Jag ser ingen Ny del","svar":"Ny del syns bara när avtalet har en avtalstyp i § 4, den rad som bär premien. Avropsavtal utan premie har ingen. Sätt avtalstypen i gamla avtalskartan, länken Gamla avtalskartan längst ner i avtalet."},
      {"fraga":"Det står Premien ändras. Bara admin kan ändra premien.","svar":"Delen gör avtalet dyrare eller billigare. Be en admin spara delen."},
      {"fraga":"Det står Nästa period är inte känd, premien kan inte ändras härifrån.","svar":"Avtalet har ingen planerad nästa premieperiod. Kontrollera årsfakturan och avtalsdagen under Inställningar för avtalet."},
      {"fraga":"Det står Delarna blir dyrare än premien. Kontrollera priserna.","svar":"Delarnas priser räcker inte till inom premien. Kontrollera priset på den nya delen och på de andra delarna."},
      {"fraga":"Det står att enheter saknar egen omfattningsrad och kan inte placeras i en del härifrån","svar":"Enheten omfattas av avtalet utan egen rad i omfattningen. Lägg in den i avtalets omfattning i gamla avtalskartan först."}
    ]},
    {"type":"bra","items":[
      "Dela upp i delar finns på ett avtal utan delar. Del 1 får dagens premie och alla enheter utom de på avrop. Beloppet ändras inte och inga datum ändras. Nästa årsfaktura får raden Årspremie och delens namn.",
      "Premien är summan av delarna, och årspremiefakturan får en rad per del, till exempel Årspremie Pos. 2 Tryckstegringar. Ändras premien läggs ett nytt steg i premietrappan från nästa period. Tidigare perioder och fakturor ändras inte, utkast som inte gått till Fortnox räknas om.",
      "En del kan ha egen takt, prislista, Er referens och kontakt. Ett tomt fält ärvs från avtalet, kontakten från kunden. En enhet med eget värde går före delen.",
      "Avtalat antal stationer förifylls ur avtalstexten när den anger antal. Kontrollera och spara. Jämförelsen Avtalat mot på plats är bara information.",
      "Flyttar du en enhet till en annan del i enhetens Inställningar, eller ändrar delens pris i delens Inställningar, visas samma konsekvens som i Ny del innan du sparar, och premien räknas om."
    ]},
    {"type":"interactive","component":"nyvy/ArvKedja"},
    {"type":"ovning","uppdrag":"Lägg till delen Pos. 2 Tryckstegringar med fast pris 12 000 kr per år. Enheten Exempel AB Pumphus ska ingå. Spara delen."},
    {"type":"quiz","fragor":[
      {"fraga":"Premien är 40 000 kr med en del till fast pris. Du lägger till en del till fast pris 12 000 kr per år. Vad blir premien per år?","alternativ":["40 000 kr","52 000 kr","28 000 kr"],"ratt":1,"forklaring":"Premien är summan av delarna. En del med fast pris ändras inte när en enhet flyttas från den."},
      {"fraga":"Hur ser nästa årsfaktura ut när avtalet har två delar?","alternativ":["En rad med hela premien","En rad per del, Årspremie och delens namn","En faktura per del"],"ratt":1,"forklaring":"Årspremiefakturan är en faktura med en rad per del."},
      {"fraga":"Enheten har ingen egen takt. Delen har 4/år och avtalet 12/år. Vilken takt gäller?","alternativ":["12/år","4/år","Ingen takt"],"ratt":1,"forklaring":"Takten ärvs i ordningen enhet, del, avtal."}
    ]},
    {"type":"avslut","lankar":[
      {"slug":"guide-kundkortet-avtalet-kontor","label":"Hitta rätt i kundkortet och avtalet","description":"Trädet, avtalet och inställningarna."},
      {"slug":"guide-avtalsfakturor-kontor","label":"Skicka avtalsfakturor i tid","description":"Årspremien med en rad per del."}
    ],"fraga":"Admin, eller skriv i Teams-chatten Systemet."}
  ]$json$::jsonb,
  1, false, true, 38, now(), array['admin']
)
on conflict (slug) do update set
  title = excluded.title, summary = excluded.summary, section = excluded.section, category = excluded.category,
  content = excluded.content, requires_acknowledgement = excluded.requires_acknowledgement,
  is_published = excluded.is_published, sort_order = excluded.sort_order,
  source_updated_at = excluded.source_updated_at, audience_roles = excluded.audience_roles;

-- ─── 4. Den gamla beslutsguiden ersätts ────────────────────────────────────

update public.intranet_documents
set is_published = false
where slug = 'guide-tillaggsstationer-fakturering' and is_published;

-- Läs också-länkarna till den gamla guiden pekar på den nya
update public.intranet_documents
set content = replace(content::text,
      '{"slug": "guide-tillaggsstationer-fakturering", "label": "Besluta och fakturera tilläggsstationer"',
      '{"slug": "guide-besluta-tillagg-kontor", "label": "Besluta tilläggsstationer och skapa fakturan"')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug in ('guide-avtalsfakturor-kontor', 'guide-aterkommande-schema', 'guide-tillaggsstationer-koordinator')
  and content::text like '%"slug": "guide-tillaggsstationer-fakturering", "label": "Besluta och fakturera tilläggsstationer"%';

update public.intranet_documents
set content = replace(content::text, '"description": "Beslutet i avtalskartan."', '"description": "Beslutet och fakturan från utsättningen."')::jsonb
where slug in ('guide-aterkommande-schema', 'guide-tillaggsstationer-koordinator')
  and content::text like '%"slug": "guide-besluta-tillagg-kontor"%"description": "Beslutet i avtalskartan."%';

-- ─── 5. Notisens nya namn i koordinatorns tilläggsguide ────────────────────

update public.intranet_documents
set content = replace(content::text,
      'får faktureringsansvarig notisen N att göra på avtalskartan och beslutar dem där.',
      'får faktureringsansvarig notisen N tilläggsstationer att besluta och beslutar dem från kundkortet.')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-tillaggsstationer-koordinator'
  and content::text like '%notisen N att göra på avtalskartan och beslutar dem där.%';

-- ─── 6. Betalningsspärr och Fakturaväg ligger under Inställningar ──────────

update public.intranet_documents
set content = replace(replace(replace(replace(replace(content::text,
      'Visa i Fakturering', 'Visa i Inställningar'),
      '"Kundkortet › Fakturering › Betalningsspärr"', '"Kundkortet › Inställningar › Betalningsspärr"'),
      'Spärren hävs bara på kundkortet, i fliken Fakturering,', 'Spärren hävs bara på kundkortet, i fliken Inställningar,'),
      'Fliken Fakturering öppnas. Under Betalningsspärr står', 'Fliken Inställningar öppnas med kunden vald. Under Betalningsspärr står'),
      'se Betalningsspärr under Fakturering.', 'se Betalningsspärr under Inställningar.')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-betalningssparr-kontor'
  and content::text like '%Kundkortet › Fakturering › Betalningsspärr%';

update public.intranet_documents
set content = replace(replace(content::text,
      'Öppna kunden, gå till fliken Fakturering och tryck pennan i rutan Fakturaväg.', 'Öppna kunden, gå till fliken Inställningar och tryck pennan i rutan Fakturaväg.'),
      'ändras på kundsidan under fliken Fakturering.', 'ändras på kundkortet under fliken Inställningar.')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-fakturering-kontor'
  and content::text like '%gå till fliken Fakturering och tryck pennan i rutan Fakturaväg.%';

commit;
