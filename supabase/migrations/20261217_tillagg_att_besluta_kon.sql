-- 20261217_tillagg_att_besluta_kon.sql
-- Tillägg att besluta ska vara omöjliga att missa (3.161.0).
--
-- 1. addon_decision_queue(root): EN lista över obeslutade tilläggsstationer
--    per enhet och avtal, byggd på arbetslistans addon_decide-rader
--    (contract_work_items_internal). Per rad: utsättningen (första
--    markeringen), ärendet stationerna sattes ut på, teknikerna, stationerna
--    per typ med årspris och startdag (samma uppslag som beslutsrutan:
--    addon_annual_price_for_type utan avtal, addon_effective_from annars
--    utsättningsdagen) och avtalets nästa periodstart. Beloppet som fakturan
--    blir räknas i klienten och cronen med addonEconomics
--    (src/shared/addonDecisionQueue.ts), aldrig här.
--    Läses av Faktureringen, klockan, koordinatorns startsida och cronen
--    addon-decision-reminder. Behörighet: admin, koordinator eller
--    faktureringsansvarig (service role för cronen).
-- 2. Notisen "N tilläggsstationer att besluta · Kund" kan inte markeras läst
--    så länge något väntar på kunden. addon_pending_refresh_notifications
--    markerar den läst när inget kvarstår (oförändrad).
-- 3. addon_decision_reminders: påminnelsemejlet dag 2 går en gång per enhet,
--    avtal och utsättningsomgång (första markeringens dag).

create or replace function public.addon_decision_queue_internal(p_root_customer_id uuid default null)
returns table (
  root_customer_id uuid,
  root_name text,
  organization_id uuid,
  unit_id uuid,
  unit_name text,
  contract_id uuid,
  contract_name text,
  contract_annual_value numeric,
  station_count integer,
  annual_kr numeric,
  marked_at timestamptz,
  marked_day date,
  next_period_start date,
  types jsonb,
  cases jsonb,
  technicians jsonb
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
begin
  return query
  with w as (
    select w.root_customer_id as rid, w.root_name as rname, w.unit_id as uid, w.unit_name as uname,
           w.contract_id as cid, w.station_ids as ids, w.station_count as n, w.annual_kr as kr
    from contract_work_items_internal(p_root_customer_id) w
    where w.kind = 'addon_decide'
      and (p_root_customer_id is null or w.root_customer_id = p_root_customer_id)
  ), s as (
    select w.rid, w.uid, w.cid, x.*
    from w
    cross join lateral (
      select 'outdoor'::text as skind, e.id as sid, e.station_type_id as tid, e.addon_billing_model as model,
             e.addon_marked_at, e.placed_at, e.addon_effective_from, e.placed_by_technician_id as tech_id,
             e.placed_case_id as case_id
      from equipment_placements e where e.id = any(w.ids)
      union all
      select 'indoor', i.id, i.station_type_id, i.addon_billing_model,
             i.addon_marked_at, i.placed_at, i.addon_effective_from, i.placed_by_technician_id,
             i.placed_case_id
      from indoor_stations i where i.id = any(w.ids)
    ) x
  ), t as (
    select s.uid, s.cid, s.tid, s.model,
           count(*)::int as n,
           array_agg(s.sid) filter (where s.skind = 'outdoor') as out_ids,
           array_agg(s.sid) filter (where s.skind = 'indoor') as in_ids,
           min(coalesce(s.addon_effective_from, (s.placed_at at time zone 'Europe/Stockholm')::date)) as start_day
    from s
    group by s.uid, s.cid, s.tid, s.model
  )
  select
    w.rid,
    w.rname,
    r.organization_id,
    w.uid,
    w.uname,
    w.cid,
    coalesce(nullif(trim(ct.display_name), ''), nullif(trim(ct.label), ''), nullif(trim(ct.contract_type), ''), 'Avtal'),
    ct.annual_value,
    w.n,
    w.kr,
    m.marked_at,
    (m.marked_at at time zone 'Europe/Stockholm')::date,
    contract_next_period_start(w.cid, v_today),
    coalesce((
      select jsonb_agg(jsonb_build_object(
               'station_type_id', t.tid,
               'name', coalesce(st.name, 'Station'),
               'model', t.model,
               'count', t.n,
               'annual_each', addon_annual_price_for_type(t.tid, w.uid, null),
               'start_day', t.start_day,
               'outdoor_ids', coalesce(to_jsonb(t.out_ids), '[]'::jsonb),
               'indoor_ids', coalesce(to_jsonb(t.in_ids), '[]'::jsonb))
             order by t.n desc, coalesce(st.name, 'Station'))
      from t left join station_types st on st.id = t.tid
      where t.uid = w.uid and t.cid = w.cid
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('case_id', c.id, 'case_number', c.case_number, 'open', addon_case_is_open(c.id))
             order by c.case_number)
      from cases c
      where c.id in (select s.case_id from s where s.uid = w.uid and s.cid = w.cid)
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', tk.id, 'name', tk.name) order by tk.name)
      from technicians tk
      where tk.id in (select s.tech_id from s where s.uid = w.uid and s.cid = w.cid)
    ), '[]'::jsonb)
  from w
  join customers r on r.id = w.rid
  left join contracts ct on ct.id = w.cid
  cross join lateral (
    select min(coalesce(s.addon_marked_at, s.placed_at)) as marked_at
    from s where s.uid = w.uid and s.cid = w.cid
  ) m
  order by m.marked_at nulls last, w.rname, w.uname;
