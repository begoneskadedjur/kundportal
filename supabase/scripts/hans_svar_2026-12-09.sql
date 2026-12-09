-- KÖRD 2026-12-09 av Christian i SQL-editorn: block A, C, B, D och E (v_torr = false). Anteckningar inlagda på FEV, WBAB och Falu kommun.
-- Hans Normans svar 2026-12-09 och Christians beslut samma dag:
-- FEV, WBAB, Falu kommun och Lugnet (GNU 2026/60).
-- Inga Fortnox-anrop. Tre fristående block, alla med v_torr = true som förval:
--
--   BLOCK A  Stationer, tillägg, täckning och priser (178 kr/mån = 2 136 kr/år).
--   BLOCK B  Radering av Nyhammars tre dubbletter (DELETE, körs av Christian i SQL-editorn).
--   BLOCK C  Grycksbo och Bjursås reningsverk som enheter under FEV, Pos. 9, utan kontroll.
--
-- v_torr = true: allt görs i en transaktion, rapporten står i felmeddelandet
-- ('TORR: ...') och allt rullas tillbaka. Sätt v_torr = false i ett block för att köra det skarpt.
--
-- Beslut (Christian 2026-12-09):
--   * Plåt- och betesstation 178 kr/mån = 2 136 kr/år, även FEV:s två plåtstationer på
--     Återvinningscentralen (i dag 1 250). Redan skickat (cirka 115 kr för lite) efterfaktureras inte.
--   * Nyhammars vattentorn: L-003 är tillägget. De tre utomhusdubbletterna raderas helt.
--   * Björnhyttan (ljusfällan 4c7a9367, F1057) är parkerad och rörs inte här.
--
-- Fortnox 928 (YX201, 2026-09-17) tog 25 Aurocon + 3 ljusfällor, men registret täcker bara
-- 24 + 1. De tre som saknades är Getbo (1 Aurocon), Sunnansjö vattentorn (1 ljus) och
-- Nyhammars vattentorn (1 ljus), alltså just de tre Hans nu kallar "utöver avtal".
-- Fortnox 897 (YX301) tog 9 Aurocon: "Björnhyttan 5, Nortippen 1, Nytäppan 2, Fredriksberg 1",
-- men täckningen ligger på Fredriksberg 2 och Nortippen 0. Block A lägger därför täckning
-- från 928/897 på dessa stationer i stället för att låta dem faktureras en gång till, och
-- flyttar en 897-täckning från Fredriksberg till Nortippen. Fredriksbergs andra Aurocon och
-- plåtlåda 4 är då ofakturerade fram till 2027-06-29. Aurocon har ärende och tas av nattjobbet
-- (1 897,70 kr från 2026-09-08); plåtlådan saknar ärende och kommer inte med (1 749,76 kr från 2026-09-04).
--
-- Ingår inte: Sågmyras 2 Aurocon + 2 ljusfällor (sätts ut i appen; därefter tillägg per år och
-- täckning fortnox_manual 744 2026-08-06 t.o.m. 2027-06-29), Nortippens plåtlåda (saknas i
-- registret), Björnhyttans 16 månadsplåtstationer.
--
-- Torrkörning 2026-12-09, § 6 per år före -> efter (block A):
--   WBAB d86fbf4e 128 178 -> 138 382 (Björnhyttans ljusfälla kvar som tillägg tills vidare;
--                 +2 136 för Nortippens plåtlåda, -1 686 om Björnhyttan avmarkeras)
--   FEV  bca4c235  82 094 ->  83 866 (91 934 när Sågmyra är utsatt)
--   Falu 23a115e3  42 818 + 350/mån -> 47 162
--   Lugnet 603e1fad 19 752 -> 19 860
--   Nattjobbets glapp efter block A: Fredriksbergs andra Aurocon (e1fea48a, har ärende)
--   2026-09-08 t.o.m. 2027-06-29 1 897,70 kr; Bjursås och Stensnäset 2027-01-30 t.o.m.
--   2027-06-29 883,66 kr var. Plåtlåda 4 (utan ärende) kommer inte med: 1 749,76 kr manuellt.
--   Block C torrkört: två enheter skapas, Pos. 9 får 8 enheter, premien oförändrad 35 114.
--   Notistriggern skickar om en befintlig notis "6 att göra på avtalskartan" (WBAB,
--   Fredriksberg vattenverk 2 stationer utan ärende) till 4 mottagare.


