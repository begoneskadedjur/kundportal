-- Försäljning och marknad, fliken Annonser: "Föreslå som uteslutande sökord" vid söktermerna.
-- Skapar ett förslag i ads_forslag (status vantar, skapat manuellt) med söktermen, kampanjen och
-- talen bakom. Talen räknas här ur google_ads_sokterm_vecka och web_inquiries, inte ur klienten,
-- med samma veckoavrundning som marknad_soktermer.
--
-- Gör ingenting i Google Ads. Ett godkänt förslag genomförs av Ads-specialisten efter Christians ja,
-- som alla andra förslag (ads_forslag_svara).
--
-- Bara den som har behörigheten Marknadsansvarig (har_marknadsbehorighet()) får anropa.
-- Ett öppet förslag (vantar, vanta eller godkand) för samma sökterm ger fel i stället för en dubblett.

create or replace function public.fm_ads_forslag_fran_sokterm(p_sokterm text, p_fran date, p_till date)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_term text := lower(btrim(coalesce(p_sokterm, '')));
  v_fran_vecka date;
  v_kostnad numeric;
  v_klick bigint;
  v_visningar bigint;
  v_konv numeric;
  v_kampanj_ids text[];
  v_kampanjer text;
  v_forfragningar integer;
  v_namn text;
  v_id uuid;
  v_nummer integer;
begin
  if not public.har_marknadsbehorighet() then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;
  if v_term = '' then
    raise exception 'Söktermen saknas';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran then
    raise exception 'Ogiltig period';
  end if;

  if exists (
    select 1 from public.ads_forslag f
    where f.status in ('vantar', 'vanta', 'godkand')
      and f.typ = 'sökterm'
      and lower(btrim(f.tal ->> 'sokterm')) = v_term
  ) then
    raise exception 'Det finns redan ett öppet förslag för söktermen "%"', v_term;
  end if;

  v_fran_vecka := date_trunc('week', p_fran)::date;

  select coalesce(sum(t.kostnad_sek), 0), coalesce(sum(t.klick), 0), coalesce(sum(t.visningar), 0),
         coalesce(sum(t.konverteringar), 0), array_agg(distinct t.campaign_id)
  into v_kostnad, v_klick, v_visningar, v_konv, v_kampanj_ids
  from public.google_ads_sokterm_vecka t
  where lower(btrim(t.sokterm)) = v_term
    and t.vecka between v_fran_vecka and p_till;

  if v_klick = 0 and v_kostnad = 0 then
    raise exception 'Söktermen har inga klick under perioden';
  end if;

  select string_agg(coalesce(n.kampanjnamn, k.id), ', ' order by coalesce(n.kampanjnamn, k.id))
  into v_kampanjer
  from unnest(v_kampanj_ids) as k(id)
  left join lateral (
    select kd.kampanjnamn from public.google_ads_kampanj_dag kd
    where kd.campaign_id = k.id order by kd.datum desc limit 1
  ) n on true;

  -- Förfrågningar i portalen med söktermen som utm_term, utan skräp och arkiverade
  select count(*) into v_forfragningar
  from public.web_inquiries w
  where (w.created_at at time zone 'Europe/Stockholm')::date between v_fran_vecka and p_till
    and lower(btrim(w.utm_term)) = v_term
    and w.status <> 'skrap'
    and w.archived_at is null;

  select nullif(btrim(p.display_name), '') into v_namn
  from public.profiles p where p.user_id = auth.uid();

  insert into public.ads_forslag (rubrik, typ, kampanj, kampanj_id, underlag, fore, efter, forvantad_effekt,
    risk, kravs, tal, status, skapad_av)
  values (
    format('Söktermen "%s" som uteslutande sökord', v_term),
    'sökterm',
    v_kampanjer,
    case when cardinality(v_kampanj_ids) = 1 then v_kampanj_ids[1] end,
    format('%s till %s (veckodata från veckan %s): söktermen "%s" i %s kostade %s kr på %s klick och %s visningar, med %s Google-konverteringar och %s förfrågningar i portalen med samma sökord. Föreslaget från fliken Annonser%s.',
      p_fran, p_till, v_fran_vecka, v_term, coalesce(v_kampanjer, 'okänd kampanj'), round(v_kostnad)::bigint, v_klick,
      v_visningar, round(v_konv, 1), v_forfragningar, case when v_namn is not null then ' av ' || v_namn else '' end),
    'Söktermen matchar och kostar.',
    'Söktermen läggs till som uteslutande sökord.',
    format('Cirka %s kr under perioden hade gått till andra sökningar.', round(v_kostnad)::bigint),
    'Google kan räkna samtal som inte syns i portalen. Kontrollera söktermsrapporten och samtalen först.',
    'Söktermsrapporten för termen, provkörd ändringsfil och Christians ja.',
    jsonb_build_object('kalla', 'fliken Annonser', 'fran', p_fran, 'till', p_till, 'fran_vecka', v_fran_vecka,
      'sokterm', v_term, 'kampanj_ids', to_jsonb(v_kampanj_ids), 'kostnad', round(v_kostnad), 'klick', v_klick,
      'visningar', v_visningar, 'google_konv', round(v_konv, 1), 'forfragningar', v_forfragningar),
    'vantar',
    'manuell'
  )
  returning id, nummer into v_id, v_nummer;

  return jsonb_build_object('id', v_id, 'nummer', v_nummer);
end;
$function$;

revoke all on function public.fm_ads_forslag_fran_sokterm(text, date, date) from public, anon;
grant execute on function public.fm_ads_forslag_fran_sokterm(text, date, date) to authenticated;

comment on function public.fm_ads_forslag_fran_sokterm(text, date, date) is
  'Försäljning och marknad: skapar ett förslag (vantar, manuell) att lägga söktermen som uteslutande sökord. Gör ingenting i Google Ads. Kräver har_marknadsbehorighet().';
