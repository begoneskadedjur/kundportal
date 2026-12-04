-- Avtalskarta 2, etapp 0 (2026-12-04): egen period per fakturarad.
-- En glappfaktura kan ha rader med olika slutdag (per år till avtalsåret, per
-- månad till nästa månadsperiod) när de delar startdag och märkning. Unika
-- indexet tillåter bara en glappfaktura per avtal, startdag och märkning, så
-- de läggs på samma faktura. Täckningen som skrivs när fakturan låses tog
-- fakturans slutdag för alla stationer; nu tas radens egen period när den finns.
-- Rader utan period (alla befintliga) fungerar exakt som förut.

alter table public.invoice_items add column if not exists period_from date;
alter table public.invoice_items add column if not exists period_to date;

comment on column public.invoice_items.period_from is
  'Radens egen period (första dag), när den skiljer sig från fakturans. Null = fakturans period.';
comment on column public.invoice_items.period_to is
  'Radens egen period (sista dag), när den skiljer sig från fakturans. Null = fakturans period.';

do $patch$
declare
  d text := pg_get_functiondef('public.trg_invoice_locked_coverage()'::regprocedure);
  old_sel constant text := 'select ii.id, ii.station_ids
      from invoice_items ii';
  new_sel constant text := 'select ii.id, ii.station_ids, ii.period_from, ii.period_to
      from invoice_items ii';
  old_per constant text := 'v_from := greatest(new.billing_period_start, coalesce(st.effective_from, new.billing_period_start));
        v_to := new.billing_period_end;';
  new_per constant text := 'v_from := greatest(coalesce(it.period_from, new.billing_period_start), coalesce(st.effective_from, it.period_from, new.billing_period_start));
        v_to := coalesce(it.period_to, new.billing_period_end);';
begin
  if position(new_sel in d) > 0 then
    raise notice 'trg_invoice_locked_coverage är redan uppdaterad';
    return;
  end if;
  if position(old_sel in d) = 0 or position(old_per in d) = 0 then
    raise exception 'trg_invoice_locked_coverage: hittade inte raderna som ska bytas, inget ändrat';
  end if;
  d := replace(d, old_sel, new_sel);
  d := replace(d, old_per, new_per);
  execute d;
end
$patch$;