-- =============================================================================
-- BLOCK A
-- =============================================================================
do $$
declare
  v_torr constant boolean := true;
  v_plat_pris constant numeric := 2136;   -- 178 kr/mån
  v_nyhammar_tillagg constant uuid := '975e2eb2-2c50-4321-9031-d6010939f69e';  -- L-003 "Toppen av trappen"

  k_wbab constant uuid := 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9';
  k_fev  constant uuid := 'bca4c235-e9ad-421d-9ef9-3a94550ac6be';
  k_falu constant uuid := '23a115e3-c492-486c-830a-976a454c4ea0';
  k_lug  constant uuid := '603e1fad-840d-47ef-a10c-88bcc106a631';
  k_prislista constant uuid := '917482c6-755f-421c-96fd-caec295ae71a';

  v_notis_fore int;
  v_fore jsonb;
  v_efter jsonb;
  v_n int;
  v_log jsonb := '[]'::jsonb;
begin
  select count(*) into v_notis_fore from notifications;

  if (select count(*) from equipment_placements
       where status = 'active' and not coalesce(is_addon, false)
         and id in ('8a521865-858f-4d24-b87f-9b1ce48d23d6','5c13355f-29fa-4ccd-99af-1e9ed21dabf0',
                    '21b9800d-81b9-44b6-a110-b92cc8a0e3bc')) <> 3
     or (select count(*) from indoor_stations
          where status = 'active' and not coalesce(is_addon, false)
            and id in ('eadda77d-f95c-4342-b8bf-9d686edd0063', v_nyhammar_tillagg)) <> 2
     or (select count(*) from equipment_placements
          where status = 'active' and is_addon and addon_billing_model = 'per_month'
            and id in ('be7cba54-c425-48f5-9455-b07cc3144d45','0d09cf18-51fa-40b8-b3fe-7359d460b9df')) <> 2
     or (select count(*) from addon_station_coverage
          where station_id = 'e1fea48a-3777-4b96-a7e8-09f1d79b2ced' and fortnox_document_number = '897'
            and released_at is null) <> 1
  then
    raise exception 'AVBRUTET: stationerna är inte i det läge som avstämningen 2026-12-09 såg. Inget ändrat.';
  end if;

  v_fore := jsonb_build_object('par6', (
    select jsonb_object_agg(left(case_id::text, 8) || ' ' || billing_model, jsonb_build_object('antal', q, 'belopp', t))
      from (select case_id, billing_model, sum(quantity) q, sum(total_price) t
              from case_billing_items
             where case_type = 'contract' and case_id in (k_wbab, k_fev, k_falu, k_lug)
               and item_type = 'service' and billing_model in ('per_year', 'per_month') and status <> 'cancelled'
             group by 1, 2) s));

  ----------------------------------------------------------------------------
  -- WBAB: tillägg enligt Hans svar
  ----------------------------------------------------------------------------
  -- 3 Getbo vattenverk: fälla 19 utöver avtal (betald på Fortnox 928)
  update equipment_placements
     set is_addon = true, addon_billing_model = 'per_year', addon_contract_mode = 'separate',
         addon_contract_id = k_wbab, addon_unit_price_annual = 2348, addon_effective_from = '2026-09-17'
   where id = '8a521865-858f-4d24-b87f-9b1ce48d23d6';
  -- 4 Sunnansjö vattentorn: L-002 utöver avtal (betald på 928)
  update indoor_stations
     set is_addon = true, addon_billing_model = 'per_year', addon_contract_mode = 'separate',
         addon_contract_id = k_wbab, addon_unit_price_annual = 1686, addon_effective_from = '2026-09-14'
   where id = 'eadda77d-f95c-4342-b8bf-9d686edd0063';
  -- 5 Nyhammars vattentorn: L-003 utöver avtal (betald på 928). Dubbletterna raderas i block B.
  update indoor_stations
     set is_addon = true, addon_billing_model = 'per_year', addon_contract_mode = 'separate',
         addon_contract_id = k_wbab, addon_unit_price_annual = 1686, addon_effective_from = '2026-09-14'
   where id = v_nyhammar_tillagg;
  -- 6 Nortippen: Aurocon utöver avtal (betald på 897)
  update equipment_placements
     set is_addon = true, addon_billing_model = 'per_year', addon_contract_mode = 'separate',
         addon_contract_id = k_wbab, addon_unit_price_annual = 2348, addon_effective_from = '2026-09-09'
   where id = '5c13355f-29fa-4ccd-99af-1e9ed21dabf0';
  -- 7 Björnhyttan: ljusfällan ingår i avtalet (Christian 2026-12-09). Täckningen från F1057
  --   ligger kvar tills frågan om kreditering är avgjord.
  update equipment_placements set is_addon = false where id = '4c7a9367-081f-4a4a-a619-33ec40129c42';
  -- 8 Fredriksberg reningsverk/ÅVC: plåtlåda 4 utöver avtal (inte fakturerad)
  update equipment_placements
     set is_addon = true, addon_billing_model = 'per_year', addon_contract_mode = 'separate',
         addon_contract_id = k_wbab, addon_unit_price_annual = v_plat_pris, addon_effective_from = '2026-09-04'
   where id = '21b9800d-81b9-44b6-a110-b92cc8a0e3bc';

  -- Täckning från Fortnox 928 och 897
  insert into addon_station_coverage
    (station_id, station_kind, unit_customer_id, contract_id, covered_from, covered_to, source,
     fortnox_document_number, note, created_by_name)
  values
    ('8a521865-858f-4d24-b87f-9b1ce48d23d6', 'outdoor', 'db99b3ca-ee33-43d6-b40a-068588ab4778', k_wbab,
     '2026-09-17', '2027-06-29', 'fortnox_manual', '928',
     'Fortnox 928 (2026-09-17, 25 Aurocon + 3 ljus, YX201): Getbo, 1 Aurocon utöver avtal enligt Hans 2026-12-09.', 'Avstämning 2026-12-09'),
    ('eadda77d-f95c-4342-b8bf-9d686edd0063', 'indoor', '4f6234e9-bdad-4b7b-922f-2276556cf829', k_wbab,
     '2026-09-14', '2027-06-29', 'fortnox_manual', '928',
     'Fortnox 928: Sunnansjö vattentorn, 1 ljus utöver avtal enligt Hans 2026-12-09.', 'Avstämning 2026-12-09'),
    (v_nyhammar_tillagg, 'indoor', '4ba1ab79-a695-4fd2-8d13-b09754384a66', k_wbab,
     '2026-09-14', '2027-06-29', 'fortnox_manual', '928',
     'Fortnox 928: Nyhammars vattentorn, 1 ljus utöver avtal enligt Hans 2026-12-09.', 'Avstämning 2026-12-09'),
    ('5c13355f-29fa-4ccd-99af-1e9ed21dabf0', 'outdoor', 'cbb42e41-d9b6-4302-8d8a-04069a6ece6c', k_wbab,
     '2026-09-09', '2027-06-29', 'fortnox_manual', '897',
     'Fortnox 897 (YX301, "Nortippen 1 st"): Aurocon utöver avtal enligt Hans 2026-12-09.', 'Avstämning 2026-12-09');
  -- 897 räknade bara en Aurocon på Fredriksberg: släpp täckningen på den andra (e1fea48a)
  update addon_station_coverage
     set released_at = now(), release_reason = 'Fortnox 897 avser Fredriksberg 1 st och Nortippen 1 st; täckningen flyttad till Nortippen 2026-12-09'
   where station_id = 'e1fea48a-3777-4b96-a7e8-09f1d79b2ced'
     and fortnox_document_number = '897' and released_at is null;
  get diagnostics v_n = row_count;
  v_log := v_log || jsonb_build_object('fredriksberg_897_slappt', v_n);

  ----------------------------------------------------------------------------
  -- Pris 2 136 kr/år och per år på Falu kommuns två månadsstationer
  ----------------------------------------------------------------------------
  update equipment_placements
     set addon_billing_model = 'per_year', addon_unit_price_annual = v_plat_pris
   where id in ('be7cba54-c425-48f5-9455-b07cc3144d45','0d09cf18-51fa-40b8-b3fe-7359d460b9df');
  update equipment_placements
     set addon_unit_price_annual = v_plat_pris
   where id in ('af182153-847c-4d3a-abe5-69bc8e5bec17','54e09ea3-a7e1-424b-8765-266aee4a0ac4',  -- Falu kommun, Brandstation
                '200a117d-120d-4a81-b741-c053838a4e55','45b457c8-32ae-4eeb-99b6-659a8ab54b7d','f8b1dd84-3c56-4fc8-91bd-45a3553f8dc4', -- Lugnet, Maskinrum Bandyplan
                'ea9019b7-404d-4608-81b9-30e56c5051b1','8085576f-82c5-4e34-bf41-4e6311718696') -- FEV, Återvinningscentralen (1 250)
     and addon_unit_price_annual is distinct from v_plat_pris;
  get diagnostics v_n = row_count;
  v_log := v_log || jsonb_build_object('omprisade_plat', v_n);
  update price_list_items set custom_price = v_plat_pris, updated_at = now()
   where price_list_id = k_prislista
     and id in ('6d4e4e8b-d70a-4d24-81a5-c8385bdf08e0','000cac27-f441-4a1f-ab02-73459788e852')  -- tjänst 48 och 49
     and custom_price is distinct from v_plat_pris;
  get diagnostics v_n = row_count;
  v_log := v_log || jsonb_build_object('prislisterader', v_n);

  ----------------------------------------------------------------------------
  -- Rapport
  ----------------------------------------------------------------------------
  v_efter := jsonb_build_object(
    'glapp_efter', (select jsonb_agg(x) from (
        select 'wbab' k, g.unit_name, g.type_name, g.model, g.annual, g.gap_from, g.gap_to, g.days,
               round(g.annual * g.days / 365.0, 2) belopp from addon_gap_candidates(k_wbab) g
        union all select 'fev', g.unit_name, g.type_name, g.model, g.annual, g.gap_from, g.gap_to, g.days,
               round(g.annual * g.days / 365.0, 2) from addon_gap_candidates(k_fev) g
        union all select 'falu', g.unit_name, g.type_name, g.model, g.annual, g.gap_from, g.gap_to, g.days,
               round(g.annual * g.days / 365.0, 2) from addon_gap_candidates(k_falu) g
        union all select 'lugnet', g.unit_name, g.type_name, g.model, g.annual, g.gap_from, g.gap_to, g.days,
               round(g.annual * g.days / 365.0, 2) from addon_gap_candidates(k_lug) g) x),
    'par6_efter', (
      select jsonb_object_agg(left(case_id::text, 8) || ' ' || billing_model, jsonb_build_object('antal', q, 'belopp', t))
        from (select case_id, billing_model, sum(quantity) q, sum(total_price) t
                from case_billing_items
               where case_type = 'contract' and case_id in (k_wbab, k_fev, k_falu, k_lug)
                 and item_type = 'service' and billing_model in ('per_year', 'per_month') and status <> 'cancelled'
               group by 1, 2) s),
    'nya_notiser', (select count(*) from notifications) - v_notis_fore,
    'notiser', (select jsonb_agg(jsonb_build_object('titel', n.title, 'text', left(n.preview, 120)))
                  from notifications n where n.created_at >= now()),
    'logg', v_log);

  if v_torr then
    raise exception 'TORR: %', jsonb_build_object('fore', v_fore, 'efter', v_efter);
  end if;
  raise notice 'KLART: %', v_efter;
