-- 20261217_tillagg_beslutas_per_avtal.sql
-- Alternativ B (godkänt av Christian 2026-12-17): "Tilläggsstationer beslutas"
-- per avtal, av kontoret varje gång eller direkt som tillägg utöver avtalet
-- när ärendet stängs.
--
-- 1. contracts.addon_decision_mode: 'office' | 'direct' | null (förval).
--    Förvalet (addon_decision_mode_effective): direkt för avtal utan premie
--    (annual_value saknas eller 0, t.ex. Avropsavtal), av kontoret för avtal
--    med premie. Ett avtal med premie blir bara direkt när någon uttryckligen
--    valt det. Samma regel i klienten: src/shared/addonAutoDecision.ts.
-- 2. contract_set_addon_decision_mode: ändras bara av can_approve_invoices,
--    loggas i contract_events.
-- 3. addon_auto_decide_case(case, dry_run): beslutar ärendets obeslutade
--    tilläggsstationer (per år/månad) som tillägg utöver avtalet, samma
--    skrivningar som kontorets beslut (ContractScopeService.addAddonStationsSeparate):
--    stationerna får läget separate, avtalet och årspriset ur prislistan
--    (addon_annual_price_for_type utan avtal, samma pris som beslutsrutan
--    förväljer), § 6-raderna synkas (sync_addon_period_lines, en gång per
--    enhet utan pris så att varje stationstyp får sitt pris) och händelsen
--    loggas. Arbetstiden rörs inte. Pro rata på ärendet görs inte: ärendet är
--    stängt, perioden från utsättningen tas av glappfakturan som api-lagret
--    skapar direkt efteråt (api/_lib/addonAutoDecision.ts).
--    Allt eller inget per enhet och avtal (undertransaktion). Hoppar över
--    (stationerna står kvar för kontoret): ärendet inte stängt, avtalet
--    oklart eller saknas, avtalet beslutas av kontoret, pris saknas, fel.
-- 4. addon_auto_decide_candidates(days): stängda ärenden med obeslutade
--    tilläggsstationer, för cronen addon-auto-decide (fallback).
--
-- Inget körs automatiskt av migrationen: funktionerna anropas av
-- api/addon-auto-decide.ts och api/cron/addon-auto-decide.ts (service role).

alter table public.contracts
  add column if not exists addon_decision_mode text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contracts_addon_decision_mode_check') then
    alter table public.contracts
      add constraint contracts_addon_decision_mode_check check (addon_decision_mode is null or addon_decision_mode in ('office', 'direct'));
  end if;
end $$;

comment on column public.contracts.addon_decision_mode is
  'Tilläggsstationer beslutas: office = av kontoret varje gång, direct = direkt som tillägg utöver avtalet när ärendet stängs, null = förval (direkt utan premie, annars kontoret).';

-- Belopp på svenska: 1 147 / 1 260,84
create or replace function public.addon_auto_kr(p numeric)
returns text
language sql
immutable
as $$
  select replace(replace(rtrim(rtrim(to_char(round(coalesce(p, 0), 2), 'FM999G999G999G990D00'), '0'), '.'), ',', ' '), '.', ',')
$$;

