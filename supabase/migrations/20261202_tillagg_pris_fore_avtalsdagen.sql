-- Migration: Tilläggens pris före avtalsdagen (pro rata och glappfakturor)
-- Datum: 2026-12-02
-- Kör denna i Supabase SQL Editor eller med migrationsverktyget. Idempotent.
-- Kräver 20261202_invoice_generated_signature.sql (tabellen contract_index_addon_uplifts).
--
-- När ett automatiskt indexsteg räknar upp tilläggsstationernas årspris
-- (apply_auto_index_step, cirka 40 dagar före avtalsdagen) ska dagar FÖRE
-- avtalsdagen fortfarande kosta det gamla priset. Pro rata
-- (sync_addon_prorata_line_v2) och glappfakturorna (addon_gap_candidates)
-- läste stationens årspris direkt. Nu går priset via
-- addon_station_annual_for_days: dagar före effective_from på old_price ur
-- loggen, dagar från och med effective_from på stationens pris, en period som
-- spänner över avtalsdagen vägs efter dagarna. Utan rader i loggen returneras
-- stationens pris oförändrat, så resultatet är detsamma som före migrationen.
--
-- I de två funktionerna är bara uttrycket för årspriset ändrat, allt annat är
-- en exakt kopia av pg_get_functiondef 2026-12-02.

CREATE OR REPLACE FUNCTION public.addon_station_annual_for_days(
  p_station_id UUID,
  p_kind TEXT,
  p_annual NUMERIC,
  p_from DATE,
  p_to_excl DATE
)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $helper$
DECLARE
  u RECORD;
  d_before INT;
  d_after INT;
BEGIN
  IF p_annual IS NULL OR p_station_id IS NULL OR p_from IS NULL OR p_to_excl IS NULL THEN
    RETURN p_annual;
  END IF;
  -- Första uppräkningen efter periodens första dag: priset före den är old_price
  SELECT effective_from, old_price INTO u
    FROM contract_index_addon_uplifts
   WHERE target_id = p_station_id
     AND target_kind = CASE WHEN p_kind = 'indoor' THEN 'indoor_station' ELSE 'outdoor_station' END
     AND effective_from > p_from
   ORDER BY effective_from
   LIMIT 1;
  IF NOT FOUND OR u.old_price IS NULL THEN
    RETURN p_annual;
  END IF;
  -- Hela perioden ligger före avtalsdagen: gamla priset
  IF u.effective_from >= p_to_excl THEN
    RETURN u.old_price;
  END IF;
  -- Perioden spänner över avtalsdagen: vägt efter dagarna som faktureras
  d_before := addon_station_uncovered_days(p_station_id, p_kind, p_from, u.effective_from - 1);
  d_after := addon_station_uncovered_days(p_station_id, p_kind, u.effective_from, p_to_excl - 1);
  IF coalesce(d_before, 0) + coalesce(d_after, 0) <= 0 THEN
    RETURN p_annual;
  END IF;
  RETURN round((u.old_price * d_before + p_annual * d_after) / (d_before + d_after), 2);
END;
$helper$;

COMMENT ON FUNCTION public.addon_station_annual_for_days(UUID, TEXT, NUMERIC, DATE, DATE) IS
  'Tilläggsstationens årspris för dagarna p_from till dagen före p_to_excl: dagar före ett automatiskt indexsteg på old_price ur contract_index_addon_uplifts, övriga på p_annual. Utan uppräkning: p_annual.';

