-- 20261203_fm_formular_matning.sql
-- Försäljning och marknad, fliken Förfrågningar: läsfunktion för räkningen av formulären på begone.se
-- (tabellen formular_matning, 20261203_formular_matning.sql). Christian godkände vyn 2026-12-03.
-- Bara läsning, inga tabeller ändras, inga DROP-satser.
--
--   fm_formular_matning(p_fran, p_till)  antalen i perioden summerade i databasen (aldrig rådata till klienten):
--     forsta_dag, sista_dag  första och senaste dag med något räknat i hela tabellen (null när tabellen är tom).
--     sidor   en rad per sida och enhet (mobil, dator eller tom sträng när enheten saknas):
--             visningar (form_visning), starter (form_start), steg_1b, steg_2, steg_3 (form_step),
--             skickade (form_submit), sparade (form_submit_ok), misslyckade (form_submit_fail),
--             avbrott (form_abandon), felmeddelanden (form_error) och telefonklick (tel_click).
--     detalj  en rad per sida, enhet, händelse och nyckel för vyns detaljdel:
--             form_error per fält, form_submit_fail per feltyp, tel_click per plats, form_abandon per steg
--             och form_start per formulärets plats (hero, avslut, sida).
--
-- Behörighet: admin och koordinator (fliken Förfrågningar visas för dem), inte säljare (Christian 2026-12-03:
-- säljaren ska inte se försäljning och statistik). is_web_inquiry_staff() släpper in säljare och
-- har_marknadsbehorighet() kräver Marknadsansvarig, som fliken Förfrågningar inte kräver. Inget befintligt
-- hjälpfunktionsmönster täcker exakt admin och koordinator för en aktiv användare, så kontrollen skrivs direkt
-- mot profiles: aktiv (is_active inte false) och role admin eller koordinator, is_admin, is_koordinator eller
-- extra_roles med admin eller koordinator. Service role släpps in för skript.
-- Security definer: tabellens RLS släpper bara in Marknadsansvarig, så funktionen läser förbi den efter
-- kontrollen ovan.

create or replace function public.fm_formular_matning(p_fran date, p_till date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if not (
    coalesce(auth.role(), '') = 'service_role'
    or exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid()
        and coalesce(p.is_active, true)
        and (
          p.role::text in ('admin', 'koordinator')
          or coalesce(p.is_admin, false)
          or coalesce(p.is_koordinator, false)
          or coalesce(p.extra_roles, '{}'::text[]) && array['admin', 'koordinator']::text[]
        )
    )
  ) then
    raise exception 'Kräver admin eller koordinator' using errcode = '42501';
  end if;
  if p_fran is null or p_till is null or p_till < p_fran then
    raise exception 'Ogiltig period';
  end if;

  with urval as (
    select * from public.formular_matning m where m.dag between p_fran and p_till
  ),
  sidor as (
    select
      u.sida,
      u.enhet,
      sum(u.antal) filter (where u.handelse = 'form_visning')::int as visningar,
      sum(u.antal) filter (where u.handelse = 'form_start')::int as starter,
      sum(u.antal) filter (where u.handelse = 'form_step' and u.steg = '1b')::int as steg_1b,
      sum(u.antal) filter (where u.handelse = 'form_step' and u.steg = '2')::int as steg_2,
      sum(u.antal) filter (where u.handelse = 'form_step' and u.steg = '3')::int as steg_3,
      sum(u.antal) filter (where u.handelse = 'form_submit')::int as skickade,
      sum(u.antal) filter (where u.handelse = 'form_submit_ok')::int as sparade,
      sum(u.antal) filter (where u.handelse = 'form_submit_fail')::int as misslyckade,
      sum(u.antal) filter (where u.handelse = 'form_abandon')::int as avbrott,
      sum(u.antal) filter (where u.handelse = 'form_error')::int as felmeddelanden,
      sum(u.antal) filter (where u.handelse = 'tel_click')::int as telefonklick
    from urval u
    group by u.sida, u.enhet
  ),
  detalj as (
    select
      u.sida,
      u.enhet,
      u.handelse,
      case u.handelse
        when 'form_error' then u.falt
        when 'form_submit_fail' then u.fel
        when 'tel_click' then u.plats
        when 'form_abandon' then u.steg
        when 'form_start' then u.form_plats
      end as nyckel,
      sum(u.antal)::int as antal
    from urval u
    where u.handelse in ('form_error', 'form_submit_fail', 'tel_click', 'form_abandon', 'form_start')
    group by 1, 2, 3, 4
  )
  select jsonb_build_object(
    'forsta_dag', (select min(m.dag) from public.formular_matning m),
    'sista_dag', (select max(m.dag) from public.formular_matning m),
    'sidor', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sida', s.sida, 'enhet', s.enhet,
        'visningar', coalesce(s.visningar, 0), 'starter', coalesce(s.starter, 0),
        'steg_1b', coalesce(s.steg_1b, 0), 'steg_2', coalesce(s.steg_2, 0), 'steg_3', coalesce(s.steg_3, 0),
        'skickade', coalesce(s.skickade, 0), 'sparade', coalesce(s.sparade, 0),
        'misslyckade', coalesce(s.misslyckade, 0), 'avbrott', coalesce(s.avbrott, 0),
        'felmeddelanden', coalesce(s.felmeddelanden, 0), 'telefonklick', coalesce(s.telefonklick, 0)
      ) order by s.sida, s.enhet)
      from sidor s
    ), '[]'::jsonb),
    'detalj', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sida', d.sida, 'enhet', d.enhet, 'handelse', d.handelse, 'nyckel', coalesce(d.nyckel, ''), 'antal', d.antal
      ) order by d.sida, d.handelse, d.antal desc)
      from detalj d
    ), '[]'::jsonb)
  ) into v;

  return v;
end;
$$;

comment on function public.fm_formular_matning(date, date) is 'Försäljning och marknad, fliken Förfrågningar: räkningen av formulären på begone.se per sida och enhet i perioden, summerad. Admin och koordinator (inte säljare) eller service role.';

revoke all on function public.fm_formular_matning(date, date) from public, anon;
grant execute on function public.fm_formular_matning(date, date) to authenticated, service_role;
