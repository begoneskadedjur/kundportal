-- Försäljning och marknad, steg 3: läsfunktioner för sidan. Alla returnerar jsonb och kräver
-- behörigheten Marknadsansvarig (har_marknadsbehorighet(), samma som marknad_oversikt) eller service role.
-- Returformaten beskrivs fält för fält i docs/forsaljning-marknad/datakontrakt.md.
--
--   forsaljning_oversikt(p_fran, p_till)  summor för perioden, serie per månad (hela året) och per vecka,
--                                         kundgrupper, offerter och datakällornas läge.
--   forsaljning_manader(p_fran, p_till)   månadssammanställningen med status och klassningens nivå.
--
-- forsaljning_aggregat() är en intern hjälpfunktion (ingen behörighetskontroll, därför inte körbar för
-- inloggade). Belopp är kronor exkl. moms avrundade till hela kronor, krediter negativa.

create or replace function public.forsaljning_aggregat(p_fran date, p_till date)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with k as (
    select * from public.forsaljning_fakturaklass where fakturadatum between p_fran and p_till
  ),
  gr as (
    select g.grupp, g.n
    from unnest(array['engang_ny', 'engang_aterkommande', 'engang_ramkund', 'merforsaljning', 'avtal_nytt', 'avtal_lopande', 'ovrigt'])
         with ordinality as g(grupp, n)
  ),
  ads as (
    select coalesce(sum(kostnad_sek), 0) as kostnad from public.google_ads_kampanj_dag where datum between p_fran and p_till
  ),
  pg as (
    select gr.grupp, gr.n,
           round(coalesce(sum(k.belopp), 0)) as belopp,
           count(k.dokumentnummer) filter (where not k.kredit) as antal_fakturor,
           count(k.dokumentnummer) filter (where k.kredit) as antal_krediter,
           count(distinct k.kundnummer) filter (where not k.kredit) as antal_kunder,
           round(coalesce(avg(k.belopp) filter (where not k.kredit), 0)) as snitt,
           round(coalesce(sum(k.belopp) filter (where k.kanal = 'portal'), 0)) as portal_belopp,
           count(k.dokumentnummer) filter (where k.kanal = 'portal' and not k.kredit) as portal_antal,
           round(coalesce(sum(k.belopp) filter (where k.kanal = 'fortnox'), 0)) as fortnox_belopp,
           count(k.dokumentnummer) filter (where k.kanal = 'fortnox' and not k.kredit) as fortnox_antal,
           round(coalesce(sum(k.belopp) filter (where k.sparad_forfragan), 0)) as webb_belopp,
           count(k.dokumentnummer) filter (where k.sparad_forfragan) as webb_antal,
           round(coalesce(sum(k.belopp) filter (where k.sparad_google_ads), 0)) as gads_belopp,
           count(k.dokumentnummer) filter (where k.sparad_google_ads) as gads_antal,
           round(coalesce(sum(k.belopp) filter (where k.fran_offert), 0)) as offert_belopp,
           count(k.dokumentnummer) filter (where k.fran_offert and not k.kredit) as offert_antal
    from gr left join k on k.grupp = gr.grupp
    group by gr.grupp, gr.n
  ),
  tot as (
    select round(coalesce(sum(belopp), 0)) as belopp,
           count(*) filter (where not kredit) as antal_fakturor,
           count(*) filter (where kredit) as antal_krediter,
           count(distinct kundnummer) filter (where not kredit) as unika_kunder,
           round(coalesce(avg(belopp) filter (where not kredit), 0)) as snittfaktura,
           round(coalesce(sum(belopp) filter (where grupp like 'engang%'), 0)) as engang_belopp,
           count(*) filter (where grupp like 'engang%' and not kredit) as engang_antal,
           count(distinct kundnummer) filter (where grupp like 'engang%' and not kredit) as engang_kunder,
           round(coalesce(sum(belopp) filter (where grupp in ('engang_ny', 'engang_aterkommande', 'avtal_nytt')), 0)) as annonsdrivet
    from k
  ),
  kan as (
    select c.kanal,
           round(coalesce(sum(k.belopp), 0)) as belopp,
           count(k.dokumentnummer) filter (where not k.kredit) as antal_fakturor,
           count(distinct k.kundnummer) filter (where not k.kredit) as antal_kunder,
           round(coalesce(sum(k.belopp) filter (where k.grupp like 'engang%'), 0)) as engang_belopp
    from (values ('portal'), ('fortnox')) c(kanal) left join k on k.kanal = c.kanal
    group by c.kanal
  ),
  kt as (
    select c.kundtyp,
           round(coalesce(sum(k.belopp), 0)) as belopp,
           count(k.dokumentnummer) filter (where not k.kredit) as antal_fakturor,
           count(distinct k.kundnummer) filter (where not k.kredit) as antal_kunder,
           round(coalesce(sum(k.belopp) filter (where k.grupp like 'engang%'), 0)) as engang_belopp
    from (values ('privat'), ('foretag'), ('okand')) c(kundtyp) left join k on k.kundtyp = c.kundtyp
    group by c.kundtyp
  ),
  off as (
    select c.del,
           round(coalesce(sum(k.belopp), 0)) as belopp,
           count(k.dokumentnummer) filter (where not k.kredit) as antal_fakturor,
           count(distinct k.kundnummer) filter (where not k.kredit) as antal_kunder
    from (values ('ny_kund'), ('aterkommande')) c(del)
    left join k on k.fran_offert and (case when k.ny_kund then 'ny_kund' else 'aterkommande' end) = c.del
    group by c.del
  ),
  kg as (
    select k.kundgrupp_id, cg.name as namn, cg.series_start, min(k.kundtyp) as kundtyp,
           round(sum(k.belopp)) as belopp,
           count(*) filter (where not k.kredit) as antal_fakturor,
           count(distinct k.kundnummer) filter (where not k.kredit) as antal_kunder,
           round(coalesce(sum(k.belopp) filter (where k.grupp like 'engang%'), 0)) as engang_belopp,
           round(coalesce(sum(k.belopp) filter (where k.grupp like 'avtal%'), 0)) as avtal_belopp,
           round(coalesce(sum(k.belopp) filter (where k.grupp = 'merforsaljning'), 0)) as merforsaljning_belopp
    from k left join public.customer_groups cg on cg.id = k.kundgrupp_id
    group by k.kundgrupp_id, cg.name, cg.series_start
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'belopp', tot.belopp,
    'antal_fakturor', tot.antal_fakturor,
    'antal_krediter', tot.antal_krediter,
    'unika_kunder', tot.unika_kunder,
    'snittfaktura', tot.snittfaktura,
    'grupper', (select jsonb_object_agg(pg.grupp, jsonb_build_object(
        'belopp', pg.belopp, 'antal_fakturor', pg.antal_fakturor, 'antal_krediter', pg.antal_krediter,
        'antal_kunder', pg.antal_kunder, 'snitt', pg.snitt,
        'portal', jsonb_build_object('belopp', pg.portal_belopp, 'antal_fakturor', pg.portal_antal),
        'fortnox', jsonb_build_object('belopp', pg.fortnox_belopp, 'antal_fakturor', pg.fortnox_antal),
        'sparat_webb', jsonb_build_object('belopp', pg.webb_belopp, 'antal', pg.webb_antal),
        'sparat_google_ads', jsonb_build_object('belopp', pg.gads_belopp, 'antal', pg.gads_antal),
        'fran_offert', jsonb_build_object('belopp', pg.offert_belopp, 'antal_fakturor', pg.offert_antal))
        order by pg.n) from pg),
    'engang_totalt', jsonb_build_object('belopp', tot.engang_belopp, 'antal_fakturor', tot.engang_antal, 'antal_kunder', tot.engang_kunder),
    'annonsdrivet', jsonb_build_object('belopp', tot.annonsdrivet),
    'kanal', (select jsonb_object_agg(kan.kanal, jsonb_build_object(
        'belopp', kan.belopp, 'antal_fakturor', kan.antal_fakturor, 'antal_kunder', kan.antal_kunder, 'engang_belopp', kan.engang_belopp)) from kan),
    'kundtyp', (select jsonb_object_agg(kt.kundtyp, jsonb_build_object(
        'belopp', kt.belopp, 'antal_fakturor', kt.antal_fakturor, 'antal_kunder', kt.antal_kunder, 'engang_belopp', kt.engang_belopp)) from kt),
    'sparat', jsonb_build_object(
        'webb', jsonb_build_object('belopp', round(coalesce((select sum(belopp) from k where sparad_forfragan), 0)),
                                   'antal', (select count(*) from k where sparad_forfragan)),
        'google_ads', jsonb_build_object('belopp', round(coalesce((select sum(belopp) from k where sparad_google_ads), 0)),
                                         'antal', (select count(*) from k where sparad_google_ads))),
    'offerter', jsonb_build_object(
        'belopp', round(coalesce((select sum(belopp) from k where fran_offert), 0)),
        'antal_fakturor', (select count(*) from k where fran_offert and not kredit),
        'ny_kund', (select jsonb_build_object('belopp', belopp, 'antal_fakturor', antal_fakturor, 'antal_kunder', antal_kunder) from off where del = 'ny_kund'),
        'aterkommande', (select jsonb_build_object('belopp', belopp, 'antal_fakturor', antal_fakturor, 'antal_kunder', antal_kunder) from off where del = 'aterkommande')),
    'kundgrupper', coalesce((select jsonb_agg(jsonb_build_object(
        'kundgrupp_id', kg.kundgrupp_id, 'namn', coalesce(kg.namn, 'Utan kundgrupp'), 'kundtyp', kg.kundtyp,
        'belopp', kg.belopp, 'antal_fakturor', kg.antal_fakturor, 'antal_kunder', kg.antal_kunder,
        'engang_belopp', kg.engang_belopp, 'avtal_belopp', kg.avtal_belopp, 'merforsaljning_belopp', kg.merforsaljning_belopp)
        order by kg.series_start nulls last) from kg), '[]'::jsonb),
    'annonskostnad', round(ads.kostnad),
    'kvot_annonsdrivet_per_annonskrona', case when ads.kostnad > 0 then round(tot.annonsdrivet / ads.kostnad, 2) end,
    'kvot_engang_per_annonskrona', case when ads.kostnad > 0 then round(tot.engang_belopp / ads.kostnad, 2) end
  )
  from tot, ads;
