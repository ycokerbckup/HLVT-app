-- 0036: dues configuration by treasurer/HOD/assistant HOD (exempt roles, individual waivers),
-- pardoning absences, attendance history and a short performance summary per member.

create function private.can_config_dues() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_admin() or private.is_treasurer(); $$;
revoke execute on function private.can_config_dues() from public, anon;
grant execute on function private.can_config_dues() to authenticated;

-- roles that do not pay dues: any of assimilation_member, member, team_lead, assistant_hod, hod
alter table public.dues_settings add column exempt_roles text[] not null default '{assimilation_member}'
  check (exempt_roles <@ array['assimilation_member','member','team_lead','assistant_hod','hod']);

create table public.dues_waivers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  month date check (month is null or month = date_trunc('month', month)::date), -- null = exempt for good
  reason text check (char_length(reason) <= 200),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index dues_waivers_unique on public.dues_waivers(profile_id, coalesce(month, date '1900-01-01'));
create index dues_waivers_by_idx on public.dues_waivers(created_by);
alter table public.dues_waivers enable row level security;
revoke all on public.dues_waivers from anon, authenticated;
grant select on public.dues_waivers to authenticated;
create policy dw_select on public.dues_waivers for select to authenticated
  using (profile_id = (select auth.uid()) or private.can_config_dues());

create or replace function private.dues_applies(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p, public.dues_settings s
    where p.id = p_profile and p.status in ('active','suspended')
      and not (p.role = any(s.exempt_roles))
      and not ('team_lead' = any(s.exempt_roles) and p.role not in ('hod','assistant_hod') and exists (select 1 from public.team_members tm where tm.profile_id = p.id and tm.is_lead))
  ) and not exists (select 1 from public.dues_waivers w where w.profile_id = p_profile and w.month is null);
$$;
create or replace function private.month_waived(p_profile uuid, p_month date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_unavailability u where u.profile_id = p_profile
      and u.starts_on <= p_month and (u.ends_on is null or u.ends_on >= (p_month + interval '1 month - 1 day')::date))
    or exists (select 1 from public.dues_waivers w where w.profile_id = p_profile and w.month = p_month);
$$;