REVOKE ALL ON FUNCTION public.addon_station_annual_for_days(UUID, TEXT, NUMERIC, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.addon_station_annual_for_days(UUID, TEXT, NUMERIC, DATE, DATE) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Pro rata (exakt kopia, bara 'annual' i v_stations ändrat)

CREATE OR REPLACE FUNCTION public.sync_addon_prorata_line_v2(p_customer_id uuid, p_annual_price numeric DEFAULT NULL::numeric, p_technician_id uuid DEFAULT NULL::uuid, p_technician_name text DEFAULT NULL::text, p_case_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_service_id uuid;
  v_unit_contract uuid;
  v_stations jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  v_missing jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_cases uuid[] := '{}';
  v_keep uuid[] := '{}';
  v_count int := 0;
  v_sum numeric := 0;
  v_first_end date;
  s record;
  e record;
  g record;
  v_open uuid;
  v_days int;
  v_billed boolean;
  v_annual numeric;
  v_unit numeric;
  v_total numeric;
  v_row_id uuid;
  v_type_service uuid;
  v_name text;
  v_note text;
  v_case uuid;
  v_case_contract uuid;
begin
  if not intranet_is_internal() then
    raise exception 'Behörighet saknas';
  end if;

  select id into v_service_id from services where used_for_addon_stations_annual = true and is_active = true limit 1;
  if v_service_id is null then
    return jsonb_build_object('found', false, 'v2', true, 'service_missing', true);
  end if;

  select (sync_addon_period_lines(p_customer_id, null, p_annual_price) ->> 'contract_id')::uuid into v_unit_contract;

  select coalesce(array_agg(distinct x.cid), '{}') into v_cases
  from (
    select ep.placed_case_id as cid from equipment_placements ep
    where ep.customer_id = p_customer_id and ep.is_addon and ep.placed_case_id is not null
    union
    select s2.placed_case_id from indoor_stations s2 join floor_plans fp on fp.id = s2.floor_plan_id
    where fp.customer_id = p_customer_id and s2.is_addon and s2.placed_case_id is not null
  ) x
  where addon_case_is_open(x.cid) and (p_case_id is null or x.cid = p_case_id);

  for s in
    select 'outdoor'::text as kind, ep.id, ep.station_type_id, ep.addon_billing_model as model, ep.addon_billing_group_id as gid,
           ep.addon_contract_id, ep.addon_contract_mode, ep.placed_case_id, ep.addon_unit_price_annual as annual,
           coalesce(ep.addon_effective_from, (coalesce(ep.addon_marked_at, ep.placed_at) at time zone 'Europe/Stockholm')::date) as start_day
    from equipment_placements ep
    where ep.customer_id = p_customer_id and ep.is_addon and ep.status = 'active'
      and ep.addon_billing_model in ('per_year', 'per_month')
    union all
    select 'indoor', s2.id, s2.station_type_id, s2.addon_billing_model, s2.addon_billing_group_id,
           s2.addon_contract_id, s2.addon_contract_mode, s2.placed_case_id, s2.addon_unit_price_annual,
           coalesce(s2.addon_effective_from, (coalesce(s2.addon_marked_at, s2.placed_at) at time zone 'Europe/Stockholm')::date)
    from indoor_stations s2 join floor_plans fp on fp.id = s2.floor_plan_id
    where fp.customer_id = p_customer_id and s2.is_addon and s2.status = 'active'
      and s2.addon_billing_model in ('per_year', 'per_month')
  loop
    if p_case_id is not null and s.placed_case_id is distinct from p_case_id then
      continue;
    end if;
    if s.addon_contract_id is null or s.addon_contract_mode is distinct from 'separate' then
      if s.addon_contract_mode is distinct from 'included' then
        v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'undecided');
      end if;
      continue;
    end if;
    if not exists (select 1 from contracts c where c.id = s.addon_contract_id and c.addon_rules = 'v2') then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'contract_not_v2');
      continue;
    end if;
    if s.placed_case_id is null then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'no_case');
      continue;
    end if;
    if not addon_case_is_open(s.placed_case_id) then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'case_closed');
      continue;
    end if;
    if s.start_day is null then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'no_start');
      continue;
    end if;

    select exists (
      select 1 from case_billing_items b
      where b.is_addon_prorata_line and not b.is_addon_labour_line
        and b.status not in ('pending', 'cancelled') and s.id = any(b.station_ids)
    ) into v_billed;
    if v_billed then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'billed');
      continue;
    end if;

    select i.id into v_open from invoices i
    where i.contract_id = s.addon_contract_id and i.invoice_type = 'contract'
      and i.status in ('draft', 'pending_approval', 'ready')
      and coalesce(i.is_consolidated, false) = false
      and i.addon_billing_group_id is not distinct from addon_station_billing_group(s.id, s.addon_contract_id)
      and i.billing_period_start <= s.start_day
      and coalesce(i.billing_period_end, i.billing_period_start) >= s.start_day
      and (i.contract_invoice_kind in ('equipment', 'equipment_monthly', 'equipment_gap')
           or (coalesce(i.contract_invoice_kind, 'premium') = 'premium'
               and exists (select 1 from invoice_items ii where ii.invoice_id = i.id
                           and ii.line_kind in ('equipment_annual', 'equipment_monthly'))))
    limit 1;
    if v_open is not null then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'covered_by_open_invoice', 'invoice_id', v_open);
      v_open := null;
      continue;
    end if;

    select * into e from addon_prorata_v2_end(s.addon_contract_id, s.id, s.start_day);
    if e.end_day is null then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'no_period');
      continue;
    end if;
    v_days := addon_station_uncovered_days(s.id, s.kind, s.start_day, e.end_day - 1);
    if e.unknown_invoice is not null then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'unknown_invoice', 'invoice', e.unknown_invoice);
    end if;
    if v_days <= 0 then
      v_skipped := v_skipped || jsonb_build_object('station_id', s.id, 'kind', s.kind, 'reason', 'covered');
      continue;
    end if;
    v_stations := v_stations || jsonb_build_object(
      'station_id', s.id, 'case_id', s.placed_case_id, 'contract_id', s.addon_contract_id,
      'station_type_id', s.station_type_id, 'model', s.model, 'end_day', e.end_day,
      'days', v_days, 'annual', addon_station_annual_for_days(s.id, s.kind, s.annual, s.start_day, e.end_day), 'capped', e.capped);
    if not (s.placed_case_id = any(v_cases)) then
      v_cases := v_cases || s.placed_case_id;
    end if;
  end loop;

  for g in
    select (x->>'case_id')::uuid as case_id, (x->>'contract_id')::uuid as contract_id,
           nullif(x->>'station_type_id', '')::uuid as station_type_id, x->>'model' as model,
           (x->>'end_day')::date as end_day,
           count(*)::int as n, sum((x->>'days')::int)::numeric as day_sum,
           array_agg((x->>'station_id')::uuid order by x->>'station_id') as station_ids,
           count(*) filter (where x->>'annual' is null or x->'annual' = 'null'::jsonb) as missing_annual,
           avg(nullif(x->>'annual', '')::numeric) as avg_annual,
           bool_or((x->>'capped')::boolean) as capped
    from jsonb_array_elements(v_stations) x
    group by 1, 2, 3, 4, 5
    order by 1, 3, 4, 5
  loop
    v_annual := coalesce(
      p_annual_price,
      case when g.missing_annual = 0 and g.avg_annual is not null then round(g.avg_annual, 2) end,
      addon_annual_price_for_type(g.station_type_id, p_customer_id, g.contract_id));
    if v_annual is null or v_annual <= 0 then
      v_missing := v_missing || jsonb_build_object(
        'station_type_id', g.station_type_id,
        'station_type', coalesce((select name from station_types where id = g.station_type_id), 'Okänd stationstyp'));
      continue;
    end if;

    v_unit := round(v_annual * (g.day_sum / g.n) / 365.0, 2);
    v_total := round(v_unit * g.n, 2);
    v_type_service := coalesce(addon_service_id_for_type(g.station_type_id), v_service_id);
    v_name := coalesce((select name from station_types where id = g.station_type_id), 'Tilläggsstationer') || ' (tilläggsstation)';
    v_note := 'Tilläggsstationer från utsättningen till och med ' || to_char(g.end_day - 1, 'YYYY-MM-DD')
              || '. Därefter i ordinarie tilläggsfaktura.';

    v_row_id := null;
    select b.id into v_row_id from case_billing_items b
    where b.case_id = g.case_id and b.is_addon_prorata_line and not b.is_addon_labour_line
      and b.status = 'pending' and not (b.id = any(v_keep))
      and b.station_type_id is not distinct from g.station_type_id
      and coalesce(b.addon_model, 'per_year') = g.model
    order by (b.billing_start_date = g.end_day) desc nulls last, b.created_at
    limit 1;
    if v_row_id is null then
      select b.id into v_row_id from case_billing_items b
      where b.case_id = g.case_id and b.is_addon_prorata_line and not b.is_addon_labour_line
        and b.status = 'pending' and b.station_type_id is null and not (b.id = any(v_keep))
      limit 1;
    end if;

    if v_row_id is not null then
      update case_billing_items
      set quantity = g.n,
          unit_price = v_unit, discounted_price = v_unit, total_price = v_total,
          service_id = v_type_service,
          service_code = (select code from services where id = v_type_service),
          service_name = v_name, article_name = v_name,
          station_type_id = g.station_type_id,
          addon_model = g.model,
          addon_annual_unit_price = v_annual,
          billing_start_date = g.end_day,
          station_ids = g.station_ids,
          notes = v_note,
          updated_at = now()
      where id = v_row_id;
    else
      insert into case_billing_items (
        case_id, case_type, customer_id, item_type,
        service_id, service_code, service_name, article_name,
        quantity, unit_price, discount_percent, discounted_price, total_price,
        vat_rate, price_source, added_by_technician_id, added_by_technician_name,
        status, requires_approval, notes, is_addon_prorata_line,
        station_type_id, addon_model, addon_annual_unit_price, billing_start_date, station_ids
      ) values (
        g.case_id, 'contract', p_customer_id, 'service',
        v_type_service, (select code from services where id = v_type_service), v_name, v_name,
        g.n, v_unit, 0, v_unit, v_total,
        25, 'standard', p_technician_id, p_technician_name,
        'pending', false, v_note, true,
        g.station_type_id, g.model, v_annual, g.end_day, g.station_ids
      )
      returning id into v_row_id;
    end if;
    v_keep := v_keep || v_row_id;
    v_count := v_count + g.n;
    v_sum := v_sum + v_total;
    if v_first_end is null then v_first_end := g.end_day; end if;
    v_rows := v_rows || jsonb_build_object('row_id', v_row_id, 'case_id', g.case_id, 'station_type_id', g.station_type_id,
      'model', g.model, 'quantity', g.n, 'total', v_total, 'end_day', g.end_day, 'capped', g.capped,
      'station_ids', to_jsonb(g.station_ids));
  end loop;

  if cardinality(v_cases) > 0 then
    update case_billing_items set mapped_service_id = null, updated_at = now()
    where mapped_service_id in (
      select id from case_billing_items
      where case_id = any(v_cases) and is_addon_prorata_line and not is_addon_labour_line
        and status = 'pending' and station_type_id is not null and not (id = any(v_keep))
    );
    update case_billing_items
    set status = 'cancelled', quantity = 0, total_price = 0,
        notes = coalesce(notes, '') || ' Makulerad av pro rata-synken: inga stationer kvar på raden.',
        updated_at = now()
    where case_id = any(v_cases) and is_addon_prorata_line and not is_addon_labour_line
      and status = 'pending' and station_type_id is not null and not (id = any(v_keep));

    foreach v_case in array v_cases loop
      select (x->>'contract_id')::uuid into v_case_contract
      from jsonb_array_elements(v_stations) x where (x->>'case_id')::uuid = v_case limit 1;
      perform addon_labour_prorata_recalc(v_case, coalesce(v_case_contract, v_unit_contract));
    end loop;
  end if;

  return jsonb_build_object('found', cardinality(v_cases) > 0, 'v2', true,
    'case_id', case when cardinality(v_cases) > 0 then v_cases[1] end,
    'cases', to_jsonb(v_cases),
    'count', v_count,
    'row_id', (v_rows -> 0 ->> 'row_id'), 'rows', v_rows,
    'total', round(v_sum, 2), 'next_period_start', v_first_end,
    'contract_id', v_unit_contract,
    'price_missing', v_missing, 'skipped', v_skipped);
