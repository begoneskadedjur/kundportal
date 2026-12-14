-- Krav på preparat vid avslut (2026-12-14, beslutat av Christian).
-- Ett ärende får inte avslutas utan minst en rad i case_preparations eller
-- att krysset "Inget preparat använt" är ikryssat. Spärren ligger i appen
-- (arendeAvslutService.kontrolleraAvslut); kolumnen bär krysset.
-- Gäller privat, företag och avtalsärenden som inte är stationsbaserade.
-- Befintliga UPDATE-policyer (private_cases_unified_update,
-- business_cases_unified_update, cases_update_scoped) är radbaserade och
-- täcker kolumnen för teknikerns egna ärenden utan ändring.

alter table public.private_cases add column if not exists inget_preparat boolean not null default false;
alter table public.business_cases add column if not exists inget_preparat boolean not null default false;
alter table public.cases add column if not exists inget_preparat boolean not null default false;

comment on column public.private_cases.inget_preparat is 'Teknikern har kryssat Inget preparat använt. Ersätter kravet på en rad i case_preparations vid avslut.';
comment on column public.business_cases.inget_preparat is 'Teknikern har kryssat Inget preparat använt. Ersätter kravet på en rad i case_preparations vid avslut.';
comment on column public.cases.inget_preparat is 'Teknikern har kryssat Inget preparat använt. Ersätter kravet på en rad i case_preparations vid avslut.';
