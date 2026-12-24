-- 0037: automatic absences, discipline points, warnings and automatic suspension; manual suspend/reinstate rules.
-- Recorded from the database, where it was applied as auto_absent_discipline.
create table public.discipline_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  absent_points integer not null default 3 check (absent_points between 0 and 20),
  late_points integer not null default 1 check (late_points between 0 and 20),
  warn_at integer not null default 6 check (warn_at between 1 and 100),
  suspend_at integer not null default 9 check (suspend_at between 1 and 100),
  window_days integer not null default 90 check (window_days between 7 and 365),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (suspend_at >= warn_at)
);
create index discipline_settings_by_idx on public.discipline_settings(updated_by);
insert into public.discipline_settings default values;
alter table public.discipline_settings enable row level security;
revoke all on public.discipline_settings from anon, authenticated;
grant select on public.discipline_settings to authenticated;
create policy discipline_select on public.discipline_settings for select to authenticated using (private.is_active());

create function public.set_discipline(p_enabled boolean, p_absent integer, p_late integer, p_warn integer, p_suspend integer, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  update public.discipline_settings set enabled = p_enabled, absent_points = p_absent, late_points = p_late, warn_at = p_warn,
    suspend_at = p_suspend, window_days = p_days, updated_by = (select auth.uid()), updated_at = now() where id;
end;
$$;

create table public.suspensions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('auto','manual')),
  reason text check (char_length(reason) <= 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_by uuid references public.profiles(id) on delete set null
);
create index suspensions_profile_idx on public.suspensions(profile_id, created_at desc);
create index suspensions_created_by_idx on public.suspensions(created_by);
create index suspensions_lifted_by_idx on public.suspensions(lifted_by);
alter table public.suspensions enable row level security;
revoke all on public.suspensions from anon, authenticated;
grant select on public.suspensions to authenticated;
create policy suspensions_select on public.suspensions for select to authenticated
  using (profile_id = (select auth.uid()) or private.can_view_member(profile_id));

create or replace function private.guard_profile_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('hlvt.deleting_account', true) = 'on' or current_setting('hlvt.suspending', true) = 'on' then return new; end if;
  if (select auth.uid()) is not null then
    if not private.is_admin() then
      if new.id is distinct from old.id or new.role is distinct from old.role
         or new.status is distinct from old.status or new.email is distinct from old.email then
        raise exception 'not_allowed';
      end if;
    elsif new.status is distinct from old.status and 'suspended' in (new.status::text, old.status::text) then
      raise exception 'not_allowed';
    end if;
  end if;
  return new;
end;
$$;

create function private.can_suspend(p_target uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); mr text; tr text;
begin
  if p_target is null or p_target = me then return false; end if;
  select role::text into mr from public.profiles where id = me and status = 'active';
  select role::text into tr from public.profiles where id = p_target;
  if mr is null or tr is null then return false; end if;
  if mr = 'hod' then return tr <> 'hod'; end if;
  if mr = 'assistant_hod' then return tr not in ('hod'); end if;
  return tr not in ('hod','assistant_hod') and exists (
    select 1 from public.team_members a join public.team_members b on b.team_id = a.team_id
    where a.profile_id = me and a.is_lead and b.profile_id = p_target);
end;
$$;
revoke execute on function private.can_suspend(uuid) from public, anon;
grant execute on function private.can_suspend(uuid) to authenticated;

create function public.suspend_member(p_profile uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.can_suspend(p_profile) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_profile and status = 'active') then raise exception 'suspend_not_active'; end if;
  perform set_config('hlvt.suspending', 'on', true);
  update public.profiles set status = 'suspended' where id = p_profile;
  insert into public.suspensions(profile_id, source, reason, created_by) values (p_profile, 'manual', nullif(btrim(p_reason), ''), me);
  insert into public.notifications(profile_id, kind, title, body, link)
  values (p_profile, 'suspension', 'Your access has been put on hold', coalesce(nullif(btrim(p_reason), ''), 'Speak to your team lead or the HOD.'), '/');
end;
$$;
create function public.reinstate_member(p_profile uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.can_suspend(p_profile) then raise exception 'not_allowed'; end if;
  perform set_config('hlvt.suspending', 'on', true);
  update public.profiles set status = 'active' where id = p_profile and status = 'suspended';
  if not found then raise exception 'suspend_not_suspended'; end if;
  update public.suspensions set lifted_at = now(), lifted_by = me where profile_id = p_profile and lifted_at is null;
  insert into public.notifications(profile_id, kind, title, body, link)
  values (p_profile, 'suspension', 'Your access is back', 'Your suspension has been lifted. Your attendance record starts fresh.', '/');
end;
$$;

create function private.discipline_points(p_profile uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case a.status when 'absent' then s.absent_points when 'late' then s.late_points else 0 end), 0)::int
  from public.discipline_settings s, public.attendance a join public.events e on e.id = a.event_id
  where a.profile_id = p_profile
    and e.starts_at >= greatest(now() - make_interval(days => s.window_days),
      coalesce((select max(x.lifted_at) from public.suspensions x where x.profile_id = p_profile), '-infinity'));
