-- Migration: Tabell för indexserier (Arbetskostnadsindex från SCB)
-- Datum: 2026-12-01
-- Kör denna i Supabase SQL Editor
--
-- index_values håller månadsvärden för index som avtalens prisjustering
-- ska kunna räknas mot. Första serierna är Arbetskostnadsindex (AKI) för
-- privat sektor, SNI 2007 avdelning N (uthyrning, fastighetsservice och
-- andra stödtjänster, där skadedjursbekämpning ingår):
--   AKI_ARB_N  arbetare     (SCB tabell AKIAM07)
--   AKI_TJM_N  tjänstemän   (SCB tabell AKITM07)
-- Fler serier (till exempel KPI) läggs till som nya värden i series.
--
-- Raderna fylls av cron-jobbet api/cron/sync-scb-index, som skriver med
-- service role och skriver över reviderade tal (upsert på series, period).
-- period är alltid första dagen i månaden. Preliminärt och definitivt
-- värde lagras var för sig; definitivt släpar ungefär ett år och kan
-- skilja sig från det preliminära.

CREATE TABLE IF NOT EXISTS public.index_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series TEXT NOT NULL,
  period DATE NOT NULL,
  value_preliminary NUMERIC,
  value_definitive NUMERIC,
  source TEXT NOT NULL DEFAULT 'scb',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT index_values_series_period_key UNIQUE (series, period),
  CONSTRAINT index_values_period_first_of_month CHECK (EXTRACT(DAY FROM period) = 1)
);

COMMENT ON TABLE public.index_values IS
  'Månadsvärden för indexserier (AKI från SCB m.fl.) som underlag för prisjustering av avtal. Skrivs av cron-jobbet sync-scb-index.';

-- RLS: alla inloggade får läsa. Inga skrivpolicies, bara service role skriver.
ALTER TABLE public.index_values ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow read for authenticated" ON public.index_values
  FOR SELECT TO authenticated
  USING (true);

-- Trigger för updated_at
CREATE OR REPLACE FUNCTION public.update_index_values_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER index_values_updated_at
  BEFORE UPDATE ON public.index_values
  FOR EACH ROW
  EXECUTE FUNCTION public.update_index_values_updated_at();
