-- 0016_dues: monthly dues (member and leader rates), pay ahead, tracker, reminders, unavailability, suspended access, online check-in

alter table public.profiles add column joined_at timestamptz, add column promoted_at timestamptz;
update public.profiles set joined_at = created_at where status in ('active','suspended');
create function private.track_profile_dates() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status in ('active','suspended') and new.joined_at is null then new.joined_at := now(); end if;
  if old.role = 'assimilation_member' and new.role <> 'assimilation_member' then new.promoted_at := now(); end if;
  return new;
end;
$$;
create trigger profiles_track_dates before update on public.profiles for each row execute function private.track_profile_dates();

create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status in ('active','suspended'));
$$;
revoke execute on function private.is_member() from public, anon;
grant execute on function private.is_member() to authenticated;

create table public.dues_settings (
  id boolean primary key default true check (id),
  member_kobo bigint not null default 0 check (member_kobo between 0 and 100000000),
  leader_kobo bigint not null default 0 check (leader_kobo between 0 and 100000000),
  start_month date not null default (date_trunc('month', now() at time zone 'Africa/Lagos'))::date check (start_month = date_trunc('month', start_month)::date),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index dues_settings_by_idx on public.dues_settings (updated_by);
insert into public.dues_settings default values;

create table public.member_unavailability (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  starts_on date not null,
  ends_on date,
  note text check (char_length(note) <= 200),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index member_unavail_profile_idx on public.member_unavailability (profile_id);
create index member_unavail_by_idx on public.member_unavailability (created_by);

alter table public.wallet_payments add column dues_months date[];
create table public.dues_payments (
  profile_id uuid not null references public.profiles(id) on delete restrict,
  month date not null check (month = date_trunc('month', month)::date),
  payment_id uuid not null references public.wallet_payments(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo > 0),
  primary key (profile_id, month)
);
create index dues_payments_payment_idx on public.dues_payments (payment_id);

alter table public.dues_settings enable row level security;
alter table public.member_unavailability enable row level security;
alter table public.dues_payments enable row level security;
create policy ds_select on public.dues_settings for select to authenticated using (private.is_member());
create policy mu_select on public.member_unavailability for select to authenticated using (profile_id = (select auth.uid()) or private.is_admin());
create policy dp_select on public.dues_payments for select to authenticated using (profile_id = (select auth.uid()) or private.is_admin());
revoke all on public.dues_settings, public.member_unavailability, public.dues_payments from anon, authenticated;
grant select on public.dues_settings, public.member_unavailability, public.dues_payments to authenticated;

-- helpers
create function private.lagos_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Africa/Lagos')::date;
$$;
create function private.dues_applies(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_profile and status in ('active','suspended') and role <> 'assimilation_member');
$$;
create function private.dues_rate(p_profile uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when p.role in ('hod','assistant_hod') or exists (select 1 from public.team_members tm where tm.profile_id = p.id and tm.is_lead)
              then s.leader_kobo else s.member_kobo end
  from public.profiles p, public.dues_settings s where p.id = p_profile;
$$;
create function private.dues_first_month(p_profile uuid) returns date
language sql stable security definer set search_path = '' as $$
  select greatest(s.start_month, date_trunc('month', coalesce(p.promoted_at, p.joined_at, p.created_at) at time zone 'Africa/Lagos')::date)
  from public.profiles p, public.dues_settings s where p.id = p_profile;
$$;
create function private.month_waived(p_profile uuid, p_month date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_unavailability u where u.profile_id = p_profile
    and u.starts_on <= p_month and (u.ends_on is null or u.ends_on >= (p_month + interval '1 month - 1 day')::date));
$$;
create function private.dues_grid(p_from date, p_to date, p_profile uuid default null)
returns table (profile_id uuid, month date, status text, rate_kobo bigint)
language sql stable security definer set search_path = '' as $$
  with cur as (select date_trunc('month', private.lagos_today())::date as m),
  people as (select p.id, private.dues_first_month(p.id) as first_m, private.dues_rate(p.id) as rate
             from public.profiles p where private.dues_applies(p.id) and (p_profile is null or p.id = p_profile)),
  g as (select pe.id, mm::date as month, pe.rate
        from people pe cross join generate_series(date_trunc('month', p_from)::date, date_trunc('month', p_to)::date, interval '1 month') mm
        where mm::date >= pe.first_m)
  select g.id, g.month,
    case when exists (select 1 from public.dues_payments d where d.profile_id = g.id and d.month = g.month) then 'paid'
         when private.month_waived(g.id, g.month) then 'waived'
         when g.month <= (select m from cur) then 'owing' else 'upcoming' end,
    g.rate
  from g;
$$;
revoke execute on function private.lagos_today(), private.dues_applies(uuid), private.dues_rate(uuid), private.dues_first_month(uuid),
  private.month_waived(uuid, date), private.dues_grid(date, date, uuid) from public, anon, authenticated;

-- what the signed-in person owes and can pay
create function public.my_dues() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); cur date := date_trunc('month', private.lagos_today())::date; res jsonb;
begin
  if not private.is_member() then raise exception 'not_allowed'; end if;
  if not private.dues_applies(me) then return jsonb_build_object('applies', false); end if;
  select jsonb_build_object('applies', true, 'rate_kobo', private.dues_rate(me),
    'months', coalesce(jsonb_agg(jsonb_build_object('month', g.month, 'status', g.status) order by g.month), '[]'::jsonb))
  into res
  from private.dues_grid(private.dues_first_month(me), (cur + interval '12 months')::date, me) g;
  return res;
end;
$$;

-- edge function only: price the oldest N unpaid months
create function public.dues_quote(p_profile uuid, p_count int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cur date := date_trunc('month', private.lagos_today())::date; rate bigint; ms date[];
begin
  if not private.dues_applies(p_profile) then raise exception 'dues_not_applicable'; end if;
  rate := private.dues_rate(p_profile);
  if rate <= 0 then raise exception 'dues_not_set'; end if;
  select array_agg(month order by month) into ms from (
    select g.month from private.dues_grid(private.dues_first_month(p_profile), (cur + interval '12 months')::date, p_profile) g
    where g.status in ('owing','upcoming') order by g.month limit greatest(p_count, 0)) x;
  if ms is null or cardinality(ms) <> p_count or p_count < 1 then raise exception 'dues_bad_count'; end if;
  return jsonb_build_object('months', to_jsonb(ms), 'rate_kobo', rate, 'total_kobo', rate * p_count);
end;
$$;
revoke execute on function public.dues_quote(uuid, int) from public, anon, authenticated;
grant execute on function public.dues_quote(uuid, int) to service_role;

create function public.set_dues(p_member bigint, p_leader bigint, p_start date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_hod() then raise exception 'not_allowed'; end if;
  if p_member < 0 or p_leader < 0 then raise exception 'dues_bad_amount'; end if;
  update public.dues_settings set member_kobo = p_member, leader_kobo = p_leader,
    start_month = date_trunc('month', p_start)::date, updated_by = (select auth.uid()), updated_at = now()
  where id;
end;
$$;

-- admin tracker
create function public.dues_report(p_from date, p_to date)
returns table (profile_id uuid, full_name text, role text, rate_kobo bigint, expected int, paid int, owing int, waived int, owing_kobo bigint, paid_kobo bigint, last_paid date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_to < p_from or p_to > p_from + interval '36 months' then raise exception 'dues_bad_range'; end if;
  return query
  select g.profile_id, pr.full_name, pr.role::text, max(g.rate_kobo),
    count(*) filter (where g.status in ('paid','owing'))::int,
    count(*) filter (where g.status = 'paid')::int,
    count(*) filter (where g.status = 'owing')::int,
    count(*) filter (where g.status = 'waived')::int,
    (count(*) filter (where g.status = 'owing') * max(g.rate_kobo))::bigint,
    coalesce(sum(d.amount_kobo) filter (where g.status = 'paid'), 0)::bigint,
    max(g.month) filter (where g.status = 'paid')
  from private.dues_grid(p_from, p_to) g
  join public.profiles pr on pr.id = g.profile_id
  left join public.dues_payments d on d.profile_id = g.profile_id and d.month = g.month
  group by g.profile_id, pr.full_name, pr.role
  order by (count(*) filter (where g.status = 'owing')) desc, pr.full_name;
end;
$$;
create function public.dues_by_month(p_from date, p_to date)
returns table (month date, paid int, owing int, paid_kobo bigint, owing_kobo bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_to < p_from or p_to > p_from + interval '36 months' then raise exception 'dues_bad_range'; end if;
  return query
  select g.month,
    count(*) filter (where g.status = 'paid')::int,
    count(*) filter (where g.status = 'owing')::int,
    coalesce(sum(d.amount_kobo) filter (where g.status = 'paid'), 0)::bigint,
    coalesce(sum(g.rate_kobo) filter (where g.status = 'owing'), 0)::bigint
  from private.dues_grid(p_from, p_to) g
  left join public.dues_payments d on d.profile_id = g.profile_id and d.month = g.month
  group by g.month order by g.month;
end;
$$;

-- unavailable members: no rostering and no dues while unavailable
create function public.set_unavailable(p_profile uuid, p_from date, p_to date, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_to is not null and p_to < p_from then raise exception 'unavailable_bad_range'; end if;
  insert into public.member_unavailability(profile_id, starts_on, ends_on, note) values (p_profile, p_from, p_to, nullif(btrim(p_note), ''));
end;
$$;
create function public.end_unavailable(p_profile uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t date := private.lagos_today();
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  delete from public.member_unavailability where profile_id = p_profile and starts_on >= t;
  update public.member_unavailability set ends_on = t - 1 where profile_id = p_profile and starts_on < t and (ends_on is null or ends_on >= t);
end;
$$;
revoke execute on function public.my_dues(), public.set_dues(bigint, bigint, date), public.dues_report(date, date), public.dues_by_month(date, date),
  public.set_unavailable(uuid, date, date, text), public.end_unavailable(uuid) from public, anon;
grant execute on function public.my_dues(), public.set_dues(bigint, bigint, date), public.dues_report(date, date), public.dues_by_month(date, date),
  public.set_unavailable(uuid, date, date, text), public.end_unavailable(uuid) to authenticated;

create or replace function private.guard_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ev record; n integer;
begin
  if not exists (select 1 from public.profiles where id = new.profile_id and status = 'active') then
    raise exception 'roster_person_inactive';
  end if;
  select title, sessions, starts_at into ev from public.events where id = new.event_id;
  if exists (select 1 from public.member_unavailability u where u.profile_id = new.profile_id
      and u.starts_on <= (ev.starts_at at time zone 'Africa/Lagos')::date
      and (u.ends_on is null or u.ends_on >= (ev.starts_at at time zone 'Africa/Lagos')::date)) then
    raise exception 'roster_unavailable';
  end if;
  if jsonb_array_length(ev.sessions) = 0 then
    new.session_nos := '{}';
  else
    if cardinality(new.session_nos) = 0 then raise exception 'roster_needs_service'; end if;
    foreach n in array new.session_nos loop
      if not exists (select 1 from jsonb_array_elements(ev.sessions) s where (s->>'no')::int = n) then
        raise exception 'roster_bad_service';
      end if;
    end loop;
    new.session_nos := (select array_agg(distinct x order by x) from unnest(new.session_nos) x);
  end if;
  new.position := nullif(btrim(new.position), '');
  return new;
end;
$$;

-- online meetings: members (including suspended) check in without a location
alter table public.events add column is_online boolean not null default false;
create policy events_online_member on public.events for select to authenticated using (is_online and private.is_member());
create function public.check_in_online(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); ev record; late int; st text;
begin
  if not private.is_member() then raise exception 'not_allowed'; end if;
  select starts_at, ends_at, is_online into ev from public.events where id = p_event;
  if not found or not ev.is_online then raise exception 'attendance_not_online'; end if;
  if exists (select 1 from public.attendance where event_id = p_event and profile_id = me) then raise exception 'attendance_done'; end if;
  if now() < ev.starts_at - interval '30 minutes' then raise exception 'attendance_too_early'; end if;
  if now() > coalesce(ev.ends_at, ev.starts_at + interval '3 hours') then raise exception 'attendance_closed'; end if;
  late := greatest(0, ceil(extract(epoch from (now() - ev.starts_at)) / 60)::int - 5);
  st := case when late > 0 then 'late' else 'on_time' end;
  insert into public.attendance(event_id, profile_id, status, checked_in_at, minutes_late, method) values (p_event, me, st, now(), late, 'self');
  return jsonb_build_object('status', st, 'minutes_late', late);
end;
$$;
revoke execute on function public.check_in_online(uuid) from public, anon;
grant execute on function public.check_in_online(uuid) to authenticated;

-- paid dues are allocated to months when the payment is confirmed
create or replace function public.record_wallet_payment(p_reference text, p_amount_kobo bigint, p_fee_kobo bigint default 0) returns text
language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  perform pg_advisory_xact_lock(hashtext('wallet'));
  select * into p from public.wallet_payments where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if p.status = 'success' then return 'already'; end if;
  if p.amount_kobo <> p_amount_kobo then return 'amount_mismatch'; end if;
  update public.wallet_payments set status = 'success', paid_at = now(), fee_kobo = greatest(coalesce(p_fee_kobo, 0), 0) where id = p.id;
  insert into public.wallet_ledger(kind, direction, amount_kobo, profile_id, payment_id, memo)
    values ('contribution', 'in', p.amount_kobo, p.profile_id, p.id, p.purpose || coalesce(': ' || p.note, ''));
  if coalesce(p_fee_kobo, 0) > 0 then
    insert into public.wallet_ledger(kind, direction, amount_kobo, profile_id, payment_id, memo)
      values ('fee', 'out', p_fee_kobo, p.profile_id, p.id, 'Paystack fee');
  end if;
  if p.purpose = 'dues' and p.dues_months is not null and cardinality(p.dues_months) > 0 then
    insert into public.dues_payments(profile_id, month, payment_id, amount_kobo)
    select p.profile_id, m, p.id, p.amount_kobo / cardinality(p.dues_months) from unnest(p.dues_months) m
    on conflict (profile_id, month) do nothing;
  end if;
  perform private.notify_people(array[p.profile_id], 'Payment received', 'Thank you. NGN ' || to_char(p.amount_kobo / 100.0, 'FM999,999,990.00') || ' was added to the department wallet.');
  return 'recorded';
end;
$$;

-- twice-monthly reminders (15th and 25th, Lagos time) for anyone who owes
create function private.send_dues_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare t date := private.lagos_today();
begin
  if extract(day from t) not in (15, 25) then return; end if;
  insert into public.notifications(profile_id, kind, title, body, link)
  select r.profile_id, 'dues', 'Dues reminder',
    'You owe ' || r.n || (case when r.n = 1 then ' month' else ' months' end) || ' of dues (NGN ' || to_char(r.n * r.rate / 100.0, 'FM999,999,990') || '). Tap to pay.', '/wallet'
  from (select g.profile_id, count(*) n, max(g.rate_kobo) rate
        from private.dues_grid((date_trunc('month', t) - interval '36 months')::date, date_trunc('month', t)::date) g
        where g.status = 'owing' group by g.profile_id) r
  where r.rate > 0 and not exists (
    select 1 from public.notifications n where n.profile_id = r.profile_id and n.kind = 'dues'
      and (n.created_at at time zone 'Africa/Lagos')::date = t);
end;
$$;
revoke execute on function private.send_dues_reminders() from public, anon, authenticated;
select cron.schedule('send-dues-reminders', '0 7 * * *', $$select private.send_dues_reminders()$$);