end
$function$;

revoke all on function public.addon_decision_queue_internal(uuid) from public, anon, authenticated;
grant execute on function public.addon_decision_queue_internal(uuid) to service_role;

-- Läsningen för portalen och cronen: admin, koordinator eller faktureringsansvarig
create or replace function public.addon_decision_queue(p_root_customer_id uuid default null)
returns table (
  root_customer_id uuid,
  root_name text,
  organization_id uuid,
  unit_id uuid,
  unit_name text,
  contract_id uuid,
  contract_name text,
  contract_annual_value numeric,
  station_count integer,
  annual_kr numeric,
  marked_at timestamptz,
  marked_day date,
  next_period_start date,
  types jsonb,
  cases jsonb,
  technicians jsonb,
  approvers text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_approvers text;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not exists (
    select 1 from profiles p
    where p.user_id = auth.uid() and coalesce(p.is_active, false)
      and (p.role in ('admin', 'koordinator') or coalesce(p.is_admin, false)
           or coalesce(p.is_koordinator, false) or coalesce(p.can_approve_invoices, false))
  ) then
    raise exception 'Behörighet saknas';
  end if;

  select string_agg(coalesce(nullif(trim(p.display_name), ''), p.email), ', ' order by coalesce(nullif(trim(p.display_name), ''), p.email))
    into v_approvers
  from profiles p
  where coalesce(p.can_approve_invoices, false) and coalesce(p.is_active, false);

  return query
    select q.*, v_approvers from addon_decision_queue_internal(p_root_customer_id) q;
end
$function$;

revoke all on function public.addon_decision_queue(uuid) from public, anon;
grant execute on function public.addon_decision_queue(uuid) to authenticated, service_role;

-- Notisen om tillägg att besluta blir inte läst förrän tilläggen är beslutade
create or replace function public.addon_decision_notis_hall_olast()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if exists (
    select 1 from contract_work_items_internal(new.case_id) w
    where w.kind = 'addon_decide' and w.root_customer_id = new.case_id
  ) then
    new.is_read := false;
    new.read_at := old.read_at;
  end if;
  return new;
end
$function$;

revoke all on function public.addon_decision_notis_hall_olast() from public, anon, authenticated;

create or replace trigger addon_decision_notis_hall_olast
  before update of is_read on public.notifications
  for each row
  when (new.is_read and not old.is_read and new.case_type = 'customer' and new.case_id is not null
        and new.title like '% att besluta · %')
  execute function public.addon_decision_notis_hall_olast();

-- Påminnelsemejlet dag 2: en gång per enhet, avtal och utsättningsomgång
create table if not exists public.addon_decision_reminders (
  id uuid primary key default gen_random_uuid(),
  root_customer_id uuid not null references public.customers(id) on delete cascade,
  unit_id uuid not null references public.customers(id) on delete cascade,
  contract_id uuid not null references public.contracts(id) on delete cascade,
  marked_day date not null,
  station_count integer not null,
  amount_kr numeric,
  recipients text[] not null default '{}',
  sent_at timestamptz not null default now(),
  unique (unit_id, contract_id, marked_day)
);

alter table public.addon_decision_reminders enable row level security;

comment on table public.addon_decision_reminders is
  'Påminnelsemejl om tillägg att besluta (cron addon-decision-reminder). En rad per enhet, avtal och utsättningsomgång. Bara service role.';