end $$;


-- =============================================================================
-- BLOCK B  Radera Nyhammars tre dubbletter (körs av Christian i SQL-editorn)
-- =============================================================================
-- De tre ljusfällorna som registrerades UTOMHUS (GPS) på Nyhammars vattentorn 2026-09-17
-- av Hans Norman, utan ärende och utan foto:
--   8690ea5c  Ljusfälla nr 1  "Bottenplan fälla 1"            0 kontroller
--   755ade91  Ljusfälla nr 2  "Högst upp i tornet, fälla 2"   0 kontroller
--   80c0b01e  Ljusfälla nr 3  "Vid bassängen fälla 3"         0 kontroller
-- Samma tre fällor finns på planritningen sedan 2026-09-14 (Liam Norman): L-001 "Bottenplan
-- innanför dörr", L-002 "Inne vid bassäng", L-003 "Toppen av trappen". De ligger kvar.
-- Beroenden 2026-12-09: inga rader i någon uuid-, uuid[]- eller jsonb-kolumn i public pekar
-- på id:na (kontroller, mätningar, rondering, täckning, fakturarader, § 6-rader,
-- egenkontroll, typbyten, loggar). Blocket kontrollerar det igen och avbryter annars.
do $$
declare
  v_torr constant boolean := true;
  v_ids constant uuid[] := array['8690ea5c-f609-4ab9-9b38-c5615c46a8c6',
                                 '755ade91-8048-46e7-bef5-958ef07db4e0',
                                 '80c0b01e-763b-45a6-a9d1-76c575202132']::uuid[];
  r record;
  n bigint;
  v_traffar jsonb := '[]'::jsonb;
