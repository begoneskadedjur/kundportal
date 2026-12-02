-- Premietrappan (contract_premium_events): behörighet, steg 2 av 2.
--
-- KÖR FÖRST NÄR KODEN ÄR UTE: tillägg i premien går via
-- premium_add_addition_step, arv från importrest via premium_events_move,
-- setPremium ändrar bara trappan för admin, och teknikerns ärendeavslut räknar
-- inte längre om fakturaplanen. Körs steg 2 före det slutar koordinatorns
-- tillägg att fungera utan felmeddelande (ett UPDATE som RLS nekar ger 0 rader).
--
-- Steg 2:
--   * Bara kontoret läser trappan (teknikerns läsundantag tas bort).
--   * Bara admin ändrar och tar bort befintliga steg.
--   * Nya steg: som i steg 1 (kontoret; adjustment bara admin).
--
-- Inget tas bort (Supabase-verktyget nekar DROP): läsregeln ändras på plats och
-- admin-kravet läggs som två begränsande regler. Kan köras om.

begin;

alter policy premium_events_select on public.contract_premium_events
  using ((select public.premium_events_is_office()));

do $p$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
                 and policyname = 'premium_events_update_admin') then
    create policy premium_events_update_admin on public.contract_premium_events
      as restrictive for update to authenticated
      using ((select public.premium_events_is_admin()))
      with check ((select public.premium_events_is_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contract_premium_events'
                 and policyname = 'premium_events_delete_admin') then
    create policy premium_events_delete_admin on public.contract_premium_events
      as restrictive for delete to authenticated
      using ((select public.premium_events_is_admin()));
  end if;
end
$p$;

commit;
