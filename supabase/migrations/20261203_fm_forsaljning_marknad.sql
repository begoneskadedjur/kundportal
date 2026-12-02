-- Försäljning och marknad (/admin/forsaljning-marknad): läsfunktioner för flikarna Förfrågningar och
-- Annonser samt raden med datakällornas läge i sidhuvudet. Bara läsning, inga tabeller ändras.
--
--   fm_forfragningar_tillagg(p_fran, p_till, p_gran)  samtycke till marknadsföring och Google Ads per
--        grupp med samma gruppnycklar (g, k) som web_inquiry_statistik, plus skräp och samtycke per
--        tidshink. Kräver samma behörighet som statistiken (is_web_inquiry_staff), inga belopp.
--   fm_kampanj_tjanst(p_namn, p_status)  intern regel: vilken tjänst en Google Ads-kampanj räknas till.
--   fm_annonser_per_kampanj(p_fran, p_till)  portalens utfall per kampanj (förfrågningar, skräp, bokade,
--        vunna, spårat fakturerat) bredvid annonskostnaden. Kräver Marknadsansvarig.
--   fm_annonser_per_tjanst(p_fran, p_till)  samma sak summerad per tjänst. Kräver Marknadsansvarig.
--   fm_datakallor()  när Google Ads hämtades, senaste uppladdning till Google och Fortnox-spegelns läge.
--        Kräver Marknadsansvarig.
--
-- Förfrågan räknas till en kampanj via utm_campaign (kampanj-id) när förfrågan är från Google Ads
-- (web_inquiry_kalla_typ = google_ads). Spårat fakturerat är summan av web_inquiry_fakturor för
-- förfrågningarna, alltså alla fakturor som räknas till förfrågan och inte bara det första ärendet.
-- Belopp exkl. moms.

-- ---------- Förfrågningar: samtycke och Google Ads per grupp ----------

create or replace function public.fm_forfragningar_tillagg(p_fran date, p_till date, p_gran text default 'dag')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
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
    select w.*,
      (w.created_at at time zone 'Europe/Stockholm') as lokal,
      coalesce((w.details ->> 'samtycke_marknadsforing') = 'true', false) as har_samtycke,
      public.web_inquiry_kalla_typ(w.gclid, w.gbraid, w.wbraid, w.utm_source, w.utm_medium, w.landing_url, w.referrer) = 'google_ads' as ar_ads
    from public.web_inquiries w
    where w.created_at >= v_start and w.created_at < v_slut
  ),
  b2 as (
    select b.*,
      case p_gran
        when 'dag' then b.lokal::date
        when 'vecka' then date_trunc('week', b.lokal)::date
        else date_trunc('month', b.lokal)::date
      end as hink
    from bas b
  ),
  -- Nyförsäljningen, med exakt samma gruppnycklar som web_inquiry_statistik
  w as (
    select b.*,
      jsonb_build_array(
        (b.gclid is not null or b.gbraid is not null or b.wbraid is not null),
        coalesce(b.utm_source, ''),
        coalesce(b.utm_medium, ''),
        lower(coalesce(b.landing_url, '') || ' ' || coalesce(b.referrer, '')) ~ '[?&](gclid|gbraid|wbraid|gad_source)=',
        coalesce(regexp_replace(lower(substring(b.referrer from '^[A-Za-z][A-Za-z0-9+.-]*://([^/:?#]+)')), '^www\.', ''), '')
      )::text as kanalnyckel,
      initcap(lower(coalesce(nullif(trim(b.rattad_ort), ''), nullif(trim(b.city), '')))) as ort
    from b2 b
    where b.status not in ('skrap', 'befintlig_kund')
  ),
  u as (
    select w.har_samtycke, w.ar_ads, d.g, d.k
    from w
    cross join lateral (values
      ('totalt', ''),
      ('tjanst', coalesce(w.pest_type, '')),
      ('kundgrupp', w.kundgrupp::text),
      ('kalla', w.kalla::text || '|' || coalesce(w.fran, '')),
      ('kanal', w.kanalnyckel),
      ('kampanj', coalesce(nullif(w.utm_campaign, ''),
         case when w.gclid is not null or w.gbraid is not null or w.wbraid is not null
           then 'Google Ads, okänd kampanj' else 'Ingen kampanj' end)),
      ('sokord', coalesce(nullif(w.utm_term, ''), 'Inget sökord')),
      ('sida', coalesce(nullif(w.sida, ''), 'Okänd')),
      ('ort', coalesce(w.ort, '')),
      ('vecka', to_char(w.lokal, 'IYYY-"v"IW'))
    ) d(g, k)
    where d.k is not null
  ),
  agg as (
    select g, k,
      count(*) as n,
      count(*) filter (where har_samtycke) as samtycke,
      count(*) filter (where ar_ads) as google_ads
    from u
    group by g, k
  ),
  tid as (
    select hink as b,
      count(*) filter (where status = 'skrap') as skrap,
      count(*) filter (where status <> 'skrap') as underlag,
      count(*) filter (where status <> 'skrap' and har_samtycke) as samtycke
    from b2
    group by hink
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'gran', p_gran,
    'skrap', (select count(*) from bas where status = 'skrap'),
    'samtycke', (select count(*) from bas where status <> 'skrap' and har_samtycke),
    'samtycke_underlag', (select count(*) from bas where status <> 'skrap'),
    'rader', coalesce((select jsonb_agg(to_jsonb(a)) from agg a), '[]'::jsonb),
    'tid', coalesce((select jsonb_agg(to_jsonb(t) order by t.b) from tid t), '[]'::jsonb)
  ) into v;

  return v;
