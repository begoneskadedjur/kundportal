-- Anteckningar på kundkortet (3.148.0, 2026-12-09): guiden "Hitta rätt i kundkortet och avtalet".
-- EJ KÖRD. Körs efter Christians ja. Ingen schemaändring, bara raden guide-kundkortet-avtalet-kontor
-- i intranet_documents.
--
-- Ändringar:
--   kortsvar  en mening om Anteckningar under Att göra.
--   felsok    ny fråga: Jag ser inga anteckningar.
--   bra       ny punkt om Anteckningar; punkten om orange punkt nämner viktig anteckning och
--             förfallen uppföljning.
-- Modulen (src/pages/shared/intranet/guider/guide-kundkortet-avtalet-kontor.tsx) visar rutan
-- Anteckningar under Att göra i bilden av avtalet.
--
-- Idempotent: körs bara när guiden ännu inte nämner Anteckningar. Version höjs en gång.

begin;

update public.intranet_documents d
set content = (
      select jsonb_agg(
        case
          when e->>'type' = 'kortsvar' then
            jsonb_set(e, '{text}', to_jsonb((e->>'text') || ' Under Att göra står Anteckningar, där admin och koordinator skriver det som andra behöver veta eller följa upp.'))
          when e->>'type' = 'felsok' then
            jsonb_set(e, '{items}', (e->'items') || jsonb_build_array(jsonb_build_object(
              'fraga', 'Jag ser inga anteckningar',
              'svar', 'Anteckningar följer trädet. På en enhet syns bara enhetens anteckningar, tryck på kunden överst för att se alla. Klara anteckningar ligger under Visa klara. Anteckningar syns bara för admin och koordinator.'
            )))
          when e->>'type' = 'bra' then
            jsonb_set(e, '{items}', (
              select jsonb_agg(
                case
                  when i #>> '{}' like 'Orange punkt i trädet:%' then
                    to_jsonb('Orange punkt i trädet: något ska göras, till exempel tilläggsstationer att besluta, en enhet som saknar schema eller inte är etablerad, en viktig anteckning eller en uppföljning vars datum har kommit.'::text)
                  else i
                end
                order by io
              )
              from jsonb_array_elements(e->'items') with ordinality as x(i, io)
            ) || jsonb_build_array(
              'Anteckningar under Att göra: välj Viktigt, Uppföljning eller Övrigt. Viktiga ligger överst. Med ett datum att följa upp blir anteckningen en rad i Att göra när dagen kommer. Markera klar när saken är löst. Anteckningen hamnar där du står i trädet, på kunden, avtalet, delen eller enheten.'
            ))
          else e
        end
        order by ord
      )
      from jsonb_array_elements(d.content) with ordinality as t(e, ord)
    ),
    version = version + 1,
    source_updated_at = date '2026-12-09',
    updated_at = now()
where d.slug = 'guide-kundkortet-avtalet-kontor'
  and d.content::text not like '%Anteckningar%';

commit;