begin
  -- Rätt stationer: tre ljusfällor på Nyhammars vattentorn, inte tillägg
  if (select count(*) from equipment_placements
       where id = any(v_ids) and customer_id = '4ba1ab79-a695-4fd2-8d13-b09754384a66'
         and not coalesce(is_addon, false)) <> 3 then
    raise exception 'AVBRUTET: de tre stationerna finns inte i väntat läge.';
  end if;
  -- Allt som pekar på dem, i alla tabeller utom equipment_placements själv
  for r in
    select c.table_name, c.column_name, c.udt_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
                                      and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.udt_name in ('uuid', '_uuid', 'jsonb')
       and not (c.table_name = 'equipment_placements' and c.column_name = 'id')
  loop
    if r.udt_name = 'uuid' then
      execute format('select count(*) from public.%I where %I = any($1)', r.table_name, r.column_name) into n using v_ids;
    elsif r.udt_name = '_uuid' then
      execute format('select count(*) from public.%I where %I && $1', r.table_name, r.column_name) into n using v_ids;
    else
      execute format('select count(*) from public.%I where %I::text ~ $1', r.table_name, r.column_name)
        into n using '8690ea5c-f609|755ade91-8048|80c0b01e-763b';
    end if;
    if n > 0 then
      v_traffar := v_traffar || jsonb_build_object('kolumn', r.table_name || '.' || r.column_name, 'rader', n);
    end if;
  end loop;
  if jsonb_array_length(v_traffar) > 0 then
    raise exception 'AVBRUTET: beroenden finns kvar: %', v_traffar;
  end if;

  delete from equipment_placements where id = any(v_ids);
  get diagnostics n = row_count;
  if n <> 3 then
    raise exception 'AVBRUTET: % rader raderades, väntat 3. Inget ändrat.', n;
  end if;

  if v_torr then
    raise exception 'TORR: 3 dubbletter skulle raderas, inga beroenden. Sätt v_torr = false för att radera.';
  end if;
  raise notice 'KLART: 3 dubbletter raderade på Nyhammars vattentorn.';
