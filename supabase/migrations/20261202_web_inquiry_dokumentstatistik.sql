-- Statistik i Leads (Webb): offerter och avtal (3.138.0).
--
-- Ny läsande funktion web_inquiry_dokumentstatistik(p_fran, p_till) för fliken
-- Statistik. web_inquiry_statistik ändras inte. Funktionen ger allt det nya i
-- ett svar, med avtalen räknade både på första året och på hela avtalstiden så
-- att växeln i fliken inte kräver ett nytt anrop.
--
-- Urval: som web_inquiry_statistik. Förfrågans created_at i svensk tid, skräp
-- och befintlig_kund borta. Dokumenten är de offerter och avtal som är kopplade
-- till förfrågningarna (web_inquiry_kopplingar typ 'dokument', gällande:
-- borttagen_at is null and (aktiv or kalla = 'manuell')), utom draft och trashed.
--
-- Statusgrupper (contracts.status):
--   signerad   signed, active, ended
--   vantar     pending
--   forfallen  overdue, declined (avböjda räknas som förfallna)
--
-- Värde, exklusive moms:
--   offert       total_value. ROT/RUT-offerter från guiden (rot_rut_expected
--                ifyllt och total_value = rot_rut_expected.totalt_inkl) sparas
--                inklusive moms och räknas om med 25 % moms. Mallarna Exkl
--                Moms (Företag) och Inkl moms (Privatperson) sparar guidens
--                price_1, som är exklusive moms, och räknas inte om. Äldre
--                ROT/RUT-offerter (före 3.127.0) och de som gjorts direkt i
--                Oneflow (mall med deduction_type, rot_rut_expected tomt) har
--                inget enhetligt sparat värde: är det bokade ärendet
--                fakturerat gäller fakturornas belopp, annars total_value.
--   offert till avtalskund: kunden (customer_id, annars samma person- eller
--                org.nr som ett kundkort) hade ett signerat eller aktivt
--                avtal innan offerten skapades.
--   avtal, år 1  annual_value, annars total_value
--   avtal, hela  total_contract_value, annars år 1 gånger antal år ur
--                contract_length ("3 år", "36 månader", "3"), annars ett år
--
-- Signerat, inte fakturerat: signerade offerter där förfrågan saknar räknade
-- fakturor, med offertens värde, plus signerade avtal med värdet minus det som
-- fakturerats på avtalet (invoices.contract_id, booked/sent/paid/overdue),
-- aldrig under noll.
--
-- Var det fakturerade kommer ifrån (bara vunna förfrågningar, samma summa som
-- Värde vunna). Varje faktura i exakt en del, i den här ordningen:
--   avtal         via 'avtal' (avtalsfakturor)
--   efter_offert  förfrågan har en signerad offert och fakturan är daterad
--                 samma dag som offerten skapades eller senare
--   avtalskund    fakturans kund har ett avtal som är signerat eller aktivt
--   direkt        resten, plus ärendevärdet för vunna utan räknade fakturor
--                 (samma reserv som web_inquiry_statistik)
--
-- Per ansvarig: underlaget webb är de kopplade dokumenten, underlaget alla är
-- alla contracts skapade i perioden (svensk tid), utom draft och trashed, med
-- legacy_archived_at null och begone_employee_name ifyllt. Personen är
-- teknikern med samma e-post (skiftlägesokänsligt), annars samma namn.
-- Dokument utan ansvarig eller med sammansatt namn ("A / B") hamnar under
-- Övriga (person null).
--
-- Filen kan köras om.

