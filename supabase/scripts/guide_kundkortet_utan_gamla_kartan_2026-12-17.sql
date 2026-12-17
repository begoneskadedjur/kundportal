-- 3.159.0 (2026-12-17): Kundkortet utan gamla avtalskartan. Guidetexten i intranet_documents.
-- Uppdaterat i 3.160.0: avtalets grupper är en lista i kundkortets stil, inte en panel med meny till vänster.
-- KÖRD 2026-12-17 efter Christians ja (version 4 -> 7). Ingen schemaändring, bara intranet_documents.
-- Efterrättning samma dag (version 8), tre texter som skriptet missade:
--   'Gamla avtalskartan öppnas med länken Gamla avtalskartan längst ner i avtalet.'
--     -> 'Avtalets inställningar öppnas med länken Avtalets inställningar längst ner i avtalet.'
--   'Tryck [[Öppna avtalskartan]] för att lägga upp avtalet i gamla avtalskartan.'
--     -> 'Tryck [[Skapa avtal]] för att lägga upp avtalet.'
--   felsöksfrågan 'En rad i Att göra öppnar gamla avtalskartan' -> 'Vart leder raderna i Att göra?'
--
-- Utgår från texterna efter guide_besluta_tillagg_kundkortet_2026-12-17.sql (körd 2026-12-17,
-- guide-kundkortet-avtalet-kontor version 4).
--
-- Modulen (skärmen) är redan ändrad i koden:
--   src/pages/shared/intranet/guider/guide-kundkortet-avtalet-kontor.tsx
--     Länken längst ner i avtalet heter nu Avtalets inställningar (förut Gamla avtalskartan).
--     Sista visningssteget markerar den länken. Gamla kartans skärm finns inte längre.
-- Texterna nedan ska följa skärmen:
--   1. Visningssteget som nämner Gamla avtalskartan får ny text (samma plats i stegordningen).
--   2. Felsöket om raderna i Att göra: alla uppgifter öppnas nu i kundkortet.
--   3. Ett nytt felsök om var avtalets premie, löptid och omfattning ändras.
-- Kontrollera med SELECT:en längst ner att inget annat block nämner gamla avtalskartan.
--
-- Idempotent: raderna ändras bara när den gamla texten finns kvar.

begin;

-- ─── 1. Visningssteget om Gamla avtalskartan ──────────────────────────────

update public.intranet_documents d
set content = (
      select jsonb_agg(
               case
                 when blk->>'type' = 'visning' then jsonb_set(
                   blk,
                   '{steg}',
                   (
                     select jsonb_agg(
                              case
                                when st::text ilike '%gamla avtalskartan%' then jsonb_build_object(
                                  'text', 'Längst ner i avtalet står länken Avtalets inställningar. Tryck på den.',
                                  'ser', 'Fliken Inställningar öppnas på avtalet med gruppen Avtalet öppen. Under den står avtalets övriga grupper i en lista: omfattning, prislista, uppföljning, innehåll och utrustning, fakturering, referenser och löptid, och Puls sist. En grupp är öppen i taget och det som saknas står i gruppens rubrikrad.'
                                )
                                else st
                              end
                              order by s.ord
                            )
                     from jsonb_array_elements(blk->'steg') with ordinality as s(st, ord)
                   )
                 )
                 else blk
               end
               order by b.ord
             )
      from jsonb_array_elements(d.content) with ordinality as b(blk, ord)
    ),
    version = version + 1,
    source_updated_at = now()
where d.slug = 'guide-kundkortet-avtalet-kontor'
  and exists (
    select 1
    from jsonb_array_elements(d.content) blk, jsonb_array_elements(blk->'steg') st
    where blk->>'type' = 'visning' and st::text ilike '%gamla avtalskartan%'
  );

-- ─── 2. Felsöket om raderna i Att göra ────────────────────────────────────

update public.intranet_documents
set content = replace(content::text,
      '"svar": "Uppgifterna från arbetslistan görs fortfarande där, utom Tillägg att besluta som öppnar rutan Besluta tillägg här i kundkortet. En enhet utan schema eller som inte är etablerad öppnas i stället i trädet."',
      '"svar": "Gamla avtalskartan öppnas inte längre. Tillägg att besluta öppnar rutan Besluta tillägg, Makulerad faktura, Dubbel täckning och Station utan ärende öppnar en ruta med knapparna för uppgiften, Faktura att skapa öppnar Kontrollera fakturorna och Avtalsdag att kontrollera öppnar Fakturering i avtalets inställningar. En enhet utan schema eller som inte är etablerad öppnas i trädet."')::jsonb,
    version = version + 1,
    source_updated_at = now()
where slug = 'guide-kundkortet-avtalet-kontor'
  and content::text like '%"svar": "Uppgifterna från arbetslistan görs fortfarande där, utom Tillägg att besluta som öppnar rutan Besluta tillägg här i kundkortet.%';

-- ─── 3. Nytt felsök: var avtalet ändras ──────────────────────────────────

update public.intranet_documents d
set content = (
      select jsonb_agg(
               case
                 when blk->>'type' = 'felsok' then jsonb_set(
                   blk,
                   '{items}',
                   (blk->'items') || jsonb_build_array(jsonb_build_object(
                     'fraga', 'Var ändrar jag avtalets premie, löptid eller omfattning?',
                     'svar', 'Tryck Ändra vid paragrafen i Översikt, eller välj avtalet i trädet och öppna fliken Inställningar. Där finns alla avtalets grupper. Enheter läggs till under Omfattning med Lägg till enheter. Ett nytt avtal skapas med Nytt avtal i Översikt.'
                   ))
                 )
                 else blk
               end
               order by b.ord
             )
      from jsonb_array_elements(d.content) with ordinality as b(blk, ord)
    ),
    version = version + 1,
    source_updated_at = now()
where d.slug = 'guide-kundkortet-avtalet-kontor'
  and d.content::text not like '%Var ändrar jag avtalets premie, löptid eller omfattning?%';

commit;

-- Kontroll efteråt: ska inte ge några rader
-- select slug, version from public.intranet_documents
-- where slug = 'guide-kundkortet-avtalet-kontor' and content::text ilike '%gamla avtalskartan%'
--   and content::text not ilike '%Gamla avtalskartan öppnas inte längre%';
