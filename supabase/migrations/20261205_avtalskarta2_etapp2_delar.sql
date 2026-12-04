-- Avtalskarta 2, etapp 2 (2026-12-05): datamodell för avtalsdelar.
-- Bara schema och funktioner. Inga befintliga rader ändras.
--
-- 1. contract_parts: avtalets delar (prispost med position, namn, prismodell,
--    pris, takt, valfri prislista, referens och kontakt, avtalat antal).
-- 2. contract_sites.part_id + agreed_station_counts. part_id null = avrop
--    eller "ingen del ännu" (alla befintliga rader).
-- 3. cases.contract_part_id, sätts av triggern från enheten.
-- 4. contract_part_for_unit: delen enheten ligger i inom avtalet.
-- 5. addon_service_price: delens prislista prövas efter avtalets och före
--    kundens. Inga delar finns, så alla priser är oförändrade.
-- 6. contract_unit_effective: effektiva värden och källa per fält för en enhet.

-- ---------------------------------------------------------------------------
-- 1. Avtalsdelar
create table if not exists public.contract_parts (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts(id) on delete cascade,
  position text null,
  name text not null,
  pricing_model text not null default 'fixed'
    check (pricing_model in ('fixed', 'per_unit', 'none')),
  unit_price numeric null,
  visit_frequency text null,
  visits_per_year smallint null,
  price_list_id uuid null references public.price_lists(id),
  invoice_reference text null,
  contact_person text,
  contact_email text,
  contact_phone text,
  agreed_station_counts jsonb null,
  carrier_item_id uuid null references public.case_billing_items(id) on delete set null,
  sort_order int default 0,
  active_from date null,
  active_to date null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

comment on table public.contract_parts is
  'Avtalsdelar (Avtalskarta 2). Premie per del: fixed = unit_price per år, per_unit = unit_price per enhet och år, none = ingen egen premie. carrier_item_id = § 4-raden som bär delens andel.';

create index if not exists contract_parts_contract_idx on public.contract_parts(contract_id);
create index if not exists contract_parts_carrier_idx on public.contract_parts(carrier_item_id);

create or replace function public.trg_contract_parts_updated_at()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace trigger contract_parts_updated_at
  before update on public.contract_parts
  for each row execute function public.trg_contract_parts_updated_at();

alter table public.contract_parts enable row level security;

-- Samma läsmönster som contract_sites (alla inloggade läser). Skrivning bara
-- för personal (admin, koordinator, tekniker, säljare).
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'contract_parts' and policyname = 'authenticated_read_contract_parts') then
    create policy authenticated_read_contract_parts on public.contract_parts
      for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contract_parts' and policyname = 'internal_write_contract_parts') then
    create policy internal_write_contract_parts on public.contract_parts
      for all to authenticated
      using (public.is_internal_user())
      with check (public.is_internal_user());
  end if;
end $$;

grant select, insert, update, delete on public.contract_parts to authenticated;
grant all on public.contract_parts to service_role;

-- ---------------------------------------------------------------------------
-- 2. Enheternas del och avtalat antal
alter table public.contract_sites
  add column if not exists part_id uuid null references public.contract_parts(id) on delete set null;
alter table public.contract_sites
  add column if not exists agreed_station_counts jsonb null;
create index if not exists contract_sites_part_idx on public.contract_sites(part_id);

-- ---------------------------------------------------------------------------
-- 3. Ärendets del
alter table public.cases
  add column if not exists contract_part_id uuid null references public.contract_parts(id) on delete set null;
create index if not exists cases_contract_part_idx on public.cases(contract_part_id);

-- ---------------------------------------------------------------------------
-- 4. Delen enheten ligger i (null = avrop, ingen del eller inget entydigt avtal)
create or replace function public.contract_part_for_unit(p_unit_id uuid, p_contract_id uuid default null)
returns uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_contract uuid := p_contract_id;
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_part uuid;
begin
  if p_unit_id is null then return null; end if;
  if v_contract is null then
    v_contract := public.contract_for_unit_unique(p_unit_id);
  end if;
  if v_contract is null then return null; end if;

  select cs.part_id into v_part
  from contract_sites cs
  join contract_parts cp on cp.id = cs.part_id
  where cs.contract_id = v_contract
    and cs.customer_id = p_unit_id
    and (cs.active_from is null or cs.active_from <= v_today)
    and (cs.active_to is null or cs.active_to >= v_today)
    and (cp.active_to is null or cp.active_to >= v_today)
  order by cs.active_to nulls first, cs.created_at desc
  limit 1;

  return v_part;
end $$;

