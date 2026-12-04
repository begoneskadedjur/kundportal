-- Avtalskarta 2: WBAB:s scheman mot avtalets takt (varje kvartal).
-- BARA TORRKÖRNING. Beskrivning: docs/avtalskarta2/wbab-scheman.md
--
-- Avtalet d86fbf4e (Skadedjursavtal GNU 2026/60) och alla tre delarna säger
-- varje kvartal. 29 av 31 aktiva scheman går varje halvår. Skriptet räknar ut
-- vad en rättning skulle ändra:
--   * schemats frekvens semi_annual -> quarterly (29 rader)
--   * nya besök i de kvartal som i dag saknar besök, från i dag till schemats
--     generated_until. Befintliga besök och datum rörs inte: halvårsbesöken
--     ligger redan i varannan kvartalsperiod räknat från schemats start.
--   * belastningen per tekniker och månad.
--
-- Datumen är schemaguidens IDEALDATUM (mönstret first_weekday, first_tuesday,
-- first_wednesday, röda dagar enligt src/utils/swedishHolidays.ts). Generatorn
-- i appen flyttar dessutom vid krock med teknikerns bokningar, frånvaro och
-- arbetstider, så verkliga datum kan hamna några dagar senare i samma kvartal.
-- Kolumnen "bokat_samma_dag" visar hur mycket teknikern redan har den dagen.
--
-- v_torr = true (förval): inget ändras, rapporten står i felmeddelandet
--   ('TORR: ...') och allt rullas tillbaka.
-- v_torr = false: STOPPAS medvetet. En skarp rättning ska gå genom appens
-- schematjänst (recurringScheduleService: ärende + kontrollrunda per besök,
-- ärendenummer, stationsantal, krockkontroll) efter Christians beslut, inte
-- genom SQL.

do $$
declare
  v_torr constant boolean := true;   -- skarp körning är inte byggd, se ovan
  k_wbab constant uuid := 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9';
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  -- Röda dagar december 2026 till och med 2028 (samma lista som swedishHolidays.ts)
  v_hol date[] := array[
    '2026-12-24','2026-12-25','2026-12-26','2026-12-31',
    '2027-01-01','2027-01-06','2027-03-26','2027-03-28','2027-03-29','2027-05-01','2027-05-06','2027-05-16',
    '2027-06-06','2027-06-25','2027-06-26','2027-11-06','2027-12-24','2027-12-25','2027-12-26','2027-12-31',
    '2028-01-01','2028-01-06','2028-04-14','2028-04-16','2028-04-17','2028-05-01','2028-05-25','2028-06-04',
    '2028-06-06','2028-06-23','2028-06-24','2028-11-04','2028-12-24','2028-12-25','2028-12-26','2028-12-31'
  ]::date[];
  r record;
  v_pstart date;
  v_pend date;
  v_seg date;
  v_date date;
  v_target int;
  v_n int := 0;
  v_rep jsonb;
