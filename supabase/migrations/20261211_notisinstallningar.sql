-- Notisinställningar (beslut 2026-12-11)
--
-- Admin aktiverar varje notistyp per roll, med undantag per person.
-- En aktiv notis visas alltid i klockan. Varje person väljer själv om den
-- också vill ha e-post. E-post köas på notisraden (email_status = 'pending')
-- och skickas av api/cron/send-notification-emails.ts, så samma väg fungerar
-- för notiser från klienten, servern och databastriggers.
--
-- Två sorters mottagare:
--   berord: mottagaren bestäms av händelsen (den som nämns, ansvarig för
--           dokumentet, fakturagodkännare...). Rollvalet avgör bara om
--           notisen är på för personen.
--   roll:   mottagarna ÄR de som har typen aktiv (ny buggrapport till admin,
--           kundkommentar till koordinator). Hämtas med notis_mottagare().
--
-- Upphandlingsportalen har egen klocka och egna val och ligger utanför.

-- 1. Katalog ------------------------------------------------------------

create table if not exists public.notification_types (
  key text primary key,
  kategori text not null,
  etikett text not null,
  beskrivning text,
  mottagare text not null check (mottagare in ('berord', 'roll')),
  mottagare_text text,
  epost_mojlig boolean not null default true,
  epost_standard boolean not null default false,
  ordning int not null default 0
);

create table if not exists public.notification_type_roles (
  type_key text not null references public.notification_types(key) on delete cascade,
  role text not null check (role in ('admin', 'koordinator', 'technician', 'säljare')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  primary key (type_key, role)
);

create table if not exists public.notification_user_overrides (
  type_key text not null references public.notification_types(key) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  primary key (type_key, user_id)
);

create table if not exists public.notification_user_prefs (
  user_id uuid not null references public.profiles(id) on delete cascade,
  type_key text not null references public.notification_types(key) on delete cascade,
  email_enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, type_key)
);

alter table public.notification_types enable row level security;
alter table public.notification_type_roles enable row level security;
alter table public.notification_user_overrides enable row level security;
alter table public.notification_user_prefs enable row level security;

create policy notification_types_las on public.notification_types
  for select to authenticated using ((select public.is_internal_user()));

create policy notification_type_roles_las on public.notification_type_roles
  for select to authenticated using ((select public.is_internal_user()));
create policy notification_type_roles_admin on public.notification_type_roles
  for all to authenticated
  using ((select public.is_admin_user())) with check ((select public.is_admin_user()));

create policy notification_user_overrides_las on public.notification_user_overrides
  for select to authenticated using ((select public.is_internal_user()));
create policy notification_user_overrides_admin on public.notification_user_overrides
  for all to authenticated
  using ((select public.is_admin_user())) with check ((select public.is_admin_user()));

create policy notification_user_prefs_egna on public.notification_user_prefs
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notification_user_prefs_admin_las on public.notification_user_prefs
  for select to authenticated using ((select public.is_admin_user()));

-- 2. Notisraden får typ och e-postkö ---------------------------------------

alter table public.notifications
  add column if not exists type text references public.notification_types(key) on delete set null,
  add column if not exists email_status text check (email_status in ('pending', 'sent', 'failed', 'skipped')),
  add column if not exists email_attempts int not null default 0,
  add column if not exists email_sent_at timestamptz,
  add column if not exists email_error text;

create index if not exists notifications_email_pending_idx
  on public.notifications (created_at) where email_status = 'pending';

-- Klockan prenumererar på INSERT men tabellen låg inte i publikationen
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- 3. Funktioner ----------------------------------------------------------

-- Personens alla roller: roll, extra roller och de äldre flaggorna
create or replace function public.notis_roller(p_profile_id uuid)
returns text[]
language sql stable security definer set search_path to ''
as $$
  select coalesce((
    select array_remove(
             array[p.role::text]
             || coalesce(p.extra_roles::text[], '{}')
             || case when p.is_admin then array['admin'] else '{}'::text[] end
             || case when p.is_koordinator then array['koordinator'] else '{}'::text[] end,
             null)
      from public.profiles p
     where p.id = p_profile_id
       and p.role::text in ('admin', 'koordinator', 'technician', 'säljare')
       and coalesce(p.is_active, true)
  ), '{}'::text[]);
$$;

