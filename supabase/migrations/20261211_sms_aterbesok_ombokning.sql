-- SMS vid återbesök och ombokning (2026-12-11)
--
-- 1. sms_templates: nya texter för bokningsbekräftelsen, nya mallar för
--    återbesök och ombokning. RLS rättad: policyerna jämförde profiles.id med
--    auth.uid(), vilket inte stämmer för profiler där id <> user_id.
-- 2. sms_log: varje utskick (och stoppad dubblett) loggas av /api/send-sms med
--    service key. Interna får läsa, klienter får inte skriva.
-- 3. Historik för ombokning: AFTER UPDATE-trigger på private_cases,
--    business_cases och cases skriver en systemrad i case_comments när en
--    bokad tid flyttas.
-- 4. boka_aterbesok_tid: RevisitModal bokar återbesöket genom den här
--    funktionen. Den markerar transaktionen så att triggern skriver
--    "Återbesök bokat av ..." även när ärendet redan har status Återbesök.

-- ---------------------------------------------------------------------------
-- 1. SMS-mallar
-- ---------------------------------------------------------------------------

update public.sms_templates
   set body = 'Hej {{fornamn}}, {{tekniker}} från Begone Skadedjur kommer {{datum}} {{tidpunkt}}, ärende {{arendenummer}}. Byta tid? Ring 010 280 44 10.',
       updated_at = now()
 where slug in ('booking_first_time', 'booking_timespan');

insert into public.sms_templates (name, slug, body, description, is_active)
select 'Återbesök', 'revisit_booked',
       'Hej {{fornamn}}, {{tekniker}} från Begone Skadedjur kommer på återbesök {{datum}} {{tidpunkt}}, ärende {{arendenummer}}. Byta tid? Ring 010 280 44 10.',
       'Skickas när ett återbesök bokas (Boka återbesök)', true
 where not exists (select 1 from public.sms_templates where slug = 'revisit_booked');

insert into public.sms_templates (name, slug, body, description, is_active)
select 'Ombokning', 'rescheduled',
       'Hej {{fornamn}}, vi har flyttat besöket i ärende {{arendenummer}}. {{tekniker}} kommer {{datum}} {{tidpunkt}}. Byta tid? Ring 010 280 44 10.',
       'Skickas när tiden på ett bokat ärende ändras', true
 where not exists (select 1 from public.sms_templates where slug = 'rescheduled');

-- RLS: profiles.user_id är auth-användaren (profiles.id är inte alltid samma)
alter policy "Admins can manage sms_templates" on public.sms_templates
  using (exists (
    select 1 from public.profiles p
     where p.user_id = (select auth.uid())
       and (p.role::text = 'admin' or p.is_admin = true)
  ))
  with check (exists (
    select 1 from public.profiles p
     where p.user_id = (select auth.uid())
       and (p.role::text = 'admin' or p.is_admin = true)
  ));

alter policy "Koordinators can read sms_templates" on public.sms_templates
  using (exists (
    select 1 from public.profiles p
     where p.user_id = (select auth.uid())
       and (p.role::text in ('admin', 'koordinator') or p.is_admin = true
            or 'koordinator' = any(coalesce(p.extra_roles, '{}')))
  ));

-- ---------------------------------------------------------------------------
-- 2. sms_log
-- ---------------------------------------------------------------------------

create table if not exists public.sms_log (
  id uuid primary key default gen_random_uuid(),
  case_id uuid,
  case_kalla text check (case_kalla in ('private_cases', 'business_cases', 'cases')),
  template_slug text,
  till_nummer text not null,
  text text not null,
  skickat_av uuid references public.profiles(id) on delete set null,
  status text not null check (status in ('sent', 'failed', 'skipped_duplicate')),
  fel text,
  created_at timestamptz not null default now()
);

create index if not exists sms_log_case_idx on public.sms_log (case_id, created_at desc);

alter table public.sms_log enable row level security;