$$;

revoke all on function public.forsaljning_aggregat(date, date) from public, anon, authenticated;

-- Klassningens nivå per månad (före 2026-02-02 finns ingen Fortnox-historik)
create or replace function public.forsaljning_niva(p_manad date)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_manad < date '2026-02-01' then jsonb_build_object('niva', null,
      'text', 'Ingen Fortnox-historik före 2026-02-02. Månaden kan inte klassas.')
    when p_manad < date '2026-05-01' then jsonb_build_object('niva', 'C',
      'text', 'Engång, merförsäljning och avtal är pålitliga. Ny eller återkommande kund är opålitligt: historiken börjar 2026-02-02, så nästan alla kunder ser nya ut.')
    when p_manad < date '2026-10-01' then jsonb_build_object('niva', 'B',
      'text', 'Full klassning, men ny eller återkommande prövas bara mot historik från 2026-02-02, och sajt- och annonsdata saknas före juli.')
    else jsonb_build_object('niva', 'A', 'text', 'Full klassning.')
  end;
$$;

create or replace function public.forsaljning_oversikt(p_fran date, p_till date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_idag date := (now() at time zone 'Europe/Stockholm')::date;
  v_serie_fran date;
  v_serie_till date;
  v jsonb;
begin
  if not (public.har_marknadsbehorighet() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran or p_till - p_fran > 800 then
    raise exception 'Ogiltig period';
  end if;

  -- Månadsserien täcker hela kalenderåret (eller åren) runt perioden, fram till innevarande månad
  v_serie_fran := date_trunc('year', p_fran)::date;
  v_serie_till := greatest(
    least((date_trunc('year', p_till) + interval '1 year - 1 day')::date,
          (date_trunc('month', v_idag) + interval '1 month - 1 day')::date),
    (date_trunc('month', p_till) + interval '1 month - 1 day')::date);

  with
  gr as (
    select unnest(array['engang_ny', 'engang_aterkommande', 'engang_ramkund', 'merforsaljning', 'avtal_nytt', 'avtal_lopande', 'ovrigt']) as grupp
  ),
  man as (
    select m::date as fran, (m + interval '1 month - 1 day')::date as till
    from generate_series(date_trunc('month', v_serie_fran), date_trunc('month', v_serie_till), interval '1 month') m
  ),
  vec as (
    select greatest(w::date, p_fran) as fran, least((w + interval '6 days')::date, p_till) as till, w::date as mandag
    from generate_series(date_trunc('week', p_fran), date_trunc('week', p_till), interval '1 week') w
  ),
  ads_dag as (
    select datum, sum(kostnad_sek) as kostnad from public.google_ads_kampanj_dag
    where datum between least(v_serie_fran, p_fran) and greatest(v_serie_till, p_till) group by datum
  ),
  serie_manad as (
    select jsonb_agg(jsonb_build_object(
      'manad', to_char(man.fran, 'YYYY-MM'),
      'fran', man.fran,
      'till', man.till,
      'i_perioden', man.fran <= p_till and man.till >= p_fran,
      'belopp', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between man.fran and man.till), 0)),
      'grupper', (select jsonb_object_agg(gr.grupp, round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k
                    where k.fakturadatum between man.fran and man.till and k.grupp = gr.grupp), 0))) from gr),
      'kanal', jsonb_build_object(
        'portal', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between man.fran and man.till and k.kanal = 'portal'), 0)),
        'fortnox', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between man.fran and man.till and k.kanal = 'fortnox'), 0))),
      'annonsdrivet', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between man.fran and man.till
                        and k.grupp in ('engang_ny', 'engang_aterkommande', 'avtal_nytt')), 0)),
      'sparat_webb', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between man.fran and man.till and k.sparad_forfragan), 0)),
      'annonskostnad', round(coalesce((select sum(a.kostnad) from ads_dag a where a.datum between man.fran and man.till), 0)),
      'niva', public.forsaljning_niva(man.fran)->>'niva'
    ) order by man.fran) as j
    from man
  ),
  serie_vecka as (
    select jsonb_agg(jsonb_build_object(
      'vecka', to_char(vec.mandag, 'IYYY') || '-V' || to_char(vec.mandag, 'IW'),
      'fran', vec.fran,
      'till', vec.till,
      'hel_vecka', vec.fran = vec.mandag and vec.till = vec.mandag + 6,
      'belopp', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between vec.fran and vec.till), 0)),
      'grupper', (select jsonb_object_agg(gr.grupp, round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k
                    where k.fakturadatum between vec.fran and vec.till and k.grupp = gr.grupp), 0))) from gr),
      'kanal', jsonb_build_object(
        'portal', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between vec.fran and vec.till and k.kanal = 'portal'), 0)),
        'fortnox', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between vec.fran and vec.till and k.kanal = 'fortnox'), 0))),
      'annonsdrivet', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between vec.fran and vec.till
                        and k.grupp in ('engang_ny', 'engang_aterkommande', 'avtal_nytt')), 0)),
      'sparat_webb', round(coalesce((select sum(k.belopp) from public.forsaljning_fakturaklass k where k.fakturadatum between vec.fran and vec.till and k.sparad_forfragan), 0)),
      'annonskostnad', round(coalesce((select sum(a.kostnad) from ads_dag a where a.datum between vec.fran and vec.till), 0))
    ) order by vec.mandag) as j
    from vec
  )
  select public.forsaljning_aggregat(p_fran, p_till)
    || jsonb_build_object(
      'serie_manad', coalesce((select j from serie_manad), '[]'::jsonb),
      'serie_vecka', coalesce((select j from serie_vecka), '[]'::jsonb),
      'datakallor', jsonb_build_object(
        'spegel', (select jsonb_build_object(
            'senaste_korning', l.senaste_korning, 'senaste_lage', l.senaste_lage, 'senaste_fel', l.senaste_fel,
            'vattenstampel', l.vattenstampel,
            'antal_fakturor', (select count(*) from public.fortnox_fakturor),
            'forsta_fakturadatum', (select min(fakturadatum) from public.fortnox_fakturor),
            'senaste_fakturadatum', (select max(fakturadatum) from public.fortnox_fakturor))
          from public.fortnox_fakturaspegel_lage l where l.id = 1),
        'klassning', jsonb_build_object(
            'senaste', (select max(klassad_at) from public.forsaljning_fakturaklass),
            'antal_fakturor', (select count(*) from public.forsaljning_fakturaklass)),
        'google_ads', jsonb_build_object(
            'senaste_hamtning', (select max(hamtad_at) from public.google_ads_kampanj_dag),
            'forsta_dag', (select min(datum) from public.google_ads_kampanj_dag),
            'sista_dag', (select max(datum) from public.google_ads_kampanj_dag)),
        'fortnox_historik_fran', date '2026-02-02',
        'kundmarkningar', (select count(*) from public.forsaljning_kundmarkning)))
  into v;

  return v;
