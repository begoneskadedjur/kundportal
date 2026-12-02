-- Nya avtal får "Följer AKI" som förval (beslut 2026-12-02).
--
-- Varje NY rad i contracts med type = 'contract' och index_mode null får
-- index_mode = 'aki' (index_series lämnas null, appen använder AKI_ARB_N).
-- Lämnas som de är (null, "Ej bestämt"):
--   * offerter (type = 'offer', samma tabell)
--   * importrester (template_id 'imported', oneflow_contract_id 'imported-...'
--     eller 'pdf-import...', prefixen i src/utils/contractLifecycle.ts)
--   * syntetiska kundradsavtal (template_id 'synthetic')
-- Ett uttryckligt värde i inserten ('none', 'manual', 'aki') står kvar.
--
-- En trigger i stället för ett kolumnförval: ett förval kan inte skilja
-- avtal från offerter och importer, och raderna skapas på ett tiotal ställen
-- (signering och webhook i api/, wizarden, Oneflow-synken, manuell
-- uppläggning, kundimport). Triggern gäller bara INSERT: befintliga avtal
-- ändras inte, och en upsert mot en befintlig rad ändrar inte index_mode
-- (kolumnen finns inte i upsertens SET). Kan köras om.

begin;

create or replace function public.trg_contracts_index_mode_default()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.index_mode is null
     and new.type = 'contract'
     and coalesce(new.template_id, '') not in ('imported', 'synthetic')
     and coalesce(new.oneflow_contract_id, '') not like 'imported-%'
     and coalesce(new.oneflow_contract_id, '') not like 'pdf-import%' then
    new.index_mode := 'aki';
  end if;
  return new;
end;
$$;

do $t$
begin
  if not exists (select 1 from pg_trigger where tgname = 'contracts_index_mode_default'
                 and tgrelid = 'public.contracts'::regclass) then
    create trigger contracts_index_mode_default
      before insert on public.contracts
      for each row execute function public.trg_contracts_index_mode_default();
  end if;
end
$t$;

comment on function public.trg_contracts_index_mode_default() is
  'Nya avtal (type contract, ej import eller syntetiska) får index_mode aki om inget annat anges. Bara vid INSERT.';

commit;
