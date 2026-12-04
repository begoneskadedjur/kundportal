-- Egna årstjänster för tilläggsstationer per stationstyp, och stationstypen Slagfälla (2026-12-04, Christian).
-- Tjänsterna motsvarar artiklar i Fortnox utan "avtal" i namnet (avtalsartiklarna 31-39 lämnas orörda):
--   44  Mekanisk fälla - avtalstid följer huvudavtal (fanns i Fortnox)
--   48  Betesstation - avtalstid följer huvudavtal  (Fortnox 48 döptes om från Vakant Gnagare)
--   49  Plåtstation - avtalstid följer huvudavtal   (Fortnox 49 döptes om från Vakant Gnagare)
--   260 Slagfälla - avtalstid följer huvudavtal     (ny i Fortnox)
-- Priser: 3 600 kr/år i Automatisk prislista och Standard avropsavtal (samma som tjänst 144 där),
-- i GNU 2026/60: mekanisk fälla 2 348 (flerfångsfälla i upphandlingen), betes- och plåtstation 2 100
-- (175 kr/mån). Slagfälla saknar pris i GNU 2026/60 tills vidare.
-- Befintliga tilläggsstationer bär sitt sparade årspris (addon_unit_price_annual) och påverkas inte.
-- Betongstation, avloppsfällor och klisterfällor ligger kvar på tjänst 144.

with nya as (
  insert into services (code, name, unit, group_id, is_active, base_price, sort_order, description,
                        show_in_booking, is_addon_service, is_contract_service, min_margin_percent, recommended_markup_percent)
  values
    ('44',  'Mekanisk fälla - avtalstid följer huvudavtal', 'st', '5fe0f651-1625-4a55-a26c-270255ec63e0', true, null, 44,
     'Årspris för mekanisk fälla som tillägg utöver avtal.', false, false, false, 20, 40),
    ('48',  'Betesstation - avtalstid följer huvudavtal', 'st', '5fe0f651-1625-4a55-a26c-270255ec63e0', true, null, 48,
     'Årspris för betesstation som tillägg utöver avtal.', false, false, false, 20, 40),
    ('49',  'Plåtstation - avtalstid följer huvudavtal', 'st', '5fe0f651-1625-4a55-a26c-270255ec63e0', true, null, 49,
     'Årspris för plåtstation som tillägg utöver avtal.', false, false, false, 20, 40),
    ('260', 'Slagfälla - avtalstid följer huvudavtal', 'st', '5fe0f651-1625-4a55-a26c-270255ec63e0', true, null, 260,
     'Årspris för slagfälla som tillägg utöver avtal.', false, false, false, 20, 40)
  returning id, code
),
priser as (
  insert into price_list_items (price_list_id, service_id, custom_price, discount_percent)
  select p.lista::uuid, n.id, p.pris, 0
  from (values
    ('29c82b33-284b-43ee-89ad-a97cc84eabb9', '44', 3600.00),
    ('29c82b33-284b-43ee-89ad-a97cc84eabb9', '48', 3600.00),
    ('29c82b33-284b-43ee-89ad-a97cc84eabb9', '49', 3600.00),
    ('29c82b33-284b-43ee-89ad-a97cc84eabb9', '260', 3600.00),
    ('64b37c96-2c5c-40bd-bc5d-d8d67b8bfe6c', '44', 3600.00),
    ('64b37c96-2c5c-40bd-bc5d-d8d67b8bfe6c', '48', 3600.00),
    ('64b37c96-2c5c-40bd-bc5d-d8d67b8bfe6c', '49', 3600.00),
    ('64b37c96-2c5c-40bd-bc5d-d8d67b8bfe6c', '260', 3600.00),
    ('917482c6-755f-421c-96fd-caec295ae71a', '44', 2348.00),
    ('917482c6-755f-421c-96fd-caec295ae71a', '48', 2100.00),
    ('917482c6-755f-421c-96fd-caec295ae71a', '49', 2100.00)
  ) as p(lista, kod, pris)
  join nya n on n.code = p.kod
  returning id
),
typer as (
  update station_types st
  set annual_service_id = n.id
  from nya n
  where (st.code, n.code) in (('mekanisk_falla', '44'), ('betesstation', '48'), ('platstation', '49'))
  returning st.id
),
slagfalla as (
  insert into station_types (code, name, description, prefix, color, icon, requires_serial_number,
                             measurement_unit, measurement_label, threshold_warning, threshold_critical,
                             threshold_direction, threshold_source, is_active, sort_order, annual_service_id)
  select 'slagfalla', 'Slagfälla', 'Slagfälla för råtta eller mus, inomhus och utomhus', 'SF', '#ea580c', 'slagfalla', false,
         'st', 'Antal avdödade (st)', 5.00, 8.00, 'above', 'station', true, 0, n.id
  from nya n where n.code = '260'
  returning id
),
produkter as (
  insert into station_type_articles (station_type_id, article_id, is_default, sort_order)
  select s.id, a.id, false, k.sort_order
  from slagfalla s
  join (values ('400201', 0), ('400206', 1), ('400212', 2), ('400215', 3), ('400204', 4), ('400112', 5)) as k(kod, sort_order) on true
  join articles a on a.code = k.kod
  returning id
)
select (select count(*) from nya) as tjanster,
       (select count(*) from priser) as prisrader,
       (select count(*) from typer) as typer_kopplade,
       (select count(*) from slagfalla) as ny_typ,
       (select count(*) from produkter) as produkter;

-- Snap-E har en egen ritning sedan tidigare
update articles set icon = 'snap-e' where code = '400201' and icon is null;