end;
$function$;

-- ---------------------------------------------------------------------------
-- Glappfakturornas underlag (exakt kopia, bara årspriset ändrat)

CREATE OR REPLACE FUNCTION public.addon_gap_candidates(p_contract_id uuid)
 RETURNS TABLE(station_kind text, station_id uuid, unit_id uuid, unit_name text, station_type_id uuid, type_name text, model text, annual numeric, start_day date, gap_from date, gap_to date, days integer, end_day date, marking_key text, on_open_gap_invoice uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not addon_coverage_can_read() then
    raise exception 'Behörighet saknas';
  end if;
  if not exists (select 1 from contracts c where c.id = p_contract_id and c.addon_rules = 'v2') then
    return;
  end if;
  return query
  with st as (
    select 'outdoor'::text as skind, ep.id, ep.customer_id as uid, ep.station_type_id as tid,
           ep.addon_billing_model as m, ep.addon_unit_price_annual as a, ep.placed_case_id as pcase,
           coalesce(ep.addon_effective_from, (coalesce(ep.addon_marked_at, ep.placed_at) at time zone 'Europe/Stockholm')::date) as sday,
           addon_station_billing_group(ep.id, p_contract_id) as gid
    from equipment_placements ep
    where ep.addon_contract_id = p_contract_id and ep.is_addon and ep.status = 'active'
      and ep.addon_contract_mode = 'separate' and ep.addon_billing_model in ('per_year', 'per_month')
      and ep.placed_case_id is not null
    union all
    select 'indoor', s2.id, fp.customer_id, s2.station_type_id, s2.addon_billing_model, s2.addon_unit_price_annual,
           s2.placed_case_id,
           coalesce(s2.addon_effective_from, (coalesce(s2.addon_marked_at, s2.placed_at) at time zone 'Europe/Stockholm')::date),
           addon_station_billing_group(s2.id, p_contract_id)
    from indoor_stations s2 join floor_plans fp on fp.id = s2.floor_plan_id
    where s2.addon_contract_id = p_contract_id and s2.is_addon and s2.status = 'active'
      and s2.addon_contract_mode = 'separate' and s2.addon_billing_model in ('per_year', 'per_month')
      and s2.placed_case_id is not null
  ), cand as (
    select st.* from st
    where st.sday is not null
      and not addon_case_is_open(st.pcase)
      and not exists (
        select 1 from case_billing_items b
        where b.is_addon_prorata_line and not coalesce(b.is_addon_labour_line, false)
          and b.status = 'pending' and st.id = any(b.station_ids))
      and not exists (
        select 1 from invoices i
        where i.contract_id = p_contract_id and i.invoice_type = 'contract'
          and i.status in ('draft', 'pending_approval', 'ready')
          and coalesce(i.is_consolidated, false) = false
          and i.billing_period_start <= st.sday
          and coalesce(i.billing_period_end, i.billing_period_start) >= st.sday
          and i.addon_billing_group_id is not distinct from st.gid
          and (i.contract_invoice_kind in ('equipment', 'equipment_monthly')
               or (coalesce(i.contract_invoice_kind, 'premium') = 'premium'
                   and exists (select 1 from invoice_items ii where ii.invoice_id = i.id
                               and ii.line_kind in ('equipment_annual', 'equipment_monthly')))))
  ), e as (
    select cand.*, en.end_day as eday
    from cand cross join lateral addon_prorata_v2_end(p_contract_id, cand.id, cand.sday) en
    where en.end_day is not null and en.end_day > cand.sday
  ), d as (
    select e.*, g.day
    from e cross join lateral (
      select gs::date as day from generate_series(e.sday, e.eday - 1, interval '1 day') gs
      where not exists (
        select 1 from addon_station_coverage a
        where a.station_id = e.id and a.station_kind = e.skind and a.released_at is null
          and gs::date between a.covered_from and a.covered_to)
    ) g
  )
  select d.skind, d.id, d.uid,
         max(coalesce(nullif(trim(cu.site_name), ''), cu.company_name)),
         d.tid, max(stt.name),
         d.m, coalesce(addon_station_annual_for_days(d.id, d.skind, max(d.a), d.sday, d.eday), addon_annual_price_for_type(d.tid, d.uid, p_contract_id)),
         d.sday, min(d.day), max(d.day), count(*)::int, d.eday,
         coalesce((select nullif(upper(trim(gr.marking)), '') from contract_addon_billing_groups gr where gr.id = d.gid),
                  addon_marking_key_for_unit(d.uid, p_contract_id)),
         (select i.id from invoices i join invoice_items ii on ii.invoice_id = i.id
          where i.contract_id = p_contract_id and i.invoice_type = 'contract'
            and i.contract_invoice_kind = 'equipment_gap'
            and i.status in ('draft', 'pending_approval', 'ready')
            and d.id = any(ii.station_ids)
          order by i.created_at desc limit 1)
  from d
  left join customers cu on cu.id = d.uid
  left join station_types stt on stt.id = d.tid
  group by d.skind, d.id, d.uid, d.tid, d.m, d.sday, d.eday, d.gid;
end $function$;
