-- Spärr mot att radera en region (eller annan customers-rad) som har historik.
--
-- customer_reference_counts: generiskt, läser alla FK:er mot customers ur
-- pg_constraint och räknar rader som pekar på kunden. Read-only.
--
-- region_deletion_blockers: det som stoppar att ManageRegionsModal raderar
-- regionen. Det regionflödet själv hanterar räknas inte:
--   customer_regions          polygonen raderas av flödet
--   addon_decision_reminders  påminnelser, ingen historik
--   equipment_placements      stationer MED koordinater omfördelas av flödet
--                             (stationer utan koordinater blockerar)
--   case_billing_items        väntande/makulerade rader utan historik flyttas
--                             till huvudkontoret (fakturerade/låsta blockerar)
-- Allt annat som pekar på regionen blockerar, även nya FK:er som läggs till
-- senare. Vanliga enheter i regionen (customers.region_customer_id) blockerar
-- med namn, annars tappar de tyst sin region och sin märkning.

create or replace function public.customer_reference_counts(p_customer_id uuid)
returns table (table_name text, column_name text, on_delete text, row_count bigint)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  fk record;
  v_n bigint;
begin
  if auth.uid() is not null and not intranet_is_internal() then
    raise exception 'Behörighet saknas';
  end if;
  for fk in
    select c.conrelid::regclass::text as tbl, a.attname::text as col,
           case c.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade'
                              when 'n' then 'set null' when 'd' then 'set default' end as del
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.customers'::regclass and cardinality(c.conkey) = 1
    order by 1, 2
  loop
    execute format('select count(*) from %s where %I = $1', fk.tbl, fk.col) into v_n using p_customer_id;
    if v_n > 0 then
      table_name := fk.tbl; column_name := fk.col; on_delete := fk.del; row_count := v_n;
      return next;
    end if;
  end loop;
end $$;

create or replace function public.region_deletion_blockers(p_customer_id uuid)
returns table (table_name text, column_name text, row_count bigint, label text, detail text)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_n bigint;
begin
  if auth.uid() is not null and not intranet_is_internal() then
    raise exception 'Behörighet saknas';
  end if;
  for r in select * from public.customer_reference_counts(p_customer_id) loop
    v_n := r.row_count;
    detail := null;
    if r.table_name in ('customer_regions', 'addon_decision_reminders') then
      continue;
    elsif r.table_name = 'equipment_placements' then
      select count(*) into v_n from equipment_placements
      where customer_id = p_customer_id and (latitude is null or longitude is null);
    elsif r.table_name = 'case_billing_items' then
      execute format(
        'select count(*) from case_billing_items b where b.%I = $1
           and (b.status not in (''pending'', ''cancelled'')
                or exists (select 1 from invoice_items ii where ii.case_billing_item_id = b.id)
                or exists (select 1 from contract_billing_items x where x.case_billing_item_id = b.id)
                or exists (select 1 from addon_station_coverage a where a.case_billing_item_id = b.id)
                or exists (select 1 from addon_coverage_conflicts a where a.case_billing_item_id = b.id))',
        r.column_name) into v_n using p_customer_id;
    elsif r.table_name = 'customers' and r.column_name = 'region_customer_id' then
      select string_agg(coalesce(nullif(trim(u.site_name), ''), u.company_name), ', ' order by u.site_name)
        into detail
      from customers u where u.region_customer_id = p_customer_id;
    end if;
    if v_n > 0 then
      table_name := r.table_name;
      column_name := r.column_name;
      row_count := v_n;
      label := case
        when r.table_name = 'case_billing_items' then 'fakturerade eller låsta tilläggs- och ärenderader'
        when r.table_name = 'addon_station_coverage' then 'fakturerad stationstäckning'
        when r.table_name = 'contract_additions' then 'avtalstillägg'
        when r.table_name = 'contract_billing_items' then 'faktureringsrader'
        when r.table_name = 'invoices' then 'fakturor'
        when r.table_name = 'cases' then 'ärenden'
        when r.table_name = 'case_rooms' then 'rum i ärenden'
        when r.table_name = 'sanitation_reports' then 'saneringsrapporter'
        when r.table_name = 'station_inspection_sessions' then 'kontrollrundor'
        when r.table_name = 'equipment_placements' then 'stationer utan koordinater'
        when r.table_name = 'floor_plans' then 'planritningar med inomhusstationer'
        when r.table_name = 'contracts' then 'avtal'
        when r.table_name = 'contract_sites' then 'avtalskopplingar'
        when r.table_name = 'visits' then 'besök'
        when r.table_name = 'recurring_schedules' then 'återkommande scheman'
        when r.table_name = 'customer_contacts' then 'kontaktpersoner'
        when r.table_name = 'customer_notes' then 'anteckningar'
        when r.table_name = 'special_reports' then 'specialrapporter'
        when r.table_name = 'customers' and r.column_name = 'region_customer_id' then 'vanliga enheter i regionen'
        when r.table_name = 'customers' and r.column_name = 'parent_customer_id' then 'underliggande kundrader'
        else r.table_name || '.' || r.column_name
      end;
      return next;
    end if;
  end loop;
end $$;

grant execute on function public.customer_reference_counts(uuid) to authenticated;
grant execute on function public.region_deletion_blockers(uuid) to authenticated;
