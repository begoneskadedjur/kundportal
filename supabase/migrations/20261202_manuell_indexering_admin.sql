-- Premietrappan: manuell indexering och nya steg kräver admin (beslut 2026-12-02).
--
-- KÖR FÖRST NÄR KODEN ÄR UTE (ContractScopeService.addFortnoxIndexStep anropar
-- funktionen nedan och faller tillbaka på en direkt insert när den saknas).
-- Körs migrationen före koden får koordinatorns Fortnox-koppling ett synligt
-- fel ("indexError") i stället för indexsteget.
--
-- Efter migrationen får kontoret (koordinator, säljare) bara lägga startsteg
-- direkt i tabellen. Alla andra nya steg (step_up, indexation, adjustment,
-- addition, termination) kräver admin. Kontorets övriga vägar går via
-- SECURITY DEFINER-funktioner som själva kontrollerar kontorsroll:
--   apply_auto_index_step           automatiskt indexsteg (Planera fakturor, sändning)
--   premium_add_addition_step       tillägg i premien
--   premium_add_fortnox_index_step  indexsteg när en indexerad Fortnox-faktura
--                                   kopplas i kontrollera (ny, nedan)
-- Service role (cron, signering) och postgres-ägda funktioner påverkas inte.
-- Ingen befintlig rad ändras. Kan köras om.

begin;

-- Indexsteg ur en kopplad Fortnox-faktura. Kräver kontorsroll och att en
-- avtalsfaktura med Fortnox-numret finns på avtalet (fakturan skrivs av
-- kopplingen strax före anropet). Periodstarten jämförs inte: kopplingen kan
-- ta fakturans period från ett befintligt utkast.
create or replace function public.premium_add_fortnox_index_step(
  p_contract_id uuid,
  p_effective_from date,
  p_annual_value numeric,
  p_fortnox_number text,
  p_note text,
  p_created_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_step_id uuid;
  v_nr text;
begin
  if not (public.premium_events_is_office() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'Bara kontoret kan koppla Fortnox-fakturor till premietrappan' using errcode = '42501';
  end if;
  if p_contract_id is null or p_effective_from is null or p_annual_value is null or p_annual_value <= 0 then
    raise exception 'Avtal, datum och årspremie krävs';
  end if;
  if coalesce(trim(p_fortnox_number), '') = '' then
    raise exception 'Fortnox-nummer krävs';
  end if;

  perform 1 from public.contracts where id = p_contract_id for update;
  if not found then
    raise exception 'Avtalet hittades inte';
  end if;

  -- Fakturan sparas med numret utan F- (ContractInvoiceImportService)
  v_nr := regexp_replace(trim(p_fortnox_number), '^[Ff]-', '');
  if not exists (
    select 1 from public.invoices i
     where i.contract_id = p_contract_id
       and i.invoice_type = 'contract'
       and i.fortnox_document_number = v_nr
  ) then
    raise exception 'Fortnox-faktura % är inte kopplad till avtalet', v_nr using errcode = '22023';
  end if;

  -- Finns redan en indexering från periodstart görs ingenting (som klienten)
  if exists (
    select 1 from public.contract_premium_events
     where contract_id = p_contract_id and effective_from = p_effective_from and event_type = 'indexation'
  ) then
    return jsonb_build_object('inserted', false, 'reason', 'exists');
  end if;

  insert into public.contract_premium_events (contract_id, effective_from, annual_value, event_type, source, note, created_by)
  values (p_contract_id, p_effective_from, round(p_annual_value), 'indexation', 'index', p_note, p_created_by)
  returning id into v_step_id;

  return jsonb_build_object('inserted', true, 'step_id', v_step_id);
end;
$$;

revoke all on function public.premium_add_fortnox_index_step(uuid, date, numeric, text, text, text) from public, anon;
grant execute on function public.premium_add_fortnox_index_step(uuid, date, numeric, text, text, text) to authenticated, service_role;

-- Den begränsande INSERT-regeln: bara startsteg utan admin. Döps om från
-- premium_events_adjustment_admin (gällde bara adjustment).
do $p$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
             and policyname = 'premium_events_adjustment_admin') then
    alter policy premium_events_adjustment_admin on public.contract_premium_events rename to premium_events_insert_admin;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
                 and policyname = 'premium_events_insert_admin') then
    create policy premium_events_insert_admin on public.contract_premium_events
      as restrictive for insert to authenticated
      with check (event_type = 'start' or (select public.premium_events_is_admin()));
  end if;
end
$p$;

alter policy premium_events_insert_admin on public.contract_premium_events
  with check (event_type = 'start' or (select public.premium_events_is_admin()));

commit;
