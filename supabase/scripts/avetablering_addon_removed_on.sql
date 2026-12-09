-- Rättning av gamla rader: avtalsstationer (inte tillägg) som fått
-- addon_removed_on vid upphämtning. Triggern addon_station_dates sätter sedan
-- 2026-12-09 (migration 20261209_avetablering_rattningar) datumet bara på tillägg.
-- VÄNTAR PÅ JA. Torrkörning 2026-12-09: 6 utomhus, 1 inomhus, ingen med addon_contract_id.
--
-- Torrkörning:
--   select 'ute' as var, id, customer_id, status, addon_removed_on from equipment_placements
--    where not coalesce(is_addon, false) and addon_removed_on is not null
--   union all
--   select 'inne', s.id, fp.customer_id, s.status, s.addon_removed_on from indoor_stations s join floor_plans fp on fp.id = s.floor_plan_id
--    where not coalesce(s.is_addon, false) and s.addon_removed_on is not null;

update public.equipment_placements set addon_removed_on = null
 where not coalesce(is_addon, false) and addon_removed_on is not null;
update public.indoor_stations set addon_removed_on = null
 where not coalesce(is_addon, false) and addon_removed_on is not null;