create policy "Interna kan läsa sms_log" on public.sms_log
  for select to authenticated
  using ((select public.is_internal_user()));

-- Ingen insert/update-policy: bara servern (service key) skriver.

-- ---------------------------------------------------------------------------
-- 3. Historik för ombokning
-- ---------------------------------------------------------------------------

-- "onsdag 17 december 08:00–10:00" i svensk tid, oberoende av lc_time
create or replace function public.sv_besokstid_text(p_start timestamptz, p_slut timestamptz)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  dagar text[] := array['måndag','tisdag','onsdag','torsdag','fredag','lördag','söndag'];
  manader text[] := array['januari','februari','mars','april','maj','juni','juli',
                          'augusti','september','oktober','november','december'];
  ls timestamp;
  le timestamp;
  t text;
begin
  if p_start is null then
    return 'ingen tid';
  end if;
  ls := p_start at time zone 'Europe/Stockholm';
  t := dagar[extract(isodow from ls)::int] || ' ' || extract(day from ls)::int || ' '
       || manader[extract(month from ls)::int] || ' ' || to_char(ls, 'HH24:MI');
  if p_slut is not null and p_slut > p_start then
    le := p_slut at time zone 'Europe/Stockholm';
    if le::date = ls::date then
      t := t || '–' || to_char(le, 'HH24:MI');
    else
      t := t || ' – ' || dagar[extract(isodow from le)::int] || ' ' || extract(day from le)::int || ' '
           || manader[extract(month from le)::int] || ' ' || to_char(le, 'HH24:MI');
    end if;
  end if;
  return t;
end;
$$;

create or replace function public.logga_ombokning()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_start timestamptz;
  v_old_slut timestamptz;
  v_new_start timestamptz;
  v_new_slut timestamptz;
  v_case_type text;
  v_namn text;
  v_author uuid;
  v_kalla text := coalesce(current_setting('begone.tidsandring', true), '');
  v_text text;
  v_event text;
begin
  if tg_table_name = 'cases' then
    v_old_start := old.scheduled_start; v_old_slut := old.scheduled_end;
    v_new_start := new.scheduled_start; v_new_slut := new.scheduled_end;
    v_case_type := 'contract';
  else
    v_old_start := to_jsonb(old)->>'start_date'; v_old_slut := to_jsonb(old)->>'due_date';
    v_new_start := to_jsonb(new)->>'start_date'; v_new_slut := to_jsonb(new)->>'due_date';
    v_case_type := case when tg_table_name = 'private_cases' then 'private' else 'business' end;
  end if;

  -- Bara flytt av en redan bokad tid på ett levande ärende
  if v_old_start is null then return null; end if;
  if v_old_start is not distinct from v_new_start and v_old_slut is not distinct from v_new_slut then
    return null;
  end if;
  if new.status::text in ('Avslutat', 'Borttaget') then return null; end if;

  -- Skyddat: ett fel här får aldrig stoppa själva tidsändringen
  begin
    select p.id, nullif(trim(p.display_name), '')
      into v_author, v_namn
      from profiles p
     where p.user_id = (select auth.uid())
     limit 1;

    if v_author is null then
      -- Ingen inloggad användare (cron, service key): första admin som avsändare
      select p.id into v_author
        from profiles p
       where p.is_admin = true or p.role::text = 'admin'
       order by p.created_at, p.id
       limit 1;
    end if;
    v_namn := coalesce(v_namn, 'Systemet');

    if v_author is null then
      return null;
    end if;

    if v_new_start is null then
      v_text := 'Bokad tid borttagen av ' || v_namn || ': ' || sv_besokstid_text(v_old_start, v_old_slut);
      v_event := 'rescheduled';
    elsif v_kalla = 'aterbesok'
       or (new.status::text = 'Återbesök' and old.status::text is distinct from 'Återbesök') then
      v_text := 'Återbesök bokat av ' || v_namn || ': ' || sv_besokstid_text(v_new_start, v_new_slut);
      v_event := 'rescheduled';
    else
      v_text := 'Ombokat av ' || v_namn || ': ' || sv_besokstid_text(v_old_start, v_old_slut)
                || ' till ' || sv_besokstid_text(v_new_start, v_new_slut);
      v_event := 'rescheduled';
    end if;

    insert into case_comments (
      case_id, case_type, author_id, author_name, author_role,
      content, is_system_comment, system_event_type,
      attachments, mentioned_user_ids, mentioned_roles, mentions_all
    ) values (
      new.id, v_case_type, v_author, 'System', 'admin',
      v_text, true, v_event,
      '[]'::jsonb, '{}'::uuid[], '{}'::text[], false
    );
  exception when others then
    raise warning 'logga_ombokning: kunde inte skriva systemrad för % % (%): %',
      tg_table_name, new.id, sqlstate, sqlerrm;
  end;

  return null;
