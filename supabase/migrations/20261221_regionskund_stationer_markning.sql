-- Regionskund (Lomma kommun m.fl.): stationer, tilläggsrader och märkning.
-- 1. Station som byter kundrad (customer_id / floor_plan_id) synkar
--    tilläggsraderna för både gamla och nya raden.
-- 2. Automatisk regiontilldelning för utomhusstationer hos regionskunder
--    (egen point-in-polygon, PostGIS finns inte).
-- 3. Märkningsordning: enhet, region, avtal, huvudkund.
-- 4. apply_contract_addition utan avtal för en enhet bokar på avtalet eller HK.

-- ─── 2. Point-in-polygon (ray casting, even-odd) ───────────────────────────
-- GeoJSON-koordinater är [lng, lat]. Polygon och MultiPolygon; hål räknas
-- rätt eftersom alla ringar i en polygon ingår i even-odd-räkningen.
create or replace function public.geo_point_in_polygon(p_lng double precision, p_lat double precision, p_geojson jsonb)
returns boolean
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  v_polys jsonb;
  v_poly jsonb;
  v_ring jsonb;
  v_inside boolean;
  v_n int;
  i int;
  j int;
  xi double precision; yi double precision; xj double precision; yj double precision;
begin
  if p_lng is null or p_lat is null or p_geojson is null then
    return false;
  end if;
  if p_geojson->>'type' = 'MultiPolygon' then
    v_polys := p_geojson->'coordinates';
  elsif jsonb_typeof(p_geojson->'coordinates') = 'array' then
    v_polys := jsonb_build_array(p_geojson->'coordinates');
  else
    return false;
  end if;
  if jsonb_typeof(v_polys) <> 'array' then
    return false;
  end if;

  for v_poly in select value from jsonb_array_elements(v_polys) loop
    if jsonb_typeof(v_poly) <> 'array' then continue; end if;
    v_inside := false;
    for v_ring in select value from jsonb_array_elements(v_poly) loop
      if jsonb_typeof(v_ring) <> 'array' then continue; end if;
      v_n := jsonb_array_length(v_ring);
      if v_n < 3 then continue; end if;
      j := v_n - 1;
      for i in 0 .. v_n - 1 loop
        xi := (v_ring->i->>0)::double precision; yi := (v_ring->i->>1)::double precision;
        xj := (v_ring->j->>0)::double precision; yj := (v_ring->j->>1)::double precision;
        if (yi > p_lat) <> (yj > p_lat) then
          if p_lng < (xj - xi) * (p_lat - yi) / (yj - yi) + xi then
            v_inside := not v_inside;
          end if;
        end if;
        j := i;
      end loop;
    end loop;
    if v_inside then
      return true;
    end if;
  end loop;
  return false;
end $$;

-- Rätt kundrad för en utomhusstation hos en regionskund. Returnerar
-- p_customer_id oförändrat när raden inte är en regionskunds HK eller region
-- (vanliga enheter, vanliga kunder) eller när punkten saknas.
create or replace function public.station_region_for_point(p_customer_id uuid, p_lat numeric, p_lng numeric)
returns uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_row customers%rowtype;
  v_hk uuid;
  v_region uuid;
begin
  if p_customer_id is null or p_lat is null or p_lng is null then
    return p_customer_id;
  end if;
  select * into v_row from customers where id = p_customer_id;
  if not found or not coalesce(v_row.is_regional, false) then
    return p_customer_id;
  end if;
  v_hk := case when v_row.parent_customer_id is null then v_row.id else v_row.parent_customer_id end;
  if not exists (select 1 from customers h where h.id = v_hk and coalesce(h.is_regional, false) and h.parent_customer_id is null) then
    return p_customer_id;
  end if;

  select reg.id into v_region
  from customers reg
  join customer_regions cr on cr.customer_id = reg.id
  where reg.parent_customer_id = v_hk
    and coalesce(reg.is_regional, false)
    and public.geo_point_in_polygon(p_lng::double precision, p_lat::double precision, cr.geojson_polygon)
  order by reg.created_at nulls last, reg.id
  limit 1;

  return coalesce(v_region, v_hk);
end $$;

