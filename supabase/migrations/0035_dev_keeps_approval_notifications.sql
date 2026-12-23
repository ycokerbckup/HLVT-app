-- 0035: the hidden developer account is cleaned hourly, but sign-up and excuse notifications are kept so the developer (an HOD) can act on them.
create or replace function private.purge_dev_data() returns void
language plpgsql security definer set search_path = '' as $$
declare d uuid[] := array(select id from public.profiles where is_dev);
begin
  if cardinality(d) = 0 then return; end if;
  delete from public.notifications where profile_id = any(d) and kind not in ('signup','excuse');
  delete from public.tickets where created_by = any(d);
  delete from public.attendance where profile_id = any(d);
  delete from public.message_saves where profile_id = any(d);
  delete from public.message_reads where profile_id = any(d);
  delete from public.channel_reads where profile_id = any(d);
  delete from public.device_tokens where profile_id = any(d);
end;
$$;
