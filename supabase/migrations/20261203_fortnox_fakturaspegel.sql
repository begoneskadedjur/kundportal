-- Försäljning och marknad, steg 1: spegel av alla Fortnox-fakturor, kundmärkning och klasstabell.
--
-- fortnox_fakturor: en rad per Fortnox-faktura (även makulerade och krediter). Inga kundnamn eller
-- adresser: kundnumret räcker, namnet finns i fortnox_customer_numbers. Fylls av nattjobbet
-- api/cron/fortnox-fakturaspegel.ts och skriptet scripts/fortnox/backfill-fakturaspegel.mjs via
-- fortnox_fakturor_spara(). Bara service role skriver; läsning sker genom forsaljning_*-funktionerna.
--
-- forsaljning_kundmarkning: det som inte går att läsa ut ur datan (avtal som bara finns i Fortnox,
-- ramkunder med arbetsorder). Märkningen går före textreglerna i forsaljning_klassa().
--
-- forsaljning_fakturaklass: klassningen per faktura, skrivs om av forsaljning_klassa() varje natt.

create table if not exists public.fortnox_fakturor (
  dokumentnummer bigint primary key,
  fakturadatum date not null,
  kundnummer text not null,
  netto numeric(14,2) not null default 0,
  totalt numeric(14,2) not null default 0,
  moms numeric(14,2) not null default 0,
  kredit boolean not null default false,
  makulerad boolean not null default false,
  kreditreferens bigint,
  ert_ordernummer text,
  anmarkning text,
  rader jsonb not null default '[]'::jsonb,
  fakturatyp text,
  avtalsreferens bigint,
  skattereduktion text,
  andrad_i_fortnox timestamptz,
  senast_sedd timestamptz not null default now(),
  skapad_at timestamptz not null default now()
);

comment on table public.fortnox_fakturor is
  'Spegel av Fortnox-fakturor (api/cron/fortnox-fakturaspegel.ts). Inga namn eller adresser. netto = Fortnox Net (exkl. moms, före ROT/RUT), negativt på krediter.';
comment on column public.fortnox_fakturor.anmarkning is
  'Fortnox Remarks fram till "Med vänlig hälsning" (hälsningsfrasen och det som följer sparas inte).';
comment on column public.fortnox_fakturor.rader is
  'Fakturaraderna: [{beskrivning, artikelnummer, antal, a_pris, totalt, husarbete, konto}].';
comment on column public.fortnox_fakturor.andrad_i_fortnox is
  'Fortnox API ger ingen ändringstid per faktura. Tiden då spegeln första gången såg fakturan med nuvarande innehåll (övre gräns för ändringen).';

create index if not exists fortnox_fakturor_datum_idx on public.fortnox_fakturor (fakturadatum);
create index if not exists fortnox_fakturor_kund_idx on public.fortnox_fakturor (kundnummer, fakturadatum);

alter table public.fortnox_fakturor enable row level security;
-- Inga policies: bara service role och security definer-funktioner läser och skriver.

create table if not exists public.fortnox_fakturaspegel_lage (
  id smallint primary key default 1 check (id = 1),
  vattenstampel timestamptz,
  senaste_korning timestamptz,
  senaste_lage text,
  senaste_fel text,
  uppdaterad_at timestamptz not null default now()
);
insert into public.fortnox_fakturaspegel_lage (id) values (1) on conflict (id) do nothing;
alter table public.fortnox_fakturaspegel_lage enable row level security;

comment on table public.fortnox_fakturaspegel_lage is
  'Läget för fakturaspegeln: vattenstämpel för lastmodified, senaste körning och senaste fel. En rad (id 1).';

