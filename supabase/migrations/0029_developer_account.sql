-- 0029: hidden, read-only developer/maintenance account.
-- Set once by the owner in the SQL editor (the app cannot change it):
--   update public.profiles set status = 'active', role = 'hod', is_dev = true where email = '<developer email>';
-- Effects: invisible to every other user, excluded from counts, dues, exports and reminders, blocked from posting or moving
-- money, and its personal activity rows are cleared hourly. Full admin/HOD read and configuration powers are unchanged.
alter table public.profiles add column is_dev boolean not null default false;

create function private.is_dev() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and is_dev and status = 'active');
$$;

create function private.guard_dev_flag() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_dev is distinct from old.is_dev and (select auth.uid()) is not null then raise exception 'not_allowed'; end if;
  return new;
end;
$$;
create trigger profiles_dev_flag before update on public.profiles for each row execute function private.guard_dev_flag();

create policy profiles_hide_dev on public.profiles as restrictive for select to authenticated
  using (not is_dev or id = (select auth.uid()));

create function private.block_dev() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_dev() then raise exception 'dev_read_only'; end if;
  return new;
end;
$$;
create function private.block_dev_self() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_dev() and new.profile_id = (select auth.uid()) then raise exception 'dev_read_only'; end if;
  return new;
end;
$$;
create trigger dev_block before insert on public.messages for each row execute function private.block_dev();
create trigger dev_block before insert or update on public.message_reactions for each row execute function private.block_dev();
create trigger dev_block before insert on public.announcements for each row execute function private.block_dev();
create trigger dev_block before insert or update on public.wallet_payments for each row execute function private.block_dev();
create trigger dev_block before insert or update on public.wallet_withdrawals for each row execute function private.block_dev();
create trigger dev_block before insert on public.wallet_ledger for each row execute function private.block_dev();
create trigger dev_block before insert or update on public.dues_payments for each row execute function private.block_dev();
create trigger dev_block before insert on public.channel_members for each row execute function private.block_dev();
create trigger dev_block_self before insert or update on public.attendance for each row execute function private.block_dev_self();

create function private.purge_dev_data() returns void
language plpgsql security definer set search_path = '' as $$
declare d uuid[] := array(select id from public.profiles where is_dev);
begin
  if cardinality(d) = 0 then return; end if;
  delete from public.notifications where profile_id = any(d);
  delete from public.tickets where created_by = any(d);
  delete from public.attendance where profile_id = any(d);
  delete from public.message_saves where profile_id = any(d);
  delete from public.message_reads where profile_id = any(d);
  delete from public.channel_reads where profile_id = any(d);
  delete from public.device_tokens where profile_id = any(d);
end;
$$;
revoke execute on function private.is_dev(), private.guard_dev_flag(), private.block_dev(), private.block_dev_self(), private.purge_dev_data() from public, anon, authenticated;
select cron.schedule('purge-dev-data', '25 * * * *', 'select private.purge_dev_data()');

-- Hide the developer from every people-counting or notifying function by filtering the profiles they read.
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('private','dues_grid'),('private','send_attendance_reminders'),('private','send_celebrations'),('private','send_due_reminders'),
      ('private','celebrations'),('public','admin_dashboard'),('public','dues_report'),('public','export_members'),('public','upcoming_celebrations'),('public','lead_dashboard'))
  loop
    d := pg_get_functiondef(r.oid);
    execute replace(d, 'public.profiles', '(select * from public.profiles where not is_dev)');
  end loop;
  select pg_get_functiondef('public.mark_channel_read(uuid)'::regprocedure) into d;
  d := replace(d, 'if not private.can_read_channel(p_channel) then return; end if;', 'if not private.can_read_channel(p_channel) or private.is_dev() then return; end if;');
  execute d;
end $$;