end $$;


-- =============================================================================
-- BLOCK C  Grycksbo och Bjursås reningsverk under FEV (Pos. 9 Reningsverk)
-- =============================================================================
-- Underlag: Prisbilaga pos. 9 "Reningsverket, Främby, Boda, Linghed, Enviken, Sågmyra,
-- Bjursås, Grycksbo, Vika ... Pris per år för samtliga anläggningar" (16 896 kr), och
-- Enheter FEV: Grycksbo = Kyrkbyvägen 21, 790 20 Grycksbo; Bjursås = 60.726629, 15.423014
-- (Ärtsjön), 790 21 Bjursås; båda 1 inspektion + 1 uppföljning per år.
-- Hans 2026-12-09: nedlagda, ej rivna, bara akuta ärenden. Därför service_mode 'on_demand'
-- (ingen kontroll, inget schema), samma del (Pos. 9) och samma fakturareferens 3099 som
-- övriga reningsverk. Enheterna kopieras från Sågmyra (kontakt, org.nr, organisation m.m.).
do $$
declare
  v_torr constant boolean := true;
  k_fev constant uuid := 'bca4c235-e9ad-421d-9ef9-3a94550ac6be';
  k_pos9 constant uuid := '92ee9827-acca-4a0b-a71b-99d620cc8337';
  k_mall constant uuid := '420d4fc8-c9f4-4cbb-bfa7-e6db74d09176';  -- Reningsverket Sågmyra
  r record;
  v_id uuid;
  v_ny jsonb := '[]'::jsonb;
