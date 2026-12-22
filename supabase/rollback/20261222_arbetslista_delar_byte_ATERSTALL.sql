-- Återställer funktionerna från säkerhetskopiorna som
-- 20261222_arbetslista_delar_byte.sql skapade (<namn>_fore_20261222).
-- Kör bara vid behov. Säkerhetskopiorna ligger kvar efteråt.

do $aterstall$
declare
  namn text;
  sig text;
  d text;
begin
  foreach sig in array array[
    'contract_work_items_internal(uuid)',
    'addon_decision_queue_internal(uuid)',
    'addon_pending_refresh_notifications(uuid)',
    'addon_decision_notis_hall_olast()'
  ] loop
    namn := split_part(sig, '(', 1);
    d := pg_get_functiondef(('public.' || namn || '_fore_20261222(' || split_part(sig, '(', 2))::regprocedure);
    execute replace(d, 'public.' || namn || '_fore_20261222(', 'public.' || namn || '(');
  end loop;
end
$aterstall$;
