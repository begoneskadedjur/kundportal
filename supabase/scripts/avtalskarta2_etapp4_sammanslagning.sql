-- Avtalskarta 2, etapp 4: FEV (5004) och WBAB (5007) slås ihop till ett avtal
-- vardera med delar (prisposter enligt GNU 2026/60).
--
-- KÖRS INTE utan Christians ja. Plan och torrkörning:
-- docs/avtalskarta2/etapp4-torrkorning.md
--
-- Läge:
--   v_torr = true  (förval): allt görs och kontrolleras, sedan avbryts blocket
--                  med raise exception 'TORR: <rapport>' så att ALLT rullas
--                  tillbaka. Rapporten står i felmeddelandet.
--   v_torr = false: skarp körning. Ändra raden nedan och kör hela filen.
--
-- Skriptet är ett enda block (en transaktion). Allt oväntat avbryter blocket
-- med raise exception och ingenting sparas. Körs det igen efter en skarp
-- körning stannar det i början med 'REDAN KÖRD'.
--
-- Behållna avtal (mest historik stannar orörd):
--   FEV  bca4c235 Skadedjursavtal reningsverk  (Pos. 9)
--   WBAB d86fbf4e Reningsverk, vattenverk och vattentorn (Pos. 3)
-- Övriga avtal blir delar. Deras rader flyttas till det behållna avtalet och
-- själva avtalsraden får status ended med källan 'replaced' (samma väg som
-- contract_mark_replaced), terminated_at och effective_end_date rörs inte.
--
-- Inga datum ändras: avtal, enheter (active_from/active_to), stationer,
-- premiesteg och fakturor behåller sina datum. updated_at sätts av triggrar.

do $$
declare
  v_torr constant boolean := true;   -- ÄNDRA till false för skarp körning

  -- Behållna avtal
  k_fev  constant uuid := 'bca4c235-e9ad-421d-9ef9-3a94550ac6be';
  k_wbab constant uuid := 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9';
  -- Avtal som blir delar
  o_fev_avfall constant uuid := '72818957-73cb-4860-9080-ebcde5351670';
  o_fev_kvv    constant uuid := 'ad96ab94-0246-4279-b9c3-0278ede0a2c3';
  o_fev_hk     constant uuid := '7c1f0e59-a77d-4a87-a98b-bacdd689c4b9';
  o_wbab_avf   constant uuid := 'c01e3ee6-23d0-41d2-bdce-a315857e0514';
  o_wbab_tryck constant uuid := '5c00b63c-34d4-4ae1-ab44-ee4b6a137ed5';
  -- Huvudkontor
  c_fev  constant uuid := '9da6ff49-eaab-4bbe-a657-9c59ce8cfac7';
  c_wbab constant uuid := '67ffdb9f-ff14-450e-94ee-cf5095906d80';
  -- WBAB: tryckstegringar som också ligger (stängda 2026-06-30) på avfallsavtalet.
  -- De raderna stannar på det gamla avfallsavtalet; enheterna ligger bara i Pos. 2.
  u_grasberg   constant uuid := '20f1e95c-8f87-48e8-9f49-274b926140a5';
  u_gudmundb   constant uuid := '130c51a3-3709-4e96-b2c5-2e0e958cc979';
  u_johangrots constant uuid := 'b991a88d-727b-4efa-89fe-d9221abf8445';

  -- Nya namn på de behållna avtalen (beslut Christian 2026-12-05, null = behåll namnet)
  v_name_fev  constant text := 'Skadedjursavtal GNU 2026/60';
  v_name_wbab constant text := 'Skadedjursavtal GNU 2026/60';
  -- Skriv delens takt på enheten när den skiljer sig från avtalets (se 4b).
  -- Beslut 2026-12-05: nej, kundvyn, kundkortet och schemaguiden läser
  -- enhet → del → avtal sedan 3.147.0.
  v_takt_pa_enhet constant boolean := false;

  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_old uuid[];
  v_all uuid[];
  v_map jsonb;          -- gammalt avtal -> del-id
  v_n int;
  v_rep jsonb := '{}'::jsonb;
  v_cnt jsonb := '{}'::jsonb;
  r record;
  v_part uuid;
  v_sum numeric;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_hash_cbi_before text; v_hash_cbi_after text;
  v_hash_st_before text;  v_hash_st_after text;
  v_hash_inv_before text; v_hash_inv_after text;
  v_kept_draft uuid;
  v_kept uuid;
  v_cust uuid;
  v_expected numeric;
  v_name text;
  v_tmp jsonb;
