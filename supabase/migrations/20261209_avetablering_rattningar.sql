-- Avetablering, rättningar efter klicktestet 2026-12-09 (docs/avetablering/PLAN.md).
-- Bara create or replace, inga DROP eller DELETE. Inga befintliga rader ändras här
-- (rättningen av gamla rader ligger i supabase/scripts/avetablering_addon_removed_on.sql
-- och körs efter ja).
--
-- 1. addon_station_dates: addon_removed_on sätts bara på tilläggsstationer.
--    Förut fick även avtalsstationer datumet när de hämtades upp.
-- 2. decommission_set_station_status: upphämtaren sparas även inomhus.
--    indoor_stations.status_updated_by har FK mot profiles(id), så profilens id
--    sparas där (utomhus sparas teknikerns id som förut).

create or replace function public.addon_station_dates()
returns trigger
language plpgsql
as $function$
declare v_today date := (now() at time zone 'Europe/Stockholm')::date;
begin
  if coalesce(new.is_addon, false) and new.addon_effective_from is null then
    new.addon_effective_from := coalesce((coalesce(new.addon_marked_at, new.placed_at, now()) at time zone 'Europe/Stockholm')::date, v_today);
  end if;
  if coalesce(new.is_addon, false) and new.status = 'removed' and (tg_op = 'INSERT' or old.status is distinct from 'removed') and new.addon_removed_on is null then
    new.addon_removed_on := v_today;
  elsif new.status <> 'removed' and new.addon_removed_on is not null then
    new.addon_removed_on := null;
  end if;
  return new;
end; $function$;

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
  v_profile_id uuid;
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
    select p.id as profile_id, p.role::text as role, coalesce(p.is_admin, false) as is_admin,
           coalesce(p.is_koordinator, false) as is_koordinator, p.technician_id
      into v_profile
      from profiles p where p.user_id = auth.uid();
    v_office := coalesce(v_profile.is_admin, false) or coalesce(v_profile.is_koordinator, false)
      or v_profile.role in ('admin', 'koordinator');
    v_tech := v_profile.technician_id;
    v_profile_id := v_profile.profile_id;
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
       set status = p_status, status_updated_at = now(), status_updated_by = v_profile_id, updated_at = now()
     where id = p_station_id;
  else
    update equipment_placements
       set status = p_status, status_updated_at = now(), status_updated_by = v_tech
     where id = p_station_id;
  end if;

  return jsonb_build_object('station_id', p_station_id, 'status', p_status, 'is_addon', v_is_addon);
end $$;
grant execute on function public.decommission_set_station_status(uuid, uuid, boolean, text) to authenticated, service_role;