begin
  create temp table _nya (
    schedule_id uuid, enhet text, del text, tekniker text, technician_id uuid,
    kvartal_fran date, kvartal_till date, datum date, tid time, minuter int, pagaende boolean
  ) on commit drop;

  for r in
    select rs.*, coalesce(cu.site_name, cu.company_name) enhet,
           (select 'Pos. ' || p.position from contract_sites cs join contract_parts p on p.id = cs.part_id
             where cs.contract_id = rs.contract_id and cs.customer_id = rs.customer_id and cs.active_to is null limit 1) del,
           t.name tekniker
      from recurring_schedules rs
      join customers cu on cu.id = rs.customer_id
      left join technicians t on t.id = rs.technician_id
     where rs.contract_id = k_wbab and rs.status = 'active' and rs.frequency = 'semi_annual'
     order by rs.schedule_start_date, enhet
  loop
    v_pstart := r.schedule_start_date;
    while v_pstart < r.generated_until loop
      v_pend := (v_pstart + interval '3 months')::date - 1;
      -- Bara kvartal som inte är slut och som saknar besök i dag
      if v_pend >= v_today and not exists (
           select 1 from station_inspection_sessions s
            where s.recurring_schedule_id = r.id and coalesce(s.status, '') <> 'cancelled'
              and (s.scheduled_at at time zone 'Europe/Stockholm')::date between v_pstart and v_pend) then
        v_seg := greatest(v_pstart, v_today + 1);
        -- Idealdatum enligt mönstret (inspectionDateGenerator.findIdealDate)
        if r.day_pattern = 'first_weekday' then
          v_date := v_seg;
          while extract(isodow from v_date) > 5 or v_date = any(v_hol) loop v_date := v_date + 1; end loop;
        else
          v_target := case r.day_pattern when 'first_monday' then 1 when 'first_tuesday' then 2
                        when 'first_wednesday' then 3 when 'first_thursday' then 4 when 'first_friday' then 5 end;
          if v_target is null then raise exception 'AVBRUTET: okänt dagmönster % på schema %', r.day_pattern, r.id; end if;
          v_date := v_seg;
          while extract(isodow from v_date) <> v_target loop v_date := v_date + 1; end loop;
          if v_date = any(v_hol) then
            if v_date + 7 <= v_pend and not (v_date + 7 = any(v_hol)) then
              v_date := v_date + 7;
            else
              v_date := v_date + 1;
              while extract(isodow from v_date) > 5 or v_date = any(v_hol) loop v_date := v_date + 1; end loop;
            end if;
          end if;
        end if;
        insert into _nya values (r.id, r.enhet, r.del, r.tekniker, r.technician_id, v_pstart, v_pend, v_date,
                                 r.preferred_time, r.estimated_duration_minutes, v_pstart <= v_today);
      end if;
      v_pstart := (v_pstart + interval '3 months')::date;
    end loop;
  end loop;

  select count(*) into v_n from _nya;

  v_rep := jsonb_build_object(
    'idag', v_today,
    'scheman_halvar_till_kvartal', (select count(*) from recurring_schedules
                                     where contract_id = k_wbab and status = 'active' and frequency = 'semi_annual'),
    'scheman_redan_kvartal', (select count(*) from recurring_schedules
                               where contract_id = k_wbab and status = 'active' and frequency = 'quarterly'),
    'befintliga_framtida_besok_orora', (select count(*) from station_inspection_sessions s join recurring_schedules rs on rs.id = s.recurring_schedule_id
                                         where rs.contract_id = k_wbab and rs.frequency = 'semi_annual' and rs.status = 'active'
                                           and s.completed_at is null and s.scheduled_at >= now()),
    'nya_besok', v_n,
    'nya_besok_pagaende_kvartal', (select count(*) from _nya where pagaende),
    'per_tekniker', (select jsonb_object_agg(coalesce(tekniker, 'ingen'), jsonb_build_object('besok', n, 'timmar', round(m / 60.0, 1)))
                      from (select tekniker, count(*) n, sum(minuter) m from _nya group by 1) x),
    'per_manad', (select jsonb_object_agg(manad, n order by manad)
                   from (select to_char(datum, 'YYYY-MM') manad, count(*) n from _nya group by 1) x),
    'per_tekniker_och_manad', (select jsonb_object_agg(k, v)
                   from (select coalesce(tekniker, 'ingen') || ' ' || to_char(datum, 'YYYY-MM') k,
                                jsonb_build_object('besok', count(*), 'timmar', round(sum(minuter) / 60.0, 1)) v
                           from _nya group by 1) x),
    'besok', (select jsonb_agg(jsonb_build_object(
                 'schema', left(n.schedule_id::text, 8), 'enhet', n.enhet, 'del', n.del, 'tekniker', n.tekniker,
                 'kvartal', n.kvartal_fran || ' till ' || n.kvartal_till, 'datum', n.datum, 'tid', n.tid,
                 'minuter', n.minuter, 'pagaende_kvartal', n.pagaende,
                 'bokat_samma_dag', (select count(*) from station_inspection_sessions s
                                      where s.technician_id = n.technician_id and s.completed_at is null
                                        and (s.scheduled_at at time zone 'Europe/Stockholm')::date = n.datum)
                                  + (select count(*) from cases c
                                      where c.primary_technician_id = n.technician_id and c.deleted_at is null
                                        and (c.scheduled_start at time zone 'Europe/Stockholm')::date = n.datum
                                        and not exists (select 1 from station_inspection_sessions s2 where s2.case_id = c.id)))
               order by n.datum, n.enhet) from _nya n)
  );

  if v_torr then
    raise exception 'TORR: %', v_rep;
  end if;
  raise exception 'STOPP: skarp rättning görs via appens schematjänst efter beslut, inte i SQL. Inget ändrat.';
end $$;