begin
  if exists (select 1 from customers where parent_customer_id = '9da6ff49-eaab-4bbe-a657-9c59ce8cfac7'
               and site_name in ('Reningsverket Grycksbo', 'Reningsverket Bjursås')) then
    raise exception 'AVBRUTET: enheterna finns redan.';
  end if;

  for r in
    select * from (values
      ('Reningsverket Grycksbo', 'Kyrkbyvägen 21, 790 20, Grycksbo'),
      ('Reningsverket Bjursås',  'Ärtsjön (60.726629, 15.423014), 790 21, Bjursås')
    ) v(namn, adress)
  loop
    v_id := gen_random_uuid();
    insert into customers
    select (jsonb_populate_record(null::customers,
              to_jsonb(c) || jsonb_build_object(
                'id', v_id,
                'site_name', r.namn,
                'company_name', 'Falu Energi & Vatten AB (FEV) - ' || r.namn,
                'contact_address', r.adress,
                'created_at', now(),
                'updated_at', now()))).*
      from customers c where c.id = k_mall;

    insert into contract_sites (contract_id, customer_id, active_from, service_mode, part_id, note)
    values (k_fev, v_id, '2026-09-04', 'on_demand', k_pos9,
            'Nedlagd, ej riven. Ingen kontroll, bara akuta ärenden (Hans Norman 2026-12-09). Ingår i Pos. 9.');

    v_ny := v_ny || jsonb_build_object('id', v_id, 'namn', r.namn, 'adress', r.adress);
  end loop;

  if v_torr then
    raise exception 'TORR: %', jsonb_build_object(
      'nya_enheter', v_ny,
      'pos9_enheter', (select count(*) from contract_sites where contract_id = k_fev and part_id = k_pos9 and active_to is null),
      'premie_pos9_oforandrad', true);
  end if;
  raise notice 'KLART: %', v_ny;
end $$;


-- =============================================================================
-- BLOCK D  Höstens manuella Fortnox-fakturor räknas som ETT HELT ÅR från utsättningen
-- =============================================================================
-- Christian 2026-12-09: tilläggsstationerna på Fortnox 648, 744, 745, 862, 961, 897, 918
-- och 928 betalades med helt årspris. Täckningen förlängs till utsättningsdag + 1 år - 1 dag
-- (utsättningsdag = stationens placed_at, svensk tid), så att 2027 års tilläggsutkast bara
-- tar resten av året. covered_from rörs inte. Släppta rader (released_at) rörs inte.
-- Körs efter block A (som lägger in 928/897-raderna för Getbo, Sunnansjö, Nyhammar, Nortippen).
do $$
declare
  v_torr constant boolean := true;
  v_n int;
  v_rapport jsonb;
