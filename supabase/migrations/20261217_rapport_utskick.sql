-- Flera mottagare för rapporter (2026-12-17).
-- Saneringsrapport, ärenderapport och kontrollrapport kan skickas till flera
-- adresser i ett mejl. Varje utskick till kunden loggas här av servern
-- (api/send-work-report och api/generate-inspection-report-pdf, service key),
-- så att nästa utskick hos samma kund kan föreslå "Tidigare mottagare hos kunden".
--
-- Kundnyckeln avgör vad "samma kund" är:
--   avtalsärende (cases)          kund:<customer_id>
--   företagsärende (business)     org:<organisationsnummer, bara siffror>
--   privatärende (private)        privat:<kontaktpersonens e-post>
--   annars                        arende:<case_id>

create table if not exists public.rapport_utskick (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null,
  case_kalla text not null check (case_kalla in ('private_cases', 'business_cases', 'cases')),
  rapporttyp text not null check (rapporttyp in ('sanering', 'arende', 'kontroll')),
  kundnyckel text,
  mottagare text[] not null check (cardinality(mottagare) between 1 and 10),
  skickat_av uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists rapport_utskick_kund_idx on public.rapport_utskick (kundnyckel, created_at desc);
create index if not exists rapport_utskick_case_idx on public.rapport_utskick (case_id, created_at desc);

alter table public.rapport_utskick enable row level security;

create policy "Interna kan läsa rapport_utskick" on public.rapport_utskick
  for select to authenticated
  using ((select public.is_internal_user()));

-- Ingen insert/update-policy: bara servern (service key) skriver.

-- Kundnyckel för ett ärende
create or replace function public.rapport_kundnyckel(p_case_id uuid, p_kalla text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
begin
  if p_kalla = 'cases' then
    select 'kund:' || c.customer_id::text into v
      from public.cases c where c.id = p_case_id and c.customer_id is not null;
  elsif p_kalla = 'business_cases' then
    select case when length(regexp_replace(coalesce(b.org_nr, ''), '\D', '', 'g')) >= 10
                then 'org:' || regexp_replace(b.org_nr, '\D', '', 'g') end
      into v
      from public.business_cases b where b.id = p_case_id;
  elsif p_kalla = 'private_cases' then
    select case when nullif(trim(p.e_post_kontaktperson), '') is not null
                then 'privat:' || lower(trim(p.e_post_kontaktperson)) end
      into v
      from public.private_cases p where p.id = p_case_id;
  end if;
  return coalesce(v, 'arende:' || p_case_id::text);
end $$;

revoke execute on function public.rapport_kundnyckel(uuid, text) from public, anon;

-- Kundnyckeln sätts när raden skrivs
create or replace function public.satt_rapport_kundnyckel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.kundnyckel := public.rapport_kundnyckel(new.case_id, new.case_kalla);
  new.mottagare := array(select distinct lower(trim(m)) from unnest(new.mottagare) m where trim(m) <> '');
  return new;
end $$;

create trigger trg_rapport_utskick_kundnyckel
  before insert on public.rapport_utskick
  for each row execute function public.satt_rapport_kundnyckel();

-- Tidigare mottagare hos samma kund, senast använda först (högst 15)
create or replace function public.tidigare_rapportmottagare(p_case_id uuid, p_kalla text)
returns table (epost text, senast timestamptz, antal integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nyckel text;
begin
  if not public.is_internal_user() then
    return;
  end if;
  v_nyckel := public.rapport_kundnyckel(p_case_id, p_kalla);
  return query
    select m.epost, max(u.created_at) as senast, count(*)::integer as antal
      from public.rapport_utskick u
      cross join lateral unnest(u.mottagare) as m(epost)
     where u.kundnyckel = v_nyckel
     group by m.epost
     order by max(u.created_at) desc
     limit 15;
end $$;

revoke execute on function public.tidigare_rapportmottagare(uuid, text) from public, anon;
grant execute on function public.tidigare_rapportmottagare(uuid, text) to authenticated;
