-- F-642 (WBAB, HK 5007) och F-643 (FEV, HK 5004) kopplas till de sammanslagna avtalen
-- KÖRD 2026-12-09 via execute_sql, efter Christians ja samma dag.
--
-- Bakgrund: FEV och WBAB slogs ihop till ett avtal vardera 2026-12-05
-- (docs/avtalskarta2/etapp4-torrkorning.md, "Körd 2026-12-05"). Kunderna räknas
-- inte längre som samlingskunder, så avtalsplanen letar samlingsfakturor via
-- radernas avtal (invoice_items.contract_id). F-642 och F-643 hade contract_id
-- null på alla rader, och 2026 års premie visades som "Passerad period utan
-- faktura i portalen. Importera från Fortnox."
--
-- Ändring: bara invoice_items.contract_id på de sju premieraderna. Inga belopp,
-- datum, status, invoices.contract_id eller is_consolidated ändras. Fakturorna
-- är fortfarande samlingsfakturor (contract_id null, is_consolidated true),
-- samma form som 2027 års utkast INV-202609-0334 och INV-202610-13176.
--
-- Avstämning före körning:
--   F-643 = Fortnox 643: 6 842 + 5 688 + 5 688 + 16 896 = 35 114 kr exkl. moms,
--          lika med delarna Pos. 6–9 och premietrappan (35 114).
--   F-642 = Fortnox 642: 19 698 + 20 x 1 446 + 25 973 = 74 591 kr exkl. moms,
--          lika med delarna Pos. 1–3 och premietrappan (74 591).
--   Period på fakturan 2026-07-01 t.o.m. 2027-06-30, avtalsåret 2026-06-30
--   t.o.m. 2027-06-29. Överlapp 364 av 365 dagar, täcker perioden.
--
-- Effekt (plan-dump --today=2026-12-09, före/efter): exakt två rader ändras,
-- premium 2026-06-30 för bca4c235 och d86fbf4e går från uncovered till
-- consolidated (F-643 respektive F-642). Cron-dry identisk, inga skrivförsök.

-- Rader som påverkas (ska ge 7 rader före körning, 0 efter)
select i.invoice_number, ii.id, ii.contract_id, ii.total_price
from invoice_items ii
join invoices i on i.id = ii.invoice_id
where ii.id in (
  '9c65e0b2-9c84-415e-8b39-843da4050b46',
  'd76cb699-5c42-488f-8d03-7bc780dd6ca3',
  'e265dac0-6515-423c-ba72-adbe228ee751',
  '03840716-c41f-4ed5-a853-745e55aa82d9',
  '2436935e-1b90-4572-886d-192d252cd76b',
  '594ea7ce-882a-41c7-8122-7a0f0c736470',
  '7f2e07d7-6c0f-4ba1-a33b-dca8373b1c87'
)
and ii.contract_id is null
order by i.invoice_number;

-- F-643 (FEV) -> avtal bca4c235
-- Pos. 6 Avfallsanläggning 6 842
update invoice_items set contract_id = 'bca4c235-e9ad-421d-9ef9-3a94550ac6be'
where id = '9c65e0b2-9c84-415e-8b39-843da4050b46' and invoice_id = '4219a91c-099e-4be1-9a97-482d4c35738e' and contract_id is null;
-- Pos. 7 Kraftvärmeverket 5 688
update invoice_items set contract_id = 'bca4c235-e9ad-421d-9ef9-3a94550ac6be'
where id = 'd76cb699-5c42-488f-8d03-7bc780dd6ca3' and invoice_id = '4219a91c-099e-4be1-9a97-482d4c35738e' and contract_id is null;
-- Pos. 8 Huvudkontor 5 688
update invoice_items set contract_id = 'bca4c235-e9ad-421d-9ef9-3a94550ac6be'
where id = 'e265dac0-6515-423c-ba72-adbe228ee751' and invoice_id = '4219a91c-099e-4be1-9a97-482d4c35738e' and contract_id is null;
-- Pos. 9 Reningsverk 16 896
update invoice_items set contract_id = 'bca4c235-e9ad-421d-9ef9-3a94550ac6be'
where id = '03840716-c41f-4ed5-a853-745e55aa82d9' and invoice_id = '4219a91c-099e-4be1-9a97-482d4c35738e' and contract_id is null;

-- F-642 (WBAB) -> avtal d86fbf4e
-- Pos. 1 Avfallsanläggningar 19 698
update invoice_items set contract_id = 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9'
where id = '2436935e-1b90-4572-886d-192d252cd76b' and invoice_id = 'd790cd50-d289-4b11-b29f-076bdf2441cf' and contract_id is null;
-- Pos. 2 Tryckstegringsstationer 20 x 1 446 = 28 920
update invoice_items set contract_id = 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9'
where id = '594ea7ce-882a-41c7-8122-7a0f0c736470' and invoice_id = 'd790cd50-d289-4b11-b29f-076bdf2441cf' and contract_id is null;
-- Pos. 3 Reningsverk, vattenverk och vattentorn 25 973
update invoice_items set contract_id = 'd86fbf4e-7a59-41c9-a4a4-d830f7c2e2e9'
where id = '7f2e07d7-6c0f-4ba1-a33b-dca8373b1c87' and invoice_id = 'd790cd50-d289-4b11-b29f-076bdf2441cf' and contract_id is null;
