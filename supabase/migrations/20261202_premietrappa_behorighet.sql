-- Premietrappan (contract_premium_events): behörighet, steg 1 av 2.
--
-- Beslut (Christian 2026-12-01): bara kontorsroller (admin, koordinator,
-- säljare) läser och skriver trappan, och bara admin lägger korrigeringar och
-- ändrar eller tar bort befintliga steg. Nattjobben påverkas inte.
--
-- Steg 1 (denna fil) går att köra före kodändringen utan att något flöde
-- går sönder:
--   * Kundkonton ute helt (ingen läsning, ingen skrivning).
--   * Tekniker får inte skriva. De läser bara steg på avtal där de själva är
--     avtalsansvarig (contracts.begone_employee_email), alltså avtal de redan
--     ser i contracts. Det krävs för att omplaneringen efter ett avtalstillägg
--     vid ärendeavslut (ContractAdditionService.applyAdditionsForCase ->
--     regenerateForCustomer) inte ska räkna på en tom trappa. Undantaget tas
--     bort i steg 2.
--   * Nya steg av typen 'adjustment' bara admin (ingen annan väg lägger dem).
--   * Ändra och ta bort steg: kontorsroller, som i dag. Kravet på admin kommer
--     i steg 2 (20261202_premietrappa_behorighet_steg2.sql), efter kodändringen.
--   * Två SECURITY DEFINER-funktioner som kodändringen ska använda:
--     premium_add_addition_step (tillägg i trappan, ersätter klientens
--     addAdditionStep) och premium_events_move (flytt av steg när ett avtal
--     ersätter en importrest, ersätter klientens UPDATE av contract_id).
--
-- Service role (cron, signering, api/*) har BYPASSRLS och påverkas inte.
-- SECURITY DEFINER-funktioner ägda av postgres (apply_contract_addition,
-- refresh_contract_annual_value, triggern premium_events_refresh,
-- contract_customer_view, contract_financials) påverkas inte: ägaren äger
-- tabellen och RLS är inte FORCE. Främmande nyckelns ON DELETE CASCADE mot
-- contracts går förbi RLS.

begin;

-- Hjälpfunktioner. SECURITY DEFINER så att policyn inte rekurserar på
-- profiles RLS. Samma regel som contracts_admin_koordinator_update för
-- kontorsroll; admin som AuthContext (role = 'admin' eller is_admin).
create or replace function public.premium_events_is_office()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (
        p.is_admin = true
        or p.is_koordinator = true
        or p.role::text in ('admin', 'koordinator', 'säljare')
      )
  );
$$;

create or replace function public.premium_events_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (p.is_admin = true or p.role::text = 'admin')
  );
$$;

-- Teknikerns läsundantag (bara steg 1): samma villkor som tekniker-grenen i
-- contracts_consolidated_select.
create or replace function public.premium_events_technician_reads(p_contract_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.contracts c
    join public.technicians t on t.email = c.begone_employee_email
    join public.profiles p on p.technician_id = t.id
    where c.id = p_contract_id
      and p.user_id = auth.uid()
  );
$$;

revoke all on function public.premium_events_is_office() from public, anon;
revoke all on function public.premium_events_is_admin() from public, anon;
revoke all on function public.premium_events_technician_reads(uuid) from public, anon;
grant execute on function public.premium_events_is_office() to authenticated, service_role;
grant execute on function public.premium_events_is_admin() to authenticated, service_role;
grant execute on function public.premium_events_technician_reads(uuid) to authenticated, service_role;

-- Tillägg i premietrappan i ett anrop (samma logik som klientens
-- ContractScopeService.addAdditionStep): samma dags tilläggssteg summeras och
-- texten byggs på, annars nytt steg från värdet som gäller vid datumet; senare
-- steg bär vidare höjningen. Kontrollerar själv behörigheten.
create or replace function public.premium_add_addition_step(
  p_contract_id uuid,
  p_add numeric,
  p_note text,
  p_effective_from date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer uuid;
  v_contract_annual numeric;
  v_in_force numeric;
  v_same_id uuid;
  v_same_value numeric;
  v_same_note text;
  v_new numeric;
begin
  if not (public.premium_events_is_office() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'Bara kontoret kan lägga tillägg i premietrappan' using errcode = '42501';
  end if;
  if p_contract_id is null or p_effective_from is null then
    raise exception 'Avtal och datum krävs';
  end if;
  if p_add is null or p_add <= 0 then
    raise exception 'Tillägget måste vara större än noll';
  end if;

  select customer_id, annual_value into v_customer, v_contract_annual
  from public.contracts where id = p_contract_id
  for update;
  if not found then
    raise exception 'Avtalet hittades inte';
  end if;

  -- Värdet som gäller vid datumet: trappan, annars första steget, annars avtalets annual_value
  select e.annual_value into v_in_force
  from public.contract_premium_events e
  where e.contract_id = p_contract_id and e.effective_from <= p_effective_from
  order by e.effective_from desc, e.created_at desc
  limit 1;
  if v_in_force is null then
    select e.annual_value into v_in_force
    from public.contract_premium_events e
    where e.contract_id = p_contract_id
    order by e.effective_from asc, e.created_at asc
    limit 1;
  end if;
  v_in_force := coalesce(v_in_force, v_contract_annual, 0);

  select e.id, e.annual_value, e.note into v_same_id, v_same_value, v_same_note
  from public.contract_premium_events e
  where e.contract_id = p_contract_id and e.effective_from = p_effective_from and e.event_type = 'addition'
  limit 1
  for update;

  if v_same_id is not null then
    v_new := round(v_same_value + p_add, 2);
    update public.contract_premium_events
    set annual_value = v_new,
        note = coalesce(nullif(v_same_note, '') || ' · ', '') || coalesce(p_note, '')
    where id = v_same_id;
  else
    v_new := round(v_in_force + p_add, 2);
    insert into public.contract_premium_events (contract_id, effective_from, annual_value, event_type, source, note)
    values (p_contract_id, p_effective_from, v_new, 'addition', 'tillagg', p_note);
  end if;

  -- Senare steg bär vidare höjningen
  update public.contract_premium_events
  set annual_value = round(annual_value + p_add, 2)
  where contract_id = p_contract_id and effective_from > p_effective_from;

  return jsonb_build_object('new_annual', v_new, 'customer_id', v_customer);
end;
$$;

-- Flytt av trappan när ett nytt avtal ersätter en importrest
-- (ContractScopeService.inheritHistory). Returnerar antal flyttade steg.
create or replace function public.premium_events_move(p_from uuid, p_to uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not (public.premium_events_is_office() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'Bara kontoret kan flytta premietrappan' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from = p_to then
    return 0;
  end if;
  update public.contract_premium_events set contract_id = p_to where contract_id = p_from;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.premium_add_addition_step(uuid, numeric, text, date) from public, anon;
revoke all on function public.premium_events_move(uuid, uuid) from public, anon;
grant execute on function public.premium_add_addition_step(uuid, numeric, text, date) to authenticated, service_role;
grant execute on function public.premium_events_move(uuid, uuid) to authenticated, service_role;

-- Policies. Inget tas bort (Supabase-verktyget nekar DROP): de två befintliga
-- öppna reglerna döps om och får sina villkor ändrade på plats, och kravet på
-- admin för nya korrigeringssteg läggs som en begränsande regel. Kan köras om.
--   premium_events_select        SELECT: kontoret, eller teknikerns egna avtal
--   premium_events_office_write  ALL: kontoret (läsa, lägga, ändra, ta bort)
--   premium_events_adjustment_admin  begränsande, INSERT: adjustment bara admin
do $p$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
             and policyname = 'authenticated_read_premium_events') then
    alter policy authenticated_read_premium_events on public.contract_premium_events rename to premium_events_select;
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
             and policyname = 'authenticated_write_premium_events') then
    alter policy authenticated_write_premium_events on public.contract_premium_events rename to premium_events_office_write;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
                 and policyname = 'premium_events_adjustment_admin') then
    create policy premium_events_adjustment_admin on public.contract_premium_events
      as restrictive for insert to authenticated
      with check (event_type <> 'adjustment' or (select public.premium_events_is_admin()));
  end if;
end
$p$;

alter policy premium_events_select on public.contract_premium_events
  using ((select public.premium_events_is_office()) or public.premium_events_technician_reads(contract_id));

alter policy premium_events_office_write on public.contract_premium_events
  using ((select public.premium_events_is_office()))
  with check ((select public.premium_events_is_office()));

alter table public.contract_premium_events enable row level security;

commit;
