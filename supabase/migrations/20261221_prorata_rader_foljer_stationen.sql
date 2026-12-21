-- Pro rata-rader följer stationen när den byter kundrad (enhet/region).
--
-- Pro rata-raderna (case_billing_items.is_addon_prorata_line, ej arbetstid)
-- ligger på ärendet där stationerna sattes ut (case_id = placed_case_id) med
-- customer_id = enheten som synken kördes för och station_ids = stationerna.
-- De faktureras som merförsäljning när ärendet stängs.
--
-- 1. addon_prorata_line_is_unlocked: raden är väntande och har ingen historik
--    (fakturarad, merförsäljningsrad, täckning, täckningskonflikt).
-- 2. addon_prorata_lines_follow_station: en station som byter enhet tar med
--    sig sin del av ej fakturerade, ej låsta rader. En rad med bara den
--    stationen flyttas hel; en rad med flera stationer delas: stationens del
--    (radens styckpris, samma periodstart, årspris och stationstyp) läggs på
--    en likadan väntande rad för den nya enheten på samma ärende eller på en ny
--    rad. Summan av raderna är oförändrad. Flyttade rader får
--    site_customer_id = nya enheten; det är signalen för merförsäljningen att
--    fakturera raden på den enheten (contractBillingService).
-- 3. trg_station_sync_addon_lines_unit_move anropar 2 före periodsynken.
-- 4. sync_addon_prorata_line_v2 matchar och makulerar bara rader för enheten
--    den körs för (customer_id = p_customer_id). Tidigare kunde en körning för
--    enhet B ta över eller makulera enhet A:s rad på samma ärende.

-- ─── 1 ─────────────────────────────────────────────────────────────────────
create or replace function public.addon_prorata_line_is_unlocked(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from case_billing_items b where b.id = p_item_id and b.status = 'pending')
     and not exists (select 1 from invoice_items ii where ii.case_billing_item_id = p_item_id)
     and not exists (select 1 from contract_billing_items x where x.case_billing_item_id = p_item_id)
     and not exists (select 1 from addon_station_coverage a where a.case_billing_item_id = p_item_id)
     and not exists (select 1 from addon_coverage_conflicts a where a.case_billing_item_id = p_item_id);
$$;

-- ─── 2 ─────────────────────────────────────────────────────────────────────
create or replace function public.addon_prorata_lines_follow_station(p_station_id uuid, p_old_unit uuid, p_new_unit uuid)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_n int;
  v_each numeric;
  v_part numeric;
  v_target uuid;
  v_changed int := 0;
