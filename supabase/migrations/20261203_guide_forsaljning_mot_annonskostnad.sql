-- Guidemallen (godkänd 2026-10-16): Följ försäljningen mot annonskostnaden, för Marknadsansvarig.
-- Guidemodul: src/pages/shared/intranet/guider/guide-forsaljning-mot-annonskostnad.tsx (visning + övning).
-- Sidan: src/pages/admin/ForsaljningMarknad.tsx (Försäljning och marknad, 3.139.0).
-- Inga befintliga guider beskrev fliken Statistik i Leads (Webb) eller sidan Marknad (kontrollerat
-- 2026-12-03), så bara den här raden läggs in. Idempotent: on conflict skriver om guiden.

insert into public.intranet_documents
  (slug, title, summary, section, category, content, version, requires_acknowledgement,
   is_published, sort_order, source_updated_at, audience_roles)
values (
  'guide-forsaljning-mot-annonskostnad',
  'Följ försäljningen mot annonskostnaden',
  'Se vad annonserna kostar mot den nya försäljningen, besluta om förslagen mot Google Ads och ladda ned rapporten till mötet.',
  'handbok', 'guide',
  $json$[
    {"type":"intro","roller":["admin"],"var":"Menyn Försäljning › Försäljning och marknad","tar":"5 min","behover":"Behörigheten Marknadsansvarig","enhet":"dator"},
    {"type":"kortsvar","text":"Öppna Försäljning och marknad och välj period. Översikt visar annonskostnaden, den nya försäljningen och kronor per annonskrona. Inför ett möte trycker du [[Ladda ned rapport (PDF)|rapport.ladda-pdf]]."},
    {"type":"visning","steg":[
      {"text":"Tryck Försäljning och marknad i menyn, under Leads (Webb).","ser":"Sidan öppnas på fliken Översikt med de senaste 30 dagarna."},
      {"text":"Välj period, till exempel 90 dagar.","ser":"Perioden gäller alla flikar och rapporten. Alla snabbval slutar i går."},
      {"text":"Läs Perioden i en rad. Tryck (i) för att se vad som räknas.","ser":"Annonskostnad, Ny försäljning och kronor per annonskrona. Ny försäljning är de intäktsgrupper som är ikryssade under Intäkter och annonskostnad."},
      {"text":"Tryck fliken Åtgärder. Siffran efter namnet är förslagen som väntar på beslut.","ser":"Förslagen mot Google Ads med knapparna för att godkänna, avslå eller vänta. Ingenting ändras i Google Ads när du svarar."},
      {"text":"Tryck [[Ladda ned rapport (PDF)|rapport.ladda-pdf]].","ser":"Det står Bygger rapporten… en stund. Sedan laddas PDF:en ned med perioden i filnamnet."}
    ]},
    {"type":"felsok","items":[
      {"fraga":"Jag ser bara Förfrågningar och Offerter och avtal","svar":"Du saknar behörigheten Marknadsansvarig. En administratör slår på den på ditt kort under Användarkonton."},
      {"fraga":"Det står ej meningsfull vid kronor per annonskrona","svar":"Krediterna i perioden är större än den nya försäljningen. Välj en längre period."},
      {"fraga":"Rapporten säger att delar inte kunde hämtas","svar":"Rapporten laddades ned ändå. Avsnittet som saknar data står med en rad om det. Tryck [[Uppdatera|allman.aterstall]] och ladda ned den igen."},
      {"fraga":"Annonskostnaden för i dag saknas","svar":"Google Ads hämtas på natten. Därför slutar alla snabbval i går."}
    ]},
    {"type":"bra","items":[
      "Kryssen under Intäkter och annonskostnad sparas för dig och styr både sidan och rapporten.",
      "Spårat är fakturerat på kunder som kom via formulären på begone.se. Det är ett golv: den som ser en annons och sedan ringer syns inte.",
      "Från portalen mot för hand i Fortnox visar hur mycket som fortfarande faktureras utanför portalen.",
      "En dyr sökterm kan du föreslå som uteslutande sökord direkt i fliken Annonser. Förslaget hamnar under Åtgärder.",
      "Statistik i Leads (Webb) och sidan Marknad finns nu här, under Förfrågningar och Annonser."
    ]},
    {"type":"ovning","uppdrag":"På måndag går ni igenom de senaste 90 dagarna. Ta fram rapporten att visa."},
    {"type":"quiz","fragor":[
      {"fraga":"Du vill att återkommande kunder ska räknas som ny försäljning. Var ändrar du det?","alternativ":["I kryssrutorna under Intäkter och annonskostnad","I sidhuvudet vid perioden","Det går inte"],"ratt":0,"forklaring":"Kryssrutorna styr Ny försäljning, kvoten, månadstabellen och rapporten. Valet sparas för dig."},
      {"fraga":"Du godkänner ett förslag under Åtgärder. Vad händer i Google Ads?","alternativ":["Ändringen görs direkt","Ingenting, Ads-specialisten genomför ändringen efter ditt ja","Kampanjen pausas"],"ratt":1,"forklaring":"Svaret sparas med vem och när. Ändringen görs för hand och följs upp efter 14 och 28 dagar."},
      {"fraga":"Vilken period tar rapporten?","alternativ":["Alltid de senaste 30 dagarna","Perioden du har valt på sidan","Hela året"],"ratt":1,"forklaring":"Rapporten tar perioden i sidhuvudet och visar samma tal som sidan."}
    ]},
    {"type":"avslut","lankar":[],"fraga":"Admin, eller skriv i Teams-chatten Systemet."}
  ]$json$::jsonb,
  1, false, true, 75, now(), array['admin','koordinator','säljare']
)
on conflict (slug) do update set
  title = excluded.title, summary = excluded.summary, section = excluded.section, category = excluded.category,
  content = excluded.content, requires_acknowledgement = excluded.requires_acknowledgement,
  is_published = excluded.is_published, sort_order = excluded.sort_order,
  source_updated_at = excluded.source_updated_at, audience_roles = excluded.audience_roles;