begin
  v_old := array[o_fev_avfall, o_fev_kvv, o_fev_hk, o_wbab_avf, o_wbab_tryck];
  v_all := v_old || array[k_fev, k_wbab];

  -- -------------------------------------------------------------------------
  -- 0. Idempotens och vakter
  -- -------------------------------------------------------------------------
  if exists (select 1 from contract_parts where contract_id in (k_fev, k_wbab))
     and not exists (select 1 from contracts where id = any(v_old) and status in ('active', 'signed')) then
    raise exception 'REDAN KÖRD: delarna finns och de gamla avtalen är avslutade. Inget gjort.';
  end if;

  if exists (select 1 from contract_parts where contract_id = any(v_all)) then
    raise exception 'AVBRUTET: det finns redan avtalsdelar på något av de sju avtalen (halvkörd eller ändrad för hand)';
  end if;

  if (select count(*) from contracts c
      where c.id = any(v_all) and c.type = 'contract' and c.status = 'active'
        and c.terminated_at is null and c.effective_end_date is null
        and c.customer_id = case when c.id in (k_fev, o_fev_avfall, o_fev_kvv, o_fev_hk) then c_fev else c_wbab end) <> 7 then
    raise exception 'AVBRUTET: de sju avtalen är inte alla aktiva, osägs upp och på rätt kund';
  end if;

  if exists (select 1 from contracts c join customers cu on cu.id = c.customer_id
             where cu.id in (c_fev, c_wbab) and c.type = 'contract' and c.status in ('active', 'signed')
               and not (c.id = any(v_all))) then
    raise exception 'AVBRUTET: FEV eller WBAB har fler levande avtal än de sju';
  end if;

  -- En bärande § 4-rad per avtal
  for r in select x.id, (select count(*) from case_billing_items b
                         where b.case_id = x.id and b.case_type = 'contract'
                           and b.is_premium_carrier and b.status <> 'cancelled') n
           from unnest(v_all) x(id) loop
    if r.n <> 1 then raise exception 'AVBRUTET: avtal % har % bärande rader, väntat 1', r.id, r.n; end if;
  end loop;

  -- Premien i kraft ska vara exakt prisposterna
  if (select coalesce(sum(contract_annual_value_in_force(id)), 0) from contracts where id in (k_fev, o_fev_avfall, o_fev_kvv, o_fev_hk)) <> 35114
     or contract_annual_value_in_force(o_fev_avfall) <> 6842 or contract_annual_value_in_force(o_fev_kvv) <> 5688
     or contract_annual_value_in_force(o_fev_hk) <> 5688 or contract_annual_value_in_force(k_fev) <> 16896 then
    raise exception 'AVBRUTET: FEV:s premietrappa stämmer inte med prisposterna';
  end if;
  if contract_annual_value_in_force(o_wbab_avf) <> 19698 or contract_annual_value_in_force(o_wbab_tryck) <> 28920
     or contract_annual_value_in_force(k_wbab) <> 25973 then
    raise exception 'AVBRUTET: WBAB:s premietrappa stämmer inte med prisposterna';
  end if;
  if (select count(*) from contract_premium_events where contract_id = any(v_all)) <> 7 then
    raise exception 'AVBRUTET: premietrappan har fler steg än ett per avtal (index eller tillägg har tillkommit)';
  end if;

  -- Tabeller som skriptet inte hanterar ska vara tomma för de gamla avtalen
  if exists (select 1 from contract_addon_billing_groups where contract_id = any(v_old))
     or exists (select 1 from contract_index_addon_uplifts where contract_id = any(v_old))
     or exists (select 1 from contract_additions where contract_id = any(v_old))
     or exists (select 1 from contract_billing_items where contract_id = any(v_old))
     or exists (select 1 from coordinator_case_actions where contract_id = any(v_old))
     or exists (select 1 from contract_files where contract_id = any(v_old))
     or exists (select 1 from document_call_logs where contract_id = any(v_old))
     or exists (select 1 from leads where agreement_contract_id = any(v_old) or offer_contract_id = any(v_old))
     or exists (select 1 from customers where created_from_contract_id = any(v_old))
     or exists (select 1 from web_inquiries where offert_contract_id = any(v_old)) then
    raise exception 'AVBRUTET: nya kopplingar har tillkommit (faktureringsgrupper, uplifts, tillägg, leads e.d.). Utred före körning.';
  end if;

  -- WBAB: de tre tryckstegringarna ska vara stängda på avfallsavtalet och öppna på tryckstegringsavtalet
  if (select count(*) from contract_sites where contract_id = o_wbab_avf
        and customer_id in (u_grasberg, u_gudmundb, u_johangrots) and active_to is not null and active_to < v_today) <> 3
     or (select count(*) from contract_sites where contract_id = o_wbab_tryck
        and customer_id in (u_grasberg, u_gudmundb, u_johangrots) and active_to is null) <> 3 then
    raise exception 'AVBRUTET: tryckstegringarna Gräsberg, Gudmundberg och Johan Grots ligger inte som väntat';
  end if;
  -- Inga andra dubbletter mellan avtalen inom en kund
  if exists (
    select s.customer_id from contract_sites s
    where s.contract_id = any(v_all)
      and not (s.contract_id = o_wbab_avf and s.customer_id in (u_grasberg, u_gudmundb, u_johangrots))
    group by (select customer_id from contracts where id = s.contract_id), s.customer_id having count(*) > 1) then
    raise exception 'AVBRUTET: en enhet ligger på flera av avtalen (utöver de tre tryckstegringarna)';
  end if;
  -- Per enhet-delen: 20 aktiva tryckstegringar
  if (select count(*) from contract_sites where contract_id = o_wbab_tryck and active_to is null) <> 20 then
    raise exception 'AVBRUTET: tryckstegringsavtalet har inte 20 aktiva enheter (1 446 kr × 20 = 28 920 kr)';
  end if;

  -- Fakturor: utkast som inte är F-import ska vara redigerbara
  if exists (select 1 from invoices i where i.contract_id = any(v_old)
             and coalesce(i.invoice_number, '') not like 'F-%' and i.status <> 'cancelled'
             and not (i.status in ('draft', 'pending_approval', 'ready')
                      and i.contract_invoice_kind = 'equipment'
                      and i.billing_period_start = date '2027-06-30')) then
    raise exception 'AVBRUTET: de gamla avtalen har portalfakturor som inte är 2027 års tilläggsutkast';
  end if;
  if exists (select 1 from invoices i where i.contract_id in (k_fev, k_wbab)
             and coalesce(i.invoice_number, '') not like 'F-%' and i.status <> 'cancelled'
             and not (i.status in ('draft', 'pending_approval', 'ready')
                      and i.contract_invoice_kind = 'equipment'
                      and i.billing_period_start = date '2027-06-30')) then
    raise exception 'AVBRUTET: de behållna avtalen har portalfakturor som inte är 2027 års tilläggsutkast';
  end if;

  -- -------------------------------------------------------------------------
  -- Ögonblicksbild före (för rapporten och kontrollerna)
  -- -------------------------------------------------------------------------
  v_before := jsonb_build_object(
    'premie_fev',  (select sum(contract_annual_value_in_force(c.id)) from contracts c where c.customer_id = c_fev  and contract_is_live(c)),
    'premie_wbab', (select sum(contract_annual_value_in_force(c.id)) from contracts c where c.customer_id = c_wbab and contract_is_live(c)),
    'kund_annual_value_fev',  (select annual_value from customers where id = c_fev),
    'kund_annual_value_wbab', (select annual_value from customers where id = c_wbab),
    'levande_avtal_fev',  (select count(*) from contracts c where c.customer_id = c_fev  and contract_is_live(c)),
    'levande_avtal_wbab', (select count(*) from contracts c where c.customer_id = c_wbab and contract_is_live(c)),
    'tillagg_per_ar_pending', (select sum(total_price) from case_billing_items where case_type = 'contract' and case_id = any(v_all)
                                  and status = 'pending' and billing_model in ('per_year', 'per_month')),
    'utkast_2027_equipment_subtotal', (select sum(subtotal) from invoices where contract_id = any(v_all)
                                  and status <> 'cancelled' and contract_invoice_kind = 'equipment' and billing_period_start = date '2027-06-30'
                                  and coalesce(invoice_number, '') not like 'F-%'),
    'utkast_2027_samlade', (select jsonb_object_agg(invoice_number, subtotal) from invoices
                            where customer_id in (c_fev, c_wbab) and is_consolidated and status <> 'cancelled'
                              and billing_period_start = date '2027-06-30')
  );
  -- Allt i § 4/§ 6 utom flyttfälten
  select md5(string_agg(md5(row(b.id, b.item_type, b.billing_model, b.status, b.quantity, b.unit_price, b.discounted_price,
                 b.total_price, b.site_customer_id, b.station_type_id, b.article_id, b.billing_start_date,
                 b.addon_annual_unit_price, b.addon_billing_group_id, b.requires_approval)::text), ',' order by b.id))
    into v_hash_cbi_before
  from case_billing_items b where b.case_type = 'contract' and b.case_id = any(v_all);
  -- Stationer utom avtalsfälten
  select md5(string_agg(x, ',' order by x)) into v_hash_st_before from (
    select md5(row(e.id, e.status, e.is_addon, e.addon_billing_model, e.addon_contract_mode, e.addon_unit_price_annual,
                   e.addon_marked_at, e.customer_id, e.station_type_id, e.article_id)::text) x
    from equipment_placements e where e.contract_id = any(v_all) or e.addon_contract_id = any(v_all)
    union all
    select md5(row(s.id, s.status, s.is_addon, s.addon_billing_model, s.addon_contract_mode, s.addon_unit_price_annual,
                   s.addon_marked_at, s.floor_plan_id, s.station_type_id, s.article_id)::text)
    from indoor_stations s where s.addon_contract_id = any(v_all)) t;
  -- Fakturor utom contract_id (datum, belopp, status)
  select md5(string_agg(md5(row(i.id, i.status, i.billing_period_start, i.billing_period_end, i.subtotal, i.total_amount,
                 i.due_date, i.sent_at, i.paid_at)::text), ',' order by i.id))
    into v_hash_inv_before
  from invoices i where (i.contract_id = any(v_all) or i.customer_id in (c_fev, c_wbab))
    and not (i.contract_invoice_kind = 'equipment' and i.billing_period_start = date '2027-06-30'
             and coalesce(i.invoice_number, '') not like 'F-%');

  -- -------------------------------------------------------------------------
  -- 1. Avtalsdelar (prisposter). Takt och referens från respektive gammalt avtal.
  -- -------------------------------------------------------------------------
  v_map := '{}'::jsonb;
  for r in
    select * from (values
      (k_fev,  o_fev_avfall, '6', 'Avfallsanläggning',                       'fixed',    6842::numeric, 10),
      (k_fev,  o_fev_kvv,    '7', 'Kraftvärmeverket',                        'fixed',    5688::numeric, 20),
      (k_fev,  o_fev_hk,     '8', 'Huvudkontor',                             'fixed',    5688::numeric, 30),
      (k_fev,  k_fev,        '9', 'Reningsverk',                             'fixed',   16896::numeric, 40),
      (k_wbab, o_wbab_avf,   '1', 'Avfallsanläggningar',                     'fixed',   19698::numeric, 10),
      (k_wbab, o_wbab_tryck, '2', 'Tryckstegringsstationer',                 'per_unit', 1446::numeric, 20),
      (k_wbab, k_wbab,       '3', 'Reningsverk, vattenverk och vattentorn',  'fixed',   25973::numeric, 30)
    ) v(kept, src, pos, name, model, price, sort)
  loop
    insert into contract_parts (contract_id, position, name, pricing_model, unit_price,
                                visit_frequency, visits_per_year, price_list_id, invoice_reference,
                                carrier_item_id, sort_order)
    select r.kept, r.pos, r.name, r.model, r.price,
           c.visit_frequency, c.visits_per_year, null, c.invoice_reference,
           (select b.id from case_billing_items b where b.case_id = r.src and b.case_type = 'contract'
              and b.is_premium_carrier and b.status <> 'cancelled'),
           r.sort
    from contracts c where c.id = r.src
    returning id into v_part;
    v_map := v_map || jsonb_build_object(r.src::text, v_part);
  end loop;
  v_cnt := v_cnt || jsonb_build_object('contract_parts_insert', 7);
  -- Varje del ska bära sin § 4-rad (fakturaraden "Årspremie Pos. N Namn")
  if (select count(distinct carrier_item_id) from contract_parts
       where contract_id in (k_fev, k_wbab) and carrier_item_id is not null) <> 7 then
    raise exception 'AVBRUTET: alla sju delar har inte en egen § 4-rad (carrier_item_id)';
  end if;

  -- -------------------------------------------------------------------------
  -- 2. § 4: en bärande rad per del. Behållna avtalets rad förblir bärande
  --    (restpost), de flyttade raderna får andel = delens pris / summan.
  --    Görs före flytten (unikt index: en bärande rad per avtal).
  -- -------------------------------------------------------------------------
  update case_billing_items b
     set is_premium_carrier = false,
         premium_share = round(x.price / x.total, 12),
         service_name = 'Skadedjursavtal generell, ' || x.pos || ' ' || x.name,
         updated_at = now()
    from (values
      (o_fev_avfall, 6842::numeric, 35114::numeric, 'Pos. 6', 'Avfallsanläggning'),
      (o_fev_kvv,    5688::numeric, 35114::numeric, 'Pos. 7', 'Kraftvärmeverket'),
      (o_fev_hk,     5688::numeric, 35114::numeric, 'Pos. 8', 'Huvudkontor'),
      (o_wbab_avf,  19698::numeric, 74591::numeric, 'Pos. 1', 'Avfallsanläggningar'),
      (o_wbab_tryck,28920::numeric, 74591::numeric, 'Pos. 2', 'Tryckstegringsstationer')
    ) x(src, price, total, pos, name)
   where b.case_id = x.src and b.case_type = 'contract' and b.is_premium_carrier and b.status <> 'cancelled';
  get diagnostics v_n = row_count;
  if v_n <> 5 then raise exception 'AVBRUTET: väntade 5 bärande rader att göra om till andelsrader, fick %', v_n; end if;
  v_cnt := v_cnt || jsonb_build_object('case_billing_items_andel', v_n);

  -- -------------------------------------------------------------------------
  -- 3. Flytta § 4/§ 6-rader (avtalets id ligger i case_id)
  -- -------------------------------------------------------------------------
  update case_billing_items b set case_id = case when b.case_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end,
                                  updated_at = now()
   where b.case_type = 'contract' and b.case_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('case_billing_items_flytt', v_n);

  -- -------------------------------------------------------------------------
  -- 4. Enheter: flytta till det behållna avtalet och sätt del. De tre stängda
  --    WBAB-raderna på avfallsavtalet stannar (de hör bara till Pos. 2).
  -- -------------------------------------------------------------------------
  update contract_sites s
     set contract_id = case when s.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end,
         part_id = (v_map ->> s.contract_id::text)::uuid
   where s.contract_id = any(v_old)
     and not (s.contract_id = o_wbab_avf and s.customer_id in (u_grasberg, u_gudmundb, u_johangrots));
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('contract_sites_flytt', v_n);
  update contract_sites s set part_id = (v_map ->> s.contract_id::text)::uuid
   where s.contract_id in (k_fev, k_wbab) and s.part_id is null;
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('contract_sites_del_behallna', v_n);
  if exists (select 1 from contract_sites where contract_id in (k_fev, k_wbab) and part_id is null) then
    raise exception 'AVBRUTET: enhet utan del på det sammanslagna avtalet';
  end if;

  -- 4b. Takt på enheten där delens takt skiljer sig från det behållna avtalets
  --     (FEV Pos. 6: varje kvartal mot avtalets varje halvår). Skäl: kundvyn
  --     (contract_customer_view), kundkortets ärendeflik och schemaguiden läser
  --     i dag enhet och sedan avtal, inte delen. Fyller bara tomma fält.
  if v_takt_pa_enhet then
    update contract_sites s
       set visit_frequency = p.visit_frequency, visits_per_year = p.visits_per_year
      from contract_parts p, contracts c
     where s.part_id = p.id and c.id = p.contract_id and s.contract_id in (k_fev, k_wbab)
       and s.visit_frequency is null and s.visits_per_year is null
       and p.visit_frequency is distinct from c.visit_frequency;
    get diagnostics v_n = row_count;
    v_cnt := v_cnt || jsonb_build_object('contract_sites_takt', v_n);
  end if;

  -- -------------------------------------------------------------------------
  -- 5. Ärenden: avtal och del (del efter vilket avtal ärendet låg på)
  -- -------------------------------------------------------------------------
  update cases c
     set contract_part_id = coalesce(c.contract_part_id, (v_map ->> c.contract_id::text)::uuid),
         contract_id = case when c.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk, k_fev) then k_fev else k_wbab end
   where c.contract_id = any(v_all);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('cases', v_n);

  -- -------------------------------------------------------------------------
  -- 6. Stationer. Synktriggern för tilläggsrader stängs av under flytten:
  --    raderna flyttas redan som de är i steg 3, och en synk mitt i flytten
  --    kunde sätta antal 0 och makulera rader (addon_rules v2).
  -- -------------------------------------------------------------------------
  --    Notistriggern stängs också av: den räknar om arbetslistan och skapar
  --    notiser på nytt (torrkörningen gav 4 nya notiser om WBAB:s två stationer
  --    utan ärende, som inte har med sammanslagningen att göra).
  execute 'alter table public.equipment_placements disable trigger station_sync_addon_lines';
  execute 'alter table public.indoor_stations disable trigger station_sync_addon_lines';
  execute 'alter table public.equipment_placements disable trigger trg_equipment_placements_addon_pending';
  execute 'alter table public.indoor_stations disable trigger trg_indoor_stations_addon_pending';

  update equipment_placements e
     set contract_id = case when e.contract_id = any(v_old)
                            then case when e.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
                            else e.contract_id end,
         addon_contract_id = case when e.addon_contract_id = any(v_old)
                            then case when e.addon_contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
                            else e.addon_contract_id end
   where e.contract_id = any(v_old) or e.addon_contract_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('equipment_placements', v_n);

  update indoor_stations s
     set addon_contract_id = case when s.addon_contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
   where s.addon_contract_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('indoor_stations', v_n);

  execute 'alter table public.equipment_placements enable trigger station_sync_addon_lines';
  execute 'alter table public.indoor_stations enable trigger station_sync_addon_lines';
  execute 'alter table public.equipment_placements enable trigger trg_equipment_placements_addon_pending';
  execute 'alter table public.indoor_stations enable trigger trg_indoor_stations_addon_pending';

  -- -------------------------------------------------------------------------
  -- 7. Kontrollrundor, scheman, täckning
  -- -------------------------------------------------------------------------
  update station_inspection_sessions x
     set contract_id = case when x.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
   where x.contract_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('station_inspection_sessions', v_n);

  update recurring_schedules x
     set contract_id = case when x.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
   where x.contract_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('recurring_schedules', v_n);

  update addon_station_coverage x
     set contract_id = case when x.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
   where x.contract_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('addon_station_coverage', v_n);

  -- -------------------------------------------------------------------------
  -- 8. Premietrappan: behållna avtalets steg bär summan (datumet orört).
  --    De gamla avtalens steg ligger kvar på de avslutade raderna som historik.
  -- -------------------------------------------------------------------------
  update contract_premium_events e
     set annual_value = case when e.contract_id = k_fev then 35114 else 74591 end,
         note = coalesce(e.note, '') || ' · Summa av delarna efter sammanslagning (Avtalskarta 2 etapp 4, '
                || to_char(v_today, 'YYYY-MM-DD') || '). Tidigare ' || e.annual_value::text || ' kr.'
   where e.contract_id in (k_fev, k_wbab);
  get diagnostics v_n = row_count;
  if v_n <> 2 then raise exception 'AVBRUTET: väntade 2 premiesteg på de behållna avtalen, fick %', v_n; end if;
  v_cnt := v_cnt || jsonb_build_object('contract_premium_events', v_n);

  update contracts set total_value = case when id = k_fev then 35114 else 74591 end
   where id in (k_fev, k_wbab);

  -- -------------------------------------------------------------------------
  -- 9. Fakturor
  --  a) F-importer (tilläggsfakturor med contract_id) pekas om. Spärrarna
  --     undantar F-nummer, inga belopp eller datum rörs.
  --  b) 2027 års tilläggsutkast: raderna flyttas till det behållna avtalets
  --     utkast, summorna läggs ihop, de tomma utkasten makuleras.
  --  c) Alla invoice_items.contract_id (samlade premieutkast 2027 m.m.).
  -- -------------------------------------------------------------------------
  update invoices i
     set contract_id = case when i.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
   where i.contract_id = any(v_old) and coalesce(i.invoice_number, '') like 'F-%';
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('invoices_f_import', v_n);

  v_n := 0;
  foreach v_kept in array array[k_fev, k_wbab] loop
    select id into v_kept_draft from invoices
     where contract_id = v_kept and status in ('draft', 'pending_approval', 'ready')
       and contract_invoice_kind = 'equipment' and billing_period_start = date '2027-06-30'
       and coalesce(invoice_number, '') not like 'F-%';
    if v_kept_draft is null then raise exception 'AVBRUTET: behållna avtalet % saknar 2027 års tilläggsutkast', v_kept; end if;

    for r in select i.id, i.invoice_number, i.subtotal, i.vat_amount, i.total_amount from invoices i
              where i.contract_id = any(v_old)
                and (select customer_id from contracts where id = i.contract_id) = (select customer_id from contracts where id = v_kept)
                and i.status in ('draft', 'pending_approval', 'ready') and i.contract_invoice_kind = 'equipment'
                and i.billing_period_start = date '2027-06-30' and coalesce(i.invoice_number, '') not like 'F-%'
    loop
      update invoice_items set invoice_id = v_kept_draft, contract_id = v_kept where invoice_id = r.id;
      update invoices set subtotal = subtotal + r.subtotal, vat_amount = vat_amount + r.vat_amount,
                          total_amount = total_amount + r.total_amount
       where id = v_kept_draft;
      update invoices set status = 'cancelled',
                          notes = coalesce(notes || E'\n', '') || 'Makulerad ' || to_char(v_today, 'YYYY-MM-DD')
                                  || ': raderna flyttade till utkastet för det sammanslagna avtalet (Avtalskarta 2 etapp 4).'
       where id = r.id;
      v_n := v_n + 1;
    end loop;
  end loop;
  v_cnt := v_cnt || jsonb_build_object('invoices_utkast_makulerade', v_n);

  update invoice_items ii
     set contract_id = case when ii.contract_id in (o_fev_avfall, o_fev_kvv, o_fev_hk) then k_fev else k_wbab end
   where ii.contract_id = any(v_old);
  get diagnostics v_n = row_count;
  v_cnt := v_cnt || jsonb_build_object('invoice_items_contract_id', v_n);

  -- -------------------------------------------------------------------------
  -- 10. Behållna avtalens namn (fråga till Christian) och avslut av de gamla
  -- -------------------------------------------------------------------------
  if v_name_fev is not null then update contracts set display_name = v_name_fev where id = k_fev; end if;
  if v_name_wbab is not null then update contracts set display_name = v_name_wbab where id = k_wbab; end if;

  perform set_config('app.status_source', 'replaced', true);
  update contracts c
     set status = 'ended',
         termination_reason = 'Sammanslaget till ett avtal med delar (Avtalskarta 2 etapp 4)',
         updated_at = now()
   where c.id = any(v_old);
  get diagnostics v_n = row_count;
  perform set_config('app.status_source', '', true);
  if v_n <> 5 then raise exception 'AVBRUTET: väntade 5 avslutade avtal, fick %', v_n; end if;
  v_cnt := v_cnt || jsonb_build_object('contracts_ended', v_n);

  insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
  select x.src, 'other', 'Blev del i sammanslaget avtal',
         'Raderna flyttades till det sammanslagna avtalet som Pos. ' || p.position || ' ' || p.name || '. Den här raden avslutades.',
         jsonb_build_object('kind', 'replaced', 'replaced_by', p.contract_id, 'part_id', p.id, 'etapp', 'avtalskarta2-etapp4'),
         'system'
    from unnest(v_old) x(src) join contract_parts p on p.id = (v_map ->> x.src::text)::uuid;
  insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
  select k, 'other', 'Sammanslaget med delar',
         'Avtalen under GNU 2026/60 slogs ihop till ett avtal med ' ||
         (select count(*) from contract_parts where contract_id = k) || ' delar. Premie ' ||
         (case when k = k_fev then '35 114' else '74 591' end) || ' kr per år.',
         jsonb_build_object('kind', 'merged', 'merged_from', (select jsonb_agg(x) from unnest(v_old) x
                              where (select customer_id from contracts where id = x) = (select customer_id from contracts where id = k)),
                            'etapp', 'avtalskarta2-etapp4'),
         'system'
    from unnest(array[k_fev, k_wbab]) k;

  -- -------------------------------------------------------------------------
  -- 11. Kontroller efter
  -- -------------------------------------------------------------------------
  v_after := jsonb_build_object(
    'premie_fev',  (select sum(contract_annual_value_in_force(c.id)) from contracts c where c.customer_id = c_fev  and contract_is_live(c)),
    'premie_wbab', (select sum(contract_annual_value_in_force(c.id)) from contracts c where c.customer_id = c_wbab and contract_is_live(c)),
    'kund_annual_value_fev',  (select annual_value from customers where id = c_fev),
    'kund_annual_value_wbab', (select annual_value from customers where id = c_wbab),
    'levande_avtal_fev',  (select count(*) from contracts c where c.customer_id = c_fev  and contract_is_live(c)),
    'levande_avtal_wbab', (select count(*) from contracts c where c.customer_id = c_wbab and contract_is_live(c)),
    'tillagg_per_ar_pending', (select sum(total_price) from case_billing_items where case_type = 'contract' and case_id = any(v_all)
                                  and status = 'pending' and billing_model in ('per_year', 'per_month')),
    'utkast_2027_equipment_subtotal', (select sum(subtotal) from invoices where contract_id = any(v_all)
                                  and status <> 'cancelled' and contract_invoice_kind = 'equipment' and billing_period_start = date '2027-06-30'
                                  and coalesce(invoice_number, '') not like 'F-%'),
    'utkast_2027_samlade', (select jsonb_object_agg(invoice_number, subtotal) from invoices
                            where customer_id in (c_fev, c_wbab) and is_consolidated and status <> 'cancelled'
                              and billing_period_start = date '2027-06-30')
  );

  if (v_after ->> 'premie_fev')::numeric <> 35114 or (v_after ->> 'premie_wbab')::numeric <> 74591 then
    raise exception 'AVBRUTET: premien efter stämmer inte: %', v_after;
  end if;
  if (v_after ->> 'levande_avtal_fev')::int <> 1 or (v_after ->> 'levande_avtal_wbab')::int <> 1 then
    raise exception 'AVBRUTET: fler än ett levande avtal kvar: %', v_after;
  end if;
  if (v_after -> 'tillagg_per_ar_pending') <> (v_before -> 'tillagg_per_ar_pending')
     or (v_after -> 'utkast_2027_equipment_subtotal') <> (v_before -> 'utkast_2027_equipment_subtotal')
     or (v_after -> 'utkast_2027_samlade') <> (v_before -> 'utkast_2027_samlade') then
    raise exception 'AVBRUTET: belopp har ändrats: före % efter %', v_before, v_after;
  end if;
  if exists (select 1 from contract_sites s join contracts c on c.id = s.contract_id
             where c.id in (k_fev, k_wbab) group by s.customer_id having count(*) > 1) then
    raise exception 'AVBRUTET: dubblett i contract_sites';
  end if;
  if (select count(*) from contract_sites where part_id = (v_map ->> o_wbab_tryck::text)::uuid and active_to is null) <> 20 then
    raise exception 'AVBRUTET: Pos. 2 har inte 20 aktiva enheter';
  end if;
  -- Inget kvar på de gamla avtalen utom historik (händelselogg, premiesteg, WBAB:s tre stängda rader)
  v_tmp := jsonb_build_object(
    'cases', (select count(*) from cases where contract_id = any(v_old)),
    'cbi', (select count(*) from case_billing_items where case_type = 'contract' and case_id = any(v_old)),
    'sites', (select count(*) from contract_sites where contract_id = any(v_old)),
    'ep', (select count(*) from equipment_placements where contract_id = any(v_old) or addon_contract_id = any(v_old)),
    'is', (select count(*) from indoor_stations where addon_contract_id = any(v_old)),
    'sis', (select count(*) from station_inspection_sessions where contract_id = any(v_old)),
    'rs', (select count(*) from recurring_schedules where contract_id = any(v_old)),
    'asc', (select count(*) from addon_station_coverage where contract_id = any(v_old)),
    'inv_levande', (select count(*) from invoices where contract_id = any(v_old) and status <> 'cancelled'),
    'ii', (select count(*) from invoice_items where contract_id = any(v_old)));
  if v_tmp <> '{"cases":0,"cbi":0,"sites":3,"ep":0,"is":0,"sis":0,"rs":0,"asc":0,"inv_levande":0,"ii":0}'::jsonb then
    raise exception 'AVBRUTET: rester på de gamla avtalen: %', v_tmp;
  end if;
  -- En bärande rad per behållet avtal, andelar som summerar till delens pris
  if (select count(*) from case_billing_items where case_id in (k_fev, k_wbab) and case_type = 'contract'
        and is_premium_carrier and status <> 'cancelled') <> 2 then
    raise exception 'AVBRUTET: inte exakt en bärande rad per avtal';
  end if;

  select md5(string_agg(md5(row(b.id, b.item_type, b.billing_model, b.status, b.quantity, b.unit_price, b.discounted_price,
                 b.total_price, b.site_customer_id, b.station_type_id, b.article_id, b.billing_start_date,
                 b.addon_annual_unit_price, b.addon_billing_group_id, b.requires_approval)::text), ',' order by b.id))
    into v_hash_cbi_after
  from case_billing_items b where b.case_type = 'contract' and b.case_id = any(v_all);
  select md5(string_agg(x, ',' order by x)) into v_hash_st_after from (
    select md5(row(e.id, e.status, e.is_addon, e.addon_billing_model, e.addon_contract_mode, e.addon_unit_price_annual,
                   e.addon_marked_at, e.customer_id, e.station_type_id, e.article_id)::text) x
    from equipment_placements e where e.contract_id = any(v_all) or e.addon_contract_id = any(v_all)
    union all
    select md5(row(s.id, s.status, s.is_addon, s.addon_billing_model, s.addon_contract_mode, s.addon_unit_price_annual,
                   s.addon_marked_at, s.floor_plan_id, s.station_type_id, s.article_id)::text)
    from indoor_stations s where s.addon_contract_id = any(v_all)) t;
  select md5(string_agg(md5(row(i.id, i.status, i.billing_period_start, i.billing_period_end, i.subtotal, i.total_amount,
                 i.due_date, i.sent_at, i.paid_at)::text), ',' order by i.id))
    into v_hash_inv_after
  from invoices i where (i.contract_id = any(v_all) or i.customer_id in (c_fev, c_wbab))
    and not (i.contract_invoice_kind = 'equipment' and i.billing_period_start = date '2027-06-30'
             and coalesce(i.invoice_number, '') not like 'F-%');
  if v_hash_cbi_after <> v_hash_cbi_before then raise exception 'AVBRUTET: § 4/§ 6-raderna ändrades utöver flytten'; end if;
  if v_hash_st_after  <> v_hash_st_before  then raise exception 'AVBRUTET: stationerna ändrades utöver avtalsfälten'; end if;
  if v_hash_inv_after <> v_hash_inv_before then raise exception 'AVBRUTET: fakturor utanför 2027 års tilläggsutkast ändrades'; end if;
  -- Inga notiser till användare (now() = transaktionens start)
  if (select count(*) from notifications where created_at >= now()) > 0
     or (select count(*) from technician_booking_notifications where created_at >= now()) > 0 then
    raise exception 'AVBRUTET: skriptet skapade notiser';
  end if;

  -- -------------------------------------------------------------------------
  -- Rapport
  -- -------------------------------------------------------------------------
  v_rep := jsonb_build_object(
    'rader', v_cnt,
    'fore', v_before,
    'efter', v_after,
    'delar', (select jsonb_agg(jsonb_build_object(
                'avtal', left(p.contract_id::text, 8), 'pos', p.position, 'namn', p.name, 'modell', p.pricing_model,
                'pris', p.unit_price, 'takt', p.visit_frequency, 'ref', p.invoice_reference,
                'enheter', (select count(*) from contract_sites s where s.part_id = p.id and s.active_to is null),
                'premie', case p.pricing_model when 'fixed' then p.unit_price
                               else p.unit_price * (select count(*) from contract_sites s where s.part_id = p.id and s.active_to is null) end,
                'andel', (select coalesce(b.premium_share, -1) from case_billing_items b where b.id = p.carrier_item_id),
                'barande', (select b.is_premium_carrier from case_billing_items b where b.id = p.carrier_item_id),
                'arenden', (select count(*) from cases c where c.contract_part_id = p.id))
              order by p.contract_id, p.sort_order) from contract_parts p where p.contract_id in (k_fev, k_wbab)),
    'gamla_avtal', (select jsonb_agg(jsonb_build_object('id', left(id::text, 8), 'status', status, 'terminated_at', terminated_at,
                       'live', contract_is_live(c), 'annual_value', annual_value)) from contracts c where id = any(v_old)),
    'behallna', (select jsonb_agg(jsonb_build_object('id', left(id::text, 8), 'namn', display_name, 'annual_value', annual_value,
                       'total_value', total_value, 'takt', visit_frequency, 'start', contract_start_date, 'slut', contract_end_date))
                 from contracts where id in (k_fev, k_wbab)),
    -- Det contract_customer_view visar per enhet: takt = enhetens, sedan delens, sedan avtalets
    'kundvy_takt', (select jsonb_object_agg(k, n) from (
                      select left(s.contract_id::text, 8) || ' Pos. ' || p.position || ' '
                             || coalesce(s.visit_frequency, p.visit_frequency, c.visit_frequency) k, count(*) n
                      from contract_sites s join contracts c on c.id = s.contract_id join contract_parts p on p.id = s.part_id
                      where s.contract_id in (k_fev, k_wbab) and (s.active_to is null or s.active_to >= v_today)
                      group by 1) t),
    'hashar_lika', true
  );

  if v_torr then
    raise exception 'TORR: %', v_rep;
  end if;
  raise notice 'KLART: %', v_rep;
end $$;
