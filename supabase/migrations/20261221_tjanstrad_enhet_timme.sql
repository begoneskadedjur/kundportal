-- Enhet per tjänsterad i kundens prislista (styck eller timme).
-- NULL betyder 'st' överallt. Bara rader som uttryckligen satts till 'timme'
-- får timmar i ärenden, fakturautkast och Fortnox-fakturan.
-- services.unit rörs inte och används inte som fallback.

ALTER TABLE public.price_list_items
  ADD COLUMN IF NOT EXISTS unit text
  CONSTRAINT price_list_items_unit_check CHECK (unit IS NULL OR unit IN ('st', 'timme'));
COMMENT ON COLUMN public.price_list_items.unit IS
  'Enhet för tjänsteraden i prislistan: st (styck, standard) eller timme. NULL = st.';

-- Ögonblicksbild av enheten på raderna som bär antal
ALTER TABLE public.case_billing_items
  ADD COLUMN IF NOT EXISTS unit text
  CONSTRAINT case_billing_items_unit_check CHECK (unit IS NULL OR unit IN ('st', 'timme'));
COMMENT ON COLUMN public.case_billing_items.unit IS
  'Ögonblicksbild av effektiv enhet när raden lades till (st/timme). NULL = st.';

ALTER TABLE public.contract_billing_items
  ADD COLUMN IF NOT EXISTS unit text
  CONSTRAINT contract_billing_items_unit_check CHECK (unit IS NULL OR unit IN ('st', 'timme'));
COMMENT ON COLUMN public.contract_billing_items.unit IS
  'Enhet från ärenderaden (st/timme). NULL = st.';

ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS unit text
  CONSTRAINT invoice_items_unit_check CHECK (unit IS NULL OR unit IN ('st', 'timme'));
COMMENT ON COLUMN public.invoice_items.unit IS
  'Enhet på fakturaraden (st/timme). NULL = st. Timme skickas som Unit till Fortnox.';
