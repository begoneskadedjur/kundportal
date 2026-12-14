-- Systemorsak när schemat eller en uppsägning tar bort kontrollbesök (2026-12-14).
-- recurringScheduleService och terminationVisits sätter bara status Borttaget,
-- utan deleted_at och utan orsak. Statistiken (Avslutade ärenden) räknar bara
-- ärenden som en person tagit bort (deleted_at satt), så de här ska INTE in där,
-- men orsaken visar i efterhand varför besöket försvann.
-- Gäller bara kontroller och avetableringar: extrabesök och etableringar utan
-- orsak är gamla handborttagningar från innan orsak blev obligatorisk.

create or replace function public.satt_systemorsak_borttaget()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Borttaget'
     and old.status is distinct from 'Borttaget'
     and new.deleted_at is null
     and new.close_reason is null
     and new.service_type in ('inspection', 'decommission') then
    new.close_reason := 'borttaget_av_schemat';
  end if;
  return new;
end $$;

create trigger trg_cases_systemorsak_borttaget
  before update on public.cases
  for each row execute function public.satt_systemorsak_borttaget();

-- Befintliga rader (112 st per 2026-12-14)
update public.cases
   set close_reason = 'borttaget_av_schemat'
 where status = 'Borttaget'
   and deleted_at is null
   and close_reason is null
   and service_type in ('inspection', 'decommission');
