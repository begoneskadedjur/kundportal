-- KÖRD 2026-12-09: 22 kontroller rättade. Före rättningen fick 5 ärenden utan tekniker (BE-0008805, -8811, -8533, -8829, -8835) kontrollens tekniker (Mathias Carlsson), så att kontrollerna inte blev teknikerlösa.
--
-- Engångsrättning av de öppna kontroller som har glidit isär från sitt ärende
-- (2026-12-03: 14 med annan tekniker än ärendet, 7 med annan tid).
-- Kontrollen tar över ärendets tekniker och tid. 12 av raderna hör till
-- ärenden utan tekniker och blir då kontroller utan tekniker.
-- Utförda och inställda kontroller rörs inte.

update public.station_inspection_sessions s
   set technician_id = c.primary_technician_id,
       scheduled_at  = c.scheduled_start,
       scheduled_end = c.scheduled_end
  from public.cases c
 where c.id = s.case_id
   and s.status in ('scheduled', 'in_progress')
   and c.scheduled_start is not null
   and (s.technician_id is distinct from c.primary_technician_id
     or s.scheduled_at  is distinct from c.scheduled_start
     or s.scheduled_end is distinct from c.scheduled_end);
