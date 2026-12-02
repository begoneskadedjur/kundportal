-- Försäljning och marknad, fliken Översikt: offertintäkter från återkommande kunder per intäktsgrupp.
--
-- Kryssrutan "Offertintäkter från återkommande kunder" lägger till fakturor efter signerad offert till
-- kund som inte är ny (forsaljning_fakturaklass.fran_offert och inte ny_kund). Samma fakturor ligger
-- redan i någon intäktsgrupp (i dag engång återkommande). För att sidan inte ska räkna dem två gånger
-- när gruppen också är ikryssad behövs beloppet per grupp, för perioden, per månad och per vecka.
-- forsaljning_oversikt ger bara totalen (offerter.aterkommande) och fran_offert per grupp med ny kund
-- inräknad, och serie_vecka har inga offerter alls.
--
-- Bara läsning. Samma behörighet som forsaljning_oversikt.
--
-- Svar:
--   perioden: { <grupp>: belopp }                      fakturor i perioden
--   manader:  [{ manad: 'ÅÅÅÅ-MM', grupper: {...} }]   hela kalendermånader som överlappar perioden
--   veckor:   [{ vecka: 'ÅÅÅÅ-Vvv', grupper: {...} }]   ISO-veckor klippta mot perioden (som serie_vecka)
-- Bara grupper med belopp skilt från noll står med. Kronor exkl. moms, krediter negativa, avrundat.

create or replace function public.fm_offertintakter_aterkommande(p_fran date, p_till date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_man_fran date;
  v_man_till date;
  v jsonb;
begin
  if not (public.har_marknadsbehorighet() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Kräver behörigheten Marknadsansvarig' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran or p_till - p_fran > 1200 then
    raise exception 'Ogiltig period';
  end if;

  v_man_fran := date_trunc('month', p_fran)::date;
  v_man_till := (date_trunc('month', p_till) + interval '1 month - 1 day')::date;

  with k as (
    select fakturadatum, grupp, belopp
    from public.forsaljning_fakturaklass
    where fran_offert and not coalesce(ny_kund, false)
      and fakturadatum between v_man_fran and v_man_till
  ),
  per as (
    select grupp, round(sum(belopp)) as belopp
    from k where fakturadatum between p_fran and p_till
    group by grupp having round(sum(belopp)) <> 0
  ),
  man as (
    select to_char(fakturadatum, 'YYYY-MM') as manad, grupp, round(sum(belopp)) as belopp
    from k group by 1, 2 having round(sum(belopp)) <> 0
  ),
  vec as (
    select to_char(fakturadatum, 'IYYY-"V"IW') as vecka, grupp, round(sum(belopp)) as belopp
    from k where fakturadatum between p_fran and p_till
    group by 1, 2 having round(sum(belopp)) <> 0
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'perioden', coalesce((select jsonb_object_agg(grupp, belopp) from per), '{}'::jsonb),
    'manader', coalesce((
      select jsonb_agg(jsonb_build_object('manad', m.manad, 'grupper', m.grupper) order by m.manad)
      from (select manad, jsonb_object_agg(grupp, belopp) as grupper from man group by manad) m
    ), '[]'::jsonb),
    'veckor', coalesce((
      select jsonb_agg(jsonb_build_object('vecka', w.vecka, 'grupper', w.grupper) order by w.vecka)
      from (select vecka, jsonb_object_agg(grupp, belopp) as grupper from vec group by vecka) w
    ), '[]'::jsonb)
  ) into v;
  return v;
end;
$function$;

revoke all on function public.fm_offertintakter_aterkommande(date, date) from public, anon;
grant execute on function public.fm_offertintakter_aterkommande(date, date) to authenticated, service_role;

comment on function public.fm_offertintakter_aterkommande(date, date) is
  'Försäljning och marknad, Översikt: fakturor efter signerad offert till återkommande kund per intäktsgrupp (perioden, månader, veckor). Bara läsning, kräver Marknadsansvarig.';
