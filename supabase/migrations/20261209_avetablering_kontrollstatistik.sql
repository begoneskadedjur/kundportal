-- 20261209_avetablering_kontrollstatistik.sql
-- Avetableringens sista kontroll räknas som en kontroll (Christian 2026-12-09).
--
-- sync_inspection_session_totals räknar om stationstotalen på alla öppna
-- kontrollbesök till antalet AKTIVA stationer varje gång en station byter
-- status. I en avetablering hämtas stationerna upp under besöket, så totalen
-- sjönk till 0 medan kontrollen pågick och den utförda kontrollen fick till
-- exempel 24 kontrollerade av 0. Avetableringens kontrollbesök behåller nu
-- totalen som sattes när besöket skapades. Övriga kontrollbesök som förut.

CREATE OR REPLACE FUNCTION public.sync_inspection_session_totals(p_customer_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_customer_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE station_inspection_sessions s
  SET
    total_outdoor_stations = (
      SELECT count(*) FROM equipment_placements ep
      WHERE ep.customer_id = p_customer_id AND ep.status = 'active'
    ),
    total_indoor_stations = (
      SELECT count(*) FROM indoor_stations st
      JOIN floor_plans fp ON fp.id = st.floor_plan_id
      WHERE fp.customer_id = p_customer_id AND st.status = 'active'
    )
  WHERE s.customer_id = p_customer_id
    AND s.status IN ('scheduled', 'in_progress')
    AND NOT EXISTS (
      SELECT 1 FROM cases c
      WHERE c.id = s.case_id AND c.service_type = 'decommission'
    );
END;
$function$;
