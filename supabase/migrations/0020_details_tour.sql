-- 0020: one-time details form after approval, versioned app tour, admin join-date correction
alter table public.profiles
  add column tour_version int not null default 0,
  add column details_done_at timestamptz;

create function public.complete_my_details(p_joined date, p_month int, p_day int) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  if p_joined is null or p_joined > private.lagos_today() or p_joined < date '2000-01-01' then raise exception 'join_date_invalid'; end if;
  if p_month is null or p_day is null then raise exception 'birthday_incomplete'; end if;
  if p_month not between 1 and 12 or p_day < 1 or p_day > extract(day from (make_date(2024, p_month, 1) + interval '1 month - 1 day')) then raise exception 'birthday_invalid'; end if;
  update public.profiles set
    joined_at = (p_joined::timestamp + interval '12 hours') at time zone 'Africa/Lagos',
    birth_month = p_month, birth_day = p_day, details_done_at = now()
  where id = me;
end;
$$;
revoke execute on function public.complete_my_details(date, int, int) from public, anon;
grant execute on function public.complete_my_details(date, int, int) to authenticated;

create function public.mark_tour_seen(p_version int) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set tour_version = greatest(tour_version, p_version) where id = (select auth.uid());
$$;
revoke execute on function public.mark_tour_seen(int) from public, anon;
grant execute on function public.mark_tour_seen(int) to authenticated;

-- members pick their own join date, so admins can correct it (dues and milestones follow it)
create function public.admin_set_join_date(p_profile uuid, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_date is null or p_date > private.lagos_today() or p_date < date '2000-01-01' then raise exception 'join_date_invalid'; end if;
  update public.profiles set joined_at = (p_date::timestamp + interval '12 hours') at time zone 'Africa/Lagos' where id = p_profile;
end;
$$;
revoke execute on function public.admin_set_join_date(uuid, date) from public, anon;
grant execute on function public.admin_set_join_date(uuid, date) to authenticated;