$$;

create function private.process_attendance() returns void
language plpgsql security definer set search_path = '' as $$
declare r record; s record; pts integer;
begin
  insert into public.attendance(event_id, profile_id, status, method, note)
  select a.event_id, a.profile_id, 'absent', 'manual', 'Auto: did not check in'
  from public.roster_assignments a
  join public.events e on e.id = a.event_id
  cross join lateral private.duty_window(a.event_id, a.session_nos) w
  where (e.lat is not null or e.is_online)
    and w.closes_at < now() and w.closes_at > now() - interval '2 days'
    and not exists (select 1 from public.attendance x where x.event_id = a.event_id and x.profile_id = a.profile_id)
    and not exists (select 1 from public.member_unavailability u where u.profile_id = a.profile_id
      and u.starts_on <= (e.starts_at at time zone 'Africa/Lagos')::date and (u.ends_on is null or u.ends_on >= (e.starts_at at time zone 'Africa/Lagos')::date))
    and exists (select 1 from public.profiles p where p.id = a.profile_id and p.status = 'active' and not p.is_dev)
  on conflict (event_id, profile_id) do nothing;

  select * into s from public.discipline_settings;
  if not s.enabled then return; end if;
  for r in select p.id, p.full_name from public.profiles p
           where p.status = 'active' and not p.is_dev and p.role not in ('hod','assistant_hod')
             and exists (select 1 from public.attendance a where a.profile_id = p.id and a.status in ('absent','late')) loop
    pts := private.discipline_points(r.id);
    if pts >= s.suspend_at then
      perform set_config('hlvt.suspending', 'on', true);
      update public.profiles set status = 'suspended' where id = r.id;
      insert into public.suspensions(profile_id, source, reason) values (r.id, 'auto', 'Attendance: ' || pts || ' points in ' || s.window_days || ' days');
      insert into public.notifications(profile_id, kind, title, body, link)
        values (r.id, 'suspension', 'Your access has been put on hold', 'Because of missed or late services. Speak to your team lead or the HOD.', '/');
      insert into public.notifications(profile_id, kind, title, body, link)
        select p.id, 'suspension', r.full_name || ' was suspended automatically', pts || ' attendance points in ' || s.window_days || ' days', '/approvals'
        from public.profiles p where p.status = 'active' and p.id <> r.id and (p.role in ('hod','assistant_hod') or exists (
          select 1 from public.team_members a join public.team_members b on b.team_id = a.team_id where a.profile_id = p.id and a.is_lead and b.profile_id = r.id));
    elsif pts >= s.warn_at and not exists (select 1 from public.notifications n where n.profile_id = r.id and n.kind = 'warning'
          and n.created_at > now() - make_interval(days => s.window_days)) then
      insert into public.notifications(profile_id, kind, title, body, link)
        values (r.id, 'warning', 'Attendance warning', 'You have ' || pts || ' attendance points. At ' || s.suspend_at || ' your access is put on hold. Arrive on time or ask to be excused early.', '/calendar');
      insert into public.notifications(profile_id, kind, title, body, link)
        select p.id, 'warning', r.full_name || ' has an attendance warning', pts || ' points', '/approvals'
        from public.profiles p where p.status = 'active' and p.id <> r.id and (p.role in ('hod','assistant_hod') or exists (
          select 1 from public.team_members a join public.team_members b on b.team_id = a.team_id where a.profile_id = p.id and a.is_lead and b.profile_id = r.id));
    end if;
  end loop;
end;
$$;
revoke execute on function private.process_attendance(), private.discipline_points(uuid) from public, anon, authenticated;
select cron.schedule('process-attendance', '*/5 * * * *', 'select private.process_attendance()');

revoke execute on function public.set_discipline(boolean, integer, integer, integer, integer, integer), public.suspend_member(uuid, text), public.reinstate_member(uuid) from public, anon;
grant execute on function public.set_discipline(boolean, integer, integer, integer, integer, integer), public.suspend_member(uuid, text), public.reinstate_member(uuid) to authenticated;

create function public.member_status(p_profile uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record; p record;
begin
  if not private.can_view_member(p_profile) then raise exception 'not_allowed'; end if;
  select * into s from public.discipline_settings;
  select role::text role, status::text status into p from public.profiles where id = p_profile;
  return jsonb_build_object('role', p.role, 'status', p.status, 'points', private.discipline_points(p_profile),
    'warn_at', s.warn_at, 'suspend_at', s.suspend_at, 'enabled', s.enabled, 'can_suspend', private.can_suspend(p_profile));
end;
$$;
revoke execute on function public.member_status(uuid) from public, anon;
grant execute on function public.member_status(uuid) to authenticated;