-- Upsert av speglade fakturor. andrad_i_fortnox sätts bara när fakturan är ny eller innehållet ändrats.
create or replace function public.fortnox_fakturor_spara(p_rader jsonb, p_sedd timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nya int := 0;
  v_andrade int := 0;
  v_ofor int := 0;
begin
  if p_rader is null or jsonb_typeof(p_rader) <> 'array' then
    raise exception 'p_rader måste vara en lista';
  end if;

  with inn as (
    select * from jsonb_to_recordset(p_rader) as x(
      dokumentnummer bigint, fakturadatum date, kundnummer text, netto numeric, totalt numeric, moms numeric,
      kredit boolean, makulerad boolean, kreditreferens bigint, ert_ordernummer text, anmarkning text,
      rader jsonb, fakturatyp text, avtalsreferens bigint, skattereduktion text)
  ),
  up as (
    insert into public.fortnox_fakturor as f (
      dokumentnummer, fakturadatum, kundnummer, netto, totalt, moms, kredit, makulerad, kreditreferens,
      ert_ordernummer, anmarkning, rader, fakturatyp, avtalsreferens, skattereduktion, andrad_i_fortnox, senast_sedd)
    select dokumentnummer, fakturadatum, kundnummer, coalesce(netto, 0), coalesce(totalt, 0), coalesce(moms, 0),
           coalesce(kredit, false), coalesce(makulerad, false), kreditreferens, ert_ordernummer, anmarkning,
           coalesce(rader, '[]'::jsonb), fakturatyp, avtalsreferens, skattereduktion, p_sedd, p_sedd
    from inn
    where dokumentnummer is not null and fakturadatum is not null and kundnummer is not null
    on conflict (dokumentnummer) do update set
      fakturadatum = excluded.fakturadatum,
      kundnummer = excluded.kundnummer,
      netto = excluded.netto,
      totalt = excluded.totalt,
      moms = excluded.moms,
      kredit = excluded.kredit,
      makulerad = excluded.makulerad,
      kreditreferens = excluded.kreditreferens,
      ert_ordernummer = excluded.ert_ordernummer,
      anmarkning = excluded.anmarkning,
      rader = excluded.rader,
      fakturatyp = excluded.fakturatyp,
      avtalsreferens = excluded.avtalsreferens,
      skattereduktion = excluded.skattereduktion,
      andrad_i_fortnox = case
        when (f.fakturadatum, f.kundnummer, f.netto, f.totalt, f.moms, f.kredit, f.makulerad, f.kreditreferens,
              f.ert_ordernummer, f.anmarkning, f.rader, f.fakturatyp, f.avtalsreferens, f.skattereduktion)
             is distinct from
             (excluded.fakturadatum, excluded.kundnummer, excluded.netto, excluded.totalt, excluded.moms, excluded.kredit,
              excluded.makulerad, excluded.kreditreferens, excluded.ert_ordernummer, excluded.anmarkning, excluded.rader,
              excluded.fakturatyp, excluded.avtalsreferens, excluded.skattereduktion)
        then excluded.andrad_i_fortnox
        else f.andrad_i_fortnox
      end,
      senast_sedd = excluded.senast_sedd
    returning (xmax = 0) as ny, f.andrad_i_fortnox = p_sedd as andrad
  )
  select count(*) filter (where ny), count(*) filter (where not ny and andrad), count(*) filter (where not ny and not andrad)
    into v_nya, v_andrade, v_ofor
  from up;

  return jsonb_build_object('nya', v_nya, 'andrade', v_andrade, 'oforandrade', v_ofor);
end;
$$;

revoke all on function public.fortnox_fakturor_spara(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.fortnox_fakturor_spara(jsonb, timestamptz) to service_role;

-- Kundmärkning
create table if not exists public.forsaljning_kundmarkning (
  id uuid primary key default gen_random_uuid(),
  kundnummer text not null,
  markning text not null check (markning in ('avtal_i_fortnox', 'ramkund')),
  anteckning text,
  skapad_av uuid default auth.uid(),
  skapad_av_namn text,
  skapad_at timestamptz not null default now(),
  uppdaterad_at timestamptz not null default now(),
  unique (kundnummer, markning)
);

comment on table public.forsaljning_kundmarkning is
  'Märkning per Fortnox-kundnummer som går före textreglerna i forsaljning_klassa(). avtal_i_fortnox = stående avtal som bara finns i Fortnox (läggs upp i portalen och märkningen tas då bort). ramkund = arbetsorder per timme.';

alter table public.forsaljning_kundmarkning enable row level security;

create policy forsaljning_kundmarkning_las on public.forsaljning_kundmarkning
  for select to authenticated using (public.har_marknadsbehorighet());
create policy forsaljning_kundmarkning_ny on public.forsaljning_kundmarkning
  for insert to authenticated with check (public.har_marknadsbehorighet());
create policy forsaljning_kundmarkning_andra on public.forsaljning_kundmarkning
  for update to authenticated using (public.har_marknadsbehorighet()) with check (public.har_marknadsbehorighet());
create policy forsaljning_kundmarkning_ta_bort on public.forsaljning_kundmarkning
  for delete to authenticated using (public.har_marknadsbehorighet());

-- Startmärkning ur avstämningen 2026-12-02 (ekonomi.json: avtal_utan_avtal_i_portalen och de två ramkunderna).
insert into public.forsaljning_kundmarkning (kundnummer, markning, anteckning, skapad_av, skapad_av_namn)
select k, 'avtal_i_fortnox',
       'Stående avtalsdragningar som bara finns i Fortnox. Avslutas i Fortnox och läggs upp i portalen; ta då bort märkningen.',
       null, 'Avstämning 2026-12-02'
from unnest(array['6001', '6502', '5001', '2532', '2560', '2547', '86', '77', '3540', '90', '88']) as k
on conflict (kundnummer, markning) do nothing;

insert into public.forsaljning_kundmarkning (kundnummer, markning, anteckning, skapad_av, skapad_av_namn)
select k, 'ramkund', 'Ramkund med arbetsorder per timme.', null, 'Avstämning 2026-12-02'
from unnest(array['5001', '5006']) as k
on conflict (kundnummer, markning) do nothing;

-- Klassning per faktura
create table if not exists public.forsaljning_fakturaklass (
  dokumentnummer bigint primary key references public.fortnox_fakturor (dokumentnummer),
  fakturadatum date not null,
  kundnummer text not null,
  belopp numeric(14,2) not null,
  kredit boolean not null default false,
  originalfaktura bigint,
  original_gissad boolean not null default false,
  grupp text not null check (grupp in ('engang_ny', 'engang_aterkommande', 'engang_ramkund', 'merforsaljning', 'avtal_nytt', 'avtal_lopande', 'ovrigt')),
  kanal text not null check (kanal in ('portal', 'fortnox')),
  kundtyp text not null check (kundtyp in ('privat', 'foretag', 'okand')),
  kundgrupp_id uuid references public.customer_groups (id),
  ny_kund boolean not null default false,
  befintlig_avtalskund boolean not null default false,
  sparad_forfragan boolean not null default false,
  web_inquiry_id uuid,
  sparad_google_ads boolean not null default false,
  fran_offert boolean not null default false,
  offert_id uuid,
  avtal_id uuid,
  portalfaktura_id uuid,
  osaker boolean not null default false,
  skal text not null,
  klassad_at timestamptz not null default now()
);

comment on table public.forsaljning_fakturaklass is
  'Klassning av varje ej makulerad Fortnox-faktura från 2026-02-02. Skrivs om av forsaljning_klassa(). belopp = netto exkl. moms, krediter negativa.';

create index if not exists forsaljning_fakturaklass_datum_idx on public.forsaljning_fakturaklass (fakturadatum);

alter table public.forsaljning_fakturaklass enable row level security;
create policy forsaljning_fakturaklass_las on public.forsaljning_fakturaklass
  for select to authenticated using (public.har_marknadsbehorighet());
