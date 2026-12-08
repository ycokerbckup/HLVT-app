-- Supabase blocks UPDATE without WHERE for API roles; the singleton row needs an explicit filter.
create or replace function public.set_dues(p_member bigint, p_leader bigint, p_start date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_hod() then raise exception 'not_allowed'; end if;
  if p_member < 0 or p_leader < 0 then raise exception 'dues_bad_amount'; end if;
  update public.dues_settings set member_kobo = p_member, leader_kobo = p_leader,
    start_month = date_trunc('month', p_start)::date, updated_by = (select auth.uid()), updated_at = now()
  where id;
end;
$$;
