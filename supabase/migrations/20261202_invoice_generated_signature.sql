-- Migration: Utkasten håller sig i fas (signatur, säker radbyte, tillägg följer indexet)
-- Datum: 2026-12-02
-- Kör denna i Supabase SQL Editor eller med migrationsverktyget. Idempotent.
-- Kör den FÖRE den kod som använder den (3.134): utan den skapas fakturor som
-- förut men utan signatur, omräkningen skriver inget och automatiska indexsteg
-- läggs inte in (felet syns i nattjobbets summering och i Planera fakturor).
--
-- Innehåll:
--   1. invoices.generated_signature, invoices.generated_at
--      Signaturen av raderna, märkningen och anteckningen som generatorn,
--      nattjobbet eller signeringen senast skrev på avtalsutkastet
--      (src/shared/draftSignature.ts). Stämmer fakturan inte med signaturen
--      är den ändrad för hand och lämnas av all automatisk omräkning.
--      Ingen bakåtfyllnad: signaturen sätts när utkastet nästa gång skrivs.
--   2. contract_index_addon_uplifts
--      Logg över tilläggsrader och tilläggsstationer som räknats upp av ett
--      automatiskt indexsteg (gammalt och nytt pris). Ger "planen före
--      ändringen" för utkast utan signatur och ett andra skydd mot dubbel
--      uppräkning (unikt på avtal, avtalsdag, typ och rad).
--   3. contract_draft_replace_rows ligger i en egen fil,
--      20261202_contract_draft_replace_rows.sql, som körs i SQL-editorn.
--   4. apply_auto_index_step(...)
--      Lägger ett automatiskt indexsteg och räknar upp avtalets tilläggsrader
--      och tilläggsstationer med samma procent, i samma transaktion och
--      exakt en gång per steg. SECURITY DEFINER med egen behörighetskontroll
--      (service role, eller aktiv admin, koordinator eller säljare).

-- ---------------------------------------------------------------------------
-- 1. Signaturen

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS generated_signature TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ;

COMMENT ON COLUMN public.invoices.generated_signature IS
  'Signaturen (src/shared/draftSignature.ts) av rader, märkning och anteckning som generatorn senast skrev på avtalsutkastet. Skrivs aldrig vid handredigering.';
COMMENT ON COLUMN public.invoices.generated_at IS 'När generatorn senast skrev avtalsutkastets rader.';

-- ---------------------------------------------------------------------------
-- 2. Loggen över uppräknade tillägg

CREATE TABLE IF NOT EXISTS public.contract_index_addon_uplifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Inga främmande nycklar: loggen ska finnas kvar även om steget eller avtalet tas bort
  premium_event_id UUID,
  contract_id UUID NOT NULL,
  effective_from DATE NOT NULL,
  target_kind TEXT NOT NULL,
  target_id UUID NOT NULL,
  old_price NUMERIC,
  new_price NUMERIC,
  percent NUMERIC NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT contract_index_addon_uplifts_kind_check CHECK (target_kind IN ('line', 'outdoor_station', 'indoor_station')),
  CONSTRAINT contract_index_addon_uplifts_once UNIQUE (contract_id, effective_from, target_kind, target_id)
);

CREATE INDEX IF NOT EXISTS idx_contract_index_addon_uplifts_contract
  ON public.contract_index_addon_uplifts (contract_id, effective_from);

COMMENT ON TABLE public.contract_index_addon_uplifts IS
  'Tilläggsrader (line, case_billing_items) och tilläggsstationer (outdoor_station, indoor_station) som räknats upp av ett automatiskt indexsteg. Skrivs bara av apply_auto_index_step.';

ALTER TABLE public.contract_index_addon_uplifts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contract_index_addon_uplifts' AND policyname = 'Allow read for authenticated'
  ) THEN
    CREATE POLICY "Allow read for authenticated" ON public.contract_index_addon_uplifts
      FOR SELECT TO authenticated USING (true);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Automatiskt indexsteg med tilläggen, exakt en gång