comment on function public.contract_part_for_unit(uuid, uuid) is
  'Avtalsdelen enheten ligger i (aktiv contract_sites-rad). Utan avtal används enhetens enda levande avtal. Null = avrop eller ingen del.';

revoke all on function public.contract_part_for_unit(uuid, uuid) from public;
grant execute on function public.contract_part_for_unit(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Ärenden får avtal och del från enheten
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
  if new.contract_part_id is null and new.contract_id is not null and new.customer_id is not null then
    begin
      new.contract_part_id := public.contract_part_for_unit(new.customer_id, new.contract_id);
    exception when others then
      raise warning 'trg_cases_contract_from_unit: delen kunde inte sättas: %', sqlerrm;
    end;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Prisuppslaget: avtal → del → kund (enhet, huvudkontor) → förval → tjänst
create or replace function public.addon_service_price(p_service_id uuid, p_customer_id uuid, p_contract_id uuid default null)
returns numeric
language plpgsql
stable
set search_path to 'public'
as $function$
declare
  v_list uuid;
  v_parent uuid;
  v_price numeric;
  v_part uuid;
begin
  if p_service_id is null then return null; end if;
  if p_contract_id is not null then
    select price_list_id into v_list from contracts where id = p_contract_id;
    if v_list is not null then
      select custom_price into v_price from price_list_items
      where price_list_id = v_list and service_id = p_service_id limit 1;
      if v_price is not null and v_price > 0 then return v_price; end if;
    end if;
  end if;
  -- Avtalsdelens prislista, bara när enheten ligger i en del som har en
  v_part := public.contract_part_for_unit(p_customer_id, p_contract_id);
  if v_part is not null then
    select price_list_id into v_list from contract_parts where id = v_part;
    if v_list is not null then
      v_price := null;
      select custom_price into v_price from price_list_items
      where price_list_id = v_list and service_id = p_service_id limit 1;
      if v_price is not null and v_price > 0 then return v_price; end if;
    end if;
  end if;
  v_list := null;
  v_price := null;
  select price_list_id, parent_customer_id into v_list, v_parent from customers where id = p_customer_id;
  if v_list is null and v_parent is not null then
    select price_list_id into v_list from customers where id = v_parent;
  end if;
  if v_list is not null then
    select custom_price into v_price from price_list_items
    where price_list_id = v_list and service_id = p_service_id limit 1;
    if v_price is not null and v_price > 0 then return v_price; end if;
  end if;
  select pli.custom_price into v_price from price_list_items pli
  join price_lists pl on pl.id = pli.price_list_id
  where pl.is_default = true and pl.is_active = true and pli.service_id = p_service_id
  limit 1;
  if v_price is not null and v_price > 0 then return v_price; end if;
  select base_price into v_price from services where id = p_service_id;
  if v_price is not null and v_price > 0 then return v_price; end if;
  return null;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Effektiva värden för en enhet med källa per fält
--    Kedja: enhet (customers + contract_sites) → del → avtal → kund (huvudkontor).
--    Prislistan följer prisuppslagets ordning: avtal → del → enhet → kund.
create or replace function public.contract_unit_effective(p_unit_id uuid, p_contract_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_contract_id uuid := p_contract_id;
  u customers%rowtype;
  hk customers%rowtype;
  c contracts%rowtype;
  cs contract_sites%rowtype;
  p contract_parts%rowtype;
  v_has_parent boolean;
  v_out jsonb := '{}'::jsonb;
begin
  if p_unit_id is null then return null; end if;
  if not (public.is_internal_user() or coalesce(auth.role(), '') = 'service_role') then
    return null;
  end if;

  select * into u from customers where id = p_unit_id;
  if not found then return null; end if;
  v_has_parent := u.parent_customer_id is not null;
  if v_has_parent then
    select * into hk from customers where id = u.parent_customer_id;
  else
    hk := u;
  end if;

  if v_contract_id is null then
    v_contract_id := public.contract_for_unit_unique(p_unit_id);
  end if;
  if v_contract_id is not null then
    select * into c from contracts where id = v_contract_id;
    select * into cs from contract_sites x
    where x.contract_id = v_contract_id and x.customer_id = p_unit_id
      and (x.active_from is null or x.active_from <= v_today)
      and (x.active_to is null or x.active_to >= v_today)
    order by x.active_to nulls first, x.created_at desc
    limit 1;
    if cs.part_id is not null then
      select * into p from contract_parts where id = cs.part_id;
    end if;
  end if;

  v_out := jsonb_build_object(
    'unit_id', p_unit_id,
    'contract_id', v_contract_id,
    'part_id', p.id,
    'part_name', p.name,
    'part_position', p.position,
    'contract_site_id', cs.id
  );

  -- Fakturareferens: enhet → del → avtal → kund
  v_out := v_out || jsonb_build_object('billing_reference',
    case
      when v_has_parent and nullif(u.billing_reference, '') is not null then jsonb_build_object('value', u.billing_reference, 'source', 'enhet')
      when nullif(p.invoice_reference, '') is not null then jsonb_build_object('value', p.invoice_reference, 'source', 'del')
      when nullif(c.invoice_reference, '') is not null then jsonb_build_object('value', c.invoice_reference, 'source', 'avtal')
      when nullif(hk.billing_reference, '') is not null then jsonb_build_object('value', hk.billing_reference, 'source', 'kund')
      else jsonb_build_object('value', null, 'source', null)
    end);

  -- Kontakt: enhet → del → kund
  v_out := v_out || jsonb_build_object('contact_person',
    case
      when v_has_parent and nullif(u.contact_person, '') is not null then jsonb_build_object('value', u.contact_person, 'source', 'enhet')
      when nullif(p.contact_person, '') is not null then jsonb_build_object('value', p.contact_person, 'source', 'del')
      when nullif(hk.contact_person, '') is not null then jsonb_build_object('value', hk.contact_person, 'source', 'kund')
      else jsonb_build_object('value', null, 'source', null)
    end);
  v_out := v_out || jsonb_build_object('contact_email',
    case
      when v_has_parent and nullif(u.contact_email, '') is not null then jsonb_build_object('value', u.contact_email, 'source', 'enhet')
      when nullif(p.contact_email, '') is not null then jsonb_build_object('value', p.contact_email, 'source', 'del')
      when nullif(hk.contact_email, '') is not null then jsonb_build_object('value', hk.contact_email, 'source', 'kund')
      else jsonb_build_object('value', null, 'source', null)
    end);
  v_out := v_out || jsonb_build_object('contact_phone',
    case
      when v_has_parent and nullif(u.contact_phone, '') is not null then jsonb_build_object('value', u.contact_phone, 'source', 'enhet')
      when nullif(p.contact_phone, '') is not null then jsonb_build_object('value', p.contact_phone, 'source', 'del')
      when nullif(hk.contact_phone, '') is not null then jsonb_build_object('value', hk.contact_phone, 'source', 'kund')
      else jsonb_build_object('value', null, 'source', null)
    end);

  -- Takt: enhet (contract_sites) → del → avtal. Antal besök per år väljs för
  -- sig i samma ordning (som tidigare: enhetens antal vinner även när takten
  -- kommer från avtalet).
  v_out := v_out || jsonb_build_object('visit_frequency',
    jsonb_build_object(
      'value', coalesce(nullif(cs.visit_frequency, ''), nullif(p.visit_frequency, ''), nullif(c.visit_frequency, '')),
      'visits_per_year', coalesce(cs.visits_per_year, p.visits_per_year, c.visits_per_year),
      'source', case
        when nullif(cs.visit_frequency, '') is not null then 'enhet'
        when nullif(p.visit_frequency, '') is not null then 'del'
        when nullif(c.visit_frequency, '') is not null then 'avtal'
      end
    ));

  -- Prislista: avtal → del → enhet → kund (samma ordning som addon_service_price)
  v_out := v_out || jsonb_build_object('price_list_id',
    case
      when c.price_list_id is not null then jsonb_build_object('value', c.price_list_id, 'source', 'avtal')
      when p.price_list_id is not null then jsonb_build_object('value', p.price_list_id, 'source', 'del')
      when v_has_parent and u.price_list_id is not null then jsonb_build_object('value', u.price_list_id, 'source', 'enhet')
      when hk.price_list_id is not null then jsonb_build_object('value', hk.price_list_id, 'source', 'kund')
      else jsonb_build_object('value', null, 'source', null)
    end);

  -- Avtalat antal stationer: enhet → del
  v_out := v_out || jsonb_build_object('agreed_station_counts',
    case
      when cs.agreed_station_counts is not null then jsonb_build_object('value', cs.agreed_station_counts, 'source', 'enhet')
      when p.agreed_station_counts is not null then jsonb_build_object('value', p.agreed_station_counts, 'source', 'del')
      else jsonb_build_object('value', null, 'source', null)
    end);

  return v_out;
end $$;

comment on function public.contract_unit_effective(uuid, uuid) is
  'Effektiva värden för en enhet med källa per fält (enhet, del, avtal, kund). Bara för personal. Utan avtal används enhetens enda levande avtal.';

revoke all on function public.contract_unit_effective(uuid, uuid) from public;
grant execute on function public.contract_unit_effective(uuid, uuid) to authenticated, service_role;
