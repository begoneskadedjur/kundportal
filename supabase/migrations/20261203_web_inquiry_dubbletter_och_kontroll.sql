-- Webbförfrågningar: dubbletter, den nya utfallsregeln som läsande funktion och
-- nattjobbets kontroll (sidan Försäljning och marknad).
--
-- Bara NYA objekt. Filen är körd 2026-12-03 (i tre steg, del1 till del3) och kan köras om. Statusbytena görs
-- inte här: web_inquiries_berakna_utfall() byts i
-- 20261203_web_inquiries_statusregel.sql, som granskas och körs för hand.
--
-- 1. web_inquiry_dubbletter
--    En förfrågan där en annan förfrågan inom 30 dagar före har samma telefon,
--    e-post eller person-/organisationsnummer är dubblett av den första. Hör
--    den tidigare själv till en dubblett följs kedjan till den första.
--    Skräp, befintlig kund och arkiverade förfrågningar är aldrig original och
--    märks aldrig som dubbletter. Telefonnummer där alla siffror är lika eller
--    som är en enkel följd (12345678), generiska e-postadresser (info@, test@,
--    noreply@, begone.se med flera) och person-/organisationsnummer med bara en
--    siffra ger aldrig träff. Raderna tas aldrig bort: en förfrågan som inte
--    längre är dubblett får aktiv = false. Tabellen räknas om av nattjobbet med
--    web_inquiries_berakna_dubbletter() och används i statistiken för att ta
--    bort dubbletter ur nämnaren för konverteringen.
--
-- 2. web_inquiries_utfall_regel()
--    Den nya regeln för utfallet, räknad från grunden för varje förfrågan:
--      - faktura enligt web_inquiry_fakturor          -> vunnen
--      - signerad offert eller signerat avtal          -> bokad
--      - kopplat ärende bokat framåt i tiden, eller i
--        status Offert signerad - boka in             -> bokad
--      - bokad förfrågan med offert som väntar svar
--        och vars signeringsfrist inte gått ut         -> bokad
--      - bokad förfrågan där fristen gått ut           -> forlorad
--      - bokad förfrågan inom fristen                  -> bokad
--    Fristen räknas från bokad_at: 30 dagar, 90 dagar om förfrågan haft offert
--    eller har en offert eller ett avtal som är signerat eller väntar svar. Har
--    förfrågan bara förfallna eller avböjda dokument gäller 30 dagar, förlängt
--    till dokumentets sista signeringsdag, högst 90 dagar. Så går en förlorad
--    förfrågan tillbaka till bokad bara när kunden signerar eller bokas om.
--    Ärenden som står kvar som Bokad eller Öppen efter planerat datum utan
--    besök håller inte förfrågan vid liv: de listas av kontrollen.
--    Rörs aldrig: skrap, befintlig_kund och forlorad som satts för hand
--    (senaste statushändelsen till forlorad har en profil och är inte märkt
--    Nattjobbet). Personalen kan bara sätta forlorad på en förfrågan utan
--    ärende (web_inquiries_before_update), nattjobbet kör som service role
--    utan profil.
--
-- 3. web_inquiries_kontroll()
--    Körs av nattjobbet efter omräkningen och skrivs i cron_runs.summary:
--    forlorad med signerad offert, vunnen utan faktura, bokade och förlorade
--    förfrågningar med kopplat ärende som passerat planerat datum utan besök
--    och utan faktura, och att vunnet värde är detsamma i web_inquiry_statistik
--    och marknad_utfall. Jämförelsen anropar de två funktionerna som en
--    användare med både Leads- och marknadsbehörighet (inställningen
--    request.jwt.claims sätts bara inom transaktionen och återställs).

-- Hjälpfunktioner -------------------------------------------------------------