create or replace function public.trg_station_region_assign()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'UPDATE'
     and new.customer_id is not distinct from old.customer_id
     and new.latitude is not distinct from old.latitude
     and new.longitude is not distinct from old.longitude then
    return new;
  end if;
  begin
    new.customer_id := public.station_region_for_point(new.customer_id, new.latitude, new.longitude);
  exception when others then
    raise warning 'trg_station_region_assign: regionen kunde inte sättas: %', sqlerrm;
  end;
  return new;
end $$;

-- Namnet sorterar före trg_* så att avtalstriggrarna ser rätt kundrad.
create trigger station_region_assign
  before insert or update of customer_id, latitude, longitude on public.equipment_placements
  for each row execute function public.trg_station_region_assign();

-- ─── 1. Station byter kundrad: synka gamla och nya radens tilläggsrader ────
-- Täckningen (addon_station_coverage) är per station_id och
-- addon_effective_from rörs inte av bytet, så ingen ny pro rata-period startar.
create or replace function public.trg_station_sync_addon_lines_unit_move()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_old_unit uuid;
  v_new_unit uuid;
begin
  if not (coalesce(old.is_addon, false) or coalesce(new.is_addon, false)) then
    return null;
  end if;
  if tg_table_name = 'indoor_stations' then
    select fp.customer_id into v_old_unit from public.floor_plans fp where fp.id = old.floor_plan_id;
    select fp.customer_id into v_new_unit from public.floor_plans fp where fp.id = new.floor_plan_id;
  else
    v_old_unit := old.customer_id;
    v_new_unit := new.customer_id;
  end if;
  if v_old_unit is not distinct from v_new_unit then
    return null;
  end if;

  if old.addon_contract_id is not null and v_old_unit is not null then
    begin perform public.sync_addon_period_lines(v_old_unit, old.addon_contract_id, null);
    exception when others then raise warning 'tilläggsrader (gamla raden): %', sqlerrm; end;
  end if;
  if new.addon_contract_id is not null and v_new_unit is not null then
    begin perform public.sync_addon_period_lines(v_new_unit, new.addon_contract_id, null);
    exception when others then raise warning 'tilläggsrader (nya raden): %', sqlerrm; end;
  end if;
  if old.addon_contract_id is not null then
    begin perform public.sync_addon_article_lines(old.addon_contract_id);
    exception when others then raise warning 'artikelrader: %', sqlerrm; end;
  end if;
  if new.addon_contract_id is not null and new.addon_contract_id is distinct from old.addon_contract_id then
    begin perform public.sync_addon_article_lines(new.addon_contract_id);
    exception when others then raise warning 'artikelrader: %', sqlerrm; end;
  end if;
  return null;
end $$;

create trigger station_sync_addon_lines_unit_move
  after update on public.equipment_placements
  for each row when (old.customer_id is distinct from new.customer_id)
  execute function public.trg_station_sync_addon_lines_unit_move();

create trigger station_sync_addon_lines_unit_move
  after update on public.indoor_stations
  for each row when (old.floor_plan_id is distinct from new.floor_plan_id)
  execute function public.trg_station_sync_addon_lines_unit_move();

-- ─── 3. Märkning: enhet, region, avtal, huvudkund ──────────────────────────
-- Region: för en vanlig enhet raden i region_customer_id, för en regionrad
-- sig själv (redan täckt av enhetssteget). TS-tvillingen: addonMarkingFor.
create or replace function public.addon_marking_key_for_unit(p_unit_id uuid, p_contract_id uuid)
returns text
language sql
stable security definer
set search_path to 'public'
as $function$
  select upper(trim(coalesce(
    nullif(trim(u.billing_reference), ''),
    nullif(trim(rg.billing_reference), ''),
    nullif(trim(ct.invoice_reference), ''),
    nullif(trim(r.billing_reference), ''),
    '')))
  from (select 1) one
  left join contracts ct on ct.id = p_contract_id
  left join customers u on u.id = p_unit_id
  left join customers rg on rg.id = coalesce(u.region_customer_id,
                                             case when coalesce(u.is_regional, false) and u.parent_customer_id is not null then u.id end)
  left join customers cc on cc.id = ct.customer_id
  left join customers r on r.id = coalesce(u.parent_customer_id, cc.parent_customer_id, ct.customer_id);
$function$;

