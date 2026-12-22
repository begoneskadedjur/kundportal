-- 20261222_arbetslista_delar_byte.sql
-- Bytet till contract_work_items_internal_v2 (se 20261222_arbetslista_delar_v2.sql).
--
-- 1. Säkerhetskopior: de fyra funktionerna kopieras ordagrant till
--    <namn>_fore_20261222 (ingen behörighet utom service_role). Återställning:
--    supabase/rollback/20261222_arbetslista_delar_byte_ATERSTALL.sql.
-- 2. contract_work_items_internal(root) läser v2 med alla delar: samma svar
--    som förut för sidomenyn, kundkortet, Att göra och contract_work_items.
-- 3. Bara delen addon_decide där bara den används:
--    - addon_decision_queue_internal (kön: Faktureringen, klockan,
--      koordinatorns startsida, påminnelsemejlet)
--    - addon_decision_notis_hall_olast (notisvakten)
--    - addon_pending_refresh_notifications, andra uträkningen (beslut-CTE:n);
--      den första räknar som förut alla delar.
-- Varje ersättning kontrolleras; träffar den inte exakt avbryts allt.

do $migration$
declare
  namn text;
  sig text;
  d text;
  ny text;
begin
  -- 1. Säkerhetskopior
  foreach sig in array array[
    'contract_work_items_internal(uuid)',
    'addon_decision_queue_internal(uuid)',
    'addon_pending_refresh_notifications(uuid)',
    'addon_decision_notis_hall_olast()'
  ] loop
    namn := split_part(sig, '(', 1);
    d := pg_get_functiondef(('public.' || sig)::regprocedure);
    ny := replace(d, 'public.' || namn || '(', 'public.' || namn || '_fore_20261222(');
    if ny = d then
      raise exception 'Säkerhetskopia av %: namnet hittades inte', sig;
    end if;
    execute ny;
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated',
                   namn || '_fore_20261222', substring(sig from '\((.*)\)'));
  end loop;

  -- 3a. Kön
  d := pg_get_functiondef('public.addon_decision_queue_internal(uuid)'::regprocedure);
  ny := replace(d, 'from contract_work_items_internal(p_root_customer_id) w',
                   'from contract_work_items_internal_v2(p_root_customer_id, array[''addon_decide'']) w');
  if (length(d) - length(replace(d, 'contract_work_items_internal(', ''))) / length('contract_work_items_internal(') <> 1
     or ny = d then
    raise exception 'Kön: väntade exakt ett anrop att byta';
  end if;
  execute ny;

  -- 3b. Notisvakten
  d := pg_get_functiondef('public.addon_decision_notis_hall_olast()'::regprocedure);
  ny := replace(d, 'from contract_work_items_internal(new.case_id) w',
                   'from contract_work_items_internal_v2(new.case_id, array[''addon_decide'']) w');
  if (length(d) - length(replace(d, 'contract_work_items_internal(', ''))) / length('contract_work_items_internal(') <> 1
     or ny = d then
    raise exception 'Notisvakten: väntade exakt ett anrop att byta';
  end if;
  execute ny;

  -- 3c. Notisuppdateringen: bara den andra uträkningen (beslut-CTE:n)
  d := pg_get_functiondef('public.addon_pending_refresh_notifications(uuid)'::regprocedure);
  if (length(d) - length(replace(d, 'contract_work_items_internal(', ''))) / length('contract_work_items_internal(') <> 2 then
    raise exception 'Notisuppdateringen: väntade exakt två anrop';
  end if;
  ny := regexp_replace(d,
    '(with beslut as \(\s+select w\.unit_name, w\.station_ids, w\.annual_kr\s+from )contract_work_items_internal\(p_root_customer_id\)',
    '\1contract_work_items_internal_v2(p_root_customer_id, array[''addon_decide''])');
  if ny = d or (length(ny) - length(replace(ny, 'contract_work_items_internal(', ''))) / length('contract_work_items_internal(') <> 1 then
    raise exception 'Notisuppdateringen: beslut-CTE:n hittades inte';
  end if;
  execute ny;
end
$migration$;

-- 2. Den gamla läser v2 med alla delar
create or replace function public.contract_work_items_internal(p_root_customer_id uuid default null)
returns table (
  kind text, root_customer_id uuid, root_name text, unit_id uuid, unit_name text, contract_id uuid,
  station_kind text, station_ids uuid[], station_count integer, case_id uuid, case_number text,
  invoice_id uuid, invoice_number text, coverage_ids uuid[], conflict_ids uuid[], period_from date,
  period_to date, annual_kr numeric, v2 boolean, instruction text, sort_order integer,
  sort_at timestamp with time zone
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  -- Alla sex delar; för en enda del, anropa contract_work_items_internal_v2(root, array[kind])
  return query select * from contract_work_items_internal_v2(p_root_customer_id, null);
end
$function$;
