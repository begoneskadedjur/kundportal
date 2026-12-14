-- Guiderna för preparatkravet vid avslut (2026-12-14, 20261214_preparatkrav_vid_avslut.sql).
-- Ett privat-, företags- eller extrabesöksärende stängs inte utan en preparatrad eller
-- krysset Inget preparat använt (CasePreparationsSection, arendeAvslutService.kontrolleraPreparat).
--  1. guide-utfora-arende: steg 4 i visningen och övningens uppdrag (tätningen använder
--     inget preparat, övningen i guide-utfora-arende.tsx kräver krysset).
--  2. guide-fakturering: ny fråga under felsök med hindrets text.
-- Idempotent: jsonb_set med typkontroll, felsökfrågan läggs bara till om den saknas.

-- 1. Gör ett besök steg för steg ─────────────────────────────────────────

update public.intranet_documents
set content = jsonb_set(jsonb_set(content,
      '{2,steg,3,text}', to_jsonb('Lägg till bilder. Lägg in preparaten du använde, eller kryssa i Inget preparat använt. Tryck sedan [[Vidare till rapport]].'::text)),
      '{6,uppdrag}', to_jsonb('Du har parkerat utanför hos Familjen Exempel. Öppna ärendet, tala om att du är framme, fotografera ventilen och kryssa i Inget preparat använt, skriv rapporten och skicka den till kunden. Gå sedan vidare till Pris och fakturering. Titta gärna i Ärendets verktyg och Alla uppgifter på vägen.'::text)),
    source_updated_at = now()
where slug = 'guide-utfora-arende'
  and content->2->>'type' = 'visning'
  and jsonb_array_length(content->2->'steg') = 7
  and content->6->>'type' = 'ovning';

-- 2. Stäng ärendet eller bara besöket ────────────────────────────────────

update public.intranet_documents
set content = jsonb_set(content,
      '{3,items}',
      (content->3->'items') || $json$[{"fraga":"Det står Registrera använt preparat, eller kryssa i Inget preparat använt.","svar":"Tryck [[Gå till steget Foton och preparat]]. Lägg in preparatet du använde under Använda preparat, eller kryssa i Inget preparat använt om du inte använde något, till exempel vid tätning eller inspektion. Gå sedan tillbaka till Klart. Kontroller och etableringar kräver det inte, där registreras preparaten på stationerna."}]$json$::jsonb),
    source_updated_at = now()
where slug = 'guide-fakturering'
  and content->3->>'type' = 'felsok'
  and not (content->3->'items') @> $json$[{"fraga":"Det står Registrera använt preparat, eller kryssa i Inget preparat använt."}]$json$::jsonb;