-- Är typen aktiv för personen? Undantag per person går före rollen.
-- Okänd eller saknad typ räknas som aktiv, så gamla notiser fortsätter fungera.
create or replace function public.notis_aktiv(p_type text, p_profile_id uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_override boolean;
begin
  if p_type is null or not exists (select 1 from public.notification_types where key = p_type) then
    return true;
  end if;

  select o.enabled into v_override
    from public.notification_user_overrides o
   where o.type_key = p_type and o.user_id = p_profile_id;
  if v_override is not null then
    return v_override;
  end if;

  return exists (
    select 1 from public.notification_type_roles r
     where r.type_key = p_type and r.enabled
       and r.role = any (public.notis_roller(p_profile_id))
  );
end $$;

-- Vill personen ha e-post för typen? Kräver att typen är aktiv.
create or replace function public.notis_vill_epost(p_type text, p_profile_id uuid)
returns boolean
language sql stable security definer set search_path to ''
as $$
  select coalesce((
    select t.epost_mojlig
           and public.notis_aktiv(p_type, p_profile_id)
           and coalesce(
                 (select pr.email_enabled from public.notification_user_prefs pr
                   where pr.user_id = p_profile_id and pr.type_key = p_type),
                 t.epost_standard)
      from public.notification_types t
     where t.key = p_type
  ), false);
$$;

-- Alla som har en rolltyp aktiv (för mottagare = 'roll')
create or replace function public.notis_mottagare(p_type text)
returns setof uuid
language sql stable security definer set search_path to ''
as $$
  select p.id
    from public.profiles p
   where p.role::text in ('admin', 'koordinator', 'technician', 'säljare')
     and coalesce(p.is_active, true)
     and exists (select 1 from public.notification_types t where t.key = p_type)
     and public.notis_aktiv(p_type, p.id);
$$;

-- Intern: skapar notisen om typen är aktiv och köar e-post om personen vill.
-- p_epost = false när händelsen redan skickar ett eget mejl (bokningar).
-- Bara för andra databasfunktioner och servern (service role).
create or replace function public.notis_skapa(
  p_type text,
  p_recipient_id uuid,
  p_title text,
  p_preview text default null,
  p_case_id uuid default null,
  p_case_type text default null,
  p_case_title text default null,
  p_sender_id uuid default null,
  p_sender_name text default null,
  p_source_comment_id uuid default null,
  p_epost boolean default true
)
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  v_id uuid;
begin
  if p_recipient_id is null or not public.notis_aktiv(p_type, p_recipient_id) then
    return null;
  end if;

  insert into public.notifications (
    recipient_id, type, title, preview, case_id, case_type, case_title,
    sender_id, sender_name, source_comment_id, email_status
  ) values (
    p_recipient_id, p_type, p_title, p_preview, p_case_id, p_case_type, p_case_title,
    p_sender_id, p_sender_name, p_source_comment_id,
    case when p_epost and public.notis_vill_epost(p_type, p_recipient_id) then 'pending' end
  )
  returning id into v_id;

  return v_id;
end $$;

revoke all on function public.notis_skapa(text, uuid, text, text, uuid, text, text, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.notis_skapa(text, uuid, text, text, uuid, text, text, uuid, text, uuid, boolean) to service_role;

-- Från appen: samma sak, men bara för interna användare och interna mottagare
create or replace function public.skapa_notis(
  p_type text,
  p_recipient_id uuid,
  p_title text,
  p_preview text default null,
  p_case_id uuid default null,
  p_case_type text default null,
  p_case_title text default null,
  p_source_comment_id uuid default null
)
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  v_sender public.profiles%rowtype;
begin
  if not public.is_internal_user() then
    raise exception 'Bara personal kan skapa notiser';
  end if;
  if not public.ar_intern_profil(p_recipient_id) then
    return null;
  end if;

  select * into v_sender from public.profiles where user_id = auth.uid() limit 1;

  return public.notis_skapa(
    p_type, p_recipient_id, p_title, p_preview, p_case_id, p_case_type, p_case_title,
    v_sender.id, coalesce(v_sender.display_name, v_sender.email), p_source_comment_id, true
  );
end $$;

revoke all on function public.skapa_notis(text, uuid, text, text, uuid, text, text, uuid) from public, anon;
grant execute on function public.skapa_notis(text, uuid, text, text, uuid, text, text, uuid) to authenticated;

-- Mitt konto: typer som är aktiva för mig, med mitt e-postval
create or replace function public.mina_notisinstallningar()
returns table (
  key text, kategori text, etikett text, beskrivning text,
  epost_mojlig boolean, epost boolean, ordning int
)
language sql stable security definer set search_path to ''
as $$
  select t.key, t.kategori, t.etikett, t.beskrivning, t.epost_mojlig,
         public.notis_vill_epost(t.key, me.id), t.ordning
    from public.notification_types t
    cross join lateral (select p.id from public.profiles p where p.user_id = auth.uid() limit 1) me
   where public.notis_aktiv(t.key, me.id)
   order by t.ordning;
$$;

grant execute on function public.notis_roller(uuid) to authenticated;
grant execute on function public.notis_aktiv(text, uuid) to authenticated;
grant execute on function public.notis_mottagare(text) to authenticated;
grant execute on function public.mina_notisinstallningar() to authenticated;

-- 4. Katalogens innehåll ----------------------------------------------------

insert into public.notification_types
  (key, kategori, etikett, beskrivning, mottagare, mottagare_text, epost_standard, ordning)
values
  ('mention', 'Ärenden och tickets', 'Någon nämner dig', 'Någon nämner dig eller din roll i en kommentar eller ticket.', 'berord', 'Den som nämns', false, 10),
  ('web_inquiry_new', 'Ärenden och tickets', 'Ny webbförfrågan', 'En kund har skickat en förfrågan via begone.se.', 'roll', 'Alla med rollen påslagen', false, 20),
  ('incident_new', 'Ärenden och tickets', 'Nytt tillbud, ny avvikelse eller olycka', 'Någon har rapporterat ett tillbud, en avvikelse eller en olycka.', 'berord', 'Incidentmottagarna för typen', true, 30),
  ('bug_report_new', 'Ärenden och tickets', 'Ny buggrapport', 'Någon har rapporterat ett fel i portalen.', 'roll', 'Alla med rollen påslagen', false, 40),
  ('bug_report_updated', 'Ärenden och tickets', 'Din buggrapport har uppdaterats', 'Status eller svar på en buggrapport du skickat har ändrats.', 'berord', 'Den som rapporterade', false, 50),

  ('document_signed', 'Offerter och avtal', 'Din offert eller ditt avtal är signerat', 'Kunden har signerat en offert eller ett avtal som du är ansvarig för.', 'berord', 'Ansvarig för dokumentet', false, 110),
  ('document_customer_comment', 'Offerter och avtal', 'Kunden kommenterade ett dokument', 'Kunden har skrivit en kommentar i Oneflow på en offert eller ett avtal.', 'roll', 'Alla med rollen påslagen', false, 120),
  ('document_reminder', 'Offerter och avtal', 'Påminnelse om osignerat dokument', 'Ett dokument du skickat är fortfarande inte signerat.', 'berord', 'Ansvarig för dokumentet', false, 130),
  ('contract_signed_approvers', 'Offerter och avtal', 'Nytt avtal signerat eller upplagt', 'Ett avtal har signerats eller lagts upp automatiskt och ska kontrolleras.', 'berord', 'Fakturagodkännare', false, 140),
  ('oneflow_event_ignored', 'Offerter och avtal', 'Oneflow-ändring på signerat avtal ignorerades', 'Oneflow skickade en ändring på ett avtal som redan är signerat.', 'roll', 'Alla med rollen påslagen', false, 150),
  ('discount_request', 'Offerter och avtal', 'Rabatt väntar på godkännande', 'En offert eller ett avtal har en rabatt som behöver godkännas.', 'berord', 'Rabattgodkännare', false, 160),
  ('discount_decision', 'Offerter och avtal', 'Beslut om rabatt', 'En rabatt du begärt har godkänts eller avslagits.', 'berord', 'Den som begärde rabatten', false, 170),

  ('contract_map_todo', 'Avtalskarta och fakturering', 'Att göra på avtalskartan', 'Det finns saker att göra eller tillägg att besluta på en kunds avtalskarta.', 'berord', 'Fakturagodkännare', false, 210),
  ('station_type_changed', 'Avtalskarta och fakturering', 'Tilläggsstation bytte typ', 'En tekniker har bytt typ på en tilläggsstation.', 'berord', 'Fakturagodkännare', false, 220),
  ('payment_block', 'Avtalskarta och fakturering', 'Betalningsspärr satt eller hävd', 'En kund har fått en betalningsspärr eller fått den hävd.', 'berord', 'Fakturagodkännare eller kundansvarig', false, 230),

  ('lead_tip_update', 'Leads', 'Nytt om en lead du tipsat om', 'Det har hänt något med en lead som du tipsade om.', 'berord', 'Den som tipsade', false, 310),

  ('booking_assigned', 'Bokningar', 'Du har bokats på ett besök', 'Ett ärende eller en kontroll har bokats in på dig.', 'berord', 'Bokad tekniker', false, 410),
  ('booking_rescheduled', 'Bokningar', 'Ditt besök har flyttats', 'Tiden för ett av dina besök har ändrats.', 'berord', 'Bokad tekniker', false, 420),
  ('booking_unassigned', 'Bokningar', 'Du har tagits bort från ett besök', 'Ett besök du var bokad på har flyttats till någon annan eller avbokats.', 'berord', 'Bokad tekniker', false, 430)
on conflict (key) do nothing;

-- Rollval som speglar dagens beteende: berörda typer på för alla roller,
-- rolltyper bara för rollen som får dem idag.
insert into public.notification_type_roles (type_key, role, enabled)
select t.key, r.role,
       case
         when t.mottagare = 'berord' then true
         when t.key = 'web_inquiry_new' then r.role = 'koordinator'
         when t.key = 'document_customer_comment' then r.role = 'koordinator'
         when t.key in ('bug_report_new', 'oneflow_event_ignored') then r.role = 'admin'
         else false
       end
  from public.notification_types t
 cross join (values ('admin'), ('koordinator'), ('technician'), ('säljare')) r(role)
on conflict (type_key, role) do nothing;

-- Ny buggrapport gick hittills bara till Christian (BUG_ADMIN_ID i
-- bugReportService.ts). Övriga med adminroll får undantag av.
insert into public.notification_user_overrides (type_key, user_id, enabled)
select 'bug_report_new', p.id, false
  from public.profiles p
 where p.id <> '4ef86aa9-8f9f-4602-a4fd-967d0424697a'
   and 'admin' = any (public.notis_roller(p.id))
on conflict (type_key, user_id) do nothing;

-- Webbförfrågan gick hittills bara till role = 'koordinator', inte till
-- admins med koordinator som extra roll.
insert into public.notification_user_overrides (type_key, user_id, enabled)
select 'web_inquiry_new', p.id, false
  from public.profiles p
 where p.role::text <> 'koordinator'
   and 'koordinator' = any (public.notis_roller(p.id))
on conflict (type_key, user_id) do nothing;

-- 5. Typ på befintliga notiser (upphandling lämnas utan typ) ----------------

update public.notifications set type = case
    when case_type = 'web_inquiry' then 'web_inquiry_new'
    when title like '% nämnde dig%' then 'mention'
    when title like 'Ny buggrapport%' then 'bug_report_new'
    when title like 'Din buggrapport%' then 'bug_report_updated'
    when title ilike '%tillbud%' or title ilike '%avvikelse%' or title ilike '%olycka%' then 'incident_new'
    when title like 'Nytt avtal signerat%' or title like 'Avtal upplagt automatiskt%' then 'contract_signed_approvers'
    when title like '%att göra på avtalskartan%' or title like 'Tillägg att besluta%' then 'contract_map_todo'
    when title like 'Tilläggsstation bytte typ%' then 'station_type_changed'
    when title like 'Betalningsspärr%' then 'payment_block'
    when title ilike '%rabatt%' and (title ilike '%godkänd%' or title ilike '%avslag%' or title ilike '%beslut%') then 'discount_decision'
    when title ilike '%rabatt%' then 'discount_request'
  end
 where type is null and coalesce(case_type, '') <> 'procurement';

-- 6. Rättning samma dag: skapa_notis följer INSERT-policyn (intern mottagare
-- räcker), så att kunder kan skicka buggrapport. Avsändare = inloggad profil.
create or replace function public.skapa_notis(
  p_type text,
  p_recipient_id uuid,
  p_title text,
  p_preview text default null,
  p_case_id uuid default null,
  p_case_type text default null,
  p_case_title text default null,
  p_source_comment_id uuid default null
)
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  v_sender public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Inte inloggad';
  end if;
  if not public.ar_intern_profil(p_recipient_id) then
    return null;
  end if;

  select * into v_sender from public.profiles where user_id = auth.uid() limit 1;

  return public.notis_skapa(
    p_type, p_recipient_id, p_title, p_preview, p_case_id, p_case_type, p_case_title,
    v_sender.id, coalesce(v_sender.display_name, v_sender.email), p_source_comment_id, true
  );
end $$;

-- 7. Rättning samma dag: inställningarna gäller personal, kunder får notiser
-- som förut. skapa_notis följer INSERT-policyn exakt (intern avsändare ELLER
-- intern mottagare). Ersätter versionerna ovan.
create or replace function public.notis_aktiv(p_type text, p_profile_id uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_override boolean;
begin
  if p_type is null or not exists (select 1 from public.notification_types where key = p_type) then
    return true;
  end if;
  if not public.ar_intern_profil(p_profile_id) then
    return true;
  end if;

  select o.enabled into v_override
    from public.notification_user_overrides o
   where o.type_key = p_type and o.user_id = p_profile_id;
  if v_override is not null then
    return v_override;
  end if;

  return exists (
    select 1 from public.notification_type_roles r
     where r.type_key = p_type and r.enabled
       and r.role = any (public.notis_roller(p_profile_id))
  );
end $$;

create or replace function public.skapa_notis(
  p_type text,
  p_recipient_id uuid,
  p_title text,
  p_preview text default null,
  p_case_id uuid default null,
  p_case_type text default null,
  p_case_title text default null,
  p_source_comment_id uuid default null
)
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  v_sender public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Inte inloggad';
  end if;
  if not (public.is_internal_user() or public.ar_intern_profil(p_recipient_id)) then
    return null;
  end if;

  select * into v_sender from public.profiles where user_id = auth.uid() limit 1;

  return public.notis_skapa(
    p_type, p_recipient_id, p_title, p_preview, p_case_id, p_case_type, p_case_title,
    v_sender.id, coalesce(v_sender.display_name, v_sender.email), p_source_comment_id, true
  );
end $$;

-- 8. Etapp 3: bokningar i klockan, övriga notisskapare via notis_skapa -----

-- 8a. Bokningar. Teknikerns profil får alltid en klocknotis (om typen är aktiv)
-- och bokningsmejlet köas när personen valt e-post för typen på Mitt konto.
-- Mejlet har egen mall och egen kö (technician_booking_notifications) som
-- slår ihop återkommande scheman, så klocknotisen köar ingen e-post (p_epost = false).
--
-- Återkommande scheman skapar ett ärende i taget och kopplar kontrollrundan
-- (recurring_schedule_id) först EFTER att ärendet sparats, så triggern kan inte
-- se att ärendet hör till ett schema. Därför slås klocknotiserna ihop i stället:
-- en oläst bokningsnotis av samma typ för samma kund som skapats eller uppdaterats
-- de senaste 10 minuterna uppdateras ("Nya bokningar: 12 besök hos X") i stället
-- för att en ny skapas. Gäller avtalsärenden och kontrollrundor, där kunden är känd.
create or replace function public.queue_technician_notification(
  p_technician_id uuid, p_event text, p_role text, p_case_table text, p_case_id uuid,
  p_case_number text, p_title text, p_customer text,
  p_start timestamp with time zone, p_end timestamp with time zone, p_address text
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_notify boolean;
  v_profile uuid;
  v_typ text;
  v_case_type text;
  v_case_id uuid;
  v_namn text;
  v_tid text;
  v_preview text;
  v_bef_id uuid;
  v_bef_titel text;
  v_antal int;
begin
  if p_technician_id is null then return; end if;
  if not exists (select 1 from technicians where id = p_technician_id and is_active = true) then
    return;
  end if;

  v_typ := case p_event
             when 'assigned' then 'booking_assigned'
             when 'rescheduled' then 'booking_rescheduled'
             when 'unassigned' then 'booking_unassigned'
           end;

  select p.id into v_profile
    from profiles p
   where p.technician_id = p_technician_id
   order by coalesce(p.is_active, true) desc
   limit 1;

  if v_profile is null or v_typ is null then
    -- Ingen inloggning: gamla valen på teknikern gäller
    select case p_event
             when 'assigned' then notify_on_booking
             when 'unassigned' then notify_on_unassignment
             when 'rescheduled' then notify_on_reschedule
           end
      into v_notify
      from technicians
     where id = p_technician_id;
  else
    v_notify := notis_vill_epost(v_typ, v_profile);

    -- Klocknotisen får aldrig stoppa bokningen
    begin
      if notis_aktiv(v_typ, v_profile) then
        v_case_type := case p_case_table
                         when 'private_cases' then 'private'
                         when 'business_cases' then 'business'
                         when 'cases' then 'contract'
                       end;
        v_case_id := case when v_case_type is null then null else p_case_id end;
        v_namn := coalesce(nullif(p_case_number, ''), nullif(p_title, ''), 'besök');
        v_tid := coalesce(to_char(p_start at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'), 'tid ej satt');

        if p_customer is not null and p_case_table in ('cases', 'station_inspection_sessions') then
          select n.id, n.title into v_bef_id, v_bef_titel
            from notifications n
           where n.recipient_id = v_profile
             and n.type = v_typ
             and not n.is_read
             and n.sender_name = 'Schemat'
             and n.case_title = p_customer
             and n.created_at > now() - interval '10 minutes'
           order by n.created_at desc
           limit 1
           for update;
        end if;

        if v_bef_id is not null then
          v_antal := coalesce(substring(v_bef_titel from '(\d+) besök hos')::int, 1) + 1;
          update notifications
             set title = case v_typ
                           when 'booking_assigned' then 'Nya bokningar: ' || v_antal || ' besök hos ' || p_customer
                           when 'booking_rescheduled' then 'Ombokade: ' || v_antal || ' besök hos ' || p_customer
                           else 'Borttagen från ' || v_antal || ' besök hos ' || p_customer
                         end,
                 preview = 'Senast: ' || v_tid || '. Alla tillfällen finns i ditt schema.',
                 case_id = null,
                 created_at = now()
           where id = v_bef_id;
        else
          v_preview := concat_ws(' · ',
                         v_tid,
                         nullif(p_customer, ''),
                         nullif(p_address, ''),
                         case when coalesce(p_role, 'Primär') <> 'Primär' then 'Roll: ' || p_role end);
          perform notis_skapa(
            v_typ, v_profile,
            case v_typ
              when 'booking_assigned' then 'Ny bokning: ' || v_namn
              when 'booking_rescheduled' then 'Ombokat: ' || v_namn
              else 'Borttagen från besök: ' || v_namn
            end,
            v_preview, v_case_id, v_case_type, coalesce(p_customer, p_title),
            v_profile, 'Schemat', null, false
          );
        end if;
      end if;
    exception when others then
      raise warning 'Bokningsnotisen kunde inte skapas för tekniker %: %', p_technician_id, sqlerrm;
    end;
  end if;

  if coalesce(v_notify, false) then
    insert into technician_booking_notifications
      (technician_id, event_type, role, case_table, case_id, case_number, case_title, customer_name, scheduled_start, scheduled_end, address)
    values
      (p_technician_id, p_event, p_role, p_case_table, p_case_id, p_case_number, p_title, p_customer, p_start, p_end, p_address);
  end if;
end $function$;

-- Anropas bara av bokningstriggrarna (som kör som ägaren)
revoke all on function public.queue_technician_notification(uuid, text, text, text, uuid, text, text, text, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.queue_technician_notification(uuid, text, text, text, uuid, text, text, text, timestamptz, timestamptz, text) to service_role;

-- 8b. Dagens bokningsmejlval (technicians.notify_on_*) förs över till Mitt konto
insert into public.notification_user_prefs (user_id, type_key, email_enabled, updated_at)
select p.id, v.type_key, v.email_enabled, now()
  from public.profiles p
  join public.technicians t on t.id = p.technician_id
 cross join lateral (values
   ('booking_assigned', coalesce(t.notify_on_booking, false)),
   ('booking_rescheduled', coalesce(t.notify_on_reschedule, false)),
   ('booking_unassigned', coalesce(t.notify_on_unassignment, false))
 ) v(type_key, email_enabled)
on conflict (user_id, type_key) do update
  set email_enabled = excluded.email_enabled, updated_at = excluded.updated_at;

-- 8c. Admin får ändra andras e-postval (knappen Mailnotiser på teknikerkortet)
create policy notification_user_prefs_admin_skriv on public.notification_user_prefs
  for all to authenticated
  using ((select public.is_admin_user())) with check ((select public.is_admin_user()));

-- 8d. Betalningsspärr
create or replace function public.payment_block_notify(p_customer_id uuid, p_title text, p_preview text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_name text;
  v_am text;
  p record;
begin
  select company_name, lower(nullif(trim(account_manager_email), '')) into v_name, v_am
    from public.customers where id = p_customer_id;
  for p in
    select distinct pr.id from public.profiles pr
     where pr.is_active
       and (pr.can_approve_invoices or (v_am is not null and lower(pr.email) = v_am))
       and pr.role::text in ('admin', 'koordinator', 'säljare', 'technician')
  loop
    perform public.notis_skapa('payment_block', p.id, p_title || ' · ' || coalesce(v_name, 'kund'), p_preview,
                               p_customer_id, 'customer', v_name, p.id, 'Systemet');
  end loop;
end $function$;

-- 8e. Lead: tipsaren
create or replace function public.lead_notis_tipsare(p_lead uuid, p_titel text, p_text text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_l public.leads%rowtype;
begin
  select * into v_l from public.leads where id = p_lead;
  if not found or v_l.tipped_by_profile_id is null or v_l.tipped_by_profile_id is not distinct from v_l.owner_profile_id then
    return;
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = v_l.tipped_by_profile_id and p.user_id = p.id and coalesce(p.is_active, true)) then
    return;
  end if;
  perform public.notis_skapa('lead_tip_update', v_l.tipped_by_profile_id, p_titel || ' · ' || v_l.company_name, p_text,
                             v_l.id, 'lead', v_l.company_name, v_l.tipped_by_profile_id, 'Systemet');
end;
$function$;

-- 8f. Avtalskartan och tilläggsstationer: bara INSERT-delen byts mot notis_skapa.
-- Resten av funktionerna är oförändrade (bytet görs på den lagrade texten).
do $$
declare
  v_def text;
  v_ny text;
begin
  -- addon_pending_refresh_notifications (contract_map_todo)
  select pg_get_functiondef('public.addon_pending_refresh_notifications(uuid)'::regprocedure) into v_def;
  v_ny := replace(v_def,
$a$      insert into notifications (recipient_id, case_id, case_type, title, preview, case_title, sender_id, sender_name, is_read)
      values (p.id, p_root_customer_id, 'customer', v_title, v_preview, v_name, p.id, 'Systemet', false);$a$,
$a$      perform notis_skapa('contract_map_todo', p.id, v_title, v_preview, p_root_customer_id, 'customer', v_name, p.id, 'Systemet');$a$);
  if v_ny = v_def then
    raise exception 'addon_pending_refresh_notifications: insert-delen hittades inte';
  end if;
  execute v_ny;

  -- change_station_type (station_type_changed)
  select pg_get_functiondef('public.change_station_type(uuid, text, uuid, uuid, text, uuid)'::regprocedure) into v_def;
  v_ny := replace(v_def,
$b$        insert into public.notifications (recipient_id, case_id, case_type, title, preview, case_title, sender_id, sender_name, is_read)
        values (
          p.id, v_root, 'customer',
          'Tilläggsstation bytte typ',$b$,
$b$        perform public.notis_skapa(
          'station_type_changed', p.id,
          'Tilläggsstation bytte typ',$b$);
  v_ny := replace(v_ny,
$c$            || coalesce(v_old_type_name, v_old_text, 'okänd typ') || ' till ' || v_new_type.name,
          v_unit_name, p.id, 'Systemet', false
        );$c$,
$c$            || coalesce(v_old_type_name, v_old_text, 'okänd typ') || ' till ' || v_new_type.name,
          v_root, 'customer', v_unit_name, p.id, 'Systemet'
        );$c$);
  if v_ny = v_def or position('insert into public.notifications' in v_ny) > 0 then
    raise exception 'change_station_type: insert-delen hittades inte';
  end if;
  execute v_ny;
end $$;

-- 9. Anonyma besökare får inte köra funktionen som nu skapar notiser och köar e-post
revoke execute on function public.addon_pending_refresh_notifications(uuid) from anon, public;
