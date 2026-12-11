-- Etablering från teknikern (2026-12-11, godkänt av Christian)
--
-- 1. Spärr: en tekniker (my_case_scope().technician_id satt, inte is_staff
--    eller is_sales) får bara skapa ärenden i cases där hen själv är primär
--    tekniker. Undantag för de flöden som redan finns i teknikervyn:
--    a) Följeärende, kopia och delbesök (parent_case_id): ursprungsärendet
--       måste vara teknikerns (primär, sekundär, tertiär eller skapare).
--       En etablering får då bara behålla ursprungsärendets primära tekniker.
--    b) Följeärende i ronderingsmodalen (ingen parent_case_id): teknikern
--       står själv som sekundär eller tertiär på det nya ärendet.
--    c) Kontroller från ett återkommande schema som teknikern lägger åt en
--       kollega: det finns ett schema för kunden med den primära teknikern.
--    Undantag b och c gäller aldrig etableringar.
--    Service role, admin, koordinator och säljare berörs inte.
-- 2. Notistypen "Ny etablering från en tekniker", koordinatorn påslagen.

-- ---------------------------------------------------------------------------
-- 1. Spärren
create or replace function public.trg_cases_tekniker_skapar_egna()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_scope record;
  v_tek uuid;
begin
  select s.is_staff, s.is_sales, s.technician_id
    into v_scope
    from public.my_case_scope() s;

  v_tek := v_scope.technician_id;
  if v_tek is null or coalesce(v_scope.is_staff, false) or coalesce(v_scope.is_sales, false) then
    return new;
  end if;

  if new.primary_technician_id = v_tek then
    return new;
  end if;

  -- a) Följeärende, kopia, delbesök
  if new.parent_case_id is not null and exists (
    select 1 from public.cases p
     where p.id = new.parent_case_id
       and v_tek in (p.primary_technician_id, p.secondary_technician_id,
                     p.tertiary_technician_id, p.created_by_technician_id)
       and (new.service_type is distinct from 'establishment'
            or new.primary_technician_id is not distinct from p.primary_technician_id)
  ) then
    return new;
  end if;

  if new.service_type is distinct from 'establishment' then
    -- b) Teknikern är själv med på ärendet
    if v_tek = new.secondary_technician_id or v_tek = new.tertiary_technician_id then
      return new;
    end if;
    -- c) Kontroll i ett återkommande schema för kunden
    if new.primary_technician_id is not null and exists (
      select 1 from public.recurring_schedules r
       where r.customer_id = new.customer_id
         and r.technician_id = new.primary_technician_id
    ) then
      return new;
    end if;
  end if;

  raise exception 'Du kan bara skapa ärenden där du själv är primär tekniker.'
    using errcode = '42501';
end $$;

comment on function public.trg_cases_tekniker_skapar_egna() is
  'Tekniker skapar bara ärenden där de själva är primär tekniker. Undantag: följeärende/kopia/delbesök av eget ärende, eget deltagande som sekundär/tertiär, kontroll i återkommande schema. Etableringar: bara egen primär (eller ursprungsärendets vid kopia).';

revoke all on function public.trg_cases_tekniker_skapar_egna() from public;

create or replace trigger c_cases_tekniker_skapar_egna
  before insert on public.cases
  for each row execute function public.trg_cases_tekniker_skapar_egna();

-- ---------------------------------------------------------------------------
-- 2. Notistypen
insert into public.notification_types
  (key, kategori, etikett, beskrivning, mottagare, mottagare_text, epost_standard, ordning)
values
  ('establishment_created', 'Ärenden och tickets', 'Ny etablering från en tekniker',
   'En tekniker har skapat ett etableringsärende.', 'roll', 'Alla med rollen påslagen', false, 60)
on conflict (key) do nothing;

insert into public.notification_type_roles (type_key, role, enabled)
select 'establishment_created', r.role, r.role = 'koordinator'
  from (values ('admin'), ('koordinator'), ('technician'), ('säljare')) as r(role)
on conflict (type_key, role) do nothing;
