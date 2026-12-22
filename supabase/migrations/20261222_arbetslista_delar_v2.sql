-- 20261222_arbetslista_delar_v2.sql
-- Arbetslistan (contract_work_items_internal) bredvid sig själv med valbara delar.
--
-- Bakgrund (mätt 2026-12-22): hela listan tar runt 0,5 s för alla kunder, och
-- delen Faktura att skapa (gap_invoice) står för ~360 ms av det. Kön för
-- tilläggsbeslut, notisvakten och notisuppdateringen behöver bara delen
-- addon_decide men räknar ut alla sex.
--
-- Den här migrationen skapar contract_work_items_internal_v2(root, kinds):
-- exakt samma sex delar, ordagrant ur den levande definitionen, där varje del
-- bara körs om p_kinds är null eller innehåller delens kind. Utan p_kinds blir
-- svaret identiskt med den gamla funktionen. Den gamla rörs inte; bytet görs i
-- en senare migration efter jämförelse rad för rad.

do $migration$
declare
  d text;
  delar text[];
  del text;
  rest text;
  kropp text;
  kind text;
  hittade text[] := '{}';
  ny text;
  i int;
  pos int;
begin
  d := pg_get_functiondef('public.contract_work_items_internal(uuid)'::regprocedure);
  delar := regexp_split_to_array(d, 'return query');
  if array_length(delar, 1) <> 7 then
    raise exception 'Väntade 6 delar, hittade %', array_length(delar, 1) - 1;
  end if;

  ny := delar[1];
  for i in 2 .. 7 loop
    del := delar[i];
    -- Delens slut: sista semikolon. Efter det får bara kommentarer (nästa dels
    -- rubrik) eller funktionens slut stå.
    pos := length(del) - strpos(reverse(del), ';') + 1;
    kropp := substr(del, 1, pos);
    rest := substr(del, pos + 1);
    if rest !~ '^\s*(--[^\n]*\n\s*)*$' and rest !~ '^\s*end \$function\$\s*$' then
      raise exception 'Del %: oväntad text efter semikolon: %', i - 1, left(rest, 80);
    end if;
    -- Delens rad: select '<kind>'::text, ... (stationens 'outdoor'::text as skind ska inte matcha)
    kind := substring(kropp from 'select ''([a-z_]+)''::text, ');
    if kind is null then
      raise exception 'Del %: hittade ingen kind', i - 1;
    end if;
    hittade := hittade || kind;
    ny := ny || 'if p_kinds is null or ''' || kind || ''' = any(p_kinds) then' || E'\n  return query'
          || kropp || E'\n  end if;' || rest;
  end loop;

  if hittade <> array['coverage_cancelled', 'coverage_conflict', 'addon_decide', 'addon_no_case', 'gap_invoice', 'anchor_verify'] then
    raise exception 'Oväntade delar: %', hittade;
  end if;

  ny := replace(ny,
    'public.contract_work_items_internal(p_root_customer_id uuid DEFAULT NULL::uuid)',
    'public.contract_work_items_internal_v2(p_root_customer_id uuid DEFAULT NULL::uuid, p_kinds text[] DEFAULT NULL::text[])');
  if ny !~ 'contract_work_items_internal_v2\(' then
    raise exception 'Kunde inte byta namn på funktionen';
  end if;

  execute ny;
end
$migration$;

revoke all on function public.contract_work_items_internal_v2(uuid, text[]) from public, anon, authenticated;
grant execute on function public.contract_work_items_internal_v2(uuid, text[]) to service_role;
