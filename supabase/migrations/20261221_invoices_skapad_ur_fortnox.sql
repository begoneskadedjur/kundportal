-- Kundkort 3, etapp 3 (ändrad 2026-12-21, beslut Christian): inga fler importerade fakturor.
-- En Fortnox-faktura som skickats direkt i Fortnox för en kund i portalen blir en vanlig
-- portalfaktura (invoices + invoice_items, is_historical = false, fortnox_document_number satt)
-- så att statussynken (webhooken och fortnox-sync) sköter betald, delbetald, förfallen och
-- krediterad som för portalens egna fakturor. "Importerad" gäller bara historik som inte finns
-- i Fortnox (gamla systemet).
--
-- Två interna fält, syns inte i UI:
--   created_from_fortnox_at           När portalen skapade fakturan ur Fortnox-fakturan.
--                                     NULL för allt portalen skapat själv.
--   credited_fortnox_document_number  På en kreditfaktura: Fortnox-numret på fakturan som krediteras.
--
-- Bara schema. Inga rader ändras. Skaparen: src/shared/fortnoxFakturaSkapare.ts (ren funktion),
-- api/_lib/fortnoxFakturaSkapare.ts (läsning och skrivning), scripts/fortnox/skapa-portalfakturor.mjs
-- (torrkörning och körning) och api/cron/fortnox-skapa-portalfakturor.ts (nattsteg, ej schemalagt).

alter table public.invoices
  add column if not exists created_from_fortnox_at timestamptz,
  add column if not exists credited_fortnox_document_number text;

comment on column public.invoices.created_from_fortnox_at is
  'Satt när portalen skapat fakturan ur en Fortnox-faktura som skickades direkt i Fortnox (kundkort 3 etapp 3). Inte importerad historik: fakturan är en vanlig portalfaktura.';
comment on column public.invoices.credited_fortnox_document_number is
  'Kreditfaktura skapad ur Fortnox: Fortnox-dokumentnumret på fakturan som krediteras.';

create index if not exists invoices_created_from_fortnox_idx
  on public.invoices (created_from_fortnox_at)
  where created_from_fortnox_at is not null;