end;
$$;

revoke all on function public.forsaljning_oversikt(date, date) from public, anon;
grant execute on function public.forsaljning_oversikt(date, date) to authenticated, service_role;

create or replace function public.forsaljning_manader(p_fran date, p_till date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_idag date := (now() at time zone 'Europe/Stockholm')::date;
  v jsonb;
begin
  if not (public.har_marknadsbehorighet() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran or p_till - p_fran > 1200 then
    raise exception 'Ogiltig period';
  end if;

  select coalesce(jsonb_agg(
           public.forsaljning_aggregat(m.fran, m.till)
           || jsonb_build_object(
                'manad', to_char(m.fran, 'YYYY-MM'),
                'status', case
                  when m.till < date '2026-02-01' then 'ingen_historik'
                  when m.fran > v_idag then 'kommande'
                  when m.till >= v_idag then 'pagar'
                  else 'klar' end,
                'dagar_med_data', case when m.fran > v_idag then 0 else least(m.till, v_idag) - m.fran + 1 end)
           || jsonb_build_object('niva', public.forsaljning_niva(m.fran)->'niva', 'niva_text', public.forsaljning_niva(m.fran)->'text')
           order by m.fran), '[]'::jsonb)
    into v
  from (
    select mm::date as fran, (mm + interval '1 month - 1 day')::date as till
    from generate_series(date_trunc('month', p_fran), date_trunc('month', p_till), interval '1 month') mm
  ) m;

  return v;
end;
$$;

revoke all on function public.forsaljning_manader(date, date) from public, anon;
grant execute on function public.forsaljning_manader(date, date) to authenticated, service_role;
