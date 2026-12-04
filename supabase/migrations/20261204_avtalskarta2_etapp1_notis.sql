-- Avtalskarta 2, etapp 1 (2026-12-04): notisen säger vad som hänt och vad det kostar.
-- När tilläggsstationer väntar på beslut blir rubriken
--   "6 tilläggsstationer att besluta · Falu kommun"
-- och förhandsraden, per enhet,
--   "Brandstation: Mekanisk fälla 4 st, Plåtstation 2 st · satta ut av Hans Norman (BE-0010020) · 13 592 kr/år"
-- Övriga punkter på arbetslistan räknas som förut ("N att göra på avtalskartan").
-- Samma mottagare (can_approve_invoices) och samma klick till avtalskartan.

create or replace function public.addon_pending_refresh_notifications(p_root_customer_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  p record;
  v_n int := 0;
  v_first text;
  v_name text;
  v_title text;
  v_preview text;
  v_addon_st int := 0;
  v_addon_kr numeric := 0;
  v_addon_rows int := 0;
  v_addon_text text;
begin
  begin
    select count(*)::int, (array_agg(w.instruction order by w.sort_order, w.sort_at nulls last, w.unit_name))[1],
           coalesce(sum(w.station_count) filter (where w.kind = 'addon_decide'), 0)::int,
           coalesce(sum(w.annual_kr) filter (where w.kind = 'addon_decide'), 0),
           count(*) filter (where w.kind = 'addon_decide')::int
      into v_n, v_first, v_addon_st, v_addon_kr, v_addon_rows
    from contract_work_items_internal(p_root_customer_id) w
    where w.root_customer_id = p_root_customer_id;

    if v_addon_st > 0 then
      with beslut as (
        select w.unit_name, w.station_ids, w.annual_kr
        from contract_work_items_internal(p_root_customer_id) w
        where w.root_customer_id = p_root_customer_id and w.kind = 'addon_decide'
      ), stationer as (
        select b.unit_name, b.annual_kr, s.station_type_id, s.placed_by, s.placed_case_id
        from beslut b
        cross join lateral (
          select e.station_type_id, e.placed_by_technician_id as placed_by, e.placed_case_id
          from equipment_placements e where e.id = any(b.station_ids)
          union all
          select i.station_type_id, i.placed_by_technician_id, i.placed_case_id
          from indoor_stations i where i.id = any(b.station_ids)
        ) s
      ), per_enhet as (
        select st.unit_name,
               max(st.annual_kr) as kr,
               (select string_agg(x.namn || ' ' || x.n || ' st', ', ' order by x.n desc, x.namn)
                from (select coalesce(t.name, 'Station') as namn, count(*) as n
                      from stationer s2 left join station_types t on t.id = s2.station_type_id
                      where s2.unit_name = st.unit_name group by 1) x) as typer,
               (select string_agg(distinct tk.name, ' och ')
                from stationer s3 join technicians tk on tk.id = s3.placed_by
                where s3.unit_name = st.unit_name) as tekniker,
               (select string_agg(distinct c.case_number, ', ')
                from stationer s4 join cases c on c.id = s4.placed_case_id
                where s4.unit_name = st.unit_name) as arenden
        from stationer st
        group by st.unit_name
      )
      select string_agg(
               pe.unit_name || ': ' || coalesce(pe.typer, '')
               || coalesce(' · satta ut av ' || pe.tekniker, '')
               || coalesce(' (' || pe.arenden || ')', '')
               || case when coalesce(pe.kr, 0) > 0
                       then ' · ' || replace(to_char(round(pe.kr), 'FM999,999,999'), ',', ' ') || ' kr/år'
                       else '' end,
               ' | ' order by pe.unit_name)
        into v_addon_text
      from per_enhet pe;
    end if;
  exception when others then
    raise warning 'Arbetslistan kunde inte räknas för %: %', p_root_customer_id, sqlerrm;
    return;
  end;

  if coalesce(v_n, 0) = 0 then
    update notifications
      set is_read = true, read_at = coalesce(read_at, now())
    where case_type = 'customer' and case_id = p_root_customer_id and not is_read
      and (title like 'Tillägg att besluta%' or title like '% att göra på avtalskartan · %'
           or title like '% att besluta · %');
    return;
  end if;

  select company_name into v_name from customers where id = p_root_customer_id;
  if v_addon_st > 0 then
    v_title := v_addon_st || case when v_addon_st = 1 then ' tilläggsstation' else ' tilläggsstationer' end
               || ' att besluta · ' || coalesce(v_name, 'kund');
    v_preview := coalesce(v_addon_text, v_first)
                 || case when v_n - v_addon_rows > 0
                         then ' · ' || (v_n - v_addon_rows) || ' till att göra på avtalskartan'
                         else '' end;
  else
    v_title := v_n || ' att göra på avtalskartan · ' || coalesce(v_name, 'kund');
    v_preview := v_first;
  end if;

  for p in select id from profiles where can_approve_invoices and is_active loop
    update notifications
      set title = v_title, preview = v_preview, case_title = coalesce(v_name, case_title), created_at = now()
    where recipient_id = p.id and case_type = 'customer' and case_id = p_root_customer_id and not is_read
      and (title like 'Tillägg att besluta%' or title like '% att göra på avtalskartan · %'
           or title like '% att besluta · %');
    if not found then
      insert into notifications (recipient_id, case_id, case_type, title, preview, case_title, sender_id, sender_name, is_read)
      values (p.id, p_root_customer_id, 'customer', v_title, v_preview, v_name, p.id, 'Systemet', false);
    end if;
  end loop;
end $function$;
