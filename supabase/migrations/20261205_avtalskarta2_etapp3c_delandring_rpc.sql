-- Avtalskarta 2, etapp 3c (2026-12-05): ändringar av avtalsdelar i en transaktion.
-- Bara en ny funktion. Inga befintliga rader ändras av migrationen.
--
-- contract_part_apply_change skriver allt som Ny del, Dela upp i delar och
-- Inställningar (delens pris, enhetens del) ändrar i databasen på en gång:
--   1. del 1 vid uppdelning (bär avtalets bärande § 4-rad)
--   2. ny del och, vid egen premie, delens § 4-rad (samma tjänst, belopp 0)
--   3. ändrad prismodell och pris på befintliga delar
--   4. nya andelar (premium_share) på § 4-raderna
--   5. flytt av contract_sites.part_id (null = avrop)
--   6. händelser i contract_events
-- Premietrappans nya steg (Korrigera pris) och omräkningen av utkasten görs
-- av klienten efteråt eftersom planeraren är TypeScript. Funktionen är
-- idempotent per p_request_id: samma anrop igen gör ingenting och svarar med
-- samma resultat, så att klienten kan försöka igen med steg två.
--
-- Roller (samma som klienten): admin eller koordinator får ändra delar, bara
-- admin när premien ändras. Premiens förändring räknas här och måste stämma
-- med den klienten visade (expected_delta), annars har underlaget ändrats.
--
-- p_payload:
--   split:        { name, premium, carrier_item_id, site_ids[] } | null
--   new_part:     { name, position, pricing_model, unit_price, visit_frequency,
--                   visits_per_year, sort_order, create_row } | null
--   row:          { service_id, service_code, service_name } | null  (ny § 4-rad)
--   part_updates: [{ id, pricing_model, unit_price, create_row }]
--   shares:       [{ item_id, share }]   item_id 'ny-del-rad' = den nya raden
--   moves:        [{ part_id, site_ids[] }]  part_id 'del-1' = del 1, 'ny-del' = nya delen, null = avrop
--   expected_delta: number
--   event:        { title, detail, metadata } | null

