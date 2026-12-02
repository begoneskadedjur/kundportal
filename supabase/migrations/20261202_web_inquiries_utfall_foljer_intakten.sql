-- Webbförfrågans utfall följer intäkten, inte bara det först kopplade ärendet.
--
-- Bakgrund (utredning 2026-11-23 och 2026-12-02): vunnen sattes bara när en
-- faktura låg på exakt det ärende som förfrågan kopplades till, inom 30 dagar.
-- Så går det sällan till. Förfrågan bokas som en inspektion, kunden får ett
-- pris muntligt, på mejl eller som offert, och arbetet faktureras på ett nytt
-- ärende, ett återbesöksärende eller som avtalsfaktura. De förfrågningarna
-- blev förlorade fast de gett intäkt, och förlorad omprövades aldrig.
--
-- Ny regel. Till en förfrågan räknas:
--   1. det kopplade ärendet
--   2. andra ärenden på samma kund, skapade inom 90 dagar från förfrågan.
--      Samma kund = samma person- eller organisationsnummer, e-post eller
--      telefon som förfrågan eller det kopplade ärendet. Ett ärende som är
--      kopplat till en annan förfrågan räknas inte, och har kunden skickat en
--      senare förfrågan före ärendet tar den senare förfrågan ärendet.
--   3. återbesöksärenden (parent_case_id) till 1 och 2
--   4. ärenden bokade från en offert eller ett avtal som skapats från 1 till 3
--      (contracts.source_id, contracts.booked_case_id), och deras återbesök
--   5. avtalsfakturor på ett avtal som skapats från 1 till 3, eller som
--      tecknats av samma kund inom 90 dagar
-- Finns en faktura (bokförd, skickad, förfallen eller betald) på något av
-- detta är förfrågan vunnen, även om den tidigare stått som förlorad. Värdet
-- är summan av fakturorna exklusive moms.
-- Fristen (30 dagar, 90 om offert eller avtal skickats) avgör bara när en
-- bokad förfrågan utan faktura blir förlorad.
-- En förfrågan som aldrig kopplats får ärendet kopplat av nattjobbet när ett
-- ärende med samma e-post eller person-/organisationsnummer finns.
--
-- Kopplingarna sparas i tabellen web_inquiry_kopplingar och räknas om av
-- nattjobbet (api/cron/web-inquiries-utfall.ts kör web_inquiries_berakna_utfall(),
-- som först kör web_inquiries_berakna_kopplingar()). Personalen kan i förfrågans
-- fönster ta bort en felaktig koppling (borttagen_at, nattjobbet lägger inte
-- tillbaka den) och lägga till ett ärende för hand (kalla = 'manuell').
-- web_inquiry_arenden, web_inquiry_dokument och web_inquiry_fakturor läser
-- tabellen, web_inquiry_intakter ger listan till förfrågans fönster.
--
-- Filen speglar databasen 2026-12-02 och kan köras om.

-- Kopplingar ------------------------------------------------------------------

create table if not exists public.web_inquiry_kopplingar (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.web_inquiries(id) on delete cascade,
  typ text not null constraint web_inquiry_kopplingar_typ_check check (typ = any (array['arende'::text, 'dokument'::text])),
  ref_id uuid not null,
  tabell text,
  via text not null,
  kalla text not null default 'auto'::text constraint web_inquiry_kopplingar_kalla_check check (kalla = any (array['auto'::text, 'manuell'::text])),
  aktiv boolean not null default true,
  borttagen_at timestamptz,
  borttagen_av uuid,
  skapad_av uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint web_inquiry_kopplingar_inquiry_id_typ_ref_id_key unique (inquiry_id, typ, ref_id)
);

create index if not exists web_inquiry_kopplingar_ref_idx on public.web_inquiry_kopplingar using btree (ref_id);

alter table public.web_inquiry_kopplingar enable row level security;

-- Personalen läser, all skrivning går via funktionerna (security definer)
drop policy if exists web_inquiry_kopplingar_las on public.web_inquiry_kopplingar;
create policy web_inquiry_kopplingar_las on public.web_inquiry_kopplingar
  for select to authenticated using (public.is_web_inquiry_staff());

-- Normalisering av kunduppgifter --------------------------------------------

CREATE OR REPLACE FUNCTION public.web_inquiry_tel(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) >= 8
    then right(regexp_replace(p, '\D', '', 'g'), 8) end;
$function$
;

CREATE OR REPLACE FUNCTION public.web_inquiry_idnr(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) >= 10
    then right(regexp_replace(p, '\D', '', 'g'), 10) end;
$function$
;

