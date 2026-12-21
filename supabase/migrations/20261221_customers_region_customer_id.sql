-- En vanlig enhet hos en regionskund kan ligga i en region.
-- Används för fakturamärkning (enhet -> region -> huvudkund) och gruppering.
alter table public.customers
  add column if not exists region_customer_id uuid null
  references public.customers(id) on delete set null;

comment on column public.customers.region_customer_id is
  'Vanlig enhet hos en regionskund: den region (customers-rad med is_regional=true i samma organisation) som enheten ligger i. Styr märkningsordningen enhet -> region -> huvudkund. Null = ingen region.';

create index if not exists customers_region_customer_id_idx
  on public.customers(region_customer_id) where region_customer_id is not null;
