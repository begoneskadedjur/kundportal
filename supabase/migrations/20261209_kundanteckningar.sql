-- 20261209_kundanteckningar.sql
-- Anteckningar på kundkortet (Avtalskarta 2, önskemål 2026-12-09).
-- En anteckning hör till en kundrad (kunden eller en enhet) och valfritt till
-- ett avtal och en del, så att den följer trädets urval. Tre sorter: viktigt,
-- uppföljning och övrigt. Uppföljningsdatum valfritt, klarmarkering med vem
-- och när. Bara admin och koordinator läser och skriver; tekniker, säljare
-- och kunder ser inget.
--
-- Bara nya objekt: create ... if not exists / create or replace, aldrig DROP.

create table if not exists public.customer_notes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  contract_id uuid null references public.contracts(id) on delete set null,
  part_id uuid null references public.contract_parts(id) on delete set null,
  kind text not null default 'ovrigt' check (kind in ('viktigt', 'uppfoljning', 'ovrigt')),
  text text not null check (length(btrim(text)) > 0),
  follow_up_date date null,
  done_at timestamptz null,
  done_by uuid null,
  done_by_name text null,
  created_by uuid null default auth.uid(),
  created_by_name text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.customer_notes is
  'Interna anteckningar på kundkortet (admin och koordinator). customer_id = kunden eller enheten, contract_id/part_id följer trädets urval. kind: viktigt, uppfoljning, ovrigt. Förfallen uppföljning (follow_up_date <= i dag, done_at null) blir en rad i Att göra.';

create index if not exists customer_notes_customer_idx on public.customer_notes(customer_id);
create index if not exists customer_notes_contract_idx on public.customer_notes(contract_id);
create index if not exists customer_notes_part_idx on public.customer_notes(part_id);

create or replace function public.trg_customer_notes_updated_at()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace trigger customer_notes_updated_at
  before update on public.customer_notes
  for each row execute function public.trg_customer_notes_updated_at();

-- Admin eller koordinator (rollen eller flaggorna), inte tekniker, säljare eller kunder
create or replace function public.customer_notes_is_office()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (
        p.is_admin = true
        or p.is_koordinator = true
        or p.role::text in ('admin', 'koordinator')
      )
  );
$$;

grant execute on function public.customer_notes_is_office() to authenticated, service_role;

alter table public.customer_notes enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'customer_notes' and policyname = 'office_read_customer_notes') then
    create policy office_read_customer_notes on public.customer_notes
      for select to authenticated using (public.customer_notes_is_office());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'customer_notes' and policyname = 'office_insert_customer_notes') then
    create policy office_insert_customer_notes on public.customer_notes
      for insert to authenticated with check (public.customer_notes_is_office());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'customer_notes' and policyname = 'office_update_customer_notes') then
    create policy office_update_customer_notes on public.customer_notes
      for update to authenticated
      using (public.customer_notes_is_office())
      with check (public.customer_notes_is_office());
  end if;
end $$;

-- Ingen delete-policy: anteckningar markeras klara, de raderas inte.
grant select, insert, update on public.customer_notes to authenticated;
grant all on public.customer_notes to service_role;
