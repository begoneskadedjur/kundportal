-- Borttagna ärenden: spara vem som tog bort ärendet (profil + namn), oavsett roll.
-- deleted_by_technician_id/name finns kvar och sätts som förut för tekniker;
-- de nya kolumnerna sätts av deleteCase (caseDeleteService.ts) från inloggad profil,
-- så att även koordinator och admin syns i statistiken (/admin/avslutade-arenden).

ALTER TABLE public.private_cases
  ADD COLUMN IF NOT EXISTS deleted_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_name text;

ALTER TABLE public.business_cases
  ADD COLUMN IF NOT EXISTS deleted_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_name text;

ALTER TABLE public.cases
  ADD COLUMN IF NOT EXISTS deleted_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_name text;

COMMENT ON COLUMN public.private_cases.deleted_by_profile_id IS 'Profilen som tog bort ärendet (deleteCase). NULL för rader borttagna före 2026-12-14.';
COMMENT ON COLUMN public.private_cases.deleted_by_name IS 'Namn på den som tog bort ärendet, vid borttagningstillfället.';
COMMENT ON COLUMN public.business_cases.deleted_by_profile_id IS 'Profilen som tog bort ärendet (deleteCase). NULL för rader borttagna före 2026-12-14.';
COMMENT ON COLUMN public.business_cases.deleted_by_name IS 'Namn på den som tog bort ärendet, vid borttagningstillfället.';
COMMENT ON COLUMN public.cases.deleted_by_profile_id IS 'Profilen som tog bort ärendet (deleteCase). NULL för rader borttagna före 2026-12-14 och för schemats egna borttagningar.';
COMMENT ON COLUMN public.cases.deleted_by_name IS 'Namn på den som tog bort ärendet, vid borttagningstillfället.';