create or replace function public.web_inquiry_dubblett_tel(p text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select case
    when t is null then null
    when t ~ '^(\d)\1+$' then null
    when t in ('12345678', '23456789', '87654321', '98765432', '01234567') then null
    else t end
  from (select public.web_inquiry_tel(p) as t) x;
$function$;

create or replace function public.web_inquiry_dubblett_epost(p text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select case
    when e is null or position('@' in e) = 0 then null
    when split_part(e, '@', 1) in ('info', 'kontakt', 'kontor', 'test', 'noreply', 'no-reply', 'ingen', 'inget',
                                   'admin', 'mail', 'post', 'order', 'ekonomi', 'faktura', 'fakturor', 'kundtjanst',
                                   'support', 'hej', 'x', 'xx', 'xxx', 'a', 'abc', 'asd', 'example') then null
    when split_part(e, '@', 2) in ('begone.se', 'example.com', 'example.se', 'test.se', 'test.com', 'x.se', 'xx.se') then null
    else e end
  from (select public.web_inquiry_epost(p) as e) x;
$function$;

create or replace function public.web_inquiry_dubblett_idnr(p text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select case when i is null or i ~ '^(\d)\1+$' then null else i end
  from (select public.web_inquiry_idnr(p) as i) x;
$function$;

-- Dubbletter ------------------------------------------------------------------

-- Ingen främmande nyckel mot web_inquiries: läsningen går alltid via join,
-- och raderna tas aldrig bort (aktiv = false när förfrågan inte längre är
-- dubblett).
create table if not exists public.web_inquiry_dubbletter (
  inquiry_id uuid primary key,
  forsta_id uuid not null,
  via text[] not null,
  aktiv boolean not null default true,
  beraknad_at timestamptz not null default now()
);

create index if not exists web_inquiry_dubbletter_forsta_idx on public.web_inquiry_dubbletter using btree (forsta_id);

alter table public.web_inquiry_dubbletter enable row level security;

do $pol$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'web_inquiry_dubbletter'
                 and policyname = 'web_inquiry_dubbletter_las') then
    create policy web_inquiry_dubbletter_las on public.web_inquiry_dubbletter
      for select to authenticated using (public.is_web_inquiry_staff());
  end if;
end;
$pol$;

create or replace function public.web_inquiries_berakna_dubbletter()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_n integer;
begin
  with recursive w as materialized (
    select wi.id, wi.created_at,
           public.web_inquiry_dubblett_tel(wi.phone) as tel,
           public.web_inquiry_dubblett_epost(wi.email) as em,
           public.web_inquiry_dubblett_idnr(coalesce(nullif(btrim(wi.id_nummer), ''), wi.organization_number)) as idn
    from public.web_inquiries wi
    where wi.status not in ('skrap', 'befintlig_kund') and wi.archived_at is null
  ),
  par as (
    select b.id, a.id as tidigare, a.created_at as tidigare_at, 'telefon'::text as via
    from w b join w a on a.tel = b.tel
    where a.id <> b.id and a.created_at < b.created_at and a.created_at >= b.created_at - interval '30 days'
    union all
    select b.id, a.id, a.created_at, 'epost'
    from w b join w a on a.em = b.em
    where a.id <> b.id and a.created_at < b.created_at and a.created_at >= b.created_at - interval '30 days'
    union all
    select b.id, a.id, a.created_at, 'idnr'
    from w b join w a on a.idn = b.idn
    where a.id <> b.id and a.created_at < b.created_at and a.created_at >= b.created_at - interval '30 days'
  ),
  direkt as (
    select distinct on (p.id) p.id, p.tidigare
    from par p
    order by p.id, p.tidigare_at
  ),
  vias as (
    select p.id, array_agg(distinct p.via order by p.via) as via from par p group by p.id
  ),
  kedja (id, forsta, steg) as (
    select d.id, d.tidigare, 1 from direkt d
    union all
    select k.id, d.tidigare, k.steg + 1
    from kedja k join direkt d on d.id = k.forsta
    where k.steg < 50
  ),
  rot as (
    select distinct on (k.id) k.id, k.forsta from kedja k order by k.id, k.steg desc
  ),
  ny as (
    select r.id, r.forsta, v.via from rot r join vias v on v.id = r.id
  ),
  ins as (
    insert into public.web_inquiry_dubbletter as d (inquiry_id, forsta_id, via, aktiv, beraknad_at)
    select ny.id, ny.forsta, ny.via, true, now() from ny
    on conflict (inquiry_id) do update
      set forsta_id = excluded.forsta_id, via = excluded.via, aktiv = true, beraknad_at = now()
      where d.forsta_id is distinct from excluded.forsta_id or d.via is distinct from excluded.via or not d.aktiv
    returning 1
  ),
  av as (
    update public.web_inquiry_dubbletter d set aktiv = false, beraknad_at = now()
    where d.aktiv and not exists (select 1 from ny where ny.id = d.inquiry_id)
    returning 1
  )
  select (select count(*) from ny) + 0 * ((select count(*) from ins) + (select count(*) from av)) into v_n;
  return v_n;
end;
$function$;

-- Den nya utfallsregeln (läsande) --------------------------------------------

create or replace function public.web_inquiries_utfall_regel()
returns table(
  inquiry_id uuid, referens text, status_nu text, status_ny text, skal text,
  bokad_at_nu timestamptz, bokad_at_ny timestamptz, fakturerad_at_ny timestamptz,
  frist date, manuell boolean
)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  with idag as (select (now() at time zone 'Europe/Stockholm')::date as d),
  sista as (
    select distinct on (e.inquiry_id) e.inquiry_id, e.till_varde, e.profile_id, e.text
    from public.web_inquiry_events e
    where e.typ = 'status'
    order by e.inquiry_id, e.created_at desc
  ),
  w as materialized (
    select wi.id, wi.referens, wi.status, wi.bokad_at, wi.haft_offert,
      (wi.status = 'forlorad' and s.till_varde = 'forlorad' and s.profile_id is not null
        and coalesce(s.text, '') <> 'Nattjobbet') as manuell
    from public.web_inquiries wi
    left join sista s on s.inquiry_id = wi.id
    where wi.status not in ('skrap', 'befintlig_kund')
  ),
  f as (
    select w.id, min(x.tid) as tid, sum(x.belopp) as summa
    from w cross join lateral public.web_inquiry_fakturor(w.id) x
    group by w.id
  ),
  d as (
    select k.inquiry_id as id, c.status, c.signing_deadline, c.status_updated_at, c.created_at
    from public.web_inquiry_kopplingar k
    join public.contracts c on c.id = k.ref_id
    where k.typ = 'dokument' and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
      and c.status not in ('draft', 'trashed')
  ),
  ds as (
    select d.id,
      count(*) as n,
      bool_or(d.status in ('signed', 'active', 'ended')) as sig,
      bool_or(d.status = 'pending' and (d.signing_deadline is null or d.signing_deadline >= idag.d)) as vant,
      bool_or(d.status in ('signed', 'active', 'ended', 'pending')) as levande,
      max(case when d.status in ('overdue', 'declined') then coalesce(d.signing_deadline,
            (d.status_updated_at at time zone 'Europe/Stockholm')::date,
            (d.created_at at time zone 'Europe/Stockholm')::date + 30) end) as slut_forfallen
    from d cross join idag
    group by d.id
  ),
  a as (
    select k.inquiry_id as id,
      coalesce(pc.case_number, bc.case_number) as nr,
      coalesce(pc.status, bc.status) as st,
      (coalesce(pc.start_date, bc.start_date) at time zone 'Europe/Stockholm')::date as planerat,
      coalesce(pc.created_at, bc.created_at) as skapad,
      coalesce(pc.deleted_at, bc.deleted_at) as borttaget
    from public.web_inquiry_kopplingar k
    left join public.private_cases pc on k.tabell = 'private_cases' and pc.id = k.ref_id
    left join public.business_cases bc on k.tabell = 'business_cases' and bc.id = k.ref_id
    where k.typ = 'arende' and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
  ),
  asum as (
    select a.id,
      min(a.skapad) filter (where a.borttaget is null) as forsta,
      string_agg(a.nr || case when a.st = 'Offert signerad - boka in' then ' (offert signerad, ska bokas)'
                              else ' ' || a.planerat::text end, ', ' order by a.planerat)
        filter (where a.borttaget is null and coalesce(a.st, '') not in ('Avslutat', 'Borttaget')
                and (a.st = 'Offert signerad - boka in' or a.planerat >= idag.d)) as framtid
    from a cross join idag
    group by a.id
  ),
  b as (
    select w.*, f.tid as fakt_tid, f.summa as fakt_summa,
      coalesce(ds.n, 0) as dok_n, coalesce(ds.sig, false) as sig, coalesce(ds.vant, false) as vant,
      asum.framtid, asum.forsta,
      -- Fristen som tidpunkt, som i den gamla regeln (bokad_at + intervall).
      -- En förfallen offert räknas till slutet av sin sista signeringsdag.
      case when w.bokad_at is null then null
           when coalesce(ds.n, 0) = 0 and not coalesce(w.haft_offert, false)
             then w.bokad_at + interval '30 days'
           when coalesce(ds.levande, false) or coalesce(ds.n, 0) = 0
             then w.bokad_at + interval '90 days'
           else least(w.bokad_at + interval '90 days',
                      greatest(w.bokad_at + interval '30 days',
                               (ds.slut_forfallen + 1)::timestamp at time zone 'Europe/Stockholm'))
      end as frist_tid
    from w
    left join f on f.id = w.id
    left join ds on ds.id = w.id
    left join asum on asum.id = w.id
  ),
  n as (
    select b.*,
      (b.frist_tid at time zone 'Europe/Stockholm')::date as frist,
      case
        when b.manuell then b.status
        when b.fakt_tid is not null then 'vunnen'
        when b.sig then 'bokad'
        when b.framtid is not null then 'bokad'
        when b.bokad_at is not null and b.vant then 'bokad'
        when b.bokad_at is not null and now() > b.frist_tid then 'forlorad'
        when b.bokad_at is not null then 'bokad'
        when b.status in ('vunnen', 'bokad', 'forlorad') then 'kontaktad'
        else b.status
      end as ny
    from b
  )
  select n.id, n.referens, n.status, n.ny,
    case
      when n.manuell then 'Satt till förlorad för hand, rörs inte'
      when n.ny = 'vunnen' then 'Faktura ' || round(n.fakt_summa)::bigint::text || ' kr exkl. moms, första '
                                || (n.fakt_tid at time zone 'Europe/Stockholm')::date::text
      when n.ny = 'bokad' and n.sig then 'Signerad offert eller signerat avtal'
      when n.ny = 'bokad' and n.framtid is not null then 'Bokat jobb framåt: ' || n.framtid
      when n.ny = 'bokad' and n.vant then 'Offert eller avtal väntar svar inom signeringsfristen'
      when n.ny = 'bokad' then 'Inom fristen till ' || n.frist::text
      when n.ny = 'forlorad' then 'Ingen faktura, ingen signering, inget bokat framåt; fristen gick ut ' || n.frist::text
      when n.ny = 'kontaktad' and n.status <> 'kontaktad' then 'Aldrig bokad och utan faktura'
      else 'Oförändrad'
    end,
    n.bokad_at,
    case when n.ny in ('vunnen', 'bokad') and n.bokad_at is null
         then coalesce(n.forsta, n.fakt_tid, now()) else n.bokad_at end,
    case when n.ny = 'vunnen' then n.fakt_tid end,
    n.frist,
    n.manuell
  from n;
$function$;

-- Nattjobbets kontroll --------------------------------------------------------

create or replace function public.web_inquiries_kontroll(p_fran date default null, p_till date default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_idag date := (now() at time zone 'Europe/Stockholm')::date;
  v_fran date := coalesce(p_fran, (now() at time zone 'Europe/Stockholm')::date - 120);
  v_till date := coalesce(p_till, (now() at time zone 'Europe/Stockholm')::date);
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_user uuid;
  v_stat jsonb;
  v_mark jsonb;
  v_stat_varde numeric;
  v_stat_vunna numeric;
  v_mark_varde numeric;
  v_mark_vunna numeric;
  v_jamforelse jsonb;
  v jsonb;
begin
  -- Vunnet värde i de två funktionerna, som en användare med båda behörigheterna
  select p.user_id into v_user
  from public.profiles p
  where p.user_id is not null and coalesce(p.is_active, true) and p.can_view_marketing = true
    and (p.role::text in ('admin', 'koordinator', 'säljare') or coalesce(p.is_admin, false)
         or p.extra_roles && array['admin', 'koordinator', 'säljare']::text[])
  order by coalesce(p.is_admin, false) desc, p.created_at
  limit 1;

  if v_user is null then
    v_jamforelse := jsonb_build_object('ok', null, 'meddelande', 'Ingen användare med både Leads- och marknadsbehörighet att jämföra som');
  else
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_user::text, true);
    begin
      v_stat := public.web_inquiry_statistik(v_fran, v_till, 'manad');
      v_mark := public.marknad_utfall(v_fran, v_till);
      select coalesce((r ->> 'varde')::numeric, 0), coalesce((r ->> 'vunna')::numeric, 0)
        into v_stat_varde, v_stat_vunna
      from jsonb_array_elements(v_stat -> 'rader') r
      where r ->> 'g' = 'totalt'
      limit 1;
      v_mark_varde := coalesce((v_mark #>> '{alla,genomfort_varde}')::numeric, 0);
      v_mark_vunna := coalesce((v_mark #>> '{alla,genomfort}')::numeric, 0);
      v_jamforelse := jsonb_build_object(
        'ok', round(coalesce(v_stat_varde, 0)) = round(v_mark_varde) and coalesce(v_stat_vunna, 0) = v_mark_vunna,
        'fran', v_fran, 'till', v_till,
        'web_inquiry_statistik', jsonb_build_object('vunna', coalesce(v_stat_vunna, 0), 'varde', round(coalesce(v_stat_varde, 0))),
        'marknad_utfall', jsonb_build_object('vunna', v_mark_vunna, 'varde', round(v_mark_varde)));
    exception when others then
      v_jamforelse := jsonb_build_object('ok', null, 'meddelande', 'Jämförelsen kunde inte köras: ' || sqlerrm);
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  end if;

  with kopp_dok as (
    select k.inquiry_id, c.id, c.type, c.status
    from public.web_inquiry_kopplingar k
    join public.contracts c on c.id = k.ref_id
    where k.typ = 'dokument' and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
  ),
  forl_sig as (
    select w.referens from public.web_inquiries w
    where w.status = 'forlorad'
      and exists (select 1 from kopp_dok d where d.inquiry_id = w.id and d.status in ('signed', 'active', 'ended'))
  ),
  vunnen_utan as (
    select w.referens from public.web_inquiries w
    where w.status = 'vunnen' and not exists (select 1 from public.web_inquiry_fakturor(w.id))
  ),
  passerat as (
    select w.referens, w.status, coalesce(pc.case_number, bc.case_number) as nr,
      coalesce(pc.status, bc.status) as arendestatus,
      (coalesce(pc.start_date, bc.start_date) at time zone 'Europe/Stockholm')::date as planerat
    from public.web_inquiries w
    join public.web_inquiry_kopplingar k on k.inquiry_id = w.id and k.typ = 'arende'
      and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
    left join public.private_cases pc on k.tabell = 'private_cases' and pc.id = k.ref_id
    left join public.business_cases bc on k.tabell = 'business_cases' and bc.id = k.ref_id
    where w.status in ('bokad', 'forlorad')
      and coalesce(pc.deleted_at, bc.deleted_at) is null
      and coalesce(pc.status, bc.status) in ('Bokad', 'Öppen')
      and (coalesce(pc.start_date, bc.start_date) at time zone 'Europe/Stockholm')::date < v_idag
      and coalesce(pc.completed_date, bc.completed_date) is null
      and not exists (select 1 from public.invoices i where i.case_id = k.ref_id
                      and i.status in ('booked', 'sent', 'paid', 'overdue'))
  )
  select jsonb_build_object(
    'forlorad_med_signerad_offert', jsonb_build_object(
      'antal', (select count(*) from forl_sig),
      'referenser', coalesce((select jsonb_agg(referens order by referens) from forl_sig), '[]'::jsonb)),
    'vunnen_utan_faktura', jsonb_build_object(
      'antal', (select count(*) from vunnen_utan),
      'referenser', coalesce((select jsonb_agg(referens order by referens) from vunnen_utan), '[]'::jsonb)),
    'bokad_arende_passerat_utan_besok', jsonb_build_object(
      'antal', (select count(distinct referens) from passerat where status = 'bokad'),
      'arenden', coalesce((select jsonb_agg(jsonb_build_object('referens', referens, 'arende', nr, 'arendestatus', arendestatus, 'planerat', planerat) order by planerat)
                           from passerat where status = 'bokad'), '[]'::jsonb)),
    'forlorad_arende_passerat_utan_besok', jsonb_build_object(
      'antal', (select count(distinct referens) from passerat where status = 'forlorad'),
      'arenden', coalesce((select jsonb_agg(jsonb_build_object('referens', referens, 'arende', nr, 'arendestatus', arendestatus, 'planerat', planerat) order by planerat)
                           from passerat where status = 'forlorad'), '[]'::jsonb)),
    'vunnet_varde_lika', v_jamforelse,
    'dubbletter', (select count(*) from public.web_inquiry_dubbletter where aktiv),
    'avviker_fran_regeln', (select count(*) from public.web_inquiries_utfall_regel() r where r.status_ny <> r.status_nu)
  ) into v;

  return v;
end;
$function$;

-- Rättigheter ---------------------------------------------------------------

revoke all on function public.web_inquiries_berakna_dubbletter() from public, anon, authenticated;
revoke all on function public.web_inquiries_utfall_regel() from public, anon, authenticated;
revoke all on function public.web_inquiries_kontroll(date, date) from public, anon, authenticated;
grant execute on function public.web_inquiries_berakna_dubbletter() to service_role;
grant execute on function public.web_inquiries_utfall_regel() to service_role;
grant execute on function public.web_inquiries_kontroll(date, date) to service_role;
