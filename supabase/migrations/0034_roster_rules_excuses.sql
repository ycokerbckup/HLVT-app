-- 0034: who can assign whom, bulk team assignment, and excuse requests.
-- Leads assign only members of teams they lead. HOD / assistant HOD assign anyone, or whole teams.
-- An assigned person can ask to be excused with a reason; the assigner, HOD or assistant HOD decides.

drop policy roster_insert on public.roster_assignments;
create policy roster_insert on public.roster_assignments for insert to authenticated
  with check (
    private.is_admin()
    or (private.can_manage_event(event_id) and exists (
      select 1 from public.team_members tm
      where tm.profile_id = roster_assignments.profile_id and private.is_lead_of(tm.team_id)))
  );

-- HOD / assistant HOD: put one or more whole teams on an event in one go
create function public.assign_teams(p_event uuid, p_teams uuid[], p_nos integer[] default '{}', p_position text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_teams is null or cardinality(p_teams) = 0 then raise exception 'roster_pick_team'; end if;
  insert into public.roster_assignments(event_id, profile_id, session_nos, position)
  select p_event, tm.profile_id, coalesce(p_nos, '{}'), p_position
  from public.team_members tm join public.profiles p on p.id = tm.profile_id
  where tm.team_id = any(p_teams) and p.status = 'active'
  group by tm.profile_id
  on conflict (event_id, profile_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create table public.excuse_requests (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.roster_assignments(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  decided_by uuid references public.profiles(id) on delete set null,
  decision_note text check (char_length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index excuse_one_pending_idx on public.excuse_requests(assignment_id) where status in ('pending','approved');
create index excuse_requested_by_idx on public.excuse_requests(requested_by);
create index excuse_decided_by_idx on public.excuse_requests(decided_by);
create index excuse_status_idx on public.excuse_requests(status, created_at desc);

alter table public.excuse_requests enable row level security;
revoke all on public.excuse_requests from anon, authenticated;
grant select on public.excuse_requests to authenticated;
create policy excuse_select on public.excuse_requests for select to authenticated
  using (
    private.is_active() and (
      requested_by = (select auth.uid()) or private.is_admin()
      or exists (select 1 from public.roster_assignments a where a.id = assignment_id and (a.created_by = (select auth.uid()) or private.can_manage_event(a.event_id))))
  );

-- Request window: closes 12 hours before call time, but never later than half the time that was left
-- when the person was assigned, and never inside the last 2 hours. Assigned 3 days ahead = 12h notice;
-- assigned 10h ahead = 5h notice; assigned 5h ahead = 2h notice; assigned under 2h ahead = too late to ask here.
create function private.excuse_deadline(p_assignment uuid) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare a record; w record; notice interval;
begin
  select * into a from public.roster_assignments where id = p_assignment;
  if not found then return null; end if;
  select * into w from private.duty_window(a.event_id, a.session_nos);
  notice := greatest(interval '2 hours', least(interval '12 hours', (w.call_at - a.created_at) / 2));
  return w.call_at - notice;
end;
$$;

create function public.excuse_deadline(p_assignment uuid) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public.roster_assignments where id = p_assignment;
  if not found or not (a.profile_id = (select auth.uid()) or private.can_manage_event(a.event_id) or private.is_admin()) then return null; end if;
  return private.excuse_deadline(p_assignment);
end;
$$;

create function public.request_excuse(p_assignment uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); a record; ev record; rid uuid; who text;
begin
  select * into a from public.roster_assignments where id = p_assignment;
  if not found or a.profile_id <> me or not private.is_active() then raise exception 'not_allowed'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'excuse_needs_reason'; end if;
  if exists (select 1 from public.attendance where event_id = a.event_id and profile_id = me) then raise exception 'attendance_done'; end if;
  if exists (select 1 from public.excuse_requests where assignment_id = p_assignment and status in ('pending','approved')) then raise exception 'excuse_exists'; end if;
  if now() > private.excuse_deadline(p_assignment) then raise exception 'excuse_too_late'; end if;
  insert into public.excuse_requests(assignment_id, requested_by, reason) values (p_assignment, me, btrim(p_reason)) returning id into rid;
  select title, starts_at into ev from public.events where id = a.event_id;
  select full_name into who from public.profiles where id = me;
  insert into public.notifications(profile_id, kind, title, body, link)
  select p.id, 'excuse', who || ' asked to be excused', ev.title || ' · ' || to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon') || ' · ' || btrim(p_reason), '/calendar'
  from public.profiles p
  where p.status = 'active' and p.id <> me and (p.role in ('hod','assistant_hod') or p.id = a.created_by);
  return rid;
end;
$$;

create function public.decide_excuse(p_request uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); r record; a record; ev record;
begin
  select * into r from public.excuse_requests where id = p_request for update;
  if not found or r.status <> 'pending' then raise exception 'excuse_not_open'; end if;
  select * into a from public.roster_assignments where id = r.assignment_id;
  if r.requested_by = me or not (private.is_admin() or a.created_by = me) then raise exception 'not_allowed'; end if;
  if not private.is_active() then raise exception 'not_allowed'; end if;
  update public.excuse_requests set status = case when p_approve then 'approved' else 'declined' end,
    decided_by = me, decision_note = nullif(btrim(p_note), ''), decided_at = now() where id = p_request;
  if p_approve then
    insert into public.attendance(event_id, profile_id, status, method, marked_by, note)
    values (a.event_id, a.profile_id, 'excused', 'manual', me, left('Excused: ' || r.reason, 200))
    on conflict (event_id, profile_id) do update set status = 'excused', method = 'manual', marked_by = me, note = excluded.note
      where public.attendance.status = 'absent';
  end if;
  select title, starts_at into ev from public.events where id = a.event_id;
  insert into public.notifications(profile_id, kind, title, body, link)
  values (r.requested_by, 'excuse', case when p_approve then 'Excuse approved' else 'Excuse declined' end,
    ev.title || ' · ' || to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon') || coalesce(' · ' || nullif(btrim(p_note), ''), ''), '/calendar');
end;
$$;

create function public.cancel_excuse(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.excuse_requests set status = 'cancelled', decided_at = now()
  where id = p_request and requested_by = (select auth.uid()) and status = 'pending';
  if not found then raise exception 'excuse_not_open'; end if;
end;
$$;

revoke execute on function private.excuse_deadline(uuid) from public, anon, authenticated;
revoke execute on function public.assign_teams(uuid, uuid[], integer[], text), public.excuse_deadline(uuid), public.request_excuse(uuid, text),
  public.decide_excuse(uuid, boolean, text), public.cancel_excuse(uuid) from public, anon;
grant execute on function public.assign_teams(uuid, uuid[], integer[], text), public.excuse_deadline(uuid), public.request_excuse(uuid, text),
  public.decide_excuse(uuid, boolean, text), public.cancel_excuse(uuid) to authenticated;

-- someone signs up: tell the HOD and assistant HOD, with a link straight to Approvals
create function private.notify_new_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' then
    insert into public.notifications(profile_id, kind, title, body, link)
    select p.id, 'signup', coalesce(nullif(btrim(new.full_name), ''), new.email) || ' wants to join',
           'Approve or decline in People', '/approvals'
    from public.profiles p
    where p.status = 'active' and p.role in ('hod','assistant_hod') and p.id <> new.id;
  end if;
  return new;
end;
$$;
revoke execute on function private.notify_new_member() from public, anon, authenticated;
create trigger profiles_notify_new after insert on public.profiles
  for each row execute function private.notify_new_member();
