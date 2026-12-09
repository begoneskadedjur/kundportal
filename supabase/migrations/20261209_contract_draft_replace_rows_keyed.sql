-- 2026-12-09: tilläggsutkast utan märkningsnyckel får sin hemgrupp.
--
-- Tilläggsutkast (contract_invoice_kind = 'equipment') som skapades innan
-- delningen per märkning fanns saknar marking_key. Omräkningen av utkasten
-- (src/shared/contractDraftSyncRunner.ts) ger dem en hemgrupp och skriver
-- marking_key och invoice_marking i samma transaktion som raderna, summorna
-- och signaturen. Bytet av raderna görs av contract_draft_replace_rows (samma
-- kontroller: redigerbar status, inget Fortnox-nummer, inte F-faktura, samma
-- rader som lästes). Nyckeln skrivs bara om fakturan fortfarande saknar
-- nyckel och ingen annan faktura redan har nyckeln för samma avtal, typ,
-- periodstart och faktureringsgrupp. Vägrar något rullas allt tillbaka.
--
-- Ny funktion (create or replace), ingen ändring av contract_draft_replace_rows.

CREATE OR REPLACE FUNCTION public.contract_draft_replace_rows_keyed(
  p_invoice_id UUID,
  p_expected_items JSONB,
  p_items JSONB,
  p_subtotal NUMERIC,
  p_vat NUMERIC,
  p_total NUMERIC,
  p_signature TEXT,
  p_marking_key TEXT,
  p_invoice_marking TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_inv RECORD;
  v_res JSONB;
  v_key TEXT := nullif(btrim(coalesce(p_marking_key, '')), '');
BEGIN
  SELECT id, contract_id, contract_invoice_kind, billing_period_start, marking_key, addon_billing_group_id
    INTO v_inv
    FROM invoices
   WHERE id = p_invoice_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_inv.marking_key IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'key_changed');
  END IF;
  IF v_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM invoices o
     WHERE o.id <> p_invoice_id
       AND o.invoice_type = 'contract'
       AND o.contract_id = v_inv.contract_id
       AND o.contract_invoice_kind = v_inv.contract_invoice_kind
       AND o.billing_period_start = v_inv.billing_period_start
       AND coalesce(o.marking_key, '') = v_key
       AND coalesce(o.addon_billing_group_id::text, '') = coalesce(v_inv.addon_billing_group_id::text, '')
       AND o.status <> 'cancelled'
       AND coalesce(o.invoice_number, '') NOT LIKE 'F-%'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'key_taken');
  END IF;

  v_res := public.contract_draft_replace_rows(p_invoice_id, p_expected_items, p_items, p_subtotal, p_vat, p_total, p_signature);
  IF coalesce((v_res->>'ok')::boolean, false) IS NOT TRUE THEN
    RETURN v_res;
  END IF;

  UPDATE invoices
     SET marking_key = v_key,
         invoice_marking = p_invoice_marking
   WHERE id = p_invoice_id;

  RETURN v_res || jsonb_build_object('marking_key', v_key);
END;
$function$;

REVOKE ALL ON FUNCTION public.contract_draft_replace_rows_keyed(UUID, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.contract_draft_replace_rows_keyed(UUID, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.contract_draft_replace_rows_keyed(UUID, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM anon;
