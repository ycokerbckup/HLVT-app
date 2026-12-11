-- 0031: while dues are off, no dues payment can be started (dues_quote) and no dues reminders are sent.
do $$
declare d text; res text; stop text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'public' and p.proname = 'dues_quote';
  n := regexp_replace(d, '\mbegin\M', E'begin\n  if not public.dues_enabled() then raise exception ''dues_locked''; end if;', 'i');
  if n = d or position('dues_locked' in n) = 0 then raise exception 'dues_quote not patched'; end if;
  execute n;
  select pg_get_functiondef(p.oid), pg_get_function_result(p.oid) into d, res from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'private' and p.proname = 'send_due_reminders';
  stop := case when res = 'void' then 'return;' when res = 'integer' then 'return 0;' else null end;
  if stop is null then raise exception 'unexpected return type %', res; end if;
  n := regexp_replace(d, '\mbegin\M', E'begin\n  if not public.dues_enabled() then ' || stop || ' end if;', 'i');
  if n = d or position('dues_enabled' in n) = 0 then raise exception 'send_due_reminders not patched'; end if;
  execute n;
end $$;
