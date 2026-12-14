-- 2026-12-14: updated_at följer ändringar på privat- och företagsärenden
--
-- cases har haft triggern update_cases_updated_at sedan länge, men private_cases
-- och business_cases har bara standardvärdet now() vid insert. Koordinatorns
-- ärendelista visar kolumnen "Senast ändrad" och behöver att updated_at
-- uppdateras vid varje UPDATE.
--
-- Återanvänder public.update_updated_at_column() (NEW.updated_at = NOW()).
-- Triggerordning: BEFORE-triggrar körs i namnordning. update_* kör efter
-- restrict_*_billing_updates (som bara jämför provisionsfälten) och efter
-- satt_avslutsdatum/kontrollera_besokstid, och ingen annan trigger läser updated_at.

CREATE OR REPLACE TRIGGER update_private_cases_updated_at
  BEFORE UPDATE ON public.private_cases
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE TRIGGER update_business_cases_updated_at
  BEFORE UPDATE ON public.business_cases
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
