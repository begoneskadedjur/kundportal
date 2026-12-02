-- Försäljning och marknad: offerter och avtalsförslag för ALLA dokument.
--
-- Ny läsande funktion dokument_statistik(p_fran, p_till) som ger sidan allt om
-- skickade offerter och avtalsförslag i ett svar. web_inquiry_dokumentstatistik
-- (bara dokument kopplade till webbförfrågningar) lämnas orörd.
-- Datakontraktet står i docs/forsaljning-marknad/datakontrakt-dokument-atgarder.md.
--
-- Skickat förslag (samma regel som crm.json, regel_for_nya_sidan):
--   contracts där template_id är en riktig Oneflow-mall (bara siffror),
--   oneflow_contract_id börjar inte på local-, import eller pdf-im,
--   legacy_archived_at is null och status inte draft eller trashed.
--   Skickad = created_at i svensk tid.
-- Slag: avtal (type = contract), offert_privat (mallens category individual),
--   offert_foretag (company), offert_okand (mallen saknar kategori).
-- Status: signed/active/ended = signerad, pending = väntar, overdue = förfallen,
--   declined = avböjd. draft = utkast (bara i åtgärdslistan för utkast).
-- Ansvarig: technicians där lower(email) = lower(trim(begone_employee_email)),
--   annars namnet med "(ej i personallistan)", annars "Ansvarig saknas".
-- Värde exklusive moms (som web_inquiry_dokumentstatistik):
--   avtal, första året   annual_value, annars total_value
--   avtal, hela tiden    total_contract_value, annars första året gånger antal
--                        år ur contract_length ("3 år", "36 månader", "3"),
--                        annars ett år
--   offert               total_value. ROT/RUT-offert från guiden (total_value =
--                        rot_rut_expected.totalt_inkl) delas med 1,25. Äldre
--                        ROT/RUT-offert (mallen har deduction_type men guiden
--                        sparade inget) tar fakturornas belopp på det bokade
--                        ärendet när det finns, annars total_value.
--   Värde 0 räknas som saknat belopp.
-- Signeringstid: signed = status_updated_at, annars signed_at kl. 12; active
--   och ended = status_updated_at om den inte är senare än signed_at, annars
--   signed_at kl. 12.
-- Ursprung: webbforfragan (kopplad via web_inquiry_kopplingar), b2b_lead
--   (leads.offer_contract_id/agreement_contract_id eller source_type lead),
--   webbforfragan_via_arende (ursprungsärendet hör till en förfrågan), arende
--   (source_type private_case/business_case), manuell (resten).
-- Efter signering: bokat ärende = booked_case_id, annars ett ärende med samma
--   Oneflow-id (oneflow_contract_id eller contracts.id) som inte är
--   ursprungsärendet. Fakturerat (booked/sent/paid/overdue, subtotal):
--   offert = fakturor på det bokade ärendet och matchade ärenden, avtal =
--   fakturor på contract_id utan case_id.
--
-- Perioden gäller summor, ursprung, per ansvarig, avstämning och efter
-- signering. Serien per månad börjar 2026-05 (eller p_fran om den är tidigare)
-- och slutar med p_tills månad. Åtgärdslistorna gäller läget i dag för alla
-- skickade förslag sedan 2026-05-01, oberoende av perioden.
--
-- Avstämningen mot teknikerns Dokumentsignering (OfferFollowUpService):
--   vyns urval = legacy_archived_at is null och status pending, overdue,
--   signed, declined eller active med signed_at och created_by_email, och
--   begone_employee_email = teknikerns e-post (exakt) eller, för den som ser
--   alla dokument (is_admin, is_koordinator, rollen koordinator eller säljare,
--   som RLS på contracts), created_by_email = teknikerns e-post. Utan utkast,
--   skapade i perioden.
--
-- Behörighet: is_web_inquiry_staff() (alla med tillgång till Leads) ser antal.
-- Kronor kräver har_marknadsbehorighet(), annars blir alla belopp null
-- (alla nycklar med varde eller belopp i namnet).
--
-- Filen är körd 2026-12-03 (i två steg, del1 och del2) och kan köras om.