CREATE OR REPLACE FUNCTION public.apply_auto_index_step(
  p_contract_id UUID,
  p_effective_from DATE,
  p_annual_value NUMERIC,
  p_percent NUMERIC,
  p_index_reference TEXT,
  p_note TEXT,
  p_created_by TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_step_id UUID;
  v_factor NUMERIC;
  v_lines INT := 0;
  v_stations INT := 0;
  r RECORD;
  v_new NUMERIC;
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR EXISTS (
      SELECT 1 FROM profiles p
       WHERE p.user_id = auth.uid() AND p.is_active = true
         AND (p.role IN ('admin', 'koordinator', 'säljare') OR p.is_admin = true OR p.is_koordinator = true)
    )
  ) THEN
    RAISE EXCEPTION 'Behörighet saknas';
  END IF;
  IF p_contract_id IS NULL OR p_effective_from IS NULL OR p_annual_value IS NULL OR p_annual_value <= 0 THEN
    RAISE EXCEPTION 'Avtal, datum och årspremie krävs';
  END IF;
  IF p_percent IS NULL OR p_percent <= 0 THEN
    RAISE EXCEPTION 'Procenten måste vara större än noll';
  END IF;

  -- Ett anrop i taget per avtal
  PERFORM 1 FROM contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Avtalet finns inte';
  END IF;

  -- Regel 7: en justering på avtalsdagen eller en indexering under avtalsåret
  -- (avtalsdagen minus ett år, avtalsdagen] gäller redan
  IF EXISTS (
    SELECT 1 FROM contract_premium_events
     WHERE contract_id = p_contract_id
       AND ((event_type = 'adjustment' AND effective_from = p_effective_from)
         OR (event_type = 'indexation' AND effective_from > (p_effective_from - interval '1 year')::date AND effective_from <= p_effective_from))
  ) THEN
    RETURN jsonb_build_object('inserted', false, 'reason', 'exists');
  END IF;

  INSERT INTO contract_premium_events (
    contract_id, effective_from, annual_value, event_type, source, percent, index_reference, note, created_by
  ) VALUES (
    p_contract_id, p_effective_from, round(p_annual_value), 'indexation', 'auto_index', p_percent, p_index_reference, p_note, p_created_by
  )
  RETURNING id INTO v_step_id;

  v_factor := 1 + p_percent / 100;

  -- Tilläggsrader utanför premien (§ 6, per år och per månad), samma avrundning
  -- som indexContracts: à-pris på hela ören, summa = à-pris × antal på hela ören.
  -- Raderna först: stationernas trigger synkar sedan raderna från de nya
  -- stationspriserna (sync_addon_period_lines), utan att räkna upp en gång till.
  FOR r IN
    SELECT id, unit_price, quantity, billing_model
      FROM case_billing_items
     WHERE case_id = p_contract_id AND case_type = 'contract' AND item_type = 'service'
       AND billing_model IN ('per_year', 'per_month')
       AND status <> 'cancelled'
       AND NOT coalesce(is_addon_labour_line, false)
       AND NOT coalesce(is_addon_prorata_line, false)
       AND coalesce(unit_price, 0) > 0
     FOR UPDATE
  LOOP
    v_new := round(r.unit_price * v_factor, 2);
    INSERT INTO contract_index_addon_uplifts (premium_event_id, contract_id, effective_from, target_kind, target_id, old_price, new_price, percent)
    VALUES (v_step_id, p_contract_id, p_effective_from, 'line', r.id, r.unit_price, v_new, p_percent);
    UPDATE case_billing_items
       SET unit_price = v_new,
           discounted_price = v_new,
           total_price = round(v_new * coalesce(quantity, 0), 2),
           addon_annual_unit_price = CASE WHEN r.billing_model = 'per_month' THEN round(v_new * 12, 2) ELSE v_new END,
           updated_at = now()
     WHERE id = r.id;
    v_lines := v_lines + 1;
  END LOOP;

  -- Tilläggsstationernas årspris (källan som synken räknar raderna ur)
  FOR r IN
    SELECT id, addon_unit_price_annual
      FROM equipment_placements
     WHERE addon_contract_id = p_contract_id AND is_addon = true AND status = 'active'
       AND coalesce(addon_contract_mode, 'separate') = 'separate'
       AND addon_billing_model IN ('per_year', 'per_month')
       AND coalesce(addon_unit_price_annual, 0) > 0
     FOR UPDATE
  LOOP
    v_new := round(r.addon_unit_price_annual * v_factor, 2);
    INSERT INTO contract_index_addon_uplifts (premium_event_id, contract_id, effective_from, target_kind, target_id, old_price, new_price, percent)
    VALUES (v_step_id, p_contract_id, p_effective_from, 'outdoor_station', r.id, r.addon_unit_price_annual, v_new, p_percent);
    UPDATE equipment_placements SET addon_unit_price_annual = v_new WHERE id = r.id;
    v_stations := v_stations + 1;
  END LOOP;

  FOR r IN
    SELECT id, addon_unit_price_annual
      FROM indoor_stations
     WHERE addon_contract_id = p_contract_id AND is_addon = true AND status = 'active'
       AND coalesce(addon_contract_mode, 'separate') = 'separate'
       AND addon_billing_model IN ('per_year', 'per_month')
       AND coalesce(addon_unit_price_annual, 0) > 0
     FOR UPDATE
  LOOP
    v_new := round(r.addon_unit_price_annual * v_factor, 2);
    INSERT INTO contract_index_addon_uplifts (premium_event_id, contract_id, effective_from, target_kind, target_id, old_price, new_price, percent)
    VALUES (v_step_id, p_contract_id, p_effective_from, 'indoor_station', r.id, r.addon_unit_price_annual, v_new, p_percent);
    UPDATE indoor_stations SET addon_unit_price_annual = v_new WHERE id = r.id;
    v_stations := v_stations + 1;
  END LOOP;

  RETURN jsonb_build_object('inserted', true, 'step_id', v_step_id, 'lines', v_lines, 'stations', v_stations);
END;
$$;

COMMENT ON FUNCTION public.apply_auto_index_step(UUID, DATE, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) IS
  'Automatiskt indexsteg (source auto_index) och uppräkning av avtalets tilläggsrader och tilläggsstationer med samma procent, i en transaktion. Gör ingenting om avtalsåret redan har en indexering eller avtalsdagen en justering.';

REVOKE ALL ON FUNCTION public.apply_auto_index_step(UUID, DATE, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_auto_index_step(UUID, DATE, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;