-- ─── 4. apply_contract_addition: enhet utan avtal bokas på avtalet eller HK ─
create or replace function public.apply_contract_addition(p_case_billing_item_id uuid, p_customer_id uuid, p_case_id uuid, p_description text, p_annual_amount numeric, p_prorated_amount numeric, p_effective_from date, p_created_by_name text DEFAULT NULL::text, p_contract_id uuid DEFAULT NULL::uuid, p_service_id uuid DEFAULT NULL::uuid, p_service_code text DEFAULT NULL::text, p_service_name text DEFAULT NULL::text, p_quantity numeric DEFAULT 1, p_vat_rate numeric DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_prev numeric; v_new numeric; v_addition_id uuid; v_qty numeric := greatest(coalesce(p_quantity, 1), 1);
  v_contract uuid := p_contract_id;
  v_customer uuid := p_customer_id;
  v_parent uuid;
begin
  if not intranet_is_internal() then raise exception 'Behörighet saknas'; end if;
  if p_annual_amount is null or p_annual_amount <= 0 then raise exception 'Årsbeloppet måste vara större än noll'; end if;
  select id into v_addition_id from contract_additions where case_billing_item_id = p_case_billing_item_id;
  if v_addition_id is not null then return jsonb_build_object('addition_id', v_addition_id, 'already_applied', true); end if;

  -- En enhet eller region (rad med parent_customer_id) bär aldrig premien
  -- själv: avtalet löses via addon_contract_for_unit, annars bokas den på HK.
  if v_contract is null then
    select parent_customer_id into v_parent from customers where id = p_customer_id;
    if v_parent is not null then
      v_contract := public.addon_contract_for_unit(p_customer_id);
      if v_contract is null then
        v_customer := v_parent;
      else
        select coalesce(customer_id, v_parent) into v_customer from contracts where id = v_contract;
      end if;
    end if;
  end if;

  if v_contract is not null then
    -- Premien ur trappan (en källa sedan 2026-09-10); kolumnen och kundsumman sätts av trigger
    perform 1 from contracts where id = v_contract for update;
    if not found then raise exception 'Avtalet hittades inte'; end if;
    v_prev := coalesce(public.contract_annual_value_in_force(v_contract, p_effective_from), (select coalesce(annual_value, 0) from contracts where id = v_contract));
    v_new := v_prev + p_annual_amount;
  else
    select coalesce(annual_value, 0) into v_prev from customers where id = v_customer for update;
    if not found then raise exception 'Kunden hittades inte'; end if;
    v_new := v_prev + p_annual_amount;
    update customers set annual_value = v_new where id = v_customer;
  end if;

  insert into contract_additions (customer_id, contract_id, case_id, case_billing_item_id, description, annual_amount, prorated_amount, effective_from, previous_annual_value, new_annual_value, created_by, created_by_name)
  values (v_customer, v_contract, p_case_id, p_case_billing_item_id, p_description, p_annual_amount, p_prorated_amount, p_effective_from, v_prev, v_new, auth.uid(), p_created_by_name)
  returning id into v_addition_id;

  if v_contract is not null then
    insert into contract_premium_events (contract_id, effective_from, annual_value, event_type, note, source_addition_id, created_by)
    values (v_contract, p_effective_from, v_new, 'addition', p_description, v_addition_id, p_created_by_name)
    on conflict (contract_id, effective_from, event_type) do update
      set annual_value = excluded.annual_value, note = coalesce(contract_premium_events.note, '') || ' · ' || excluded.note;
    if p_service_id is not null then
      insert into case_billing_items (case_id, case_type, customer_id, item_type, service_id, service_code, service_name, article_name, quantity, unit_price, total_price, vat_rate, discount_percent, price_source, status, billing_model, added_by_technician_name, notes)
      values (v_contract, 'contract', v_customer, 'service', p_service_id, p_service_code, p_service_name, p_service_name, v_qty, round(p_annual_amount / v_qty, 2), p_annual_amount, coalesce(p_vat_rate, 25), 0, 'standard', 'pending', 'premium', p_created_by_name, 'Avtalstillägg från ärende, ingår i premien från ' || p_effective_from::text);
    end if;
  end if;
  return jsonb_build_object('addition_id', v_addition_id, 'previous_annual_value', v_prev, 'new_annual_value', v_new, 'already_applied', false);
end; $function$;