begin
  create temp table _d on commit drop as
  select a.id, a.station_id, a.station_kind, a.contract_id, a.fortnox_document_number nr,
         a.covered_from, a.covered_to,
         coalesce((e.placed_at at time zone 'Europe/Stockholm')::date,
                  (s.placed_at at time zone 'Europe/Stockholm')::date) utsatt,
         coalesce(e.addon_unit_price_annual, s.addon_unit_price_annual) pris
    from addon_station_coverage a
    left join equipment_placements e on a.station_kind = 'outdoor' and e.id = a.station_id
    left join indoor_stations s on a.station_kind = 'indoor' and s.id = a.station_id
   where a.source = 'fortnox_manual' and a.released_at is null
     and a.fortnox_document_number in ('648','744','745','862','961','897','918','928');
  alter table _d add column nytt_till date;
  update _d set nytt_till = (utsatt + interval '1 year' - interval '1 day')::date;

  if exists (select 1 from _d where utsatt is null or nytt_till <= covered_to) then
    raise exception 'AVBRUTET: station utan utsättningsdag eller täckning som skulle kortas: %',
      (select jsonb_agg(jsonb_build_object('st', left(station_id::text, 8), 'utsatt', utsatt, 'till', covered_to))
         from _d where utsatt is null or nytt_till <= covered_to);
  end if;

  update addon_station_coverage a
     set covered_to = d.nytt_till,
         note = coalesce(a.note, '') || ' | 2026-12-09: helt år från utsättningen (Christian), t.o.m. ' || d.nytt_till || '.'
    from _d d where d.id = a.id;
  get diagnostics v_n = row_count;

  -- Förväntad effekt på 2027 års utkast (period 2027-06-30 t.o.m. 2028-06-29): dagar som nu är
  -- täckta i perioden gånger årspris / 365, per avtal och faktura.
  v_rapport := jsonb_build_object(
    'rader', v_n,
    'per_faktura', (select jsonb_object_agg(nr, jsonb_build_object('stationer', n, 'tackt_till_min', mi, 'tackt_till_max', ma, 'avdrag_2027', avdr))
                      from (select nr, count(*) n, min(nytt_till) mi, max(nytt_till) ma,
                                   round(sum(pris * greatest(0, nytt_till - date '2027-06-30' + 1) / 365.0), 2) avdr
                              from _d group by nr) x),
    'per_avtal', (select jsonb_object_agg(left(contract_id::text, 8), avdr)
                    from (select contract_id, round(sum(pris * greatest(0, nytt_till - date '2027-06-30' + 1) / 365.0), 2) avdr
                            from _d group by contract_id) x),
    'utsatt_skiljer_fran_tackning', (select jsonb_agg(jsonb_build_object('st', left(station_id::text, 8), 'nr', nr, 'fran', covered_from, 'utsatt', utsatt))
                                       from _d where utsatt <> covered_from),
    'glapp', (select count(*) from addon_gap_candidates('d86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9'))
           + (select count(*) from addon_gap_candidates('bca4c235-e9ad-421d-9ef9-3a94550ac6be')));

  if v_torr then
    raise exception 'TORR: %', v_rapport;
  end if;
  raise notice 'KLART: %', v_rapport;
end $$;


-- =============================================================================
-- BLOCK E  Fortnox 946 (Lugnetgymnasiet, Falu kommun): täckning t.o.m. 2027-09-22
-- =============================================================================
-- 946 (2026-09-23, betald 2026-10-23) tog 2 Aurocon för ett helt år, "faktureras med
-- huvudavtalet från och med 2027-09-23". Portalens täckning slutade 2027-06-29.
do $$
declare
  v_torr constant boolean := true;
  v_n int;
begin
  update addon_station_coverage
     set covered_to = '2027-09-22',
         note = coalesce(note, '') || ' | 2026-12-09: täckning förlängd till 2027-09-22 enligt Fortnox 946 (Christian).'
   where station_id in ('664a473b-b825-4ea7-a2e1-d2eeab229fbe','2e032e28-d411-435e-9ad0-7bd0839a3dc8')
     and fortnox_document_number = '946' and released_at is null and covered_to < '2027-09-22';
  get diagnostics v_n = row_count;
  if v_n <> 2 then
    raise exception 'AVBRUTET: % täckningsrader, väntat 2.', v_n;
  end if;
  if v_torr then
    raise exception 'TORR: 2 täckningsrader förlängs till 2027-09-22 (avdrag i 2027 års utkast 2 x 2 348 x 85 / 365 = 1 093,59 kr).';
  end if;
  raise notice 'KLART: 946 täcker t.o.m. 2027-09-22.';
end $$;
