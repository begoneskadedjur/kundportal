-- Migration: Radbytet på ett avtalsutkast (utkasten i fas)
-- Datum: 2026-12-02
-- Kör denna själv i Supabase SQL Editor (Supabase-verktyget för migrationer
-- nekar filen eftersom funktionen byter fakturarader). Idempotent.
-- Kör den EFTER 20261202_invoice_generated_signature.sql (signaturkolumnen).
-- Utan den här funktionen byter webben och nattjobbet rader från klienten,
-- utan transaktion, och säger det i resultatet (atomic: false).
--
-- contract_draft_replace_rows(...) byter rader, summor och signatur på ett
-- avtalsutkast i en transaktion. Vägrar om fakturan under tiden fått
-- Fortnox-nummer, annan status eller andra rader än anroparen läste.
-- SECURITY INVOKER: RLS gäller (personal via inv_internal_all och
-- ii_internal_all, cron med service role).

-- ---------------------------------------------------------------------------
-- Radbytet på ett avtalsutkast

CREATE OR REPLACE FUNCTION public.contract_draft_replace_rows(
  p_invoice_id UUID,
  p_expected_items JSONB,
  p_items JSONB,
  p_subtotal NUMERIC,
  p_vat NUMERIC,
  p_total NUMERIC,
  p_signature TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_inv RECORD;
  v_now JSONB;
  v_status TEXT;
BEGIN
  SELECT id, status, invoice_type, invoice_number, fortnox_document_number
    INTO v_inv
    FROM invoices
   WHERE id = p_invoice_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_inv.invoice_type IS DISTINCT FROM 'contract' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_contract');
  END IF;
  IF v_inv.fortnox_document_number IS NOT NULL OR coalesce(v_inv.invoice_number, '') LIKE 'F-%' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'locked_fortnox');
  END IF;
  IF v_inv.status IS NULL OR v_inv.status NOT IN ('draft', 'pending_approval', 'ready') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'locked_status', 'status', v_inv.status);
  END IF;

  -- Raderna ska vara de som anroparen läste (ingen handändring under tiden)
  IF p_expected_items IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', ii.id,
             'line_kind', ii.line_kind,
             'article_name', ii.article_name,
             'quantity', coalesce(ii.quantity, 0),
             'unit_price', ii.unit_price,
             'total_price', ii.total_price)), '[]'::jsonb)
      INTO v_now
      FROM invoice_items ii
     WHERE ii.invoice_id = p_invoice_id;
    IF jsonb_array_length(v_now) <> jsonb_array_length(p_expected_items)
       OR NOT (v_now @> p_expected_items AND p_expected_items @> v_now) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'changed');
    END IF;
  END IF;

  DELETE FROM invoice_items WHERE invoice_id = p_invoice_id;

  INSERT INTO invoice_items (
    invoice_id, contract_id, line_kind, case_billing_item_id, article_id, article_code, article_name,
    quantity, unit_price, total_price, vat_rate, discount_percent, rot_rut_type, fastighetsbeteckning,
    station_ids, created_at
  )
  SELECT p_invoice_id, r.contract_id, r.line_kind, r.case_billing_item_id, r.article_id, r.article_code, r.article_name,
         r.quantity, r.unit_price, r.total_price, coalesce(r.vat_rate, 25), coalesce(r.discount_percent, 0),
         r.rot_rut_type, r.fastighetsbeteckning, r.station_ids,
         -- Ordningen bevaras: en mikrosekund per rad
         now() + (x.ord * interval '1 microsecond')
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(elem, ord)
    CROSS JOIN LATERAL jsonb_to_record(x.elem) AS r(
      contract_id UUID, line_kind TEXT, case_billing_item_id UUID, article_id UUID, article_code TEXT, article_name TEXT,
      quantity NUMERIC, unit_price NUMERIC, total_price NUMERIC, vat_rate NUMERIC, discount_percent NUMERIC,
      rot_rut_type TEXT, fastighetsbeteckning TEXT, station_ids UUID[]
    );

  v_status := CASE WHEN v_inv.status = 'ready' THEN 'pending_approval' ELSE v_inv.status END;
  UPDATE invoices
     SET subtotal = p_subtotal,
         vat_amount = p_vat,
         total_amount = p_total,
         generated_signature = p_signature,
         generated_at = now(),
         status = v_status
   WHERE id = p_invoice_id;

  RETURN jsonb_build_object('ok', true, 'status', v_status, 'previous_status', v_inv.status);
END;
$$;

COMMENT ON FUNCTION public.contract_draft_replace_rows(UUID, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT) IS
  'Byter rader, summor och signatur på ett redigerbart avtalsutkast utan Fortnox-nummer i en transaktion. Godkänt (ready) går tillbaka till pending_approval. Vägrar om raderna ändrats sedan anroparen läste dem.';

REVOKE ALL ON FUNCTION public.contract_draft_replace_rows(UUID, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.contract_draft_replace_rows(UUID, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated, service_role;

