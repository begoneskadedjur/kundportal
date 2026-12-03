-- 20261203_formular_matning.sql
-- Anonym räkning av formulären på begone.se (säljprojektet docs/begone-se/salj/landningssida-rattor-2026-12,
-- steg 1). Christian 2026-12-03: formulärets steg får räknas anonymt i Begones eget system även för besökare
-- utan samtycke, utan cookies och utan personuppgifter.
--
-- Bara antal per dag. Ingen rad per besökare, inget id, ingen IP eller IP-hash, ingen user agent, inget klick-id
-- och ingen tidpunkt finare än dagen, så att ett antal inte kan knytas till en person eller till en förfrågan i
-- web_inquiries. Dimensionerna är korta koder ur fasta listor som api/formularmatning.ts kontrollerar.
-- Frånvarande dimension lagras som tom sträng (inte null), så att primärnyckeln fungerar för uppräkningen.
--
-- Skrivs bara av api/formularmatning.ts med service role via formular_matning_rakna. RLS på: ingen åtkomst för
-- anon, läsning bara för den som har marknadsbehörighet (har_marknadsbehorighet; säljare ska inte se statistik,
-- Christian 2026-12-03), ingen skrivning för inloggade.
-- Gallras efter 13 månader (en hel säsong att jämföra mot). Inga DROP-satser.

create table if not exists public.formular_matning (
  dag date not null,
  handelse text not null check (handelse in (
    'form_visning', 'form_start', 'form_step', 'form_error', 'form_submit', 'form_submit_ok',
    'form_submit_fail', 'form_abandon', 'tel_click'
  )),
  sida text not null check (char_length(sida) between 1 and 200),
  steg text not null default '' check (steg in ('', '1', '1b', '2', '3')),
  falt text not null default '' check (char_length(falt) <= 30),
  plats text not null default '' check (char_length(plats) <= 30),
  form_plats text not null default '' check (form_plats in ('', 'hero', 'avslut', 'sida')),
  fel text not null default '' check (fel in ('', 'nat', 'server', 'validering', 'for_manga')),
  enhet text not null default '' check (enhet in ('', 'mobil', 'dator')),
  antal integer not null default 0 check (antal >= 0),
  primary key (dag, handelse, sida, steg, falt, plats, form_plats, fel, enhet)
);

create index if not exists formular_matning_sida_dag_idx on public.formular_matning (sida, dag);

comment on table public.formular_matning is 'Anonym räkning av formulären och telefonklicken på begone.se: antal per dag och dimension, utan id, IP, user agent eller klick-id. Skrivs bara av api/formularmatning.ts (service role). Gallras efter 13 månader.';
comment on column public.formular_matning.handelse is 'form_visning (sida med formulär laddad), form_start (första klick eller ändring), form_step (steg nått första gången), form_error (felmeddelande i fältet, aldrig värdet), form_submit (skicka med godkända fält), form_submit_ok (sparad), form_submit_fail (nätfel eller nej från kundportalen), form_abandon (sidan lämnad eller dold efter start utan sparad förfrågan), tel_click (klick på telefonnumret).';
comment on column public.formular_matning.sida is 'Sökvägen utan frågesträng och ankare.';
comment on column public.formular_matning.form_plats is 'Var formuläret står: hero, avslut (kopian längst ned i mall 2) eller sida (prisförslaget, kontakt).';
comment on column public.formular_matning.plats is 'tel_click: header, bottenrad, hero, faq, avslut, formular, film, sidfot eller ovrigt.';
comment on column public.formular_matning.enhet is 'Sidans läge: mobil (under 1 024 px, där heron saknar sidospalt) eller dator.';

alter table public.formular_matning enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'formular_matning' and policyname = 'formular_matning_select_staff'
  ) then
    create policy formular_matning_select_staff on public.formular_matning
      for select to authenticated
      using (public.har_marknadsbehorighet());
  end if;
end $$;

revoke all on public.formular_matning from anon;
revoke insert, update, delete, truncate on public.formular_matning from authenticated;

-- Räknar upp en händelse med ett. Dagen sätts här, i svensk tid, aldrig av webbläsaren.
create or replace function public.formular_matning_rakna(
  p_handelse text,
  p_sida text,
  p_steg text default '',
  p_falt text default '',
  p_plats text default '',
  p_form_plats text default '',
  p_fel text default '',
  p_enhet text default ''
) returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.formular_matning as m (dag, handelse, sida, steg, falt, plats, form_plats, fel, enhet, antal)
  values (
    (now() at time zone 'Europe/Stockholm')::date,
    p_handelse, p_sida,
    coalesce(p_steg, ''), coalesce(p_falt, ''), coalesce(p_plats, ''),
    coalesce(p_form_plats, ''), coalesce(p_fel, ''), coalesce(p_enhet, ''),
    1
  )
  on conflict (dag, handelse, sida, steg, falt, plats, form_plats, fel, enhet)
  do update set antal = m.antal + 1;
$$;

revoke all on function public.formular_matning_rakna(text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.formular_matning_rakna(text, text, text, text, text, text, text, text) to service_role;

-- Gallring: antal äldre än 13 månader raderas varje natt 03:25 UTC.
select cron.schedule(
  'gallra-formular-matning',
  '25 3 * * *',
  $$delete from public.formular_matning where dag < (now() at time zone 'Europe/Stockholm')::date - interval '13 months'$$
);
