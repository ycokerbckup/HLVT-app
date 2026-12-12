-- 0033: the dues switch (dues_settings.enabled) now locks every money moment: withdrawals as well as dues.
-- Giving is blocked in the wallet-pay edge function with the same switch.
do $$
declare d text; n text; f text;
begin
  foreach f in array array['request_withdrawal','decide_withdrawal','confirm_disbursed'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'public' and p.proname = f;
    n := regexp_replace(d, '\mbegin\M', E'begin\n  if not public.dues_enabled() then raise exception ''payments_locked''; end if;', 'i');
    if n = d or position('payments_locked' in n) = 0 then raise exception '% not patched', f; end if;
    execute n;
  end loop;
end $$;
