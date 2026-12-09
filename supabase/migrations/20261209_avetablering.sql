-- 20261209_avetablering.sql
-- Avetablering (docs/avetablering/PLAN.md). Nya schemaobjekt, inga ändrade rader.
--
-- 1. contracts.decommission_fee: Avetableringsavgift som anges för hand (0 kr som standard).
-- 2. cases.decommission_scope: vad ett avetableringsärende omfattar (avtalsstationer och/eller tillägg).
-- 3. contract_terminations (utan FK, så att den aldrig hindrar att en kund rensas): journal per uppsägning. Allt uppsägningen ändrar sparas med värdet före,
--    så att Ångra återställer exakt det som ändrades och inget annat.
-- 4. decommission_set_station_status: teknikerns upphämtning i ett avetableringsärende.
-- 5. Spärr: tekniker kan inte hämta upp avtalsstationer utanför ett avetableringsärende.

-- 1 ---------------------------------------------------------------------------
alter table public.contracts
  add column if not exists decommission_fee numeric not null default 0;
comment on column public.contracts.decommission_fee is
  'Avetableringsavgift i kr exkl. moms. Läggs på avetableringsärendet som tjänst 133. 0 = gratis.';

-- 2 ---------------------------------------------------------------------------
alter table public.cases
  add column if not exists decommission_scope jsonb;
comment on column public.cases.decommission_scope is
  'Bara för service_type = decommission: {termination_id, contract_id, last_day, includes_contract_stations, addon_station_ids[{id,indoor}], conflict_free}.';

-- 3 ---------------------------------------------------------------------------
create table if not exists public.contract_terminations (
  id uuid primary key default gen_random_uuid(),
  scope_kind text not null check (scope_kind in ('contract', 'organization', 'site')),
  contract_id uuid,
  customer_id uuid,
  site_customer_id uuid,
  last_day date not null,
  reason text,
  plan jsonb not null default '{}'::jsonb,
  journal jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  undone_at timestamptz,
  undone_by uuid,
  undone_by_name text
);
create index if not exists contract_terminations_contract_idx on public.contract_terminations (contract_id) where undone_at is null;
create index if not exists contract_terminations_customer_idx on public.contract_terminations (customer_id) where undone_at is null;
create index if not exists contract_terminations_open_idx on public.contract_terminations (last_day) where undone_at is null;

alter table public.contract_terminations enable row level security;

create or replace function public.contract_terminations_is_office()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (p.is_admin = true or p.is_koordinator = true or p.role::text in ('admin', 'koordinator'))
  )
$$;
grant execute on function public.contract_terminations_is_office() to authenticated, service_role;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'contract_terminations' and policyname = 'office_read_contract_terminations') then
    create policy office_read_contract_terminations on public.contract_terminations
      for select to authenticated using (public.contract_terminations_is_office());
  end if;
end $$;
-- Skrivs bara av serverfunktionen (service role).