CREATE OR REPLACE FUNCTION public.web_inquiry_dokumentstatistik(p_fran date, p_till date)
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

  v_start := p_fran::timestamp at time zone 'Europe/Stockholm';
  v_slut := (p_till + 1)::timestamp at time zone 'Europe/Stockholm';

  with w as materialized (
    select wi.id, wi.created_at, wi.status, wi.arende_tabell, wi.arende_id,
      (wi.created_at at time zone 'Europe/Stockholm') as lokal,
      wi.pest_type, wi.kundgrupp, wi.kalla, wi.fran, wi.gclid, wi.gbraid, wi.wbraid,
      wi.utm_source, wi.utm_medium, wi.utm_campaign, wi.utm_term, wi.landing_url, wi.referrer, wi.sida
    from public.web_inquiries wi
    where wi.created_at >= v_start and wi.created_at < v_slut
      and wi.status not in ('skrap', 'befintlig_kund')
  ),
  -- Kopplingstabellen läses en gång
  k as materialized (
    select k.inquiry_id as wid, k.typ, k.ref_id, k.via
    from public.web_inquiry_kopplingar k
    join w on w.id = k.inquiry_id
    where k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
  ),
  -- Dokumenten med statusgrupp och värde: de kopplade och alla skapade i perioden
  dok as materialized (
    select c.id, c.type, c.customer_id, c.created_at,
      right(regexp_replace(coalesce(c.organization_number, ''), '\D', '', 'g'), 10) as idnr,
      c.id in (select ref_id from k where typ = 'dokument') as kopplad,
      (c.created_at >= v_start and c.created_at < v_slut and c.legacy_archived_at is null
        and nullif(btrim(c.begone_employee_name), '') is not null) as i_perioden,
      case when c.status in ('signed', 'active', 'ended') then 'signerad'
           when c.status = 'pending' then 'vantar'
           when c.status in ('overdue', 'declined') then 'forfallen'
           else 'ovrig' end as grupp,
      case when c.type = 'contract' then coalesce(c.annual_value, c.total_value, 0)
           when c.rot_rut_expected is not null and c.total_value = (c.rot_rut_expected ->> 'totalt_inkl')::numeric
             then round(c.total_value / 1.25, 2)
           when c.type <> 'contract' and c.rot_rut_expected is null and exists (
             select 1 from public.oneflow_templates m
             where m.oneflow_template_id = c.template_id and m.deduction_type is not null)
             then coalesce((select sum(i.subtotal) from public.invoices i
                             where i.case_id = c.booked_case_id and i.status in ('booked', 'sent', 'paid', 'overdue')),
                           c.total_value, 0)
           else coalesce(c.total_value, 0) end as ar1,
      case when c.type <> 'contract' then null
           when c.total_contract_value is not null then c.total_contract_value
           else coalesce(c.annual_value, c.total_value, 0) * coalesce(
             nullif(coalesce(substring(c.contract_length from '(\d+)\s*år')::numeric, 0)
                  + coalesce(substring(c.contract_length from '(\d+)\s*m[aå]n')::numeric, 0) / 12, 0),
             case when c.contract_length ~ '^\s*\d+\s*$' then btrim(c.contract_length)::numeric end,
             1) end as hela,
      case when c.begone_employee_name like '%/%' then null
           else coalesce(
             (select t.name from public.technicians t
               where c.begone_employee_email is not null and lower(t.email) = lower(btrim(c.begone_employee_email)) limit 1),
             (select t.name from public.technicians t
               where lower(btrim(t.name)) = lower(btrim(c.begone_employee_name)) limit 1),
             nullif(btrim(c.begone_employee_name), '')) end as person
    from public.contracts c
    where c.status not in ('draft', 'trashed')
      and (c.id in (select ref_id from k where typ = 'dokument')
           or (c.created_at >= v_start and c.created_at < v_slut))
  ),
  -- Fakturerat på de kopplade avtalen
  avf as (
    select i.contract_id, sum(i.subtotal) as summa
    from public.invoices i
    where i.contract_id in (select id from dok where kopplad and type = 'contract')
      and i.status in ('booked', 'sent', 'paid', 'overdue')
    group by i.contract_id
  ),
  avtalskund as (
    select distinct c.customer_id from public.contracts c
    where c.type = 'contract' and c.status in ('signed', 'active') and c.customer_id is not null
  ),
  -- Kopplade dokument per förfrågan
  d as (
    select k.wid, dok.id, dok.type, dok.grupp, dok.ar1, dok.hela, dok.created_at, dok.person,
      case when dok.type = 'contract' then 'avtal'
           when exists (
             select 1 from public.contracts o
             where o.id <> dok.id and o.created_at < dok.created_at
               and (o.customer_id = dok.customer_id
                    or (length(dok.idnr) = 10 and o.customer_id in (
                      select ku.id from public.customers ku
                      where right(regexp_replace(coalesce(ku.organization_number, ''), '\D', '', 'g'), 10) = dok.idnr)))
               and o.type = 'contract' and o.status in ('signed', 'active')) then 'offert_avtalskund'
           else 'offert_engang' end as kategori,
      coalesce(avf.summa, 0) as avtal_fakt
    from k
    join dok on dok.id = k.ref_id and dok.kopplad and dok.grupp <> 'ovrig'
    left join avf on avf.contract_id = dok.id
    where k.typ = 'dokument'
  ),
  -- Fakturorna som räknas till varje förfrågan (samma regel som web_inquiry_fakturor)
  f as (
    select distinct on (x.wid, x.id) x.wid, x.id, x.tid, x.subtotal, x.via, x.customer_id
    from (
      select k.wid, i.id, coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at) as tid, i.subtotal, k.via, i.customer_id, 1 as ordning
      from k join public.invoices i on i.case_id = k.ref_id
      where k.typ = 'arende' and i.status in ('booked', 'sent', 'paid', 'overdue')
      union all
      select k.wid, i.id, coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at), i.subtotal, 'avtal'::text, i.customer_id, 2
      from k
      join public.contracts c on c.id = k.ref_id and c.type = 'contract'
      join public.invoices i on i.contract_id = c.id and i.case_id is null
      where k.typ = 'dokument' and i.status in ('booked', 'sent', 'paid', 'overdue')
    ) x
    join w on w.id = x.wid
    where x.tid >= w.created_at - interval '1 day'
    order by x.wid, x.id, x.ordning
  ),
  fsum as (select f.wid, sum(f.subtotal) as summa from f group by f.wid),
  -- Per förfrågan
  per as materialized (
    select w.id as wid, w.status,
      count(d.id) as dok,
      count(d.id) filter (where d.grupp = 'signerad') as sig,
      min((d.created_at at time zone 'Europe/Stockholm')::date)
        filter (where d.grupp = 'signerad' and d.type <> 'contract') as forsta_sig_offert,
      coalesce(max(fs.summa), 0) as fakt
    from w
    left join d on d.wid = w.id
    left join fsum fs on fs.wid = w.id
    group by w.id, w.status
  ),
  pv as (
    select p.wid,
      coalesce(sum(case when d.grupp = 'signerad' and d.type <> 'contract' and p.fakt = 0 then d.ar1
                        when d.grupp = 'signerad' and d.type = 'contract' then greatest(d.ar1 - d.avtal_fakt, 0) end), 0) as sig1,
      coalesce(sum(case when d.grupp = 'signerad' and d.type <> 'contract' and p.fakt = 0 then d.ar1
                        when d.grupp = 'signerad' and d.type = 'contract' then greatest(d.hela - d.avtal_fakt, 0) end), 0) as sigh,
      coalesce(sum(d.ar1) filter (where d.grupp = 'vantar'), 0) as van1,
      coalesce(sum(coalesce(d.hela, d.ar1)) filter (where d.grupp = 'vantar'), 0) as vanh,
      coalesce(sum(d.ar1) filter (where d.grupp = 'forfallen'), 0) as forf1,
      coalesce(sum(coalesce(d.hela, d.ar1)) filter (where d.grupp = 'forfallen'), 0) as forfh
    from per p join d on d.wid = p.wid
    group by p.wid
  ),
  -- Var det fakturerade kommer ifrån (bara vunna, som Värde vunna)
  del as (
    select f.wid, f.subtotal as belopp,
      case when f.via = 'avtal' then 'avtal'
           when p.forsta_sig_offert is not null and (f.tid at time zone 'Europe/Stockholm')::date >= p.forsta_sig_offert then 'efter_offert'
           when f.customer_id in (select a.customer_id from avtalskund a) then 'avtalskund'
           else 'direkt' end as del
    from f join per p on p.wid = f.wid
    where p.status = 'vunnen'
    union all
    -- Vunna utan räknade fakturor: ärendevärdet, som web_inquiry_statistik
    select w.id, public.google_ads_arendevarde(w.arende_tabell, w.arende_id), 'direkt'
    from w join per p on p.wid = w.id
    where p.status = 'vunnen' and p.fakt = 0 and w.arende_id is not null
      and w.arende_tabell in ('private_cases', 'business_cases')
  ),
  -- Tabellens grupper, samma nycklar som web_inquiry_statistik
  u as (
    select pv.*, g.g, g.k
    from pv
    join w on w.id = pv.wid
    cross join lateral (values
      ('totalt', ''),
      ('tjanst', coalesce(w.pest_type, '')),
      ('kundgrupp', w.kundgrupp::text),
      ('kalla', w.kalla::text || '|' || coalesce(w.fran, '')),
      ('kanal', jsonb_build_array(
        (w.gclid is not null or w.gbraid is not null or w.wbraid is not null),
        coalesce(w.utm_source, ''),
        coalesce(w.utm_medium, ''),
        lower(coalesce(w.landing_url, '') || ' ' || coalesce(w.referrer, '')) ~ '[?&](gclid|gbraid|wbraid|gad_source)=',
        coalesce(regexp_replace(lower(substring(w.referrer from '^[A-Za-z][A-Za-z0-9+.-]*://([^/:?#]+)')), '^www\.', ''), '')
      )::text),
      ('kampanj', coalesce(nullif(w.utm_campaign, ''),
         case when w.gclid is not null or w.gbraid is not null or w.wbraid is not null
           then 'Google Ads, okänd kampanj' else 'Ingen kampanj' end)),
      ('sokord', coalesce(nullif(w.utm_term, ''), 'Inget sökord')),
      ('sida', coalesce(nullif(w.sida, ''), 'Okänd')),
      ('vecka', to_char(w.lokal, 'IYYY-"v"IW'))
    ) g(g, k)
    where g.k is not null
      and (pv.sig1 <> 0 or pv.sigh <> 0 or pv.van1 <> 0 or pv.vanh <> 0 or pv.forf1 <> 0 or pv.forfh <> 0)
  ),
  rader as (
    select u.g, u.k,
      sum(u.sig1) as sig1, sum(u.sigh) as sigh, sum(u.van1) as van1,
      sum(u.vanh) as vanh, sum(u.forf1) as forf1, sum(u.forfh) as forfh
    from u group by u.g, u.k
  ),
  -- Per ansvarig: ett dokument räknas en gång
  ans_webb as (select distinct on (d.id) d.id, d.person, d.grupp, d.ar1, coalesce(d.hela, d.ar1) as hela from d order by d.id),
  ans_alla as (
    select dok.id, dok.person, dok.grupp, dok.ar1, coalesce(dok.hela, dok.ar1) as hela
    from dok where dok.i_perioden and dok.grupp <> 'ovrig'
  ),
  ans as (
    select 'webb'::text as underlag, a.* from ans_webb a
    union all
    select 'alla', a.* from ans_alla a
  ),
  ans_agg as (
    select a.underlag, a.person,
      count(*) as skickade,
      count(*) filter (where a.grupp = 'signerad') as signerade,
      count(*) filter (where a.grupp = 'vantar') as vantar,
      count(*) filter (where a.grupp = 'forfallen') as forfallna,
      coalesce(sum(a.ar1) filter (where a.grupp = 'signerad'), 0) as sig_ar1,
      coalesce(sum(a.hela) filter (where a.grupp = 'signerad'), 0) as sig_hela,
      coalesce(sum(a.ar1) filter (where a.grupp = 'forfallen'), 0) as forf_ar1,
      coalesce(sum(a.hela) filter (where a.grupp = 'forfallen'), 0) as forf_hela
    from ans a
    group by a.underlag, a.person
  ),
  -- Offerter och avtal: ett dokument räknas en gång
  typer as (
    select x.kategori, x.grupp, count(*) as n, sum(x.ar1) as ar1, sum(coalesce(x.hela, x.ar1)) as hela
    from (select distinct on (d.id) d.id, d.kategori, d.grupp, d.ar1, d.hela from d order by d.id) x
    group by x.kategori, x.grupp
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'dokument', coalesce((select jsonb_agg(to_jsonb(t)) from typer t), '[]'::jsonb),
    'med_dokument', (select count(*) from per where dok > 0),
    'med_signerat', (select count(*) from per where sig > 0),
    'vunna_via_dokument', (select count(distinct del.wid) from del where del.del in ('avtal', 'efter_offert')),
    'fakturerat', jsonb_build_object(
      'avtal', coalesce((select sum(belopp) from del where del.del = 'avtal'), 0),
      'efter_offert', coalesce((select sum(belopp) from del where del.del = 'efter_offert'), 0),
      'avtalskund', coalesce((select sum(belopp) from del where del.del = 'avtalskund'), 0),
      'direkt', coalesce((select sum(belopp) from del where del.del = 'direkt'), 0)
    ),
    'rader', coalesce((select jsonb_agg(to_jsonb(r)) from rader r), '[]'::jsonb),
    'ansvariga', coalesce((select jsonb_agg(to_jsonb(a)) from ans_agg a), '[]'::jsonb)
  ) into v;

  return v;
end;
$function$
;

revoke all on function public.web_inquiry_dokumentstatistik(date, date) from public, anon;
grant execute on function public.web_inquiry_dokumentstatistik(date, date) to authenticated, service_role;
