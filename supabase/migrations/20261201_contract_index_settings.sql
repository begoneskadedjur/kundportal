-- Migration: Indexvillkor per avtal (prisjustering)
-- Datum: 2026-12-01
-- Kör denna i Supabase SQL Editor. Idempotent, kan köras flera gånger.
--
-- Avtalets prisjustering en gång per år på avtalsdagen. Beräkningen bor i
-- src/shared/contractIndexation.ts och används av Planera fakturor och
-- cron-jobbet generate-continuing-contracts.
--
--   index_mode           null = ej bestämt, 'none' = justeras inte,
--                        'manual' = manuellt, 'aki' = följer AKI
--   index_series         null eller 'AKI_ARB_N' / 'AKI_TJM_N'. Appen använder
--                        AKI_ARB_N när läget är 'aki' och fältet är null.
--   index_floor_percent  gränsen Lägst, procent per år (null = ingen)
--   index_cap_percent    gränsen Högst, procent per år (null = ingen)
--   index_notify         mejla kunden före prisjusteringen (av som förval)
--   index_notified_for   avtalsdagen som senaste aviseringsmejl gällde
--
-- RLS: inga nya policies. contracts har redan contracts_admin_koordinator_update
-- (is_admin, is_koordinator, roll koordinator eller säljare), som täcker de nya
-- kolumnerna. Automatiska indexsteg skrivs i contract_premium_events, som alla
-- inloggade får skriva i (authenticated_write_premium_events), och av cron med
-- service role.

ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS index_mode TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS index_series TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS index_floor_percent NUMERIC;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS index_cap_percent NUMERIC;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS index_notify BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS index_notified_for DATE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contracts_index_mode_check') THEN
    ALTER TABLE public.contracts
      ADD CONSTRAINT contracts_index_mode_check
      CHECK (index_mode IS NULL OR index_mode IN ('none', 'manual', 'aki'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contracts_index_series_check') THEN
    ALTER TABLE public.contracts
      ADD CONSTRAINT contracts_index_series_check
      CHECK (index_series IS NULL OR index_series IN ('AKI_ARB_N', 'AKI_TJM_N'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contracts_index_limits_check') THEN
    ALTER TABLE public.contracts
      ADD CONSTRAINT contracts_index_limits_check
      CHECK (
        index_floor_percent IS NULL OR index_cap_percent IS NULL
        OR index_floor_percent <= index_cap_percent
      );
  END IF;
END $$;

COMMENT ON COLUMN public.contracts.index_mode IS
  'Prisjustering: null = ej bestämt, none = justeras inte, manual = manuellt, aki = följer AKI (src/shared/contractIndexation.ts).';
COMMENT ON COLUMN public.contracts.index_series IS
  'Indexserie när index_mode = aki: AKI_ARB_N eller AKI_TJM_N. null = AKI_ARB_N.';
COMMENT ON COLUMN public.contracts.index_floor_percent IS 'Lägsta justering i procent per år (null = ingen gräns).';
COMMENT ON COLUMN public.contracts.index_cap_percent IS 'Högsta justering i procent per år (null = ingen gräns).';
COMMENT ON COLUMN public.contracts.index_notify IS 'Mejla kunden före prisjusteringen.';
COMMENT ON COLUMN public.contracts.index_notified_for IS 'Avtalsdagen som senaste aviseringsmejl gällde.';