-- 4 ---------------------------------------------------------------------------
-- Teknikerns upphämtning i ett avetableringsärende. Kontrollerar att ärendet är
-- en öppen avetablering, att anroparen är kontoret eller tekniker på ärendet,
-- att stationen hör till ärendets kund och ingår i ärendet. Status 'removed'
-- (upphämtad) eller 'missing' (saknas). Historiken rörs inte.
create or replace function public.decommission_set_station_status(
  p_case_id uuid,
  p_station_id uuid,
  p_indoor boolean,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_case record;
  v_profile record;
  v_office boolean := false;
  v_tech uuid;
  v_station_customer uuid;
  v_is_addon boolean;
  v_scope jsonb;
  v_included boolean;
begin
  if p_status not in ('removed', 'missing') then
    raise exception 'Ogiltig status: %', p_status using errcode = '22023';
  end if;

  select id, customer_id, service_type, status, decommission_scope,
         primary_technician_id, secondary_technician_id, tertiary_technician_id
    into v_case
    from cases where id = p_case_id;
  if not found or v_case.service_type is distinct from 'decommission' then
    raise exception 'Ärendet är ingen avetablering' using errcode = '42501';
  end if;
  if v_case.status in ('Avslutat', 'Borttaget') then
    raise exception 'Avetableringen är redan %', lower(v_case.status) using errcode = '42501';
  end if;

  if auth.uid() is not null then
    select p.role::text as role, coalesce(p.is_admin, false) as is_admin,
           coalesce(p.is_koordinator, false) as is_koordinator, p.technician_id
      into v_profile
      from profiles p where p.user_id = auth.uid();
    v_office := coalesce(v_profile.is_admin, false) or coalesce(v_profile.is_koordinator, false)
      or v_profile.role in ('admin', 'koordinator');
    v_tech := v_profile.technician_id;
    if not v_office and (v_tech is null or v_tech not in (
      coalesce(v_case.primary_technician_id, '00000000-0000-0000-0000-000000000000'::uuid),
      coalesce(v_case.secondary_technician_id, '00000000-0000-0000-0000-000000000000'::uuid),
      coalesce(v_case.tertiary_technician_id, '00000000-0000-0000-0000-000000000000'::uuid))) then
      raise exception 'Bara teknikern på avetableringen eller kontoret kan hämta upp stationerna' using errcode = '42501';
    end if;
  end if;

  if coalesce(p_indoor, false) then
    select fp.customer_id, coalesce(s.is_addon, false) into v_station_customer, v_is_addon
      from indoor_stations s join floor_plans fp on fp.id = s.floor_plan_id
     where s.id = p_station_id;
  else
    select e.customer_id, coalesce(e.is_addon, false) into v_station_customer, v_is_addon
      from equipment_placements e where e.id = p_station_id;
  end if;
  if v_station_customer is null or v_station_customer <> v_case.customer_id then
    raise exception 'Stationen hör inte till avetableringens kund' using errcode = '42501';
  end if;

  v_scope := coalesce(v_case.decommission_scope, '{}'::jsonb);
  if v_is_addon then
    v_included := exists (
      select 1 from jsonb_array_elements(coalesce(v_scope -> 'addon_station_ids', '[]'::jsonb)) a
       where a ->> 'id' = p_station_id::text
    );
  else
    v_included := coalesce((v_scope ->> 'includes_contract_stations')::boolean, false);
  end if;
  if not v_included then
    raise exception 'Stationen ingår inte i avetableringen. Tillägg löper utanför avtalet.' using errcode = '42501';
  end if;

  perform set_config('begone.avetablering', 'on', true);
  if coalesce(p_indoor, false) then
    update indoor_stations
       set status = p_status, status_updated_at = now(), status_updated_by = null, updated_at = now()
     where id = p_station_id;
  else
    update equipment_placements
       set status = p_status, status_updated_at = now(), status_updated_by = v_tech
     where id = p_station_id;
  end if;

  return jsonb_build_object('station_id', p_station_id, 'status', p_status, 'is_addon', v_is_addon);
end $$;
grant execute on function public.decommission_set_station_status(uuid, uuid, boolean, text) to authenticated, service_role;

-- 5 ---------------------------------------------------------------------------
-- Tekniker hämtar inte upp avtalsstationer (Kontakta kontoret), utom i ett
-- avetableringsärende via funktionen ovan. Kontoret och service role berörs inte.
create or replace function public.guard_contract_station_pickup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role text;
  v_office boolean;
begin
  if new.status is distinct from 'removed' or old.status = 'removed' then
    return new;
  end if;
  if coalesce(new.is_addon, false) then
    return new;
  end if;
  if coalesce(current_setting('begone.avetablering', true), '') = 'on' then
    return new;
  end if;
  if auth.uid() is null then
    return new;
  end if;
  select p.role::text,
         coalesce(p.is_admin, false) or coalesce(p.is_koordinator, false) or p.role::text in ('admin', 'koordinator')
    into v_role, v_office
    from profiles p where p.user_id = auth.uid();
  if v_role = 'technician' and not coalesce(v_office, false) then
    raise exception 'Avtalsstationer hämtas upp i ett avetableringsärende. Kontakta kontoret om stationen ska bort.'
      using errcode = '42501';
  end if;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'guard_contract_station_pickup' and tgrelid = 'public.equipment_placements'::regclass) then
    create trigger guard_contract_station_pickup
      before update of status on public.equipment_placements
      for each row execute function public.guard_contract_station_pickup();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'guard_contract_station_pickup' and tgrelid = 'public.indoor_stations'::regclass) then
    create trigger guard_contract_station_pickup
      before update of status on public.indoor_stations
      for each row execute function public.guard_contract_station_pickup();
  end if;
end $$;
