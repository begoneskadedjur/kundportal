-- Webbförfrågningar: ny statusregel, arkiverade och dubbletter i statistiken,
-- och samma vunna värde i marknad_utfall som i web_inquiry_statistik.
--
-- Körd 2026-12-03 efter granskning (apply_migration, exakt som filen står).
-- Ändrar befintliga funktioner.
-- Kräver att 20261203_web_inquiry_dubbletter_och_kontroll.sql är körd (den är
-- det: web_inquiry_dubbletter, web_inquiries_berakna_dubbletter(),
-- web_inquiries_utfall_regel() och web_inquiries_kontroll() finns).
--
-- Före körning, se vilka förfrågningar som byter status:
--   select referens, status_nu, status_ny, skal, frist
--   from public.web_inquiries_utfall_regel()
--   where status_ny <> status_nu;
--
-- Vad som ändras:
--
-- 1. web_inquiries_berakna_utfall()
--    Räknar om varje förfrågan från grunden enligt web_inquiries_utfall_regel()
--    (regeln står i 20261203_web_inquiry_dubbletter_och_kontroll.sql), åt båda
--    hållen: en förlorad blir bokad när kunden signerar eller bokas om, och
--    vunnen följer web_inquiry_fakturor oavsett arende_id. Den gamla reserven
--    (ärendets billing_status sent/paid utan faktura) försvinner: i dag vilar
--    ingen vunnen förfrågan på den. Skräp, befintlig kund och förlorad satt för
--    hand rörs inte. Kopplingarna och dubbletterna räknas om först.
--    Funktionen sätter inställningen begone.utfall_auto under körningen, så att
--    statushändelsen märks text = 'Nattjobbet' (även när omräkningen startas
--    av en person via web_inquiry_koppling_ta_bort/lagg_till) och så att
--    spärren för personal i web_inquiries_before_update inte stoppar den.
--    fakturerad_at sätts bara när statusen byts (till vunnen: första
--    fakturans tid, från vunnen: null), bokad_at sätts bara där den saknas.
--    Returvärdet är oförändrat: vunna och forlorade = antal som bytte till den
--    statusen i körningen, kvar = antal bokade efter körningen.
--
-- 2. web_inquiries_before_update och web_inquiries_after_update
--    Se punkt 1: begone.utfall_auto = 'on' gör uppdateringen till en
--    automatisk ändring och märker händelsen Nattjobbet. I övrigt oförändrade.
--
-- 3. web_inquiry_statistik
--    Arkiverade förfrågningar (archived_at) räknas inte, och antalet i
--    perioden står i det nya fältet arkiverade. Varje rad får fälten
--    dubbletter (förfrågningar i gruppen som är dubbletter enligt
--    web_inquiry_dubbletter) och n_utan_dubbletter (nämnaren för
--    konverteringen). Vunnet värde räknas för alla vunna, även utan arende_id:
--    summan av web_inquiry_fakturor, annars ärendevärdet som förut.
--    Toppnivån får fälten arkiverade och dubbletter. skrap och befintliga
--    räknas utan arkiverade.
--
-- 4. marknad_utfall
--    genomfort = status vunnen och genomfort_varde = samma uttryck som
--    web_inquiry_statistik (summan av web_inquiry_fakturor, annars
--    ärendevärdet). Förut räknades bara fakturor på förfrågans första ärende:
--    Google Ads 2026-09-03 till 2026-12-01 gav 16 070 kr, nu 42 537 kr.
--    Arkiverade räknas inte. Grupperna får fältet dubbletter.