create or replace function public.contract_parts_premium_sum(p_contract_id uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(sum(
    case cp.pricing_model
      when 'fixed' then coalesce(cp.unit_price, 0)
      when 'per_unit' then coalesce(cp.unit_price, 0) * (
        select count(distinct cs.customer_id)
        from contract_sites cs
        where cs.contract_id = p_contract_id
          and cs.part_id = cp.id
          and (cs.active_from is null or cs.active_from <= (now() at time zone 'Europe/Stockholm')::date)
          and (cs.active_to is null or cs.active_to >= (now() at time zone 'Europe/Stockholm')::date)
      )
      else 0
    end
  ), 0)
  from contract_parts cp
  where cp.contract_id = p_contract_id
$$;

comment on function public.contract_parts_premium_sum(uuid) is
  'Summan av avtalsdelarnas premie (fixed = pris, per_unit = pris × aktiva enheter i delen, none = 0). Används av contract_part_apply_change.';

revoke all on function public.contract_parts_premium_sum(uuid) from public;
grant execute on function public.contract_parts_premium_sum(uuid) to authenticated, service_role;

create or replace function public.contract_part_apply_change(p_request_id uuid, p_contract_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_service boolean := coalesce(auth.role(), '') = 'service_role';
  v_can_edit boolean := false;
  v_is_admin boolean := false;
  v_actor text;
  v_contract contracts%rowtype;
  v_prev jsonb;
  v_split jsonb := p_payload -> 'split';
  v_new jsonb := p_payload -> 'new_part';
  v_row jsonb := p_payload -> 'row';
  v_split_part uuid;
  v_new_part uuid;
  v_row_id uuid;
  v_carrier uuid;
  v_before numeric;
  v_after numeric;
  v_delta numeric;
  v_expected numeric := coalesce((p_payload ->> 'expected_delta')::numeric, 0);
  v_item jsonb;
  v_ids uuid[];
  v_target text;
  v_target_id uuid;
  v_n int;
  v_sum_share numeric;
  v_result jsonb;
  v_meta jsonb;
begin
  if p_request_id is null or p_contract_id is null then
    raise exception 'Anropet saknar id';
  end if;

  -- Roller: admin eller koordinator ändrar delar, bara admin ändrar premien
  if v_service then
    v_can_edit := true;
    v_is_admin := true;
  else
    select
      coalesce(p.role::text in ('admin', 'koordinator') or p.is_admin = true, false),
      coalesce(p.role::text = 'admin' or p.is_admin = true, false),
      coalesce(nullif(p.display_name, ''), p.email)
    into v_can_edit, v_is_admin, v_actor
    from profiles p
    where p.user_id = v_uid
    limit 1;
  end if;
  if not coalesce(v_can_edit, false) then
    raise exception 'Bara admin och koordinator kan ändra avtalets delar' using errcode = '42501';
  end if;

  -- Ett anrop i taget per avtal
  select * into v_contract from contracts where id = p_contract_id for update;
  if not found then raise exception 'Avtalet hittades inte'; end if;

  -- Redan genomfört: svara med samma resultat (steg två kan göras om)
  select metadata -> 'result' into v_prev
  from contract_events
  where contract_id = p_contract_id and metadata ->> 'request_id' = p_request_id::text and metadata ? 'result'
  limit 1;
  if v_prev is not null then
    return v_prev || jsonb_build_object('replayed', true);
  end if;

  -- 1. Dela upp: del 1 bär den bärande raden och dagens premie
  if v_split is not null and jsonb_typeof(v_split) = 'object' then
    if exists (select 1 from contract_parts where contract_id = p_contract_id) then
      raise exception 'Avtalet har redan delar. Ladda om sidan.';
    end if;
    v_carrier := (v_split ->> 'carrier_item_id')::uuid;
    if not exists (
      select 1 from case_billing_items
      where id = v_carrier and case_id = p_contract_id and case_type = 'contract' and is_premium_carrier = true
    ) then
      raise exception 'Avtalets bärande § 4-rad hittades inte';
    end if;
    insert into contract_parts (contract_id, name, position, pricing_model, unit_price, carrier_item_id, sort_order)
    values (
      p_contract_id,
      coalesce(nullif(btrim(v_split ->> 'name'), ''), 'Del 1'),
      '1',
      'fixed',
      round(coalesce((v_split ->> 'premium')::numeric, 0)),
      v_carrier,
      0
    )
    returning id into v_split_part;
    insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
    values (
      p_contract_id, 'other', 'Avtalet delat i delar',
      format('%s bär dagens premie %s kr per år',
        coalesce(nullif(btrim(v_split ->> 'name'), ''), 'Del 1'),
        replace(to_char(round(coalesce((v_split ->> 'premium')::numeric, 0)), 'FM999,999,999,990'), ',', ' ')),
      jsonb_build_object('source', 'avtalskarta2', 'part_id', v_split_part, 'request_id', p_request_id),
      v_actor
    );
  end if;

  -- Premien före ändringen (efter uppdelningen, som inte ändrar premien)
  v_before := public.contract_parts_premium_sum(p_contract_id);

  -- 2. Ny § 4-rad (bara en per anrop): samma tjänst som bärande raden, belopp 0
  if v_row is not null and jsonb_typeof(v_row) = 'object' then
    if (v_row ->> 'service_id') is null then raise exception 'Avtalets bärande § 4-rad saknar tjänst'; end if;
    insert into case_billing_items (
      case_id, case_type, customer_id, item_type, service_id, service_code, service_name, article_name,
      quantity, unit_price, discount_percent, discounted_price, total_price, vat_rate, price_source,
      status, requires_approval, billing_model, station_type_id, notes
    ) values (
      p_contract_id, 'contract', v_contract.customer_id, 'service', (v_row ->> 'service_id')::uuid,
      v_row ->> 'service_code', v_row ->> 'service_name', v_row ->> 'service_name',
      1, 0, 0, 0, 0, 25, 'standard', 'pending', false, 'premium', null, null
    )
    returning id into v_row_id;
    insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
    values (
      p_contract_id, 'other', format('%s tillagd i § 4', v_row ->> 'service_name'), 'Ingår i premien',
      jsonb_build_object('source', 'avtalskarta2', 'item_id', v_row_id, 'request_id', p_request_id),
      v_actor
    );
  end if;

  -- Ny del
  if v_new is not null and jsonb_typeof(v_new) = 'object' then
    if coalesce(btrim(v_new ->> 'name'), '') = '' then raise exception 'Delen behöver ett namn'; end if;
    insert into contract_parts (
      contract_id, name, position, pricing_model, unit_price, visit_frequency, visits_per_year, sort_order, carrier_item_id
    ) values (
      p_contract_id,
      btrim(v_new ->> 'name'),
      nullif(btrim(coalesce(v_new ->> 'position', '')), ''),
      coalesce(v_new ->> 'pricing_model', 'fixed'),
      case when coalesce(v_new ->> 'pricing_model', 'fixed') = 'none' then null else (v_new ->> 'unit_price')::numeric end,
      nullif(v_new ->> 'visit_frequency', ''),
      (v_new ->> 'visits_per_year')::smallint,
      coalesce((v_new ->> 'sort_order')::int, 0),
      case when coalesce((v_new ->> 'create_row')::boolean, false) then v_row_id else null end
    )
    returning id into v_new_part;
    if coalesce((v_new ->> 'create_row')::boolean, false) and v_row_id is null then
      raise exception 'Delens § 4-rad saknas i anropet';
    end if;
  end if;

  -- 3. Pris och prismodell på befintliga delar
  for v_item in select * from jsonb_array_elements(coalesce(p_payload -> 'part_updates', '[]'::jsonb)) loop
    v_target_id := (v_item ->> 'id')::uuid;
    if not exists (select 1 from contract_parts where id = v_target_id and contract_id = p_contract_id) then
      raise exception 'Delen hör inte till avtalet';
    end if;
    update contract_parts set
      pricing_model = coalesce(v_item ->> 'pricing_model', pricing_model),
      unit_price = case when coalesce(v_item ->> 'pricing_model', pricing_model) = 'none' then null else (v_item ->> 'unit_price')::numeric end,
      carrier_item_id = case
        when coalesce((v_item ->> 'create_row')::boolean, false) then v_row_id
        else carrier_item_id
      end
    where id = v_target_id;
    if coalesce((v_item ->> 'create_row')::boolean, false) and v_row_id is null then
      raise exception 'Delens § 4-rad saknas i anropet';
    end if;
  end loop;

  -- 4. Andelar på § 4-raderna (aldrig den bärande raden)
  for v_item in select * from jsonb_array_elements(coalesce(p_payload -> 'shares', '[]'::jsonb)) loop
    v_target := v_item ->> 'item_id';
    v_target_id := case when v_target = 'ny-del-rad' then v_row_id else v_target::uuid end;
    if v_target_id is null then raise exception 'Delens § 4-rad saknas i anropet'; end if;
    if (v_item ->> 'share')::numeric < 0 or (v_item ->> 'share')::numeric > 1 then
      raise exception 'Andelen måste ligga mellan 0 och 1';
    end if;
    update case_billing_items set premium_share = (v_item ->> 'share')::numeric
    where id = v_target_id and case_id = p_contract_id and case_type = 'contract' and coalesce(is_premium_carrier, false) = false;
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'Raden hör inte till avtalets § 4'; end if;
  end loop;

  -- 5. Enheter till del eller avrop
  for v_item in select * from jsonb_array_elements(coalesce(p_payload -> 'moves', '[]'::jsonb)) loop
    v_target := v_item ->> 'part_id';
    v_target_id := case
      when v_target is null then null
      when v_target = 'del-1' then v_split_part
      when v_target = 'ny-del' then v_new_part
      else v_target::uuid
    end;
    if v_target is not null and v_target_id is null then raise exception 'Delen saknas i anropet'; end if;
    if v_target_id is not null and not exists (select 1 from contract_parts where id = v_target_id and contract_id = p_contract_id) then
      raise exception 'Delen hör inte till avtalet';
    end if;
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(coalesce(v_item -> 'site_ids', '[]'::jsonb)) x;
    if cardinality(v_ids) = 0 then continue; end if;
    update contract_sites
    set part_id = v_target_id, service_mode = case when v_target_id is null then 'on_demand' else 'inspection' end
    where id = any(v_ids) and contract_id = p_contract_id;
    get diagnostics v_n = row_count;
    if v_n <> cardinality(v_ids) then raise exception 'En eller flera enheter hör inte till avtalet'; end if;
  end loop;

  -- Andelarna får inte bli fler än premien
  select coalesce(sum(premium_share), 0) into v_sum_share
  from case_billing_items
  where case_id = p_contract_id and case_type = 'contract' and item_type = 'service'
    and coalesce(billing_model, 'premium') = 'premium' and station_type_id is null
    and coalesce(is_addon_station_line, false) = false and coalesce(is_addon_labour_line, false) = false
    and coalesce(is_premium_carrier, false) = false;
  if v_sum_share > 1.000001 then
    raise exception 'Delarna blir dyrare än premien. Kontrollera priserna.';
  end if;

  -- Premiens förändring: roll och samma underlag som klienten visade
  v_after := public.contract_parts_premium_sum(p_contract_id);
  v_delta := round(v_after - v_before, 2);
  if abs(v_delta - v_expected) > 0.5 then
    raise exception 'Underlaget har ändrats sedan vyn laddades (premien ändras med % kr, inte % kr). Ladda om och försök igen.', v_delta, v_expected;
  end if;
  if v_delta <> 0 and not v_is_admin then
    raise exception 'Premien ändras. Bara admin kan ändra premien.' using errcode = '42501';
  end if;

  v_result := jsonb_build_object(
    'split_part_id', v_split_part,
    'part_id', coalesce(v_new_part, v_split_part),
    'row_id', v_row_id,
    'delta', v_delta,
    'premium_parts_before', v_before,
    'premium_parts_after', v_after,
    'replayed', false
  );

  -- 6. Händelsen bär request_id och resultatet (för omförsök)
  v_meta := coalesce(p_payload #> '{event,metadata}', '{}'::jsonb)
    || jsonb_build_object('source', 'avtalskarta2', 'request_id', p_request_id, 'result', v_result);
  if (p_payload #>> '{event,title}') is not null then
    insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
    values (p_contract_id, 'other', p_payload #>> '{event,title}', p_payload #>> '{event,detail}', v_meta, v_actor);
  else
    -- Utan egen händelse bär uppdelningens händelse resultatet
    update contract_events set metadata = metadata || v_meta
    where contract_id = p_contract_id and metadata ->> 'request_id' = p_request_id::text;
    get diagnostics v_n = row_count;
    if v_n = 0 then
      insert into contract_events (contract_id, event_type, title, detail, metadata, created_by_name)
      values (p_contract_id, 'other', 'Avtalets delar ändrade', null, v_meta, v_actor);
    end if;
  end if;

  return v_result;
end $$;

comment on function public.contract_part_apply_change(uuid, uuid, jsonb) is
  'Avtalskarta 2: Ny del, Dela upp i delar, delens pris och enhetens del i en transaktion. Admin eller koordinator, bara admin när premien ändras. Idempotent per p_request_id.';

revoke all on function public.contract_part_apply_change(uuid, uuid, jsonb) from public;
grant execute on function public.contract_part_apply_change(uuid, uuid, jsonb) to authenticated, service_role;

-- Anon får standardrättighet via default privileges, ta bort den
revoke execute on function public.contract_part_apply_change(uuid, uuid, jsonb) from anon;
revoke execute on function public.contract_parts_premium_sum(uuid) from anon;