create or replace function public.addon_decision_mode_effective(p_contract_id uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when c.addon_decision_mode in ('office', 'direct') then c.addon_decision_mode
    when coalesce(c.annual_value, 0) > 0 then 'office'
    else 'direct'
  end
  from contracts c
  where c.id = p_contract_id
$$;

create or replace function public.contract_set_addon_decision_mode(p_contract_id uuid, p_mode text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_profile record;
  v_before text;
  v_after text;
  v_label text;
begin
  select p.id, p.display_name, p.email into v_profile
  from profiles p
  where p.user_id = auth.uid() and p.is_active and p.can_approve_invoices;
  if v_profile.id is null then
    raise exception 'Bara faktureringsansvariga kan ändra hur tilläggsstationer beslutas';
  end if;
  if p_mode is not null and p_mode not in ('office', 'direct') then
    raise exception 'Okänt läge: %', p_mode;
  end if;
  select addon_decision_mode_effective(id) into v_before from contracts where id = p_contract_id;
  if not found then
    raise exception 'Avtalet finns inte';
  end if;
  update contracts set addon_decision_mode = p_mode where id = p_contract_id;
  v_after := addon_decision_mode_effective(p_contract_id);
  v_label := case v_after when 'direct' then 'direkt som tillägg utöver avtalet, när ärendet stängs' else 'av kontoret, varje gång' end;
  insert into contract_events (contract_id, event_type, title, detail, metadata, created_by, created_by_name)
  values (
    p_contract_id,
    'billing',
    'Tilläggsstationer beslutas ' || v_label,
    case when p_mode is null then 'Förvalet för avtalet (direkt utan premie, annars av kontoret)' else 'Valt för avtalet' end
      || case when v_before is distinct from v_after then ', ändrat från ' || case v_before when 'direct' then 'direkt' else 'av kontoret' end else '' end,
    jsonb_build_object('addon_decision_mode', p_mode, 'effective', v_after, 'effective_before', v_before),
    auth.uid(),
    coalesce(v_profile.display_name, v_profile.email)
  );
  return jsonb_build_object('ok', true, 'mode', p_mode, 'effective', v_after);
end;
$$;

create or replace function public.addon_auto_decide_case(p_case_id uuid, p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_case record;
  u record;
  b record;
  v_unit_name text;
  v_parent uuid;
  v_cids uuid[];
  v_own uuid[];
  v_cid uuid;
  v_mode text;
  v_price numeric;
  v_service_id uuid;
  v_base_price numeric;
  v_bricks jsonb;
  v_missing jsonb;
  v_annual numeric;
  v_sync jsonb;
  v_out jsonb := '[]'::jsonb;
  v_decided uuid[] := '{}';
  v_entry jsonb;
begin
  if auth.role() is distinct from 'service_role' and auth.uid() is not null then
    raise exception 'Behörighet saknas';
  end if;

  select c.id, c.case_number, c.status, c.contract_id into v_case from cases c where c.id = p_case_id;
  if v_case.id is null then
    return jsonb_build_object('ok', false, 'reason', 'case_missing', 'groups', '[]'::jsonb, 'decided_contract_ids', '[]'::jsonb);
  end if;
  if v_case.status is distinct from 'Avslutat' then
    return jsonb_build_object('ok', true, 'reason', 'case_open', 'case_number', v_case.case_number, 'groups', '[]'::jsonb, 'decided_contract_ids', '[]'::jsonb);
  end if;

  select id, base_price into v_service_id, v_base_price
  from services where used_for_addon_stations_annual = true and is_active = true limit 1;

  -- En grupp per enhet: ärendets obeslutade tilläggsstationer per år/månad
  for u in
    with st as (
      select 'outdoor'::text as kind, e.id, e.customer_id as unit_id, e.station_type_id, e.addon_billing_model as model, e.addon_contract_id
      from equipment_placements e
      where e.placed_case_id = p_case_id and e.is_addon and e.status = 'active'
        and e.addon_billing_model in ('per_year', 'per_month')
        and (e.addon_contract_mode is null or e.addon_contract_id is null)
      union all
      select 'indoor', i.id, fp.customer_id, i.station_type_id, i.addon_billing_model, i.addon_contract_id
      from indoor_stations i join floor_plans fp on fp.id = i.floor_plan_id
      where i.placed_case_id = p_case_id and i.is_addon and i.status = 'active'
        and i.addon_billing_model in ('per_year', 'per_month')
        and (i.addon_contract_mode is null or i.addon_contract_id is null)
    )
    select st.unit_id,
           count(*)::int as stations,
           coalesce(array_agg(distinct st.addon_contract_id) filter (where st.addon_contract_id is not null), '{}') as own_cids
    from st group by st.unit_id order by st.unit_id
  loop
    select coalesce(cu.site_name, cu.company_name), cu.parent_customer_id into v_unit_name, v_parent
    from customers cu where cu.id = u.unit_id;
    v_unit_name := coalesce(v_unit_name, 'Enhet');
    v_own := u.own_cids;

    -- Avtalet: levande avtal vars omfattning enheten ligger i
    select coalesce(array_agg(c.id order by c.created_at), '{}') into v_cids
    from contracts c
    where c.type = 'contract' and c.status in ('signed', 'active') and not addon_contract_has_ended(c.id)
      and (c.customer_id = u.unit_id
        or exists (select 1 from contract_sites cs where cs.contract_id = c.id and cs.customer_id = u.unit_id
                   and (cs.active_to is null or cs.active_to >= v_today) and (cs.active_from is null or cs.active_from <= v_today))
        or (c.covers_all_sites = true and v_parent is not null and c.customer_id = v_parent));

    v_cid := null;
    if cardinality(v_own) > 1 then
      v_cid := null;
    elsif cardinality(v_own) = 1 then
      v_cid := case when v_own[1] = any(v_cids) then v_own[1] end;
    elsif v_case.contract_id is not null and v_case.contract_id = any(v_cids) then
      v_cid := v_case.contract_id;
    elsif cardinality(v_cids) = 1 then
      v_cid := v_cids[1];
    end if;

    if v_cid is null then
      v_out := v_out || jsonb_build_object('unit_id', u.unit_id, 'unit_name', v_unit_name, 'stations', u.stations, 'status', 'skipped',
        'reason', case when cardinality(v_cids) = 0 and cardinality(v_own) = 0 then 'no_contract' else 'contract_unclear' end);
      continue;
    end if;

    v_mode := addon_decision_mode_effective(v_cid);
    if v_mode is distinct from 'direct' then
      v_out := v_out || jsonb_build_object('unit_id', u.unit_id, 'unit_name', v_unit_name, 'contract_id', v_cid, 'stations', u.stations,
        'status', 'skipped', 'reason', 'office');
      continue;
    end if;

    -- Brickorna (stationstyp + modell) med pris ur prislistan
    v_bricks := '[]'::jsonb;
    v_missing := '[]'::jsonb;
    v_annual := 0;
    for b in
      with st as (
        select e.id, 'outdoor'::text as kind, e.station_type_id, e.addon_billing_model as model
        from equipment_placements e
        where e.placed_case_id = p_case_id and e.customer_id = u.unit_id and e.is_addon and e.status = 'active'
          and e.addon_billing_model in ('per_year', 'per_month') and (e.addon_contract_mode is null or e.addon_contract_id is null)
        union all
        select i.id, 'indoor', i.station_type_id, i.addon_billing_model
        from indoor_stations i join floor_plans fp on fp.id = i.floor_plan_id
        where i.placed_case_id = p_case_id and fp.customer_id = u.unit_id and i.is_addon and i.status = 'active'
          and i.addon_billing_model in ('per_year', 'per_month') and (i.addon_contract_mode is null or i.addon_contract_id is null)
      )
      select st.station_type_id, st.model, count(*)::int as n,
             coalesce(array_agg(st.id) filter (where st.kind = 'outdoor'), '{}') as outdoor_ids,
             coalesce(array_agg(st.id) filter (where st.kind = 'indoor'), '{}') as indoor_ids,
             coalesce((select t.name from station_types t where t.id = st.station_type_id), 'Station') as type_name
      from st group by st.station_type_id, st.model
      order by 6, st.model
    loop
      if b.station_type_id is not null then
        v_price := addon_annual_price_for_type(b.station_type_id, u.unit_id, null);
      elsif v_service_id is not null then
        v_price := coalesce(addon_service_price(v_service_id, u.unit_id, null), v_base_price);
      else
        v_price := null;
      end if;
      if v_price is null or v_price <= 0 then
        v_missing := v_missing || jsonb_build_object('station_type', b.type_name, 'model', b.model, 'count', b.n);
      end if;
      v_bricks := v_bricks || jsonb_build_object(
        'station_type_id', b.station_type_id, 'station_type', b.type_name, 'model', b.model, 'count', b.n,
        'outdoor_ids', to_jsonb(b.outdoor_ids), 'indoor_ids', to_jsonb(b.indoor_ids), 'unit_price_annual', v_price);
      v_annual := v_annual + coalesce(v_price, 0) * b.n;
    end loop;

    if jsonb_array_length(v_missing) > 0 then
      v_out := v_out || jsonb_build_object('unit_id', u.unit_id, 'unit_name', v_unit_name, 'contract_id', v_cid, 'stations', u.stations,
        'status', 'skipped', 'reason', 'price_missing', 'price_missing', v_missing);
      continue;
    end if;

    v_entry := jsonb_build_object('unit_id', u.unit_id, 'unit_name', v_unit_name, 'contract_id', v_cid, 'stations', u.stations,
      'annual_kr', round(v_annual, 2), 'bricks', v_bricks);

    if p_dry_run then
      v_out := v_out || (v_entry || jsonb_build_object('status', 'would_decide'));
      continue;
    end if;

    -- Allt eller inget per enhet och avtal
    begin
      for b in select * from jsonb_to_recordset(v_bricks) as x(station_type_id uuid, station_type text, model text, count int, outdoor_ids uuid[], indoor_ids uuid[], unit_price_annual numeric)
      loop
        if cardinality(b.outdoor_ids) > 0 then
          update equipment_placements
          set addon_contract_mode = 'separate', addon_contract_id = v_cid, addon_unit_price_annual = b.unit_price_annual
          where id = any(b.outdoor_ids) and (addon_contract_mode is null or addon_contract_id is null);
        end if;
        if cardinality(b.indoor_ids) > 0 then
          update indoor_stations
          set addon_contract_mode = 'separate', addon_contract_id = v_cid, addon_unit_price_annual = b.unit_price_annual
          where id = any(b.indoor_ids) and (addon_contract_mode is null or addon_contract_id is null);
        end if;
        insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
        values (
          v_cid, 'billing',
          'Tilläggsstationer utöver avtalet: ' || b.count || ' st ' || b.station_type || ' på ' || v_unit_name,
          case when b.model = 'per_month' then 'Per månad' else 'Per år' end || ' · ' || addon_auto_kr(b.unit_price_annual)
            || ' kr/år per station · egna fakturor, antal vid varje debitering',
          jsonb_build_object('auto', true, 'case_id', p_case_id),
          'Systemet'
        );
      end loop;
      -- § 6-raderna en gång för enheten, utan pris: varje rad får sina
      -- stationers årspris (ett pris per anrop sätter samma pris på enhetens
      -- alla stationstyper)
      v_sync := sync_addon_period_lines(u.unit_id, v_cid, null);
      if coalesce((v_sync ->> 'ok')::boolean, false) is not true then
        raise exception 'Synken av § 6-raden gick inte: %', coalesce(v_sync ->> 'reason', v_sync::text);
      end if;
      insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
      values (
        v_cid, 'billing',
        'Automatiskt beslut enligt avtalet',
        u.stations || ' st tilläggsstationer på ' || v_unit_name || ' som tillägg utöver avtalet, '
          || addon_auto_kr(v_annual) || ' kr per år. Ärende ' || coalesce(v_case.case_number, '') || ' stängdes.'
          || ' Pris ur prislistan, arbetstiden för att hantera tilläggen oförändrad.',
        jsonb_build_object('auto', true, 'case_id', p_case_id, 'case_number', v_case.case_number, 'unit_id', u.unit_id,
          'annual_kr', round(v_annual, 2), 'bricks', v_bricks),
        'Systemet'
      );
      v_out := v_out || (v_entry || jsonb_build_object('status', 'decided'));
      if not (v_cid = any(v_decided)) then
        v_decided := v_decided || v_cid;
      end if;
    exception when others then
      v_out := v_out || (v_entry || jsonb_build_object('status', 'skipped', 'reason', 'error', 'message', sqlerrm));
    end;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'case_number', v_case.case_number,
    'dry_run', p_dry_run,
    'groups', v_out,
    'decided_contract_ids', to_jsonb(v_decided)
  );
end;
$$;

create or replace function public.addon_auto_decide_candidates(p_days int default 14)
returns table (case_id uuid, case_number text, stations int)
language sql
stable
security definer
set search_path to 'public'
as $$
  with st as (
    select e.placed_case_id as cid from equipment_placements e
    where e.placed_case_id is not null and e.is_addon and e.status = 'active'
      and e.addon_billing_model in ('per_year', 'per_month')
      and (e.addon_contract_mode is null or e.addon_contract_id is null)
    union all
    select i.placed_case_id from indoor_stations i
    where i.placed_case_id is not null and i.is_addon and i.status = 'active'
      and i.addon_billing_model in ('per_year', 'per_month')
      and (i.addon_contract_mode is null or i.addon_contract_id is null)
  )
  select c.id, c.case_number::text, count(*)::int
  from st join cases c on c.id = st.cid
  where c.status = 'Avslutat'
    and coalesce(c.completed_date, c.updated_at) >= now() - make_interval(days => greatest(coalesce(p_days, 14), 1))
  group by c.id, c.case_number
  order by min(coalesce(c.completed_date, c.updated_at))
$$;

revoke all on function public.addon_auto_decide_case(uuid, boolean) from public, anon, authenticated;
revoke all on function public.addon_auto_decide_candidates(int) from public, anon, authenticated;
grant execute on function public.addon_auto_decide_case(uuid, boolean) to service_role;
grant execute on function public.addon_auto_decide_candidates(int) to service_role;
revoke all on function public.contract_set_addon_decision_mode(uuid, text) from public, anon;
grant execute on function public.contract_set_addon_decision_mode(uuid, text) to authenticated, service_role;
grant execute on function public.addon_decision_mode_effective(uuid) to authenticated, service_role;