CREATE OR REPLACE FUNCTION public.web_inquiry_epost(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select nullif(lower(btrim(coalesce(p, ''))), '');
$function$
;

-- Kundens identitet: förfrågans uppgifter plus det kopplade ärendets
CREATE OR REPLACE FUNCTION public.web_inquiry_identitet(p_inquiry uuid)
 RETURNS TABLE(em text, tel text, idn text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.web_inquiry_epost(wi.email), public.web_inquiry_tel(wi.phone),
         public.web_inquiry_idnr(coalesce(nullif(btrim(wi.id_nummer), ''), wi.organization_number))
  from public.web_inquiries wi where wi.id = p_inquiry
  union
  select public.web_inquiry_epost(pc.e_post_kontaktperson), public.web_inquiry_tel(pc.telefon_kontaktperson),
         public.web_inquiry_idnr(pc.personnummer)
  from public.web_inquiries wi join public.private_cases pc on pc.id = wi.arende_id
  where wi.id = p_inquiry and wi.arende_tabell = 'private_cases'
  union
  select public.web_inquiry_epost(bc.e_post_kontaktperson), public.web_inquiry_tel(bc.telefon_kontaktperson),
         public.web_inquiry_idnr(bc.org_nr)
  from public.web_inquiries wi join public.business_cases bc on bc.id = wi.arende_id
  where wi.id = p_inquiry and wi.arende_tabell = 'business_cases';
$function$
;

-- Nattjobbets beräkning av kopplingarna ---------------------------------------

CREATE OR REPLACE FUNCTION public.web_inquiries_berakna_kopplingar()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record;
  v_n integer := 0;
begin
  -- 1. Förfrågningar som aldrig kopplats: koppla det första ärendet på samma kund.
  --    Här krävs e-post eller person-/organisationsnummer, telefon ensam räcker inte.
  --    Har kunden skickat flera förfrågningar tar den senaste före ärendet ärendet.
  for r in
    with w as materialized (
      select wi.id, wi.created_at,
             public.web_inquiry_epost(wi.email) as em,
             public.web_inquiry_idnr(coalesce(nullif(btrim(wi.id_nummer), ''), wi.organization_number)) as idn
      from public.web_inquiries wi
      where wi.arende_id is null and wi.status in ('ny', 'kontaktad', 'offert')
        and wi.archived_at is null and wi.created_at > now() - interval '120 days'
    ),
    c as materialized (
      select pc.id, 'private_cases'::text as tabell, pc.created_at,
             public.web_inquiry_epost(pc.e_post_kontaktperson) as em,
             public.web_inquiry_idnr(pc.personnummer) as idn
      from public.private_cases pc
      where pc.created_at > now() - interval '125 days' and pc.deleted_at is null
        and pc.parent_case_id is null and coalesce(pc.status, '') <> 'Borttaget'
      union all
      select bc.id, 'business_cases', bc.created_at,
             public.web_inquiry_epost(bc.e_post_kontaktperson),
             public.web_inquiry_idnr(bc.org_nr)
      from public.business_cases bc
      where bc.created_at > now() - interval '125 days' and bc.deleted_at is null
        and bc.parent_case_id is null and coalesce(bc.status, '') <> 'Borttaget'
    ),
    m as (
      select w.id as wid, w.created_at as wtid, c.id as cid, c.tabell, c.created_at as ctid from w join c on c.em = w.em
      union
      select w.id, w.created_at, c.id, c.tabell, c.created_at from w join c on c.idn = w.idn
    ),
    q as (
      select distinct on (m.cid) m.wid, m.cid, m.tabell, m.ctid
      from m
      where m.ctid >= m.wtid - interval '1 day' and m.ctid < m.wtid + interval '90 days'
        and not exists (select 1 from public.web_inquiries o where o.arende_id = m.cid)
      order by m.cid, m.wtid desc
    )
    select q.wid, q.cid, q.tabell from q order by q.ctid
  loop
    update public.web_inquiries
    set arende_tabell = r.tabell, arende_id = r.cid, arende_kopplat = true
    where id = r.wid and arende_id is null
      and not exists (select 1 from public.web_inquiries o where o.arende_id = r.cid);
  end loop;

  -- 2. Kopplingarna
  with wq as materialized (
    select wi.id, wi.created_at,
           case when wi.arende_tabell in ('private_cases', 'business_cases') then wi.arende_id end as arende_id,
           case when wi.arende_tabell in ('private_cases', 'business_cases') then wi.arende_tabell end as arende_tabell,
           wi.offert_contract_id,
           public.web_inquiry_epost(wi.email) as em,
           public.web_inquiry_tel(wi.phone) as tel,
           public.web_inquiry_idnr(coalesce(nullif(btrim(wi.id_nummer), ''), wi.organization_number)) as idn
    from public.web_inquiries wi
    where wi.status not in ('skrap', 'befintlig_kund')
  ),
  c as materialized (
    select pc.id, 'private_cases'::text as tabell, pc.created_at, pc.deleted_at,
           public.web_inquiry_epost(pc.e_post_kontaktperson) as em,
           public.web_inquiry_tel(pc.telefon_kontaktperson) as tel,
           public.web_inquiry_idnr(pc.personnummer) as idn
    from public.private_cases pc
    where pc.created_at >= (select min(created_at) from wq) - interval '1 day' and coalesce(pc.status, '') <> 'Borttaget'
    union all
    select bc.id, 'business_cases', bc.created_at, bc.deleted_at,
           public.web_inquiry_epost(bc.e_post_kontaktperson),
           public.web_inquiry_tel(bc.telefon_kontaktperson),
           public.web_inquiry_idnr(bc.org_nr)
    from public.business_cases bc
    where bc.created_at >= (select min(created_at) from wq) - interval '1 day' and coalesce(bc.status, '') <> 'Borttaget'
  ),
  ident as materialized (
    select wq.id as wid, wq.created_at as wtid, wq.em, wq.tel, wq.idn from wq
    union
    select wq.id, wq.created_at, c.em, c.tel, c.idn from wq join c on c.id = wq.arende_id
  ),
  kand as (
    select i.wid, i.wtid, c.id as cid, c.tabell, c.created_at as ctid from ident i join c on c.em = i.em where c.deleted_at is null
    union
    select i.wid, i.wtid, c.id, c.tabell, c.created_at from ident i join c on c.tel = i.tel where c.deleted_at is null
    union
    select i.wid, i.wtid, c.id, c.tabell, c.created_at from ident i join c on c.idn = i.idn where c.deleted_at is null
  ),
  direkt as (
    select wq.id as wid, wq.created_at as wtid, wq.arende_id as cid, wq.arende_tabell as tabell
    from wq where wq.arende_id is not null
  ),
  manuell as (
    select k.inquiry_id as wid, wq.created_at as wtid, k.ref_id as cid, k.tabell
    from public.web_inquiry_kopplingar k join wq on wq.id = k.inquiry_id
    where k.typ = 'arende' and k.kalla = 'manuell' and k.borttagen_at is null
  ),
  borttagna as (
    select k.inquiry_id as wid, k.typ, k.ref_id from public.web_inquiry_kopplingar k where k.borttagen_at is not null
  ),
  samma as (
    select distinct on (k.cid) k.wid, k.wtid, k.cid, k.tabell
    from kand k
    where k.ctid >= k.wtid - interval '1 day' and k.ctid < k.wtid + interval '90 days'
      and not exists (select 1 from public.web_inquiries o where o.arende_id = k.cid)
      and not exists (select 1 from manuell m where m.cid = k.cid)
      and not exists (select 1 from borttagna b where b.wid = k.wid and b.typ = 'arende' and b.ref_id = k.cid)
    order by k.cid, k.wtid desc
  ),
  s0 as (
    select d.wid, d.wtid, d.cid, d.tabell, 'eget'::text as via, 1 as prio from direkt d
    union all
    select m.wid, m.wtid, m.cid, m.tabell, 'manuell', 2 from manuell m
    union all
    select s.wid, s.wtid, s.cid, s.tabell, 'samma_kund', 6 from samma s
  ),
  alla_id as (
    select pc.id, pc.parent_case_id, 'private_cases'::text as tabell, pc.deleted_at from public.private_cases pc
    union all
    select bc.id, bc.parent_case_id, 'business_cases', bc.deleted_at from public.business_cases bc
  ),
  s1 as (
    select s0.wid, s0.wtid, b.id as cid, b.tabell, 'aterbesok'::text as via, 3 as prio
    from s0 join alla_id b on b.parent_case_id = s0.cid where b.deleted_at is null
  ),
  bas as (select * from s0 union all select * from s1),
  dl as (
    select b.wid, b.wtid, k.id as kid, k.booked_case_id
    from bas b join public.contracts k on k.source_id = b.cid
    where k.status not in ('draft', 'trashed')
  ),
  s2 as (
    select d.wid, d.wtid, a.id as cid, a.tabell, 'offert'::text as via, 4 as prio
    from dl d join alla_id a on a.id = d.booked_case_id
  ),
  s3 as (
    select s2.wid, s2.wtid, b.id as cid, b.tabell, 'offert_aterbesok'::text as via, 5 as prio
    from s2 join alla_id b on b.parent_case_id = s2.cid where b.deleted_at is null
  ),
  arenden as (
    select distinct on (x.cid) x.wid, x.wtid, x.cid, x.tabell, x.via
    from (select * from bas union all select * from s2 union all select * from s3) x
    where not exists (select 1 from borttagna b where b.wid = x.wid and b.typ = 'arende' and b.ref_id = x.cid and x.via <> 'eget')
    order by x.cid, x.prio, x.wtid desc
  ),
  kd as materialized (
    select k.id, k.created_at,
           public.web_inquiry_epost(k.contact_email) as em,
           public.web_inquiry_tel(k.contact_phone) as tel,
           public.web_inquiry_idnr(k.organization_number) as idn
    from public.contracts k
    where k.status not in ('draft', 'trashed')
      and k.created_at >= (select min(created_at) from wq) - interval '1 day'
  ),
  dok0 as (
    select wq.id as wid, wq.created_at as wtid, wq.offert_contract_id as kid, 'forfragan'::text as via, 1 as prio
    from wq where wq.offert_contract_id is not null
    union all
    select a.wid, a.wtid, k.id, 'arende', 2
    from arenden a join public.contracts k on k.source_id = a.cid
    where k.status not in ('draft', 'trashed')
    union all
    select i.wid, i.wtid, kd.id, 'samma_kund', 3 from ident i join kd on kd.em = i.em
    where kd.created_at >= i.wtid - interval '1 day' and kd.created_at < i.wtid + interval '90 days'
    union all
    select i.wid, i.wtid, kd.id, 'samma_kund', 3 from ident i join kd on kd.tel = i.tel
    where kd.created_at >= i.wtid - interval '1 day' and kd.created_at < i.wtid + interval '90 days'
    union all
    select i.wid, i.wtid, kd.id, 'samma_kund', 3 from ident i join kd on kd.idn = i.idn
    where kd.created_at >= i.wtid - interval '1 day' and kd.created_at < i.wtid + interval '90 days'
  ),
  dokument as (
    select distinct on (x.kid) x.wid, x.kid, x.via
    from dok0 x
    where not exists (select 1 from borttagna b where b.wid = x.wid and b.typ = 'dokument' and b.ref_id = x.kid)
    order by x.kid, x.prio, x.wtid desc
  ),
  ny as (
    select a.wid as inquiry_id, 'arende'::text as typ, a.cid as ref_id, a.tabell, a.via from arenden a
    union all
    select d.wid, 'dokument', d.kid, 'contracts', d.via from dokument d
  ),
  ins as (
    insert into public.web_inquiry_kopplingar as k (inquiry_id, typ, ref_id, tabell, via, kalla, aktiv)
    select n.inquiry_id, n.typ, n.ref_id, n.tabell, n.via, 'auto', true from ny n where n.via <> 'manuell'
    on conflict (inquiry_id, typ, ref_id) do update
      set aktiv = true, via = excluded.via, tabell = excluded.tabell, updated_at = now()
      where k.kalla = 'auto' and (k.aktiv is distinct from true or k.via is distinct from excluded.via)
    returning 1
  ),
  av as (
    update public.web_inquiry_kopplingar k set aktiv = false, updated_at = now()
    where k.kalla = 'auto' and k.aktiv
      and not exists (select 1 from ny n where n.inquiry_id = k.inquiry_id and n.typ = k.typ and n.ref_id = k.ref_id)
    returning 1
  )
  select (select count(*) from ins) + (select count(*) from av) into v_n;

  return v_n;
end;
$function$
;

-- Läsning av kopplingarna -----------------------------------------------------

-- Ärenden som räknas till förfrågan
CREATE OR REPLACE FUNCTION public.web_inquiry_arenden(p_inquiry uuid)
 RETURNS TABLE(case_id uuid, via text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select k.ref_id, k.via
  from public.web_inquiry_kopplingar k
  where k.inquiry_id = p_inquiry and k.typ = 'arende'
    and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell');
$function$
;

-- Offerter och avtal som räknas till förfrågan
CREATE OR REPLACE FUNCTION public.web_inquiry_dokument(p_inquiry uuid)
 RETURNS TABLE(contract_id uuid, typ text, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select c.id, c.type, c.status
  from public.web_inquiry_kopplingar k
  join public.contracts c on c.id = k.ref_id
  where k.inquiry_id = p_inquiry and k.typ = 'dokument'
    and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell');
$function$
;

-- Fakturor som räknas till förfrågan
CREATE OR REPLACE FUNCTION public.web_inquiry_fakturor(p_inquiry uuid)
 RETURNS TABLE(invoice_id uuid, tid timestamp with time zone, belopp numeric, via text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select distinct on (x.id) x.id, x.tid, x.subtotal, x.via
  from (
    select i.id, coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at) as tid, i.subtotal, k.via, 1 as ordning
    from public.web_inquiry_kopplingar k
    join public.invoices i on i.case_id = k.ref_id
    where k.inquiry_id = p_inquiry and k.typ = 'arende'
      and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
      and i.status in ('booked', 'sent', 'paid', 'overdue')
    union all
    select i.id, coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at), i.subtotal, 'avtal'::text, 2
    from public.web_inquiry_kopplingar k
    join public.contracts c on c.id = k.ref_id and c.type = 'contract'
    join public.invoices i on i.contract_id = c.id and i.case_id is null
    where k.inquiry_id = p_inquiry and k.typ = 'dokument'
      and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')
      and i.status in ('booked', 'sent', 'paid', 'overdue')
  ) x
  join public.web_inquiries w on w.id = p_inquiry
  where x.tid >= w.created_at - interval '1 day'
  order by x.id, x.ordning;
$function$
;

-- Utfallet ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.web_inquiries_berakna_utfall()
 RETURNS TABLE(vunna integer, forlorade integer, kvar integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record;
  v_frist timestamptz;
  v_fakt timestamptz;
  v_vunna integer := 0;
  v_forlorade integer := 0;
  v_kvar integer := 0;
begin
  -- Kopplingarna först: vilka ärenden, offerter och avtal som räknas till varje förfrågan
  perform public.web_inquiries_berakna_kopplingar();

  for r in
    select w.id, w.status, w.arende_tabell, w.arende_id, w.bokad_at, w.haft_offert
    from public.web_inquiries w
    where w.status in ('bokad', 'forlorad') and w.arende_id is not null and w.bokad_at is not null
      and w.arende_tabell in ('private_cases', 'business_cases')
    for update
  loop
    v_frist := r.bokad_at + case
      when r.haft_offert or exists (select 1 from public.web_inquiry_dokument(r.id)) then interval '90 days'
      else interval '30 days' end;

    select min(f.tid) into v_fakt from public.web_inquiry_fakturor(r.id) f;

    if v_fakt is null then
      if r.arende_tabell = 'private_cases' then
        select coalesce(pc.billing_updated_at at time zone 'UTC', now()) into v_fakt
        from public.private_cases pc
        where pc.id = r.arende_id and pc.billing_status in ('sent', 'paid');
      else
        select coalesce(bc.billing_updated_at at time zone 'UTC', now()) into v_fakt
        from public.business_cases bc
        where bc.id = r.arende_id and bc.billing_status in ('sent', 'paid');
      end if;
    end if;

    if v_fakt is not null then
      update public.web_inquiries set status = 'vunnen', fakturerad_at = v_fakt where id = r.id;
      v_vunna := v_vunna + 1;
    elsif r.status = 'bokad' and now() > v_frist then
      update public.web_inquiries set status = 'forlorad', fakturerad_at = null where id = r.id;
      v_forlorade := v_forlorade + 1;
    elsif r.status = 'bokad' then
      v_kvar := v_kvar + 1;
    end if;
  end loop;

  return query select v_vunna, v_forlorade, v_kvar;
end;
$function$
;

-- Förfrågans fönster: listan Ärenden och intäkter och rättning av kopplingar --

CREATE OR REPLACE FUNCTION public.web_inquiry_intakter(p_inquiry uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v jsonb;
  v_skapad timestamptz;
begin
  if not public.is_web_inquiry_staff() then
    raise exception 'Saknar behörighet till webbförfrågningar' using errcode = '42501';
  end if;
  select w.created_at into v_skapad from public.web_inquiries w where w.id = p_inquiry;

  select jsonb_build_object(
    'summa', coalesce((select sum(f.belopp) from public.web_inquiry_fakturor(p_inquiry) f), 0),
    'arenden', coalesce((
      select jsonb_agg(jsonb_build_object(
        'koppling_id', k.id, 'case_id', k.ref_id, 'tabell', k.tabell,
        'nummer', coalesce(pc.case_number, bc.case_number),
        'status', coalesce(pc.status, bc.status),
        'skapat', coalesce(pc.created_at, bc.created_at),
        'via', k.via, 'kalla', k.kalla, 'kan_tas_bort', k.via <> 'eget',
        'fakturor', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'nummer', i.invoice_number, 'status', i.status, 'belopp', i.subtotal,
            'datum', coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at),
            'raknas', i.status in ('booked', 'sent', 'paid', 'overdue')
                      and coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at) >= v_skapad - interval '1 day'
          ) order by i.created_at)
          from public.invoices i where i.case_id = k.ref_id and i.status <> 'cancelled'), '[]'::jsonb)
      ) order by coalesce(pc.created_at, bc.created_at))
      from public.web_inquiry_kopplingar k
      left join public.private_cases pc on k.tabell = 'private_cases' and pc.id = k.ref_id
      left join public.business_cases bc on k.tabell = 'business_cases' and bc.id = k.ref_id
      where k.inquiry_id = p_inquiry and k.typ = 'arende'
        and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')), '[]'::jsonb),
    'dokument', coalesce((
      select jsonb_agg(jsonb_build_object(
        'koppling_id', k.id, 'contract_id', c.id, 'typ', c.type, 'status', c.status,
        'varde', c.total_value, 'skapat', c.created_at, 'via', k.via, 'kalla', k.kalla, 'kan_tas_bort', true,
        'fakturor', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'nummer', i.invoice_number, 'status', i.status, 'belopp', i.subtotal,
            'datum', coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at),
            'raknas', i.status in ('booked', 'sent', 'paid', 'overdue')
                      and coalesce(i.sent_at, i.booked_at, i.paid_at, i.created_at) >= v_skapad - interval '1 day'
          ) order by i.created_at)
          from public.invoices i
          where c.type = 'contract' and i.contract_id = c.id and i.case_id is null
            and i.status in ('booked', 'sent', 'paid', 'overdue')), '[]'::jsonb)
      ) order by c.created_at)
      from public.web_inquiry_kopplingar k
      join public.contracts c on c.id = k.ref_id
      where k.inquiry_id = p_inquiry and k.typ = 'dokument'
        and k.borttagen_at is null and (k.aktiv or k.kalla = 'manuell')), '[]'::jsonb)
  ) into v;
  return v;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.web_inquiry_koppling_ta_bort(p_koppling uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_via text;
  v_profile uuid;
begin
  if not public.is_web_inquiry_staff() then
    raise exception 'Saknar behörighet till webbförfrågningar' using errcode = '42501';
  end if;
  select k.via into v_via from public.web_inquiry_kopplingar k where k.id = p_koppling;
  if v_via is null then
    raise exception 'Kopplingen finns inte';
  end if;
  if v_via = 'eget' then
    raise exception 'Det först kopplade ärendet kan inte tas bort';
  end if;
  select p.id into v_profile from public.profiles p where p.user_id = auth.uid() limit 1;
  update public.web_inquiry_kopplingar
  set borttagen_at = now(), borttagen_av = v_profile, updated_at = now()
  where id = p_koppling;
  perform public.web_inquiries_berakna_utfall();
end;
$function$
;

CREATE OR REPLACE FUNCTION public.web_inquiry_koppling_lagg_till(p_inquiry uuid, p_arendenummer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_nr text := upper(btrim(coalesce(p_arendenummer, '')));
  v_case uuid;
  v_tabell text;
  v_profile uuid;
begin
  if not public.is_web_inquiry_staff() then
    raise exception 'Saknar behörighet till webbförfrågningar' using errcode = '42501';
  end if;
  if v_nr = '' then
    raise exception 'Ange ett ärendenummer';
  end if;
  if not exists (select 1 from public.web_inquiries w where w.id = p_inquiry) then
    raise exception 'Förfrågan finns inte';
  end if;
  select x.id, x.tabell into v_case, v_tabell
  from (
    select pc.id, 'private_cases'::text as tabell from public.private_cases pc
    where upper(pc.case_number) = v_nr and pc.deleted_at is null
    union all
    select bc.id, 'business_cases' from public.business_cases bc
    where upper(bc.case_number) = v_nr and bc.deleted_at is null
  ) x limit 1;
  if v_case is null then
    raise exception 'Hittar inget ärende med numret %', v_nr;
  end if;
  if exists (select 1 from public.web_inquiries o where o.arende_id = v_case and o.id <> p_inquiry) then
    raise exception 'Ärendet är redan kopplat till en annan förfrågan';
  end if;
  select p.id into v_profile from public.profiles p where p.user_id = auth.uid() limit 1;
  insert into public.web_inquiry_kopplingar as k (inquiry_id, typ, ref_id, tabell, via, kalla, aktiv, skapad_av)
  values (p_inquiry, 'arende', v_case, v_tabell, 'manuell', 'manuell', true, v_profile)
  on conflict (inquiry_id, typ, ref_id) do update
    set via = case when k.via = 'eget' then k.via else 'manuell' end,
        kalla = case when k.via = 'eget' then k.kalla else 'manuell' end,
        aktiv = true, borttagen_at = null, borttagen_av = null, skapad_av = v_profile, updated_at = now();
  perform public.web_inquiries_berakna_utfall();
end;
$function$
;

-- Värdet i statistiken och i Google Ads-konverteringen "genomfört" ------------
--
-- I web_inquiry_statistik och google_ads_konverteringar_urval byttes bara
-- värdeuttrycket, resten av funktionerna är oförändrade:
--   web_inquiry_statistik, kolumnen varde för vunna förfrågningar:
--     förut   public.google_ads_arendevarde(b.arende_tabell, b.arende_id)
--     nu      coalesce(nullif((select sum(f.belopp) from public.web_inquiry_fakturor(b.id) f), 0),
--                      public.google_ads_arendevarde(b.arende_tabell, b.arende_id))
--   google_ads_konverteringar_urval, värdet för "genomfort":
--     förut   summan av invoices.subtotal på det kopplade ärendet
--     nu      nullif((select sum(f.belopp) from public.web_inquiry_fakturor(b.id) f), 0)
--             med google_ads_arendevarde som reserv som tidigare
-- Nedan står de fullständiga aktuella definitionerna.

CREATE OR REPLACE FUNCTION public.web_inquiry_statistik(p_fran date, p_till date, p_gran text DEFAULT 'dag'::text)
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
  if p_gran not in ('dag', 'vecka', 'manad') then
    raise exception 'Ogiltig granularitet';
  end if;

  v_start := p_fran::timestamp at time zone 'Europe/Stockholm';
  v_slut := (p_till + 1)::timestamp at time zone 'Europe/Stockholm';

  with bas as (
    select w.*, (w.created_at at time zone 'Europe/Stockholm') as lokal
    from public.web_inquiries w
    where w.created_at >= v_start and w.created_at < v_slut
  ),
  w as (
    select b.*,
      case p_gran
        when 'dag' then b.lokal::date
        when 'vecka' then date_trunc('week', b.lokal)::date
        else date_trunc('month', b.lokal)::date
      end as hink,
      (b.forsta_kontakt_at is not null or b.bokad_at is not null) as ar_kontaktad,
      (b.forsta_kontakt_at is not null
        and (b.forsta_kontakt_at at time zone 'Europe/Stockholm')::date = b.lokal::date) as ar_samma_dag,
      case when b.forsta_kontakt_at >= b.created_at
        then extract(epoch from b.forsta_kontakt_at - b.created_at) / 60.0 end as svarstid,
      case when b.status = 'vunnen' and b.arende_id is not null and b.arende_tabell in ('private_cases', 'business_cases')
        then coalesce(nullif((select sum(f.belopp) from public.web_inquiry_fakturor(b.id) f), 0), public.google_ads_arendevarde(b.arende_tabell, b.arende_id)) end as varde,
      jsonb_build_array(
        (b.gclid is not null or b.gbraid is not null or b.wbraid is not null),
        coalesce(b.utm_source, ''),
        coalesce(b.utm_medium, ''),
        lower(coalesce(b.landing_url, '') || ' ' || coalesce(b.referrer, '')) ~ '[?&](gclid|gbraid|wbraid|gad_source)=',
        coalesce(regexp_replace(lower(substring(b.referrer from '^[A-Za-z][A-Za-z0-9+.-]*://([^/:?#]+)')), '^www\.', ''), '')
      )::text as kanalnyckel,
      initcap(lower(coalesce(nullif(trim(b.rattad_ort), ''), nullif(trim(b.city), '')))) as ort
    from bas b
    where b.status not in ('skrap', 'befintlig_kund')
  ),
  u as (
    select w.*, d.g, d.k, d.b
    from w
    cross join lateral (values
      ('totalt', '', null::date),
      ('tjanst', coalesce(w.pest_type, ''), null),
      ('kundgrupp', w.kundgrupp::text, null),
      ('kalla', w.kalla::text || '|' || coalesce(w.fran, ''), null),
      ('kanal', w.kanalnyckel, null),
      ('kampanj', coalesce(nullif(w.utm_campaign, ''),
         case when w.gclid is not null or w.gbraid is not null or w.wbraid is not null
           then 'Google Ads, okänd kampanj' else 'Ingen kampanj' end), null),
      ('sokord', coalesce(nullif(w.utm_term, ''), 'Inget sökord'), null),
      ('sida', coalesce(nullif(w.sida, ''), 'Okänd'), null),
      ('ort', coalesce(w.ort, ''), null),
      ('vecka', to_char(w.lokal, 'IYYY-"v"IW'), null),
      ('heat', extract(isodow from w.lokal)::int::text || '-' || extract(hour from w.lokal)::int::text, null),
      ('matris', case when w.bokad_tjanst is not null then coalesce(w.pest_type, '') || '|' || w.bokad_tjanst end, null),
      ('tid_alla', '', w.hink),
      ('tid_kundgrupp', w.kundgrupp::text, w.hink),
      ('tid_kanal', w.kanalnyckel, w.hink)
    ) d(g, k, b)
    where d.k is not null
  ),
  agg as (
    select g, k, b,
      count(*) as n,
      count(*) filter (where akut) as akuta,
      count(*) filter (where ar_kontaktad) as kontaktade,
      count(*) filter (where ar_samma_dag) as samma_dag,
      count(*) filter (where bokad_at is not null) as bokade,
      count(*) filter (where status = 'vunnen') as vunna,
      count(*) filter (where status = 'forlorad' and bokad_at is not null) as forl_efter,
      count(*) filter (where status = 'forlorad' and bokad_at is null) as forl_utan,
      count(*) filter (where status = 'bokad') as pagaende,
      coalesce(sum(varde), 0) as varde,
      count(varde) as med_varde,
      percentile_cont(0.5) within group (order by svarstid) as svarstid_median
    from u
    group by g, k, b
  )
  select jsonb_build_object(
    'fran', p_fran,
    'till', p_till,
    'gran', p_gran,
    'skrap', (select count(*) from bas where status = 'skrap'),
    'befintliga', (select count(*) from bas where status = 'befintlig_kund'),
    'rader', coalesce((select jsonb_agg(to_jsonb(a)) from agg a), '[]'::jsonb)
  ) into v;

  return v;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.google_ads_konverteringar_urval()
 RETURNS TABLE(inquiry_id uuid, typ text, gclid text, gbraid text, wbraid text, email text, phone text, klick_tid timestamp with time zone, tidpunkt timestamp with time zone, varde numeric, for_gammal boolean, forsok integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with bas as (
    select w.*
    from public.web_inquiries w
    where w.details ->> 'samtycke_marknadsforing' = 'true'
      and w.status not in ('skrap', 'befintlig_kund')
      and (w.arende_tabell is null or w.arende_tabell in ('private_cases', 'business_cases'))
      and (
        coalesce(nullif(btrim(w.gclid), ''), nullif(btrim(w.gbraid), ''), nullif(btrim(w.wbraid), '')) is not null
        or nullif(btrim(w.email), '') is not null
        or nullif(btrim(w.phone), '') is not null
      )
  ),
  bokat as (
    select b.id, 'bokat'::text as typ,
      least(
        case when b.arende_id is not null then b.bokad_at end,
        case when c.status = 'signed' then coalesce(c.status_updated_at, c.updated_at) end
      ) as tid,
      coalesce(
        case when b.arende_id is not null then public.google_ads_arendevarde(b.arende_tabell, b.arende_id) end,
        case when c.status = 'signed' then public.google_ads_offertvarde(c.id) end
      ) as varde
    from bas b
    left join public.contracts c on c.id = b.offert_contract_id
    where (b.arende_id is not null and b.bokad_at is not null) or c.status = 'signed'
  ),
  genomfort as (
    select b.id, 'genomfort'::text as typ, b.fakturerad_at as tid,
      coalesce(
        nullif((select sum(f.belopp) from public.web_inquiry_fakturor(b.id) f), 0),
        public.google_ads_arendevarde(b.arende_tabell, b.arende_id)
      ) as varde
    from bas b
    where b.status = 'vunnen' and b.fakturerad_at is not null and b.arende_id is not null
  ),
  alla as (
    select * from bokat where tid is not null
    union all
    select * from genomfort
  )
  select
    b.id, a.typ, nullif(btrim(b.gclid), ''), nullif(btrim(b.gbraid), ''), nullif(btrim(b.wbraid), ''),
    nullif(btrim(b.email), ''), nullif(btrim(b.phone), ''),
    b.created_at,
    greatest(a.tid, b.created_at + interval '1 minute'),
    a.varde,
    greatest(a.tid, b.created_at) > b.created_at + interval '89 days',
    coalesce(k.forsok, 0)
  from alla a
  join bas b on b.id = a.id
  left join public.google_ads_konverteringar k on k.inquiry_id = a.id and k.typ = a.typ
  where (k.id is null or (k.status = 'fel' and k.forsok < 3))
    and not (a.typ = 'bokat' and a.varde is null and a.tid > now() - interval '3 days');
$function$
;

-- Rättigheter ---------------------------------------------------------------
-- web_inquiry_tel, web_inquiry_idnr och web_inquiry_epost behåller standardrättigheten
-- (execute för alla), de läser inga tabeller.

revoke all on function public.web_inquiry_identitet(uuid) from public, anon;
revoke all on function public.web_inquiry_arenden(uuid) from public, anon;
revoke all on function public.web_inquiry_dokument(uuid) from public, anon;
revoke all on function public.web_inquiry_fakturor(uuid) from public, anon;
revoke all on function public.web_inquiry_intakter(uuid) from public, anon;
revoke all on function public.web_inquiry_koppling_ta_bort(uuid) from public, anon;
revoke all on function public.web_inquiry_koppling_lagg_till(uuid, text) from public, anon;
revoke all on function public.web_inquiry_statistik(date, date, text) from public, anon;
grant execute on function public.web_inquiry_identitet(uuid) to authenticated, service_role;
grant execute on function public.web_inquiry_arenden(uuid) to authenticated, service_role;
grant execute on function public.web_inquiry_dokument(uuid) to authenticated, service_role;
grant execute on function public.web_inquiry_fakturor(uuid) to authenticated, service_role;
grant execute on function public.web_inquiry_intakter(uuid) to authenticated, service_role;
grant execute on function public.web_inquiry_koppling_ta_bort(uuid) to authenticated, service_role;
grant execute on function public.web_inquiry_koppling_lagg_till(uuid, text) to authenticated, service_role;
grant execute on function public.web_inquiry_statistik(date, date, text) to authenticated, service_role;

-- Bara nattjobbet (service role) räknar om
revoke all on function public.web_inquiries_berakna_kopplingar() from public, anon, authenticated;
revoke all on function public.web_inquiries_berakna_utfall() from public, anon, authenticated;
revoke all on function public.google_ads_konverteringar_urval() from public, anon, authenticated;
grant execute on function public.web_inquiries_berakna_kopplingar() to service_role;
grant execute on function public.web_inquiries_berakna_utfall() to service_role;
grant execute on function public.google_ads_konverteringar_urval() to service_role;

-- När ett ärende kopplas till en förfrågan sparas kopplingen direkt, så att
-- Ärenden och intäkter visar ärendet utan att vänta på nattjobbet.
create or replace function public.web_inquiries_koppling_eget()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.arende_id is not null
     and new.arende_tabell in ('private_cases', 'business_cases')
     and new.status not in ('skrap', 'befintlig_kund') then
    insert into public.web_inquiry_kopplingar as k (inquiry_id, typ, ref_id, tabell, via, kalla, aktiv)
    values (new.id, 'arende', new.arende_id, new.arende_tabell, 'eget', 'auto', true)
    on conflict (inquiry_id, typ, ref_id) do update
      set via = 'eget', kalla = 'auto', aktiv = true, borttagen_at = null, borttagen_av = null,
          tabell = excluded.tabell, updated_at = now();
  end if;
  return null;
end;
$function$;

do $trg$
begin
  if not exists (select 1 from pg_trigger where tgname = 'web_inquiries_koppling_eget' and tgrelid = 'public.web_inquiries'::regclass) then
    create trigger web_inquiries_koppling_eget
      after update of arende_id on public.web_inquiries
      for each row
      when (new.arende_id is distinct from old.arende_id)
      execute function public.web_inquiries_koppling_eget();
  end if;
end;
$trg$;
