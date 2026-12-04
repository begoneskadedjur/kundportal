-- Avtalskarta 2, etapp 0 (2026-12-04): fem fel som finns oavsett nya kartan.
-- Bara schema och funktioner. Inga befintliga rader ändras här; backfyllnaden
-- av avtal på ärenden och scheman är en egen datakörning (efter Christians ja).
--
-- 1. Obeslutade tilläggsstationer räknas likadant överallt: per år eller per
--    månad, och läge ELLER avtal saknas (samma regel som avtalskartans
--    brickor). Förut räknades bara stationer helt utan avtal, så stationer som
--    fått avtalet från ärendet syntes inte i Kräver åtgärd eller notisklockan.
-- 2. contract_for_unit_unique: enhetens enda levande avtal (eget, via
--    omfattningen eller huvudkontorets covers_all_sites). Flera eller inget = null.
-- 3. Nya ärenden utan avtal får enhetens enda levande avtal (alla vägar:
--    Skapa ärende, scheman, nattjobbet, rondering och egenkontroll).
-- 4. trg_station_avtal_fran_arende körs som SECURITY DEFINER (teknikerns RLS
--    kunde tyst ge null) och faller tillbaka på enhetens enda avtal för tillägg.

-- ---------------------------------------------------------------------------
-- 2. Enhetens enda levande avtal
create or replace function public.contract_for_unit_unique(p_unit_id uuid)
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  with kandidater as (
    select c.id
    from contracts c
    where c.type = 'contract' and public.contract_is_live(c, (now() at time zone 'Europe/Stockholm')::date)
      and (
        c.customer_id = p_unit_id
        or exists (
          select 1 from contract_sites cs
          where cs.contract_id = c.id and cs.customer_id = p_unit_id
            and (cs.active_from is null or cs.active_from <= (now() at time zone 'Europe/Stockholm')::date)
            and (cs.active_to is null or cs.active_to >= (now() at time zone 'Europe/Stockholm')::date)
        )
        or (c.covers_all_sites = true and c.customer_id = (select parent_customer_id from customers where id = p_unit_id))
      )
  )
  select case when (select count(*) from kandidater) = 1 then (select id from kandidater) end;
$$;

comment on function public.contract_for_unit_unique(uuid) is
  'Kundradens/enhetens enda levande avtal (eget, omfattning eller huvudkontorets covers_all_sites). Null när det finns inget eller flera.';