-- 1. Omräkningen ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.web_inquiries_berakna_utfall()
 RETURNS TABLE(vunna integer, forlorade integer, kvar integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record;
  v_vunna integer := 0;
  v_forlorade integer := 0;
  v_kvar integer := 0;
begin
  -- Kopplingarna först: vilka ärenden, offerter och avtal som räknas till varje förfrågan
  perform public.web_inquiries_berakna_kopplingar();
  perform public.web_inquiries_berakna_dubbletter();

  -- Märker ändringarna som automatiska (läses av triggrarna på web_inquiries)
  perform set_config('begone.utfall_auto', 'on', true);

  for r in
    select x.inquiry_id, x.status_nu, x.status_ny, x.bokad_at_nu, x.bokad_at_ny, x.fakturerad_at_ny
    from public.web_inquiries_utfall_regel() x
    where x.status_ny is distinct from x.status_nu
       or x.bokad_at_ny is distinct from x.bokad_at_nu
  loop
    update public.web_inquiries w
    set status = r.status_ny,
        bokad_at = coalesce(w.bokad_at, r.bokad_at_ny),
        fakturerad_at = case
          when r.status_ny = r.status_nu then w.fakturerad_at
          when r.status_ny = 'vunnen' then r.fakturerad_at_ny
          else null end
    where w.id = r.inquiry_id
      and w.status = r.status_nu;

    if r.status_ny <> r.status_nu and r.status_ny = 'vunnen' then
      v_vunna := v_vunna + 1;
    elsif r.status_ny <> r.status_nu and r.status_ny = 'forlorad' then
      v_forlorade := v_forlorade + 1;
    end if;
  end loop;

  perform set_config('begone.utfall_auto', '', true);

  select count(*) into v_kvar from public.web_inquiries where status = 'bokad';

  return query select v_vunna, v_forlorade, v_kvar;
end;
$function$
;

revoke all on function public.web_inquiries_berakna_utfall() from public, anon, authenticated;
grant execute on function public.web_inquiries_berakna_utfall() to service_role;

-- 2. Triggrarna ---------------------------------------------------------------
-- Enda ändringen i web_inquiries_before_update: v_personal är falsk när
-- begone.utfall_auto = 'on'. Resten är ordagrant som i databasen 2026-12-03.

CREATE OR REPLACE FUNCTION public.web_inquiries_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_personal boolean := auth.uid() is not null
                        and coalesce(current_setting('begone.utfall_auto', true), '') <> 'on';
  v_skapad timestamptz;
  v_nummer text;
  v_tjanst text;
  v_typ text;
  v_kund uuid;
  v_offert uuid;
  v_ny_offert boolean := new.offert_oneflow_id is not null
                         and new.offert_oneflow_id is distinct from old.offert_oneflow_id;
  v_ny_koppling boolean := old.arende_id is null and new.arende_id is not null;
begin
  new.updated_at := now();

  if v_ny_koppling then
    if new.arende_tabell = 'private_cases' then
      select pc.created_at, pc.case_number, pc.skadedjur into v_skapad, v_nummer, v_tjanst
      from public.private_cases pc where pc.id = new.arende_id;
    elsif new.arende_tabell = 'business_cases' then
      select bc.created_at, bc.case_number, bc.skadedjur into v_skapad, v_nummer, v_tjanst
      from public.business_cases bc where bc.id = new.arende_id;
    elsif new.arende_tabell = 'cases' then
      select c.created_at, c.case_number, c.service_type, c.customer_id,
             case c.service_type
               when 'inspection' then 'Stationskontroll'
               when 'establishment' then 'Etablering'
               else coalesce(nullif(btrim(c.pest_type), ''), 'Avtalsärende')
             end
        into v_skapad, v_nummer, v_typ, v_kund, v_tjanst
      from public.cases c where c.id = new.arende_id;
    end if;
  end if;

  if v_ny_offert and public.web_inquiry_offert_kopplad_annan(new.id, new.offert_oneflow_id) then
    raise exception 'Offerten är redan kopplad till en annan förfrågan';
  end if;

  if v_personal then
    if old.arende_id is not null
       and (new.arende_id is distinct from old.arende_id or new.arende_tabell is distinct from old.arende_tabell) then
      raise exception 'Kopplingen till ärendet kan inte ändras';
    end if;
    if (new.arende_id is null) <> (new.arende_tabell is null) then
      raise exception 'Ärendets tabell och id måste anges tillsammans';
    end if;
    if v_ny_koppling then
      if v_skapad is null then
        raise exception 'Ärendet finns inte';
      end if;
      if v_skapad < (date_trunc('day', old.created_at at time zone 'Europe/Stockholm') at time zone 'Europe/Stockholm') then
        raise exception 'Bara ett ärende som skapats samma dag som förfrågan kom in eller senare kan kopplas';
      end if;
      if v_typ in ('rondering_trafikkontoret', 'egenkontroll_trafikkontoret') then
        raise exception 'Rondering och egenkontroll kan inte kopplas till en förfrågan';
      end if;
      if exists (
        select 1 from public.web_inquiries w
        where w.arende_id = new.arende_id and w.arende_tabell = new.arende_tabell and w.id <> new.id
      ) then
        raise exception 'Ärendet är redan kopplat till en annan förfrågan';
      end if;
    end if;

    if old.offert_oneflow_id is not null and new.offert_oneflow_id is null then
      raise exception 'Kopplingen till offerten kan inte tas bort';
    end if;
    if v_ny_offert then
      if old.arende_id is not null then
        raise exception 'En bokad förfrågan kan inte få en offert kopplad';
      end if;
      v_offert := public.web_inquiry_skickad_offert(new.offert_oneflow_id);
      if v_offert is null then
        raise exception 'Offerten finns inte, har inte skickats eller är inte skapad av dig';
      end if;
    end if;

    new.bokad_at := old.bokad_at;
    new.fakturerad_at := old.fakturerad_at;
    new.haft_offert := old.haft_offert;
    new.offert_contract_id := old.offert_contract_id;
    new.offert_skickad_at := old.offert_skickad_at;
    new.bokad_tjanst := old.bokad_tjanst;
    new.arende_nummer := old.arende_nummer;
    if not v_ny_koppling then
      new.arende_kopplat := old.arende_kopplat;
    end if;

    if new.status is distinct from old.status then
      if new.status = 'vunnen' then
        raise exception 'Vunnen sätts automatiskt när ärendet fakturerats';
      end if;
      if new.status = 'befintlig_kund' and not v_ny_koppling then
        raise exception 'Befintlig kund sätts när ett avtalsärende kopplas till förfrågan';
      end if;
      if old.arende_id is not null then
        raise exception 'En bokad förfrågan får sitt utfall automatiskt';
      end if;
      if new.status = 'bokad' and new.arende_id is null then
        raise exception 'Bokad sätts när ett ärende skapas från förfrågan';
      end if;
      if new.status = 'offert' and not v_ny_offert then
        raise exception 'Offert sätts när en offert skickas från förfrågan';
      end if;
    end if;
  elsif v_ny_offert then
    v_offert := coalesce(new.offert_contract_id, public.web_inquiry_skickad_offert(new.offert_oneflow_id));
  end if;

  if v_ny_offert then
    new.offert_contract_id := v_offert;
    new.offert_skickad_at := now();
    if new.arende_id is null then
      new.status := 'offert';
    end if;
    new.haft_offert := true;
  end if;

  if v_ny_koppling then
    new.status := case when new.arende_tabell = 'cases' then 'befintlig_kund' else 'bokad' end;
    new.bokad_at := coalesce(new.bokad_at, least(now(), coalesce(v_skapad, now())));
    new.arende_nummer := coalesce(nullif(btrim(v_nummer), ''), new.arende_nummer);
    new.bokad_tjanst := coalesce(nullif(btrim(v_tjanst), ''), new.bokad_tjanst);
    if new.arende_tabell = 'cases' and v_kund is not null then
      new.customer_id := v_kund;
    end if;
  end if;

  if new.status = 'offert' then
    new.haft_offert := true;
  end if;

  if new.status is distinct from old.status then
    new.status_andrad_at := now();
    if old.status = 'ny' and new.forsta_kontakt_at is null then
      new.forsta_kontakt_at := now();
    end if;
  end if;
  if new.tilldelad_till is distinct from old.tilldelad_till then
    new.tilldelad_at := case when new.tilldelad_till is null then null else now() end;
  end if;

  if (new.archived_at is null) <> (old.archived_at is null) then
    if new.archived_at is null then
      new.archived_by := null;
    else
      new.archived_at := now();
      select p.id into new.archived_by from public.profiles p where p.user_id = auth.uid() limit 1;
    end if;
  else
    new.archived_at := old.archived_at;
    new.archived_by := old.archived_by;
  end if;
  return new;
end;
$function$
;

-- Enda ändringen i web_inquiries_after_update: statushändelsen får text
-- 'Nattjobbet' när begone.utfall_auto = 'on'.
CREATE OR REPLACE FUNCTION public.web_inquiries_after_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_profile uuid;
begin
  select p.id into v_profile from public.profiles p where p.user_id = auth.uid() limit 1;
  if new.offert_oneflow_id is distinct from old.offert_oneflow_id and new.offert_oneflow_id is not null then
    insert into public.web_inquiry_events (inquiry_id, typ, text, till_varde, profile_id)
    values (new.id, 'konvertering', 'Offert skickad', 'offert:' || new.offert_oneflow_id, v_profile);
  end if;
  if new.arende_id is distinct from old.arende_id and new.arende_id is not null then
    insert into public.web_inquiry_events (inquiry_id, typ, text, till_varde, profile_id)
    values (new.id, 'konvertering',
            case when new.arende_kopplat then 'Ärende kopplat' else 'Ärende skapat' end
              || coalesce(' ' || new.arende_nummer, ''),
            new.arende_tabell || ':' || new.arende_id::text, v_profile);
  end if;
  if new.status is distinct from old.status then
    insert into public.web_inquiry_events (inquiry_id, typ, text, fran_varde, till_varde, profile_id)
    values (new.id, 'status',
            case when coalesce(current_setting('begone.utfall_auto', true), '') = 'on' then 'Nattjobbet' end,
            old.status, new.status, v_profile);
  end if;
  if new.tilldelad_till is distinct from old.tilldelad_till then
    insert into public.web_inquiry_events (inquiry_id, typ, fran_varde, till_varde, profile_id)
    values (new.id, 'tilldelning', old.tilldelad_till::text, new.tilldelad_till::text, v_profile);
  end if;
  if new.lead_id is distinct from old.lead_id and new.lead_id is not null then
    insert into public.web_inquiry_events (inquiry_id, typ, text, till_varde, profile_id)
    values (new.id, 'konvertering', 'B2B-lead skapad', new.lead_id::text, v_profile);
  end if;
  if (new.archived_at is null) <> (old.archived_at is null) then
    insert into public.web_inquiry_events (inquiry_id, typ, text, till_varde, profile_id)
    values (new.id, 'arkivering',
            case when new.archived_at is null then 'Återställd från arkivet' else 'Arkiverad' end,
            case when new.archived_at is null then 'aterstalld' else 'arkiverad' end,
            v_profile);
  end if;
  return null;
end;
$function$
;

-- 3. Statistiken ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.web_inquiry_statistik(p_fran date, p_till date, p_gran text DEFAULT 'dag'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v jsonb;
  v_start timestamptz;
  v_slut timestamptz;
begin
  if not public.is_web_inquiry_staff() then
    raise exception 'Saknar behörighet till webbförfrågningar' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran then
    raise exception 'Ogiltig period';
  end if;
  if p_gran not in ('dag', 'vecka', 'manad') then
    raise exception 'Ogiltig granularitet';
  end if;

  v_start := p_fran::timestamp at time zone 'Europe/Stockholm';
  v_slut := (p_till + 1)::timestamp at time zone 'Europe/Stockholm';

  with bas as (
    select w.*, (w.created_at at time zone 'Europe/Stockholm') as lokal,
      exists (select 1 from public.web_inquiry_dubbletter d where d.inquiry_id = w.id and d.aktiv) as dubblett
    from public.web_inquiries w
    where w.created_at >= v_start and w.created_at < v_slut
      and w.archived_at is null
  ),
  w as (
    select b.*,
      case p_gran
        when 'dag' then b.lokal::date
        when 'vecka' then date_trunc('week', b.lokal)::date
        else date_trunc('month', b.lokal)::date
      end as hink,
      (b.forsta_kontakt_at is not null or b.bokad_at is not null) as ar_kontaktad,
      (b.forsta_kontakt_at is not null
        and (b.forsta_kontakt_at at time zone 'Europe/Stockholm')::date = b.lokal::date) as ar_samma_dag,
      case when b.forsta_kontakt_at >= b.created_at
        then extract(epoch from b.forsta_kontakt_at - b.created_at) / 60.0 end as svarstid,
      case when b.status = 'vunnen'
        then coalesce(nullif((select sum(f.belopp) from public.web_inquiry_fakturor(b.id) f), 0),
                      case when b.arende_id is not null and b.arende_tabell in ('private_cases', 'business_cases')
                           then public.google_ads_arendevarde(b.arende_tabell, b.arende_id) end) end as varde,
      jsonb_build_array(
        (b.gclid is not null or b.gbraid is not null or b.wbraid is not null),
        coalesce(b.utm_source, ''),
        coalesce(b.utm_medium, ''),
        lower(coalesce(b.landing_url, '') || ' ' || coalesce(b.referrer, '')) ~ '[?&](gclid|gbraid|wbraid|gad_source)=',
        coalesce(regexp_replace(lower(substring(b.referrer from '^[A-Za-z][A-Za-z0-9+.-]*://([^/:?#]+)')), '^www\.', ''), '')
      )::text as kanalnyckel,
      initcap(lower(coalesce(nullif(trim(b.rattad_ort), ''), nullif(trim(b.city), '')))) as ort
    from bas b
    where b.status not in ('skrap', 'befintlig_kund')
  ),
  u as (
    select w.*, d.g, d.k, d.b
    from w
    cross join lateral (values
      ('totalt', '', null::date),
      ('tjanst', coalesce(w.pest_type, ''), null),
      ('kundgrupp', w.kundgrupp::text, null),
      ('kalla', w.kalla::text || '|' || coalesce(w.fran, ''), null),
      ('kanal', w.kanalnyckel, null),
      ('kampanj', coalesce(nullif(w.utm_campaign, ''),
         case when w.gclid is not null or w.gbraid is not null or w.wbraid is not null
           then 'Google Ads, okänd kampanj' else 'Ingen kampanj' end), null),
      ('sokord', coalesce(nullif(w.utm_term, ''), 'Inget sökord'), null),
      ('sida', coalesce(nullif(w.sida, ''), 'Okänd'), null),
      ('ort', coalesce(w.ort, ''), null),
      ('vecka', to_char(w.lokal, 'IYYY-"v"IW'), null),
      ('heat', extract(isodow from w.lokal)::int::text || '-' || extract(hour from w.lokal)::int::text, null),
      ('matris', case when w.bokad_tjanst is not null then coalesce(w.pest_type, '') || '|' || w.bokad_tjanst end, null),
      ('tid_alla', '', w.hink),
      ('tid_kundgrupp', w.kundgrupp::text, w.hink),
      ('tid_kanal', w.kanalnyckel, w.hink)
    ) d(g, k, b)
    where d.k is not null
  ),
  agg as (
    select g, k, b,
      count(*) as n,
      count(*) filter (where not dubblett) as n_utan_dubbletter,
      count(*) filter (where dubblett) as dubbletter,
      count(*) filter (where akut) as akuta,
      count(*) filter (where ar_kontaktad) as kontaktade,
      count(*) filter (where ar_samma_dag) as samma_dag,
      count(*) filter (where bokad_at is not null) as bokade,
      count(*) filter (where status = 'vunnen') as vunna,
      count(*) filter (where status = 'forlorad' and bokad_at is not null) as forl_efter,
      count(*) filter (where status = 'forlorad' and bokad_at is null) as forl_utan,
      count(*) filter (where status = 'bokad') as pagaende,
      coalesce(sum(varde), 0) as varde,
      count(varde) as med_varde,
      percentile_cont(0.5) within group (order by svarstid) as svarstid_median
    from u
    group by g, k, b
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'gran', p_gran,
    'skrap', (select count(*) from bas where status = 'skrap'),
    'befintliga', (select count(*) from bas where status = 'befintlig_kund'),
    'arkiverade', (select count(*) from public.web_inquiries a
                   where a.created_at >= v_start and a.created_at < v_slut and a.archived_at is not null),
    'dubbletter', (select count(*) from bas where dubblett and status not in ('skrap', 'befintlig_kund')),
    'rader', coalesce((select jsonb_agg(to_jsonb(a)) from agg a), '[]'::jsonb)
  ) into v;

  return v;
end;
$function$
;

-- 4. Marknadssidans utfall ------------------------------------------------------

CREATE OR REPLACE FUNCTION public.marknad_utfall(p_fran date, p_till date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v jsonb;
begin
  if not public.har_marknadsbehorighet() then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran then
    raise exception 'Ogiltig period';
  end if;

  with w as (
    select w.*,
      public.web_inquiry_kalla_typ(w.gclid, w.gbraid, w.wbraid, w.utm_source, w.utm_medium, w.landing_url, w.referrer) as kalla_typ,
      c.status as offert_status, c.id as kontrakt_id,
      exists (select 1 from public.web_inquiry_dubbletter d where d.inquiry_id = w.id and d.aktiv) as dubblett
    from public.web_inquiries w
    left join public.contracts c on c.id = w.offert_contract_id
    where (w.created_at at time zone 'Europe/Stockholm')::date between p_fran and p_till
      and w.status not in ('skrap', 'befintlig_kund')
      and w.archived_at is null
  ),
  r as (
    select w.kalla_typ as kalla, w.dubblett,
      ((w.arende_id is not null and w.bokad_at is not null) or w.offert_status = 'signed') as bokat,
      coalesce(
        case when w.arende_id is not null and w.bokad_at is not null and w.arende_tabell in ('private_cases', 'business_cases')
             then public.google_ads_arendevarde(w.arende_tabell, w.arende_id) end,
        case when w.offert_status = 'signed' then public.google_ads_offertvarde(w.kontrakt_id) end
      ) as bokat_varde,
      (w.status = 'vunnen') as genomfort,
      -- Samma värde som web_inquiry_statistik: alla fakturor som räknas till förfrågan
      case when w.status = 'vunnen' then
        coalesce(
          nullif((select sum(f.belopp) from public.web_inquiry_fakturor(w.id) f), 0),
          case when w.arende_id is not null and w.arende_tabell in ('private_cases', 'business_cases')
               then public.google_ads_arendevarde(w.arende_tabell, w.arende_id) end)
      end as genomfort_varde
    from w
  ),
  agg as (
    select g.grupp,
      count(*) as forfragningar,
      count(*) filter (where dubblett) as dubbletter,
      count(*) filter (where bokat) as bokat,
      coalesce(sum(bokat_varde) filter (where bokat), 0) as bokat_varde,
      count(*) filter (where genomfort) as genomfort,
      coalesce(sum(genomfort_varde) filter (where genomfort), 0) as genomfort_varde
    from r
    cross join lateral (values ('alla'::text), (case when r.kalla = 'google_ads' then 'google_ads' end)) g(grupp)
    where g.grupp is not null
    group by g.grupp
  )
  select jsonb_build_object(
    'alla', coalesce((select to_jsonb(a) - 'grupp' from agg a where grupp = 'alla'),
                     jsonb_build_object('forfragningar', 0, 'dubbletter', 0, 'bokat', 0, 'bokat_varde', 0, 'genomfort', 0, 'genomfort_varde', 0)),
    'google_ads', coalesce((select to_jsonb(a) - 'grupp' from agg a where grupp = 'google_ads'),
                     jsonb_build_object('forfragningar', 0, 'dubbletter', 0, 'bokat', 0, 'bokat_varde', 0, 'genomfort', 0, 'genomfort_varde', 0)),
    'uppladdning', coalesce((
      select jsonb_agg(jsonb_build_object('typ', typ, 'status', status, 'antal', antal, 'varde', varde, 'senast', senast))
      from (
        select k.typ, k.status, count(*) as antal, coalesce(sum(k.varde), 0) as varde, max(k.updated_at) as senast
        from public.google_ads_konverteringar k
        join public.web_inquiries w on w.id = k.inquiry_id
        where (w.created_at at time zone 'Europe/Stockholm')::date between p_fran and p_till
        group by k.typ, k.status
      ) x
    ), '[]'::jsonb),
    'uppladdning_totalt', (select count(*) from public.google_ads_konverteringar where status = 'uppladdad')
  ) into v;
  return v;
end;
$function$
;