create or replace function public.set_dues(p_member bigint, p_leader bigint, p_start date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_config_dues() then raise exception 'not_allowed'; end if;
  if p_member < 0 or p_leader < 0 then raise exception 'dues_bad_amount'; end if;
  update public.dues_settings set member_kobo = p_member, leader_kobo = p_leader,
    start_month = date_trunc('month', p_start)::date, updated_by = (select auth.uid()), updated_at = now()
  where id;
end;
$$;
create function public.set_dues_exempt_roles(p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_config_dues() then raise exception 'not_allowed'; end if;
  update public.dues_settings set exempt_roles = coalesce(p_roles, '{}'), updated_by = (select auth.uid()), updated_at = now() where id;
end;
$$;
-- p_month null spares the person from all dues; otherwise just that month
create function public.waive_dues(p_profile uuid, p_month date, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_config_dues() then raise exception 'not_allowed'; end if;
  insert into public.dues_waivers(profile_id, month, reason)
  values (p_profile, case when p_month is null then null else date_trunc('month', p_month)::date end, nullif(btrim(p_reason), ''))
  on conflict do nothing;
end;
$$;
create function public.unwaive_dues(p_waiver uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_config_dues() then raise exception 'not_allowed'; end if;
  delete from public.dues_waivers where id = p_waiver;
end;
$$;

-- treasurer can read the tracker too
do $$
declare f text; d text;
begin
  foreach f in array array['dues_report','dues_by_month'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f;
    execute replace(d, 'if not private.is_admin() then', 'if not private.can_config_dues() then');
  end loop;
end $$;

-- pardon an absence: HOD, assistant HOD, or whoever assigned the person to the event
alter table public.attendance add column pardoned_by uuid references public.profiles(id) on delete set null, add column pardoned_at timestamptz;
create index attendance_pardoned_idx on public.attendance(pardoned_by);
create function public.pardon_absence(p_event uuid, p_profile uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); a record; ev record;
begin
  select created_by into a from public.roster_assignments where event_id = p_event and profile_id = p_profile;
  if not found then raise exception 'attendance_not_rostered'; end if;
  if not (private.is_admin() or a.created_by = me) then raise exception 'not_allowed'; end if;
  update public.attendance set status = 'excused', method = 'manual', marked_by = me, pardoned_by = me, pardoned_at = now(),
    note = left('Pardoned' || coalesce(': ' || nullif(btrim(p_note), ''), ''), 200)
  where event_id = p_event and profile_id = p_profile and status = 'absent';
  if not found then raise exception 'pardon_not_absent'; end if;
  select title, starts_at into ev from public.events where id = p_event;
  insert into public.notifications(profile_id, kind, title, body, link)
  values (p_profile, 'attendance', 'Your absence was pardoned', ev.title || ' · ' || to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon'), '/calendar');
end;
$$;

-- who may see a member's attendance: themselves, HOD/assistant HOD, and anyone who shares a team with them
create function private.can_view_member(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_profile = (select auth.uid()) or private.is_admin() or exists (
    select 1 from public.team_members a join public.team_members b on b.team_id = a.team_id
    where a.profile_id = (select auth.uid()) and b.profile_id = p_profile);
$$;
revoke execute on function private.can_view_member(uuid) from public, anon;
grant execute on function private.can_view_member(uuid) to authenticated;

create function public.attendance_history(p_profile uuid, p_limit integer default 30)
returns table (event_id uuid, title text, starts_at timestamptz, status text, minutes_late integer, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_member(p_profile) then raise exception 'not_allowed'; end if;
  return query
  select e.id, e.title, e.starts_at, coalesce(a.status, case when e.starts_at < now() - interval '6 hours' then 'no_record' else 'upcoming' end),
         coalesce(a.minutes_late, 0), a.note
  from public.roster_assignments r join public.events e on e.id = r.event_id
  left join public.attendance a on a.event_id = e.id and a.profile_id = r.profile_id
  where r.profile_id = p_profile and e.starts_at < now() + interval '1 day'
  order by e.starts_at desc limit least(greatest(p_limit, 1), 100);
end;
$$;

create function public.member_summary(p_profile uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.can_view_member(p_profile) then raise exception 'not_allowed'; end if;
  with h as (
    select coalesce(a.status, 'no_record') s, coalesce(a.minutes_late, 0) late, e.starts_at
    from public.roster_assignments r join public.events e on e.id = r.event_id
    left join public.attendance a on a.event_id = e.id and a.profile_id = r.profile_id
    where r.profile_id = p_profile and e.starts_at < now() - interval '6 hours'),
  ranked as (select s, row_number() over (order by starts_at desc) rn from h),
  streak as (select coalesce((select min(rn) - 1 from ranked where s not in ('on_time','excused')), (select count(*) from ranked)) n)
  select jsonb_build_object(
    'served', count(*), 'on_time', count(*) filter (where s = 'on_time'), 'late', count(*) filter (where s = 'late'),
    'excused', count(*) filter (where s = 'excused'), 'absent', count(*) filter (where s = 'absent'), 'no_record', count(*) filter (where s = 'no_record'),
    'on_time_pct', case when count(*) filter (where s <> 'excused') > 0 then round(100.0 * count(*) filter (where s = 'on_time') / count(*) filter (where s <> 'excused')) end,
    'avg_minutes_late', coalesce(round(avg(late) filter (where s = 'late')), 0),
    'on_time_streak', (select n from streak),
    'last_five', (select coalesce(jsonb_agg(s order by starts_at desc), '[]'::jsonb) from (select s, starts_at from h order by starts_at desc limit 5) z))
  into res from h;
  return res;
end;
$$;

revoke execute on function public.set_dues_exempt_roles(text[]), public.waive_dues(uuid, date, text), public.unwaive_dues(uuid),
  public.pardon_absence(uuid, uuid, text), public.attendance_history(uuid, integer), public.member_summary(uuid) from public, anon;
grant execute on function public.set_dues_exempt_roles(text[]), public.waive_dues(uuid, date, text), public.unwaive_dues(uuid),
  public.pardon_absence(uuid, uuid, text), public.attendance_history(uuid, integer), public.member_summary(uuid) to authenticated;