end;
$$;

comment on function public.logga_ombokning() is
  'Skriver systemrad i case_comments när en bokad tid flyttas (Ombokat av / Återbesök bokat av). Fel loggas som warning och stoppar aldrig uppdateringen.';

create trigger logga_ombokning
  after update of start_date, due_date on public.private_cases
  for each row
  when (old.start_date is not null
        and (old.start_date is distinct from new.start_date or old.due_date is distinct from new.due_date))
  execute function public.logga_ombokning();

create trigger logga_ombokning
  after update of start_date, due_date on public.business_cases
  for each row
  when (old.start_date is not null
        and (old.start_date is distinct from new.start_date or old.due_date is distinct from new.due_date))
  execute function public.logga_ombokning();

create trigger logga_ombokning
  after update of scheduled_start, scheduled_end on public.cases
  for each row
  when (old.scheduled_start is not null
        and (old.scheduled_start is distinct from new.scheduled_start or old.scheduled_end is distinct from new.scheduled_end))
  execute function public.logga_ombokning();

-- ---------------------------------------------------------------------------
-- 4. Boka återbesök (RevisitModal)
-- ---------------------------------------------------------------------------
-- Security invoker: RLS gäller som vanligt för den som bokar. Funktionen sätter
-- en transaktionslokal markering så att logga_ombokning skriver "Återbesök
-- bokat av" även vid upprepade återbesök (status är då redan Återbesök och
-- skulle annars se ut som en vanlig ombokning).
create or replace function public.boka_aterbesok_tid(
  p_tabell text,
  p_id uuid,
  p_start timestamptz,
  p_slut timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_rad jsonb;
begin
  if p_tabell not in ('private_cases', 'business_cases', 'cases') then
    raise exception 'Okänd ärendetabell: %', p_tabell;
  end if;

  perform set_config('begone.tidsandring', 'aterbesok', true);

  if p_tabell = 'cases' then
    update public.cases c
       set scheduled_start = p_start, scheduled_end = p_slut, status = 'Återbesök'
     where c.id = p_id
     returning to_jsonb(c.*) into v_rad;
  else
    execute format(
      'update public.%I t set start_date = $1, due_date = $2, status = %L where t.id = $3 returning to_jsonb(t.*)',
      p_tabell, 'Återbesök')
      into v_rad
      using p_start, p_slut, p_id;
  end if;

  perform set_config('begone.tidsandring', '', true);

  if v_rad is null then
    raise exception 'Ärendet kunde inte uppdateras (saknas eller behörighet saknas)';
  end if;
  return v_rad;
end;
$$;

comment on function public.boka_aterbesok_tid(text, uuid, timestamptz, timestamptz) is
  'Bokar återbesök: ny tid + status Återbesök. Markerar transaktionen så att ombokningshistoriken skriver Återbesök bokat av.';

grant execute on function public.boka_aterbesok_tid(text, uuid, timestamptz, timestamptz) to authenticated;