end;
$$;

revoke all on function public.fm_forfragningar_tillagg(date, date, text) from public, anon;
grant execute on function public.fm_forfragningar_tillagg(date, date, text) to authenticated;

-- ---------- Kampanj till tjänst ----------

-- Sista ledet i kampanjnamnet ("Christian | Sök | Råttor" blir Råttor), utan parentes ("Fåglar
-- (övergång)" blir Fåglar). Insekter i hemmet blir Insekter. Borttagna kampanjer, Företag och avtal
-- och förfrågningar utan känd kampanj räknas till Övrigt.
create or replace function public.fm_kampanj_tjanst(p_namn text, p_status text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_namn is null or coalesce(p_status, '') = 'REMOVED' then 'Övrigt'
    else (
      select case
        when s = '' then 'Övrigt'
        when s ilike 'insekter%' then 'Insekter'
        when s ilike 'företag%' then 'Övrigt'
        else s
      end
      from (select btrim(regexp_replace((regexp_match(p_namn, '([^|]*)$'))[1], '\s*\(.*\)\s*$', '')) as s) x
    )
  end;
$$;

grant execute on function public.fm_kampanj_tjanst(text, text) to authenticated;

-- ---------- Annonser: portalens utfall per kampanj ----------

create or replace function public.fm_annonser_per_kampanj(p_fran date, p_till date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if not (public.har_marknadsbehorighet() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran then
    raise exception 'Ogiltig period';
  end if;

  with kampanj as (
    -- Namn och status från den senaste dagen kampanjen har data, oavsett period
    select distinct on (campaign_id) campaign_id, kampanjnamn as namn, status
    from public.google_ads_kampanj_dag
    order by campaign_id, datum desc
  ),
  kostnad as (
    select campaign_id, sum(kostnad_sek) as kostnad
    from public.google_ads_kampanj_dag
    where datum between p_fran and p_till
    group by campaign_id
  ),
  w as (
    select w.id, w.status, w.bokad_at,
      case when k.campaign_id is not null then k.campaign_id end as campaign_id,
      (select coalesce(sum(f.belopp), 0) from public.web_inquiry_fakturor(w.id) f) as fakturerat
    from public.web_inquiries w
    left join kampanj k on k.campaign_id = nullif(btrim(w.utm_campaign), '')
    where (w.created_at at time zone 'Europe/Stockholm')::date between p_fran and p_till
      and public.web_inquiry_kalla_typ(w.gclid, w.gbraid, w.wbraid, w.utm_source, w.utm_medium, w.landing_url, w.referrer) = 'google_ads'
  ),
  utfall as (
    select campaign_id,
      count(*) as forfragningar,
      count(*) filter (where status = 'skrap') as skrap,
      count(*) filter (where status <> 'skrap' and bokad_at is not null) as bokade,
      count(*) filter (where status = 'vunnen') as vunna,
      coalesce(sum(fakturerat) filter (where status <> 'skrap'), 0) as fakturerat
    from w
    group by campaign_id
  ),
  rader as (
    select coalesce(kn.campaign_id, u.campaign_id) as campaign_id,
      k.namn, k.status,
      public.fm_kampanj_tjanst(k.namn, k.status) as tjanst,
      round(coalesce(kn.kostnad, 0), 2) as kostnad,
      coalesce(u.forfragningar, 0) as forfragningar,
      coalesce(u.skrap, 0) as skrap,
      coalesce(u.bokade, 0) as bokade,
      coalesce(u.vunna, 0) as vunna,
      round(coalesce(u.fakturerat, 0), 2) as fakturerat
    from kostnad kn
    full join (select * from utfall where campaign_id is not null) u on u.campaign_id = kn.campaign_id
    left join kampanj k on k.campaign_id = coalesce(kn.campaign_id, u.campaign_id)
    union all
    -- Förfrågningar från Google Ads utan känd kampanj (inget eller okänt kampanj-id i adressen)
    select null, null, null, 'Övrigt', 0, u.forfragningar, u.skrap, u.bokade, u.vunna, round(u.fakturerat, 2)
    from utfall u where u.campaign_id is null
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.kostnad desc, r.forfragningar desc), '[]'::jsonb)
  into v
  from rader r;

  return v;
end;
$$;

revoke all on function public.fm_annonser_per_kampanj(date, date) from public, anon;
grant execute on function public.fm_annonser_per_kampanj(date, date) to authenticated, service_role;

-- ---------- Annonser: kostnad mot fakturerat per tjänst ----------

create or replace function public.fm_annonser_per_tjanst(p_fran date, p_till date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if not (public.har_marknadsbehorighet() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by (t.tjanst = 'Övrigt'), t.kostnad desc, t.forfragningar desc), '[]'::jsonb)
  into v
  from (
    select r ->> 'tjanst' as tjanst,
      round(sum((r ->> 'kostnad')::numeric), 2) as kostnad,
      sum((r ->> 'forfragningar')::int) as forfragningar,
      sum((r ->> 'skrap')::int) as skrap,
      sum((r ->> 'bokade')::int) as bokade,
      sum((r ->> 'vunna')::int) as vunna,
      round(sum((r ->> 'fakturerat')::numeric), 2) as fakturerat,
      count(*) filter (where r ->> 'campaign_id' is not null) as kampanjer
    from jsonb_array_elements(public.fm_annonser_per_kampanj(p_fran, p_till)) r
    group by r ->> 'tjanst'
  ) t;

  return v;
end;
$$;

revoke all on function public.fm_annonser_per_tjanst(date, date) from public, anon;
grant execute on function public.fm_annonser_per_tjanst(date, date) to authenticated, service_role;

-- ---------- Datakällornas läge ----------

create or replace function public.fm_datakallor()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.har_marknadsbehorighet() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'google_ads', jsonb_build_object(
      'senaste_hamtning', (select max(hamtad_at) from public.google_ads_kampanj_dag),
      'sista_dag', (select max(datum) from public.google_ads_kampanj_dag)),
    'uppladdning', jsonb_build_object(
      'senaste', (select max(uppladdad_at) from public.google_ads_konverteringar where status = 'uppladdad'),
      'uppladdade', (select count(*) from public.google_ads_konverteringar where status = 'uppladdad'),
      'ej_uppladdade', (select count(*) from public.google_ads_konverteringar where status <> 'uppladdad')),
    'fortnox', jsonb_build_object(
      'senaste_fakturadatum', (select max(fakturadatum) from public.fortnox_fakturor),
      'senaste_korning', (select l.senaste_korning from public.fortnox_fakturaspegel_lage l order by l.id limit 1),
      'senaste_fel', (select l.senaste_fel from public.fortnox_fakturaspegel_lage l order by l.id limit 1))
  );
end;
$$;

revoke all on function public.fm_datakallor() from public, anon;
grant execute on function public.fm_datakallor() to authenticated, service_role;
