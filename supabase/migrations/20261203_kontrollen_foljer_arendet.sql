-- Kontrollen följer ärendet.
--
-- Varje schemalagd kontroll (station_inspection_sessions) hör ihop med ett
-- ärende (cases) via case_id. Koordinatorn flyttar och byter tekniker på
-- ärendet. Hittills följde kontrollen inte med, så teknikerns sida Stationer,
-- kundkortets rond och uppföljningen kunde visa en annan tekniker eller en
-- annan dag än ärendet.
--
-- Beslut av Christian 2026-12-03: den som har ärendet är den som ska göra
-- kontrollen, och så ska det vara överallt.
--
-- Triggern nedan låter öppna kontroller (scheduled, in_progress) ta över
-- ärendets tekniker och tid varje gång de ändras på ärendet. Utförda och
-- inställda kontroller rörs aldrig.
--
-- Körs med anroparens rättigheter. Personal och tekniker får redan skriva i
-- station_inspection_sessions (policyn sis_internal_all).

create or replace function public.kontrollen_foljer_arendet()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update public.station_inspection_sessions s
     set technician_id = new.primary_technician_id,
         scheduled_at  = new.scheduled_start,
         scheduled_end = new.scheduled_end
   where s.case_id = new.id
     and s.status in ('scheduled', 'in_progress')
     and (s.technician_id is distinct from new.primary_technician_id
       or s.scheduled_at  is distinct from new.scheduled_start
       or s.scheduled_end is distinct from new.scheduled_end);
  return null;
end;
$$;

comment on function public.kontrollen_foljer_arendet() is
  'Öppna kontroller tar över ärendets tekniker och tid när de ändras på ärendet.';

create trigger kontrollen_foljer_arendet
  after update of primary_technician_id, scheduled_start, scheduled_end on public.cases
  for each row
  when (old.primary_technician_id is distinct from new.primary_technician_id
     or old.scheduled_start is distinct from new.scheduled_start
     or old.scheduled_end is distinct from new.scheduled_end)
  execute function public.kontrollen_foljer_arendet();

-- KÖRD 2026-12-09 efter Christians ja (klicktestet av avetableringen visade luckan). Tidigare: vill först stämma av med teknikerna vem som
-- ska äga vad. Triggern rör bara den enskilda kontrollen. Kundens schema
-- (recurring_schedules.technician_id) och övriga kontroller hos kunden
-- påverkas inte när en annan tekniker läggs på ett ärende.
--
-- De öppna kontroller som redan har glidit isär rättas INTE här. Den
-- rättningen ligger i 20261203_kontrollen_foljer_arendet_rattning.sql och
-- körs först efter Christians besked.
