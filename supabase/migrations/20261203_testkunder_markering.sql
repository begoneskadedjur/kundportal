-- Testkunder markeras på kundraden.
--
-- Övningskunderna från teknikerutbildningen, Demo AB och ROT/RUT-testkunden
-- ligger kvar i produktion för att personalen ska kunna öva. De ska inte räknas
-- med i uppföljning och statistik. Sidan Månadens kontroller är den första som
-- läser markeringen; teknikernas egna vyer visar testkunderna som förut.
--
-- Beslut av Christian 2026-12-03: "du kan markera mina testkunder som
-- testkunder (inkl Demo AB)".

alter table public.customers
  add column if not exists is_test_customer boolean not null default false;

comment on column public.customers.is_test_customer is
  'Testkund eller övningskund. Räknas inte med i uppföljning och statistik (Månadens kontroller).';

update public.customers
   set is_test_customer = true
 where is_test_customer = false
   and (company_name = 'Demo AB'
     or company_name ilike 'Övning %'
     or company_name ilike 'DEMO TEST %');
