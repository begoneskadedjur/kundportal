-- supabase/scripts/avetablering_guider.sql
-- Handbokens guider för avetableringen (3.150.0, docs/avetablering/PLAN.md).
-- KÖRS AV HUVUDSESSIONEN EFTER CHRISTIANS JA. Idempotent: on conflict skriver om guiden.
--
-- 1. Ny guide för tekniker: guide-avetablering (modul src/pages/shared/intranet/guider/guide-avetablering.tsx)
-- 2. Ny guide för kontoret: guide-saga-upp-avtal-kontor (modul guide-saga-upp-avtal-kontor.tsx)
-- 3. guide-tillaggsstationer: meningen om avtalsstationer får undantaget avetablering
--    (version höjs, så att läskvittensen följer om guiden kräver den).
-- Placeringen i handboken står i src/pages/shared/intranet/handbokSektioner.ts (ämnet Stationer och kontroller).

begin;

-- 1 ---------------------------------------------------------------------------
insert into public.intranet_documents
  (slug, title, summary, section, category, content, version, requires_acknowledgement,
   is_published, sort_order, source_updated_at, audience_roles)
values (
  'guide-avetablering',
  'Gör en avetablering',
  'Sista kontrollen hos en kund som har sagt upp avtalet: registrera åtgången och hämta sedan upp stationerna.',
  'handbok', 'utrustning',
  $json$[
    {"type":"intro","roller":["technician"],"var":"Idag › ärendet Avetablering › steget Arbetet","tar":"4 min","behover":"En avetablering i ditt schema","enhet":"mobil"},
    {"type":"kortsvar","text":"En avetablering bokas automatiskt när en kund säger upp avtalet. Gör en sista kontroll med åtgång på varje station, hämta upp den och klarmarkera kontrollen när alla stationer är upphämtade eller saknade."},
    {"type":"visning","steg":[
      {"text":"Öppna avetableringen i Idag. Den har en orange ikon med en pil uppåt.","ser":"Ärendet öppnas i steget Framme."},
      {"text":"Tryck [[Jag är framme]].","ser":"Steget Arbetet visar kontrollen och listan Avetablering."},
      {"text":"Tryck på en station i kontrollen, registrera åtgången och tryck [[Hämta upp|station.hamtaupp]].","ser":"Det står Kontrollen sparas först, sedan hämtas stationen upp."},
      {"text":"Tryck [[Spara och hämta upp]].","ser":"Stationen står som Upphämtad i listan Avetablering."},
      {"text":"Finns en station inte på plats? Tryck [[Saknas]] på stationen i listan Avetablering.","ser":"Stationen står som Saknas."},
      {"text":"När åtgången är registrerad på resten: tryck [[Hämta upp alla|station.hamtaupp]] och bekräfta.","ser":"Det står Alla stationer i ärendet är upphämtade eller saknade."},
      {"text":"Tryck [[Klarmarkera kontrollen]] och bekräfta.","ser":"Ärendet avslutas och avetableringens rapport skapas."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Det står Stationen ingår inte i avetableringen. Tillägg löper utanför avtalet.","svar":"Det är en tilläggsstation som kunden har betalat längre. Den hämtas vid ett eget besök när den betalda perioden är slut. Låt den stå kvar."},
      {"fraga":"Klarmarkera kontrollen går inte att trycka på","svar":"Någon station i ärendet är varken upphämtad eller markerad Saknas, eller är inte kontrollerad. Det står hur många som är kvar i listan Avetablering."},
      {"fraga":"Det står Bara teknikern på avetableringen eller kontoret kan hämta upp stationerna","svar":"Du står inte som tekniker på ärendet. Be koordinatorn flytta ärendet till dig."},
      {"fraga":"Det står Avtalsstationer hämtas upp i ett avetableringsärende. Kontakta kontoret om stationen ska bort.","svar":"Du försöker hämta en avtalsstation i ett vanligt besök. Avtalsstationer hämtas bara i avetableringen. Ring kontoret om stationen måste bort nu."}
    ]},
    {"type":"bra","items":[
      "Kunden har betalat till och med sista dagen, därför registreras åtgången innan stationen hämtas.",
      "Historiken finns kvar. Kunden ser de upphämtade stationerna som borttagna med datum.",
      "Tilläggsstationer som är betalda längre syns men går inte att välja. De hämtas vid ett eget besök senare.",
      "Avetableringen kan inte bokas för hand. Den skapas när kontoret säger upp avtalet eller en enhet."
    ]},
    {"type":"ovning","uppdrag":"Avetablera Exempel AB. Station 1 ska kontrolleras och hämtas upp, fällan nr 3 finns inte kvar och resten hämtas upp efter kontrollen."},
    {"type":"quiz","fragor":[
      {"fraga":"Varför registrerar du åtgång innan du hämtar upp stationen?","alternativ":["Det krävs för att knappen ska synas","Kunden har betalat till och med sista dagen och ska få sin sista kontroll","Annars försvinner stationen ur historiken"],"ratt":1,"forklaring":"Avetableringen är i praktiken en sista kontroll. Stationen hämtas efter kontrollen."},
      {"fraga":"En fälla finns inte på plats. Vad gör du?","alternativ":["Trycker Saknas på fällan","Trycker Hämta upp ändå","Hoppar över den"],"ratt":0,"forklaring":"Saknas visar kunden och kontoret att den inte fanns kvar. Klarmarkera går inte förrän alla är upphämtade eller saknade."},
      {"fraga":"En tilläggsstation går inte att välja. Varför?","alternativ":["Den är trasig","Den är betald längre och hämtas vid ett eget besök","Du saknar behörighet"],"ratt":1,"forklaring":"Tilläggen löper utanför avtalet tills den betalda perioden är slut."}
    ]},
    {"type":"avslut","lankar":[
      {"slug":"guide-stationskontroll","label":"Gör en stationskontroll","description":"Kontrollen som avetableringen bygger på."},
      {"slug":"guide-tillaggsstationer","label":"Sätt ut en tilläggsstation","description":"Tillägg utöver avtalet."}
    ],"fraga":"Koordinatorn, eller skriv i Teams-chatten Systemet."}
  ]$json$::jsonb,
  1, false, true, 22, now(), array['technician']
)
on conflict (slug) do update set
  title = excluded.title, summary = excluded.summary, section = excluded.section, category = excluded.category,
  content = excluded.content, requires_acknowledgement = excluded.requires_acknowledgement,
  is_published = excluded.is_published, sort_order = excluded.sort_order,
  source_updated_at = excluded.source_updated_at, audience_roles = excluded.audience_roles;

-- 2 ---------------------------------------------------------------------------
insert into public.intranet_documents
  (slug, title, summary, section, category, content, version, requires_acknowledgement,
   is_published, sort_order, source_updated_at, audience_roles)
values (
  'guide-saga-upp-avtal-kontor',
  'Säg upp ett avtal eller en enhet',
  'Säg upp ett avtal, en hel organisation eller en enskild enhet. Sista dagen räknas fram och avetableringen bokas automatiskt.',
  'handbok', 'utrustning',
  $json$[
    {"type":"intro","roller":["admin","koordinator"],"var":"Kundkortet › Avtalet › enheten i trädet › Inställningar","tar":"4 min","behover":"En kund med avtal","enhet":"dator"},
    {"type":"kortsvar","text":"Välj enheten i avtalskartan och tryck [[Säg upp enheten]] under Uppsägning. Rutan visar sista dag, besöken som tas bort, avetableringen och premien innan du bekräftar. Hela avtalet sägs upp med den röda knappen [[Säg upp avtalet]] till höger om flikarna i kundkortet, och en hel organisation från kundlistan."},
    {"type":"visning","steg":[
      {"text":"Öppna kundkortet och välj enheten i avtalets träd.","ser":"Inställningar för enheten visas."},
      {"text":"Tryck [[Säg upp enheten]] under Uppsägning.","ser":"Rutan visar Sista giltiga dag, Avetablering, Schemat och Premien."},
      {"text":"Läs konsekvensen och tryck [[Säg upp enheten]].","ser":"Enheten står som Uppsagd, ingår i avtalet till och med datumet. Avetableringen ligger i schemat."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Knappen är gråad: Enheten ingår i avtalets premie. Säg upp hela avtalet, eller ändra avtalet.","svar":"Enheten ligger i en fast premie tillsammans med andra enheter. Flytta den först till en egen del eller till avrop, eller säg upp hela avtalet."},
      {"fraga":"Det står Premien ändras. Bara admin kan säga upp enheten.","svar":"Enheten har premie per enhet. Be en admin göra uppsägningen."},
      {"fraga":"Det står Ingen ledig tid hittades, flytta ärendet i schemat","svar":"Avetableringen är bokad första vardagen ändå, men krockar. Dra den till en ledig tid i schemat."},
      {"fraga":"Det står Inga utplacerade stationer. Ingen avetablering bokas.","svar":"Det finns inga avtalsstationer hos kunden. Uppsägningen görs ändå, bara utan avetablering."}
    ]},
    {"type":"bra","items":[
      "Sista dagen räknas alltid fram ur bindningstid och uppsägningstid och kan inte ändras. Kunden betalar till och med dagen.",
      "Alla bokade besök efter sista dagen tas bort, även extrabesök. Besök till och med sista dagen ligger kvar.",
      "Avetableringen bokas första vardagen efter sista dagen hos teknikern som äger kundens schema, på en tid utan krock. Den kan flyttas som vanligt.",
      "Tilläggsstationer som är betalda längre hämtas när den betalda perioden är slut, vid ett eget besök.",
      "Ångra uppsägningen (samma knapp i kundkortet, eller under Löptid) frågar först och återställer sedan besöken och schemat och tar bort avetableringen. Har avetableringen redan börjat varnar rutan att upphämtade stationer inte läggs tillbaka av sig själva. Avetableringsavgiften anges under avtalets inställningar."
    ]},
    {"type":"ovning","uppdrag":"Exempel AB har sagt upp butiken på Exempelgatan. Lagret ska vara kvar. Säg upp butiken."},
    {"type":"quiz","fragor":[
      {"fraga":"Kunden vill sluta en månad tidigare än sista dagen i rutan. Vad gör du?","alternativ":["Ändrar datumet i rutan","Säger upp som vanligt, sista dagen räknas fram och kan inte ändras","Säger upp och flyttar avetableringen"],"ratt":1,"forklaring":"Sista dagen följer avtalet. Kunden betalar till och med den, och ingen kredit behövs."},
      {"fraga":"Knappen Säg upp enheten är gråad för en butik i en fast premie med tio butiker. Varför?","alternativ":["Butiken har inga stationer","Butiken ingår i avtalets premie tillsammans med andra","Du saknar behörighet"],"ratt":1,"forklaring":"En enhet i en gemensam fast premie kan inte sägas upp ensam. Ändra avtalet eller säg upp hela."},
      {"fraga":"Vad händer med ett extrabesök som är bokat efter sista dagen?","alternativ":["Det ligger kvar","Det tas bort","Det flyttas till sista dagen"],"ratt":1,"forklaring":"Alla bokade besök efter sista dagen tas bort. Ångrar du uppsägningen kommer de tillbaka."}
    ]},
    {"type":"avslut","lankar":[
      {"slug":"guide-kundkortet-avtalet-kontor","label":"Hitta rätt i kundkortet och avtalet","description":"Avtalskartan och enheterna."},
      {"slug":"guide-aterkommande-schema","label":"Lägg upp ett återkommande schema","description":"Kontrollerna som pausas vid uppsägning."}
    ],"fraga":"Admin, eller skriv i Teams-chatten Systemet."}
  ]$json$::jsonb,
  1, false, true, 46, now(), array['admin','koordinator']
)
on conflict (slug) do update set
  title = excluded.title, summary = excluded.summary, section = excluded.section, category = excluded.category,
  content = excluded.content, requires_acknowledgement = excluded.requires_acknowledgement,
  is_published = excluded.is_published, sort_order = excluded.sort_order,
  source_updated_at = excluded.source_updated_at, audience_roles = excluded.audience_roles;

-- 3 ---------------------------------------------------------------------------
update public.intranet_documents
   set content = replace(content::text,
         'Avtalsstationer hämtas inte upp av tekniker.',
         'Avtalsstationer hämtas inte upp av tekniker, utom i en avetablering.')::jsonb,
       version = version + 1,
       source_updated_at = now()
 where slug = 'guide-tillaggsstationer'
   and content::text like '%Avtalsstationer hämtas inte upp av tekniker.%';

commit;