begin
  if p_station_id is null or p_old_unit is null or p_new_unit is null or p_old_unit = p_new_unit then
    return 0;
  end if;

  for r in
    select b.*
    from case_billing_items b
    where coalesce(b.is_addon_prorata_line, false)
      and not coalesce(b.is_addon_labour_line, false)
      and b.status = 'pending'
      and b.station_ids is not null
      and p_station_id = any(b.station_ids)
      and coalesce(b.site_customer_id, b.customer_id) = p_old_unit
    order by b.created_at
    for update
  loop
    if not public.addon_prorata_line_is_unlocked(r.id) then
      continue;
    end if;
    v_n := cardinality(r.station_ids);

    -- Bara stationen på raden: hela raden flyttas
    if v_n <= 1 then
      update case_billing_items
      set customer_id = p_new_unit, site_customer_id = p_new_unit, updated_at = now()
      where id = r.id;
      v_changed := v_changed + 1;
      continue;
    end if;

    -- Antalet måste vara ett per station för att delningen ska vara entydig
    if coalesce(r.quantity, 0) <> v_n then
      raise warning 'addon_prorata_lines_follow_station: rad % har antal % men % stationer, delas inte', r.id, r.quantity, v_n;
      continue;
    end if;

    -- Stationens del: radens belopp per station. Resten stannar på raden så
    -- att summan är exakt oförändrad.
    v_each := coalesce(r.discounted_price, r.unit_price, 0);
    v_part := round(v_each, 2);

    update case_billing_items
    set station_ids = array_remove(station_ids, p_station_id),
        quantity = quantity - 1,
        total_price = total_price - v_part,
        updated_at = now()
    where id = r.id;

    v_target := null;
    select t.id into v_target
    from case_billing_items t
    where t.id <> r.id
      and t.case_id = r.case_id
      and coalesce(t.is_addon_prorata_line, false)
      and not coalesce(t.is_addon_labour_line, false)
      and t.status = 'pending'
      and coalesce(t.site_customer_id, t.customer_id) = p_new_unit
      and t.station_type_id is not distinct from r.station_type_id
      and coalesce(t.addon_model, 'per_year') = coalesce(r.addon_model, 'per_year')
      and t.billing_start_date is not distinct from r.billing_start_date
      and t.unit_price is not distinct from r.unit_price
      and coalesce(t.discount_percent, 0) = coalesce(r.discount_percent, 0)
      and t.addon_annual_unit_price is not distinct from r.addon_annual_unit_price
      and t.quantity = cardinality(t.station_ids)
      and public.addon_prorata_line_is_unlocked(t.id)
    order by t.created_at
    limit 1
    for update;

    if v_target is not null then
      update case_billing_items
      set station_ids = array_append(station_ids, p_station_id),
          quantity = quantity + 1,
          total_price = total_price + v_part,
          updated_at = now()
      where id = v_target;
    else
      insert into case_billing_items (
        case_id, case_type, customer_id, site_customer_id, item_type,
        article_id, article_code, article_name, service_id, service_code, service_name,
        quantity, unit_price, discount_percent, discounted_price, total_price, vat_rate,
        price_source, added_by_technician_id, added_by_technician_name,
        status, requires_approval, notes, rot_rut_type, fastighetsbeteckning, min_quantity,
        visit_number, visit_id, discount_motivation, billing_model, station_type_id,
        covered_by_contract, customer_unit_price, billing_start_date,
        is_addon_prorata_line, is_addon_station_line, is_addon_labour_line,
        addon_annual_unit_price, addon_model, station_ids, addon_billing_group_id,
        discount_source_item_id
      ) values (
        r.case_id, r.case_type, p_new_unit, p_new_unit, r.item_type,
        r.article_id, r.article_code, r.article_name, r.service_id, r.service_code, r.service_name,
        1, r.unit_price, r.discount_percent, r.discounted_price, v_part, r.vat_rate,
        r.price_source, r.added_by_technician_id, r.added_by_technician_name,
        'pending', r.requires_approval, r.notes, r.rot_rut_type, r.fastighetsbeteckning, r.min_quantity,
        r.visit_number, r.visit_id, r.discount_motivation, r.billing_model, r.station_type_id,
        r.covered_by_contract, r.customer_unit_price, r.billing_start_date,
        true, coalesce(r.is_addon_station_line, false), false,
        r.addon_annual_unit_price, r.addon_model, array[p_station_id], r.addon_billing_group_id,
        case when coalesce(r.discount_percent, 0) > 0 then r.id end
      );
    end if;
    v_changed := v_changed + 1;
  end loop;

  return v_changed;
end $$;

-- ─── 3 ─────────────────────────────────────────────────────────────────────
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

  -- Väntande pro rata-rader följer stationen (fakturerade/låsta rörs aldrig)
  if v_old_unit is not null and v_new_unit is not null then
    begin perform public.addon_prorata_lines_follow_station(new.id, v_old_unit, v_new_unit);
    exception when others then raise warning 'pro rata-rader (stationsflytt): %', sqlerrm; end;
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

-- ─── 4 ─────────────────────────────────────────────────────────────────────
-- sync_addon_prorata_line_v2: tre textpatchar i den befintliga definitionen
-- (radmatchning, reservmatchning, makulering + mappningssläpp). Varje patch
-- måste träffa exakt det antal gånger som anges, annars avbryts migrationen.
do $patch$
declare
  v_def text;
  v_new text;
  v_cnt int;
  v_pairs text[][] := array[
    array['and b.status = ''pending'' and not (b.id = any(v_keep))',
          'and b.status = ''pending'' and b.customer_id = p_customer_id and not (b.id = any(v_keep))', '1'],
    array['and b.status = ''pending'' and b.station_type_id is null and not (b.id = any(v_keep))',
          'and b.status = ''pending'' and b.station_type_id is null and b.customer_id = p_customer_id and not (b.id = any(v_keep))', '1'],
    array['and status = ''pending'' and station_type_id is not null and not (id = any(v_keep))',
          'and status = ''pending'' and station_type_id is not null and customer_id = p_customer_id and not (id = any(v_keep))', '2']
  ];
  i int;
begin
  select pg_get_functiondef('public.sync_addon_prorata_line_v2(uuid, numeric, uuid, text, uuid)'::regprocedure) into v_def;
  if position('b.customer_id = p_customer_id' in v_def) > 0 then
    raise notice 'sync_addon_prorata_line_v2 redan patchad';
    return;
  end if;
  v_new := v_def;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_cnt := (length(v_new) - length(replace(v_new, v_pairs[i][1], ''))) / length(v_pairs[i][1]);
    if v_cnt <> v_pairs[i][3]::int then
      raise exception 'Patch % träffade % gånger, väntat %', i, v_cnt, v_pairs[i][3];
    end if;
    v_new := replace(v_new, v_pairs[i][1], v_pairs[i][2]);
  end loop;
  execute v_new;
end $patch$;