revoke all on function public.contract_for_unit_unique(uuid) from public;
grant execute on function public.contract_for_unit_unique(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Nya ärenden får avtalet från enheten
create or replace function public.trg_cases_contract_from_unit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.contract_id is null and new.customer_id is not null then
    begin
      new.contract_id := public.contract_for_unit_unique(new.customer_id);
    exception when others then
      raise warning 'trg_cases_contract_from_unit: avtalet kunde inte sättas: %', sqlerrm;
    end;
  end if;
  return new;
end $$;

create or replace trigger b_cases_contract_from_unit
  before insert on public.cases
  for each row execute function public.trg_cases_contract_from_unit();

-- ---------------------------------------------------------------------------
-- 4. Stationens avtal från ärendet, säker och med reserv
create or replace function public.trg_station_avtal_fran_arende()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_contract uuid;
  v_unit uuid;
begin
  begin
    if new.placed_case_id is not null then
      select k.id into v_contract
      from cases c
      join contracts k on k.id = c.contract_id
      where c.id = new.placed_case_id
        and k.type = 'contract'
        and k.status in ('signed', 'active')
        and k.terminated_at is null;
    end if;

    if tg_table_name = 'equipment_placements' then
      if v_contract is not null then
        new.contract_id := v_contract;
      end if;
      v_contract := coalesce(v_contract, new.contract_id);
    end if;

    if tg_table_name = 'indoor_stations' then
      select fp.customer_id into v_unit from floor_plans fp where fp.id = new.floor_plan_id;
    else
      v_unit := new.customer_id;
    end if;

    -- Reserv: ärendet saknar avtal men enheten har exakt ett levande avtal
    if coalesce(new.is_addon, false) and new.addon_contract_id is null and v_contract is null and v_unit is not null then
      v_contract := public.contract_for_unit_unique(v_unit);
    end if;

    if coalesce(new.is_addon, false) and new.addon_contract_id is null and v_contract is not null then
      new.addon_contract_id := v_contract;
      if new.addon_unit_price_annual is null and new.station_type_id is not null and v_unit is not null then
        new.addon_unit_price_annual := public.addon_annual_price_for_type(new.station_type_id, v_unit, v_contract);
      end if;
    end if;
  exception when others then
    raise warning 'trg_station_avtal_fran_arende: avtalet kunde inte sättas: %', sqlerrm;
  end;
  return new;
end
$function$;

-- ---------------------------------------------------------------------------
-- 1a. Sammanställningen bakom Kräver åtgärd och notisklockan
create or replace function public.addon_pending_summary()
returns table(root_customer_id uuid, organization_id uuid, company_name text, stations integer, units integer, contracts integer, annual_kr numeric, first_marked_at timestamp with time zone)
language sql
stable
as $function$
  with st as (
    select e.id, e.customer_id as unit_id, e.station_type_id, e.addon_marked_at, e.addon_contract_id as own_cid
    from public.equipment_placements e
    where e.is_addon and e.addon_billing_model in ('per_year', 'per_month')
      and (e.addon_contract_id is null or e.addon_contract_mode is null)
      and coalesce(e.status, 'active') <> 'removed'
    union all
    select i.id, fp.customer_id, i.station_type_id, i.addon_marked_at, i.addon_contract_id
    from public.indoor_stations i
    join public.floor_plans fp on fp.id = i.floor_plan_id
    where i.is_addon and i.addon_billing_model in ('per_year', 'per_month')
      and (i.addon_contract_id is null or i.addon_contract_mode is null)
      and coalesce(i.status, 'active') <> 'removed'
  ),
  unit as (
    select st.*, coalesce(c.parent_customer_id, c.id) as root_id
    from st join public.customers c on c.id = st.unit_id
  ),
  covered as (
    select u.id as station_id, u.unit_id, u.root_id, u.station_type_id, u.addon_marked_at,
      coalesce(u.own_cid, (
        select ct.id from public.contracts ct
        where ct.status = 'active'
          and (
            ct.id in (
              select cs.contract_id from public.contract_sites cs
              where cs.customer_id = u.unit_id and (cs.active_to is null or cs.active_to >= current_date)
            )
            or ct.customer_id = u.unit_id
            or (ct.customer_id = u.root_id and ct.covers_all_sites)
          )
        order by ct.created_at
        limit 1
      )) as contract_id
    from unit u
  )
  select
    cv.root_id,
    r.organization_id,
    r.company_name,
    count(*)::integer,
    count(distinct cv.unit_id)::integer,
    count(distinct cv.contract_id)::integer,
    coalesce(sum(coalesce(public.addon_annual_price_for_type(cv.station_type_id, cv.unit_id, cv.contract_id), 0)), 0),
    min(cv.addon_marked_at)
  from covered cv
  join public.customers r on r.id = cv.root_id
  where cv.contract_id is not null
  group by cv.root_id, r.organization_id, r.company_name
$function$;

-- 1b. Arbetslistans "Tilläggsstationer som väntar på beslut" (1c i
-- contract_work_items_internal): samma urval. Funktionen är stor, så bara de
-- berörda raderna byts ut i den definition som ligger i databasen. Avbryts om
-- någon rad inte hittas, så att inget ändras halvvägs.
do $patch$
declare
  d text := pg_get_functiondef('public.contract_work_items_internal(uuid)'::regprocedure);
  old_out constant text := 'select e.id, e.customer_id as uid, e.station_type_id, e.addon_marked_at
    from equipment_placements e
    where e.is_addon and e.addon_contract_id is null and coalesce(e.status, ''active'') <> ''removed''';
  new_out constant text := 'select e.id, e.customer_id as uid, e.station_type_id, e.addon_marked_at, e.addon_contract_id as own_cid
    from equipment_placements e
    where e.is_addon and e.addon_billing_model in (''per_year'', ''per_month'')
      and (e.addon_contract_id is null or e.addon_contract_mode is null) and coalesce(e.status, ''active'') <> ''removed''';
  old_in constant text := 'select i.id, fp.customer_id, i.station_type_id, i.addon_marked_at
    from indoor_stations i join floor_plans fp on fp.id = i.floor_plan_id
    where i.is_addon and i.addon_contract_id is null and coalesce(i.status, ''active'') <> ''removed''';
  new_in constant text := 'select i.id, fp.customer_id, i.station_type_id, i.addon_marked_at, i.addon_contract_id
    from indoor_stations i join floor_plans fp on fp.id = i.floor_plan_id
    where i.is_addon and i.addon_billing_model in (''per_year'', ''per_month'')
      and (i.addon_contract_id is null or i.addon_contract_mode is null) and coalesce(i.status, ''active'') <> ''removed''';
  old_cv constant text := 'select u.*, (
      select ct.id from contracts ct';
  new_cv constant text := 'select u.*, coalesce(u.own_cid, (
      select ct.id from contracts ct';
  old_cid constant text := '      order by ct.created_at
      limit 1
    ) as cid';
  new_cid constant text := '      order by ct.created_at
      limit 1
    )) as cid';
begin
  if position(new_out in d) > 0 then
    raise notice 'contract_work_items_internal är redan uppdaterad';
    return;
  end if;
  if position(old_out in d) = 0 or position(old_in in d) = 0 or position(old_cv in d) = 0 or position(old_cid in d) = 0 then
    raise exception 'contract_work_items_internal: hittade inte raderna som ska bytas, inget ändrat';
  end if;
  d := replace(d, old_out, new_out);
  d := replace(d, old_in, new_in);
  d := replace(d, old_cv, new_cv);
  d := replace(d, old_cid, new_cid);
  execute d;
end
$patch$;