create or replace function public.marknad_dolj_kronor(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $function$
begin
  if jsonb_typeof(p) = 'object' then
    return coalesce((
      select jsonb_object_agg(e.k,
        case when e.k like '%varde%' or e.k like '%belopp%' then 'null'::jsonb
             else public.marknad_dolj_kronor(e.v) end)
      from jsonb_each(p) e(k, v)), '{}'::jsonb);
  elsif jsonb_typeof(p) = 'array' then
    return coalesce((
      select jsonb_agg(public.marknad_dolj_kronor(a.x) order by a.o)
      from jsonb_array_elements(p) with ordinality a(x, o)), '[]'::jsonb);
  end if;
  return p;
end;
$function$;

create or replace function public.dokument_statistik(p_fran date, p_till date)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v jsonb;
  v_kr boolean;
  v_idag date := (now() at time zone 'Europe/Stockholm')::date;
  v_serie date;
begin
  if not public.is_web_inquiry_staff() then
    raise exception 'Saknar behörighet till Leads' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran then
    raise exception 'Ogiltig period';
  end if;
  v_kr := public.har_marknadsbehorighet();
  v_serie := least(date '2026-05-01', p_fran);

  with
  tm as (
    select m.oneflow_template_id, max(m.category) as category, max(m.deduction_type) as deduction_type
    from public.oneflow_templates m group by m.oneflow_template_id
  ),
  fc as (
    select i.case_id, sum(i.subtotal) as s
    from public.invoices i
    where i.case_id is not null and i.status in ('booked', 'sent', 'paid', 'overdue')
    group by i.case_id
  ),
  fa as (
    select i.contract_id, sum(i.subtotal) as s
    from public.invoices i
    where i.contract_id is not null and i.case_id is null and i.status in ('booked', 'sent', 'paid', 'overdue')
    group by i.contract_id
  ),
  kopp as (
    select k.ref_id, k.typ
    from public.web_inquiry_kopplingar k
    where k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
  ),
  lead_dok as (
    select l.offer_contract_id as id from public.leads l where l.offer_contract_id is not null
    union
    select l.agreement_contract_id from public.leads l where l.agreement_contract_id is not null
  ),
  c0 as materialized (
    select c.*, tm.category, tm.deduction_type,
      (c.created_at at time zone 'Europe/Stockholm')::date as skapad,
      case when c.contract_length ~ '(\d+)\s*år' or c.contract_length ~ '(\d+)\s*m[aå]n'
             then coalesce(substring(c.contract_length from '(\d+)\s*år')::numeric, 0)
                  + coalesce(substring(c.contract_length from '(\d+)\s*m[aå]n')::numeric, 0) / 12
           when c.contract_length ~ '^\s*\d+\s*$' then btrim(c.contract_length)::numeric
      end as ar_langd
    from public.contracts c
    left join tm on tm.oneflow_template_id = c.template_id
    where c.template_id ~ '^\d+$'
      and coalesce(c.oneflow_contract_id, '') !~ '^(local-|import|pdf-im)'
      and c.legacy_archived_at is null
      and c.status <> 'trashed'
      and (c.created_at at time zone 'Europe/Stockholm')::date >= v_serie
  ),
  mc as (
    select c0.id as cid, x.id as case_id
    from c0
    join (
      select pc.id, pc.oneflow_contract_id from public.private_cases pc where pc.oneflow_contract_id is not null
      union all
      select bc.id, bc.oneflow_contract_id from public.business_cases bc where bc.oneflow_contract_id is not null
    ) x on x.oneflow_contract_id = c0.oneflow_contract_id or x.oneflow_contract_id = c0.id::text
    where x.id is distinct from c0.source_id
  ),
  d1 as (
    select c0.*,
      case when c0.type = 'contract' then 'avtal'
           when c0.category = 'individual' then 'offert_privat'
           when c0.category = 'company' then 'offert_foretag'
           else 'offert_okand' end as slag,
      case when c0.status in ('signed', 'active', 'ended') then 'signerad'
           when c0.status = 'pending' then 'vantar'
           when c0.status = 'overdue' then 'forfallen'
           when c0.status = 'declined' then 'avbojd'
           when c0.status = 'draft' then 'utkast'
           else 'ovrig' end as grupp,
      (c0.type <> 'contract' and c0.deduction_type is not null) as rot_rut,
      case
        when c0.type = 'contract' then nullif(coalesce(c0.annual_value, c0.total_value), 0)
        when c0.rot_rut_expected is not null and c0.total_value is not null
             and (c0.rot_rut_expected ->> 'totalt_inkl')::numeric = c0.total_value
          then nullif(round(c0.total_value / 1.25, 2), 0)
        when c0.deduction_type is not null
          then nullif(case when coalesce((select fc.s from fc where fc.case_id = c0.booked_case_id), 0) > 0
                           then (select fc.s from fc where fc.case_id = c0.booked_case_id)
                           else c0.total_value end, 0)
        else nullif(c0.total_value, 0) end as ar1,
      case
        when c0.type = 'contract' then 'avtal'
        when c0.rot_rut_expected is not null and c0.total_value is not null
             and (c0.rot_rut_expected ->> 'totalt_inkl')::numeric = c0.total_value then 'guide_inkl_delat'
        when c0.deduction_type is not null
          then case when coalesce((select fc.s from fc where fc.case_id = c0.booked_case_id), 0) > 0
                    then 'faktura' else 'rot_osakert' end
        else 'exkl' end as vardekalla,
      case when c0.status in ('signed', 'active', 'ended') then
        case when c0.status = 'signed'
               then coalesce(c0.status_updated_at,
                             (c0.signed_at + time '12:00') at time zone 'Europe/Stockholm')
             when c0.signed_at is not null
               then case when c0.status_updated_at is not null
                              and (c0.status_updated_at at time zone 'UTC')::date <= c0.signed_at
                         then c0.status_updated_at
                         else (c0.signed_at + time '12:00') at time zone 'Europe/Stockholm' end
        end end as sig_tid,
      (select t.id from public.technicians t
        where c0.begone_employee_email is not null and lower(t.email) = lower(btrim(c0.begone_employee_email))
        order by t.is_active desc limit 1) as tech_id,
      case when exists (select 1 from kopp where kopp.typ = 'dokument' and kopp.ref_id = c0.id) then 'webbforfragan'
           when c0.id in (select id from lead_dok) or c0.source_type = 'lead' then 'b2b_lead'
           when c0.source_id is not null and exists (select 1 from kopp where kopp.typ = 'arende' and kopp.ref_id = c0.source_id)
             then 'webbforfragan_via_arende'
           when c0.source_id is not null and c0.source_type in ('private_case', 'business_case') then 'arende'
           else 'manuell' end as ursprung,
      coalesce(c0.booked_case_id, (select mc.case_id from mc where mc.cid = c0.id limit 1)) as bokad_id,
      case when c0.type = 'contract' then coalesce((select fa.s from fa where fa.contract_id = c0.id), 0)
           else coalesce((select sum(fc.s) from fc
                          where fc.case_id = c0.booked_case_id
                             or fc.case_id in (select mc.case_id from mc where mc.cid = c0.id)), 0) end as fakturerat,
      extract(epoch from now() - c0.created_at) / 86400.0 as alder
    from c0
  ),
  d as materialized (
    select d1.*,
      case when d1.type = 'contract' then
        case when d1.total_contract_value is not null then d1.total_contract_value
             when d1.ar1 is not null then d1.ar1 * coalesce(nullif(d1.ar_langd, 0), 1) end end as hela,
      case when d1.sig_tid is not null then extract(epoch from d1.sig_tid - d1.created_at) / 86400.0 end as dagar_till_sign,
      coalesce(t.name, nullif(btrim(d1.begone_employee_name), '') || ' (ej i personallistan)', 'Ansvarig saknas') as ansvarig,
      t.email as tech_email,
      case when d1.type <> 'contract' and d1.source_id is not null and d1.sig_tid is not null then
        coalesce((select sum(i.subtotal) from public.invoices i
                  where i.case_id = d1.source_id and i.status in ('booked', 'sent', 'paid', 'overdue')
                    and (coalesce(i.sent_at, i.booked_at, i.created_at) at time zone 'UTC')::date
                        >= (d1.sig_tid at time zone 'UTC')::date), 0)
      else 0 end as fakt_kalla,
      coalesce(nullif(btrim(d1.company_name), ''), nullif(btrim(d1.contact_person), '')) as kund
    from d1
    left join public.technicians t on t.id = d1.tech_id
  ),
  -- Skickade förslag (utan utkast) och de som skickats i perioden
  s as (select * from d where d.grupp in ('signerad', 'vantar', 'forfallen', 'avbojd')),
  p as (select * from s where s.skapad between p_fran and p_till),
  -- Summor per slag
  sn as (
    select k.nyckel,
      count(*) as n, sum(p.ar1) as v,
      count(*) filter (where p.grupp = 'signerad') as sig_n, sum(p.ar1) filter (where p.grupp = 'signerad') as sig_v,
      count(*) filter (where p.grupp = 'avbojd') as avb_n, sum(p.ar1) filter (where p.grupp = 'avbojd') as avb_v,
      count(*) filter (where p.grupp = 'forfallen') as forf_n, sum(p.ar1) filter (where p.grupp = 'forfallen') as forf_v,
      count(*) filter (where p.grupp = 'vantar') as van_n, sum(p.ar1) filter (where p.grupp = 'vantar') as van_v,
      sum(p.hela) as h, sum(p.hela) filter (where p.grupp = 'signerad') as sig_h,
      sum(p.hela) filter (where p.grupp = 'forfallen') as forf_h, sum(p.hela) filter (where p.grupp = 'vantar') as van_h,
      percentile_cont(0.5) within group (order by p.dagar_till_sign)
        filter (where p.grupp = 'signerad' and p.dagar_till_sign >= 0) as med_sign,
      percentile_cont(0.5) within group (order by p.alder) filter (where p.grupp = 'vantar') as van_med,
      max(p.alder) filter (where p.grupp = 'vantar') as van_max,
      count(*) filter (where p.grupp = 'vantar' and p.alder > 7) as van_7,
      count(*) filter (where p.grupp = 'vantar' and p.alder > 14) as van_14,
      count(*) filter (where p.ar1 is null) as utan_belopp
    from p
    cross join lateral (values (p.slag),
                               (case when p.type <> 'contract' then 'offert' end),
                               (case when p.rot_rut then 'offert_rot_rut' end)) k(nyckel)
    where k.nyckel is not null
    group by k.nyckel
  ),
  summor as (
    select n.nyckel, jsonb_build_object(
      'skickade', jsonb_build_object('antal', coalesce(sn.n, 0), 'varde', round(coalesce(sn.v, 0))),
      'signerade', jsonb_build_object('antal', coalesce(sn.sig_n, 0), 'varde', round(coalesce(sn.sig_v, 0))),
      'avbojda', jsonb_build_object('antal', coalesce(sn.avb_n, 0), 'varde', round(coalesce(sn.avb_v, 0))),
      'forfallna', jsonb_build_object('antal', coalesce(sn.forf_n, 0), 'varde', round(coalesce(sn.forf_v, 0))),
      'vantar', jsonb_build_object('antal', coalesce(sn.van_n, 0), 'varde', round(coalesce(sn.van_v, 0))),
      'vinstandel_av_avgjorda_pct', case when coalesce(sn.sig_n + sn.avb_n + sn.forf_n, 0) > 0
        then round(100.0 * sn.sig_n / (sn.sig_n + sn.avb_n + sn.forf_n)) end,
      'vinstandel_av_skickade_pct', case when coalesce(sn.n, 0) > 0 then round(100.0 * sn.sig_n / sn.n) end,
      'median_dagar_till_signering', round(sn.med_sign::numeric, 1),
      'vantande_alder_dagar', case when coalesce(sn.van_n, 0) > 0 then jsonb_build_object(
        'median', round(sn.van_med::numeric, 1), 'aldsta', round(sn.van_max::numeric, 1),
        'over_7', sn.van_7, 'over_14', sn.van_14) end,
      'utan_belopp', coalesce(sn.utan_belopp, 0),
      'hela_avtalstiden', case when n.nyckel = 'avtal' then jsonb_build_object(
        'skickat_varde', round(coalesce(sn.h, 0)), 'signerat_varde', round(coalesce(sn.sig_h, 0)),
        'forfallet_varde', round(coalesce(sn.forf_h, 0)), 'vantande_varde', round(coalesce(sn.van_h, 0))) end
    ) as o
    from (values ('offert'), ('offert_privat'), ('offert_foretag'), ('offert_okand'), ('offert_rot_rut'), ('avtal')) n(nyckel)
    left join sn on sn.nyckel = n.nyckel
  ),
  -- Serie per månad
  man as (
    select generate_series(date_trunc('month', v_serie)::date, date_trunc('month', p_till)::date, interval '1 month')::date as m
  ),
  sm as (
    select date_trunc('month', s.skapad)::date as m, k.nyckel,
      count(*) as n, sum(s.ar1) as v,
      count(*) filter (where s.grupp = 'signerad') as sig_n, sum(s.ar1) filter (where s.grupp = 'signerad') as sig_v,
      count(*) filter (where s.grupp = 'forfallen') as forf_n, sum(s.ar1) filter (where s.grupp = 'forfallen') as forf_v,
      count(*) filter (where s.grupp = 'avbojd') as avb_n,
      count(*) filter (where s.grupp = 'vantar') as van_n,
      sum(s.hela) filter (where s.grupp = 'signerad') as sig_h
    from s
    cross join lateral (values (s.slag), (case when s.type <> 'contract' then 'offert' end)) k(nyckel)
    where k.nyckel is not null and s.skapad <= p_till
    group by 1, 2
  ),
  serie as (
    select man.m, jsonb_object_agg(n.nyckel, jsonb_build_object(
      'skickade', coalesce(sm.n, 0), 'skickat_varde', round(coalesce(sm.v, 0)),
      'signerade', coalesce(sm.sig_n, 0), 'signerat_varde', round(coalesce(sm.sig_v, 0)),
      'forfallna', coalesce(sm.forf_n, 0), 'forfallet_varde', round(coalesce(sm.forf_v, 0)),
      'avbojda', coalesce(sm.avb_n, 0), 'vantar', coalesce(sm.van_n, 0),
      'vinstandel_av_skickade_pct', case when coalesce(sm.n, 0) > 0 then round(100.0 * sm.sig_n / sm.n) end,
      'vinstandel_av_avgjorda_pct', case when coalesce(sm.sig_n + sm.forf_n + sm.avb_n, 0) > 0
        then round(100.0 * sm.sig_n / (sm.sig_n + sm.forf_n + sm.avb_n)) end)
      || case when n.nyckel = 'avtal' then jsonb_build_object('signerat_hela_varde', round(coalesce(sm.sig_h, 0))) else '{}'::jsonb end
    ) as o
    from man
    cross join (values ('offert'), ('offert_privat'), ('offert_foretag'), ('avtal')) n(nyckel)
    left join sm on sm.m = man.m and sm.nyckel = n.nyckel
    group by man.m
  ),
  -- Per ansvarig i perioden
  pa as (
    select p.tech_id, p.ansvarig, k.del,
      count(*) as n,
      count(*) filter (where p.grupp = 'signerad') as sig_n,
      count(*) filter (where p.grupp = 'forfallen') as forf_n,
      count(*) filter (where p.grupp = 'avbojd') as avb_n,
      count(*) filter (where p.grupp = 'vantar') as van_n,
      sum(p.ar1) filter (where p.grupp = 'signerad') as sig_v,
      sum(p.ar1) filter (where p.grupp = 'forfallen') as forf_v,
      sum(p.ar1) filter (where p.grupp = 'vantar') as van_v,
      sum(p.hela) filter (where p.grupp = 'signerad') as sig_h,
      count(*) filter (where p.created_by_email is not null and p.begone_employee_email is not null
                       and lower(p.created_by_email) <> lower(p.begone_employee_email)) as av_annan
    from p
    cross join lateral (values ('totalt'), (case when p.type = 'contract' then 'avtal' else 'offerter' end)) k(del)
    group by p.tech_id, p.ansvarig, k.del
  ),
  pa_obj as (
    select pa.tech_id, pa.ansvarig, pa.del, jsonb_build_object(
      'skickade', pa.n, 'signerade', pa.sig_n, 'forfallna', pa.forf_n, 'avbojda', pa.avb_n, 'vantar', pa.van_n,
      'vinstandel_av_avgjorda_pct', case when pa.sig_n + pa.forf_n + pa.avb_n > 0
        then round(100.0 * pa.sig_n / (pa.sig_n + pa.forf_n + pa.avb_n)) end,
      'vinstandel_av_skickade_pct', round(100.0 * pa.sig_n / pa.n),
      'signerat_varde', round(coalesce(pa.sig_v, 0)), 'forfallet_varde', round(coalesce(pa.forf_v, 0)),
      'vantande_varde', round(coalesce(pa.van_v, 0)),
      'skapade_av_annan', pa.av_annan)
      || case when pa.del = 'avtal' then jsonb_build_object('signerat_hela_varde', round(coalesce(pa.sig_h, 0))) else '{}'::jsonb end
      as o
    from pa
  ),
  per_ansvarig0 as (
    select x.tech_id, x.ansvarig, jsonb_object_agg(x.del, x.o) as m
    from pa_obj x
    group by x.tech_id, x.ansvarig
  ),
  per_ansvarig as (
    select y.ansvarig, coalesce((y.m #>> '{totalt,skickade}')::int, 0) as sortering,
      jsonb_build_object(
        'technician_id', y.tech_id, 'namn', y.ansvarig,
        'totalt', y.m -> 'totalt',
        'offerter', coalesce(y.m -> 'offerter', 'null'::jsonb),
        'avtal', coalesce(y.m -> 'avtal', 'null'::jsonb)) as o
    from per_ansvarig0 y
  ),
  -- Avstämning mot teknikerns Dokumentsignering
  vt as (
    select t.id, t.name, t.email,
      exists (select 1 from public.profiles pr
              where pr.technician_id = t.id and coalesce(pr.is_active, true)
                and (coalesce(pr.is_admin, false) or coalesce(pr.is_koordinator, false)
                     or pr.role::text in ('koordinator', 'säljare'))) as ser_alla
    from public.technicians t
    where t.email is not null
  ),
  vy as (
    select vt.id as tid, c.id, c.type, c.status, c.begone_employee_email, c.created_by_email,
      (c.created_at at time zone 'Europe/Stockholm')::date as skapad,
      (c.template_id !~ '^\d+$' or coalesce(c.template_id, '') = ''
        or coalesce(c.oneflow_contract_id, '') ~ '^(local-|import|pdf-im)') as ar_import
    from public.contracts c
    join vt on c.begone_employee_email = vt.email or (vt.ser_alla and c.created_by_email = vt.email)
    where c.legacy_archived_at is null
      and (c.status in ('pending', 'overdue', 'signed', 'declined')
           or (c.status = 'active' and c.signed_at is not null and c.created_by_email is not null))
      and (c.created_at at time zone 'Europe/Stockholm')::date between p_fran and p_till
  ),
  st as (
    select p.tech_id as tid, p.id, p.type, p.status, p.begone_employee_email, p.created_by_email, p.skapad
    from p where p.tech_id is not null
  ),
  jmf as (
    select coalesce(st.tid, vy.tid) as tid, coalesce(st.id, vy.id) as id,
      coalesce(st.type, vy.type) as type, coalesce(st.status, vy.status) as status,
      coalesce(st.skapad, vy.skapad) as skapad,
      st.id is not null as i_statistiken, vy.id is not null as i_vyn,
      vy.ar_import, coalesce(st.begone_employee_email, vy.begone_employee_email) as ansvarig_epost,
      coalesce(st.created_by_email, vy.created_by_email) as skapad_av
    from st full join vy on vy.tid = st.tid and vy.id = st.id
  ),
  avst as (
    select vt.id, vt.name, vt.ser_alla,
      count(*) filter (where j.i_statistiken) as antal_statistik,
      count(*) filter (where j.i_vyn) as antal_vyn,
      jsonb_build_object(
        'vantar', count(*) filter (where j.i_statistiken and j.status = 'pending'),
        'forfallna', count(*) filter (where j.i_statistiken and j.status = 'overdue'),
        'avbojda', count(*) filter (where j.i_statistiken and j.status = 'declined'),
        'signerade', count(*) filter (where j.i_statistiken and j.status in ('signed', 'active', 'ended'))) as status_statistik,
      jsonb_build_object(
        'vantar', count(*) filter (where j.i_vyn and j.status = 'pending'),
        'forfallna', count(*) filter (where j.i_vyn and j.status = 'overdue'),
        'avbojda', count(*) filter (where j.i_vyn and j.status = 'declined'),
        'signerade', count(*) filter (where j.i_vyn and j.status in ('signed', 'active'))) as status_vyn,
      coalesce(jsonb_agg(jsonb_build_object(
        'id', j.id, 'typ', case when j.type = 'contract' then 'avtal' else 'offert' end,
        'status', j.status, 'skapad', j.skapad,
        'finns_i', case when j.i_statistiken then 'statistiken' else 'vyn' end,
        'skal', case
          when j.i_vyn and j.ar_import then 'Inlagt i efterhand (import), inte ett skickat förslag'
          when j.i_vyn and j.ansvarig_epost is distinct from vt.email and j.skapad_av = vt.email
            then 'Skapat av personen åt en annan ansvarig: syns i personens vy, räknas på den ansvarige'
          when j.i_statistiken and j.ansvarig_epost is distinct from vt.email
               and lower(btrim(j.ansvarig_epost)) = lower(vt.email)
            then 'E-posten skiljer i stora och små bokstäver: vyn missar dokumentet'
          when j.i_statistiken and j.status = 'ended' then 'Avslutat avtal visas inte i vyn'
          when j.i_statistiken and j.status = 'active' then 'Aktivt avtal utan skapare eller signeringsdag visas inte i vyn'
          else 'Annat' end
      ) order by j.skapad) filter (where j.i_statistiken <> j.i_vyn), '[]'::jsonb) as skillnader
    from vt
    join jmf j on j.tid = vt.id
    group by vt.id, vt.name, vt.ser_alla
  ),
  -- Ursprung i perioden
  urs as (
    select u.nyckel, jsonb_build_object(
      'antal', count(p.id),
      'offerter', count(p.id) filter (where p.type <> 'contract'),
      'avtal', count(p.id) filter (where p.type = 'contract'),
      'signerade', count(p.id) filter (where p.grupp = 'signerad'),
      'vinstandel_av_skickade_pct', case when count(p.id) > 0
        then round(100.0 * count(p.id) filter (where p.grupp = 'signerad') / count(p.id)) end,
      'skickat_varde', round(coalesce(sum(p.ar1), 0)),
      'signerat_varde', round(coalesce(sum(p.ar1) filter (where p.grupp = 'signerad'), 0))) as o
    from (values ('webbforfragan'), ('webbforfragan_via_arende'), ('b2b_lead'), ('arende'), ('manuell')) u(nyckel)
    left join p on p.ursprung = u.nyckel
    group by u.nyckel
  ),
  -- Åtgärdslistor (läget i dag, alla skickade förslag sedan 2026-05-01, utkast för sig)
  lista as (
    select l.nyckel, d.*
    from d
    cross join lateral (values
      (case when d.grupp = 'vantar' and d.alder > 7 then 'vantar_svar_over_7_dagar' end),
      (case when d.grupp = 'vantar' and d.signing_deadline is not null and d.signing_deadline - v_idag <= 3
            then 'frist_inom_3_dagar' end),
      (case when d.grupp = 'forfallen' and now() - coalesce(d.status_updated_at, d.updated_at) <= interval '30 days'
            then 'forfallna_senaste_30_dagarna' end),
      (case when d.type <> 'contract' and d.grupp = 'signerad' and d.bokad_id is null and d.fakt_kalla = 0
            then 'signerat_ej_bokat' end),
      (case when d.type <> 'contract' and d.grupp = 'signerad' and d.bokad_id is not null and d.fakturerat = 0
            then 'bokat_ej_fakturerat' end),
      (case when d.type = 'contract' and d.grupp = 'signerad' and d.fakturerat = 0
            then 'avtal_signerat_ej_fakturerat' end),
      (case when d.grupp = 'utkast' and d.alder > 3 then 'utkast_aldre_an_3_dagar' end),
      (case when d.grupp = 'vantar' and d.customer_first_viewed_at is null and d.alder >= 5
            then 'aldrig_oppnad' end)
    ) l(nyckel)
    where l.nyckel is not null and d.skapad >= date '2026-05-01'
  ),
  listor as (
    select n.nyckel, jsonb_build_object(
      'antal', count(l.id),
      'varde', round(coalesce(sum(l.ar1), 0)),
      'dokument', coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'oneflow_contract_id', l.oneflow_contract_id, 'slag', l.slag, 'status', l.status,
        'kund', l.kund, 'ansvarig', l.ansvarig, 'technician_id', l.tech_id,
        'varde', round(l.ar1), 'skapad', l.skapad, 'frist', l.signing_deadline,
        'dagar', floor(l.alder)::int, 'bokat_arende_id', l.bokad_id,
        'fakturerat_varde', round(l.fakturerat)
      ) order by l.ar1 desc nulls last, l.created_at) filter (where l.id is not null), '[]'::jsonb)) as o
    from (values ('vantar_svar_over_7_dagar'), ('frist_inom_3_dagar'), ('forfallna_senaste_30_dagarna'),
                 ('signerat_ej_bokat'), ('bokat_ej_fakturerat'), ('avtal_signerat_ej_fakturerat'),
                 ('utkast_aldre_an_3_dagar'), ('aldrig_oppnad')) n(nyckel)
    left join lista l on l.nyckel = n.nyckel
    group by n.nyckel
  ),
  -- Efter signering, signerade i perioden
  es as (
    select
      count(*) filter (where p.type <> 'contract') as o_n,
      sum(p.ar1) filter (where p.type <> 'contract') as o_v,
      count(*) filter (where p.type <> 'contract' and p.bokad_id is not null) as o_bok,
      count(*) filter (where p.type <> 'contract' and p.fakturerat > 0) as o_fakt,
      sum(p.fakturerat) filter (where p.type <> 'contract' and p.fakturerat > 0) as o_fakt_b,
      sum(p.ar1) filter (where p.type <> 'contract' and p.fakturerat > 0) as o_fakt_ov,
      count(*) filter (where p.type <> 'contract' and p.fakturerat > 0 and p.total_value is not null and p.vardekalla <> 'faktura') as j_n,
      sum(p.ar1) filter (where p.type <> 'contract' and p.fakturerat > 0 and p.total_value is not null and p.vardekalla <> 'faktura') as j_o,
      sum(p.fakturerat) filter (where p.type <> 'contract' and p.fakturerat > 0 and p.total_value is not null and p.vardekalla <> 'faktura') as j_f,
      count(*) filter (where p.type <> 'contract' and p.fakt_kalla > 0) as k_n,
      sum(p.fakt_kalla) filter (where p.type <> 'contract') as k_b,
      count(*) filter (where p.type <> 'contract' and p.bokad_id is null and p.fakt_kalla = 0) as ejb_n,
      sum(p.ar1) filter (where p.type <> 'contract' and p.bokad_id is null and p.fakt_kalla = 0) as ejb_v,
      count(*) filter (where p.type <> 'contract' and p.bokad_id is not null and p.fakturerat = 0) as bef_n,
      sum(p.ar1) filter (where p.type <> 'contract' and p.bokad_id is not null and p.fakturerat = 0) as bef_v,
      count(*) filter (where p.type = 'contract') as a_n,
      sum(p.ar1) filter (where p.type = 'contract') as a_v,
      count(*) filter (where p.type = 'contract' and p.customer_id is not null) as a_kund,
      count(*) filter (where p.type = 'contract' and p.fakturerat > 0) as a_fakt,
      sum(p.fakturerat) filter (where p.type = 'contract') as a_fakt_b
    from p
    where p.grupp = 'signerad'
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'serie_fran', to_char(date_trunc('month', v_serie), 'YYYY-MM'),
    'kronor_synliga', v_kr,
    'summor', (select jsonb_object_agg(summor.nyckel, summor.o) from summor),
    'serie_per_manad', coalesce((select jsonb_agg(jsonb_build_object('manad', to_char(serie.m, 'YYYY-MM')) || serie.o order by serie.m) from serie), '[]'::jsonb),
    'per_ansvarig', coalesce((select jsonb_agg(per_ansvarig.o order by per_ansvarig.sortering desc, per_ansvarig.ansvarig) from per_ansvarig), '[]'::jsonb),
    'avstamning_dokumentsignering', coalesce((select jsonb_agg(jsonb_build_object(
        'technician_id', avst.id, 'namn', avst.name, 'ser_alla_dokument', avst.ser_alla,
        'antal_statistik', avst.antal_statistik, 'antal_vyn', avst.antal_vyn,
        'status_statistik', avst.status_statistik, 'status_vyn', avst.status_vyn,
        'skillnader', avst.skillnader) order by avst.antal_statistik desc, avst.name) from avst), '[]'::jsonb),
    'ursprung', (select jsonb_object_agg(urs.nyckel, urs.o) from urs),
    'efter_signering', (select jsonb_build_object(
      'offerter', jsonb_build_object(
        'signerade', es.o_n, 'signerat_varde', round(coalesce(es.o_v, 0)),
        'bokade', es.o_bok, 'fakturerade', es.o_fakt,
        'fakturerat_belopp', round(coalesce(es.o_fakt_b, 0)),
        'offertvarde_for_fakturerade', round(coalesce(es.o_fakt_ov, 0)),
        'fakturerat_mot_offert', jsonb_build_object('antal', es.j_n, 'offert_varde', round(coalesce(es.j_o, 0)),
                                                     'fakturerat_belopp', round(coalesce(es.j_f, 0))),
        'fakturerat_pa_ursprungsarendet', jsonb_build_object('antal', es.k_n, 'belopp', round(coalesce(es.k_b, 0))),
        'signerat_ej_bokat', jsonb_build_object('antal', es.ejb_n, 'varde', round(coalesce(es.ejb_v, 0))),
        'bokat_ej_fakturerat', jsonb_build_object('antal', es.bef_n, 'varde', round(coalesce(es.bef_v, 0)))),
      'avtal', jsonb_build_object(
        'signerade', es.a_n, 'forsta_aret_varde', round(coalesce(es.a_v, 0)),
        'med_kund_kopplad', es.a_kund, 'fakturerade', es.a_fakt,
        'fakturerat_belopp', round(coalesce(es.a_fakt_b, 0))))
      from es),
    'atgardslistor', (select jsonb_object_agg(listor.nyckel, listor.o) from listor),
    'osakerheter', jsonb_build_object(
      'utan_belopp', (select count(*) from p where p.ar1 is null),
      'rot_rut_utan_enhetligt_varde', (select count(*) from p where p.vardekalla = 'rot_osakert'),
      'rot_rut_varde_fran_faktura', (select count(*) from p where p.vardekalla = 'faktura'),
      'ansvarig_saknas_eller_ej_i_personallistan', (select count(*) from p where p.tech_id is null),
      'saknar_skapare', (select count(*) from p where p.created_by_email is null),
      'okand_mallkategori', (select count(*) from p where p.slag = 'offert_okand'),
      'signerade_som_inte_syns_i_dokumentsignering', (select count(*) from p
        where p.status = 'ended' or (p.status = 'active' and not (p.signed_at is not null and p.created_by_email is not null))))
  ) into v;

  if not v_kr then
    v := public.marknad_dolj_kronor(v);
  end if;
  return v;
end;
$function$;

revoke all on function public.dokument_statistik(date, date) from public, anon;
grant execute on function public.dokument_statistik(date, date) to authenticated, service_role;
