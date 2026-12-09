-- Anteckningar blir en egen flik i kundkortet (3.148.0, 2026-12-09): guiden
-- "Hitta rätt i kundkortet och avtalet". EJ KÖRD. Körs efter Christians ja.
-- Ingen schemaändring, bara raden guide-kundkortet-avtalet-kontor i intranet_documents.
--
-- Bygger på guide_anteckningar_2026-12-09.sql (körd) och ersätter dess meningar:
--   kortsvar  "Under Att göra står Anteckningar, ..." blir fliken Anteckningar.
--   felsok    svaret på "Jag ser inga anteckningar" nämner fliken.
--   bra       punkten "Anteckningar under Att göra: ..." blir fliken Anteckningar.
--   visning   nytt steg "Tryck på fliken Anteckningar." efter steget om kunden överst i
--             trädet, och steget "Tryck på fliken Översikt." nämner Att göra och rutan
--             Anteckningar. Modulen (src/pages/shared/intranet/guider/
--             guide-kundkortet-avtalet-kontor.tsx) visar samma åtta steg.
--
-- Idempotent: körs bara när guiden har den gamla meningen och ännu inte nämner fliken.
-- Version höjs en gång.

begin;

update public.intranet_documents d
set content = (
      select jsonb_agg(
        case
          when e->>'type' = 'visning' then
            jsonb_set(
              jsonb_insert(
                e,
                '{steg,5}',
                jsonb_build_object(
                  'text', 'Tryck på fliken Anteckningar.',
                  'ser', 'Anteckningar för hela kunden, ordnade under Viktigt, Uppföljning och Övrigt, med vem som skrev och när och enhetens namn. Förfallna uppföljningar står i rött. [[Ny anteckning]] skriver en anteckning där du står i trädet, och Visa klara visar de som är lösta. Siffran i fliknamnet är antalet öppna anteckningar.'
                )
              ),
              '{steg,6,ser}',
              to_jsonb('Avtalet visas igen. Under § 3 Tillägg utöver avtalet står tilläggsstationer som väntar på beslut. Bredvid avtalet står förfallna uppföljningar i Att göra och de viktiga anteckningarna i rutan Anteckningar, med länken Visa alla till fliken.'::text)
            )
          else e
        end
        order by ord
      )
      from jsonb_array_elements(
        replace(
          replace(
            replace(
              d.content::text,
              'Under Att göra står Anteckningar, där admin och koordinator skriver det som andra behöver veta eller följa upp.',
              'I fliken Anteckningar skriver admin och koordinator det som andra behöver veta eller följa upp.'
            ),
            'Anteckningar följer trädet. På en enhet syns bara enhetens anteckningar, tryck på kunden överst för att se alla. Klara anteckningar ligger under Visa klara. Anteckningar syns bara för admin och koordinator.',
            'Fliken Anteckningar följer trädet. På en enhet syns bara enhetens anteckningar, tryck på kunden överst för att se alla. Klara anteckningar ligger under Visa klara. Fliken syns bara för admin och koordinator.'
          ),
          'Anteckningar under Att göra: välj Viktigt, Uppföljning eller Övrigt. Viktiga ligger överst. Med ett datum att följa upp blir anteckningen en rad i Att göra när dagen kommer. Markera klar när saken är löst. Anteckningen hamnar där du står i trädet, på kunden, avtalet, delen eller enheten.',
          'Fliken Anteckningar: tryck Ny anteckning och välj Viktigt, Uppföljning eller Övrigt. Datumet att följa upp skrivs ÅÅÅÅ-MM-DD eller väljs med Om en vecka, Om två veckor eller Om en månad. När dagen kommer blir anteckningen en rad i Att göra. Markera klar när saken är löst. Anteckningen hamnar där du står i trädet, på kunden, avtalet, delen eller enheten.'
        )::jsonb
      ) with ordinality as t(e, ord)
    ),
    version = version + 1,
    source_updated_at = date '2026-12-09',
    updated_at = now()
where d.slug = 'guide-kundkortet-avtalet-kontor'
  and d.content::text like '%Under Att göra står Anteckningar%'
  and d.content::text not like '%Tryck på fliken Anteckningar%';

commit;
