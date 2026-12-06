-- 0008_rosters: who serves at each event (and which services), plus cover requests

create function private.can_manage_event(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or exists (
    select 1 from public.events e
    where e.id = p_event and e.team_id is not null and private.is_lead_of(e.team_id)
  );
$$;
revoke execute on function private.can_manage_event(uuid) from public, anon;
grant execute on function private.can_manage_event(uuid) to authenticated;

create table public.roster_assignments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  session_nos integer[] not null default '{}' check (session_nos <@ array[1,2,3,4,5,6,7,8]),
  position text check (char_length(position) <= 60),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (event_id, profile_id)
);
create index roster_event_idx on public.roster_assignments(event_id);
create index roster_profile_idx on public.roster_assignments(profile_id);

create table public.cover_requests (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.roster_assignments(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  note text check (char_length(note) <= 300),
  status text not null default 'open' check (status in ('open','covered','cancelled')),
  covered_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index cover_one_open_idx on public.cover_requests(assignment_id) where status = 'open';
create index cover_status_idx on public.cover_requests(status, created_at desc);
create index cover_requested_by_idx on public.cover_requests(requested_by);
create index cover_covered_by_idx on public.cover_requests(covered_by);
create index roster_created_by_idx on public.roster_assignments(created_by);

-- a rostered person must be active, and service numbers must exist on the event
create function private.guard_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ev record; n integer;
begin
  if not exists (select 1 from public.profiles where id = new.profile_id and status = 'active') then
    raise exception 'roster_person_inactive';
  end if;
  select title, sessions into ev from public.events where id = new.event_id;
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
revoke execute on function private.guard_assignment() from public, anon, authenticated;
create trigger roster_guard before insert or update on public.roster_assignments
  for each row execute function private.guard_assignment();

create function private.notify_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ev record;
begin
  select title, starts_at into ev from public.events where id = new.event_id;
  if new.profile_id is distinct from (select auth.uid()) then
    insert into public.notifications(profile_id, kind, title, body, link)
    values (new.profile_id, 'roster', 'You are on the roster: ' || ev.title,
      to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon') ||
      case when cardinality(new.session_nos) > 0 then ' · services ' || array_to_string(new.session_nos, ' and ') else '' end ||
      coalesce(' · ' || new.position, ''), '/calendar');
  end if;
  return new;
end;
$$;
revoke execute on function private.notify_assignment() from public, anon, authenticated;
create trigger roster_notify after insert on public.roster_assignments
  for each row execute function private.notify_assignment();

alter table public.roster_assignments enable row level security;
alter table public.cover_requests enable row level security;

create policy roster_select on public.roster_assignments for select to authenticated
  using (private.is_active() and exists (select 1 from public.events e where e.id = event_id));
create policy roster_insert on public.roster_assignments for insert to authenticated
  with check (private.can_manage_event(event_id));
create policy roster_update on public.roster_assignments for update to authenticated
  using (private.can_manage_event(event_id)) with check (private.can_manage_event(event_id));
create policy roster_delete on public.roster_assignments for delete to authenticated
  using (private.can_manage_event(event_id));
create policy cover_select on public.cover_requests for select to authenticated
  using (private.is_active() and exists (select 1 from public.roster_assignments a where a.id = assignment_id));

revoke all on public.roster_assignments, public.cover_requests from anon, authenticated;
grant select on public.roster_assignments, public.cover_requests to authenticated;
grant insert (event_id, profile_id, session_nos, position) on public.roster_assignments to authenticated;
grant update (session_nos, position) on public.roster_assignments to authenticated;
grant delete on public.roster_assignments to authenticated;

-- cover requests are changed only through these three functions
create function private.tell_managers(p_event uuid, p_title text, p_body text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications(profile_id, kind, title, body, link)
  select p.id, 'cover', p_title, p_body, '/'
  from public.profiles p
  where p.status = 'active' and (
    p.role in ('hod','assistant_hod') or exists (
      select 1 from public.events e join public.team_members tm on tm.team_id = e.team_id
      where e.id = p_event and tm.profile_id = p.id and tm.is_lead));
$$;
revoke execute on function private.tell_managers(uuid, text, text) from public, anon, authenticated;

create function public.request_cover(p_assignment uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a record; ev record; rid uuid; me uuid := (select auth.uid());
begin
  select * into a from public.roster_assignments where id = p_assignment and profile_id = me;
  if not found then raise exception 'not_allowed'; end if;
  select title, starts_at into ev from public.events where id = a.event_id;
  if ev.starts_at <= now() then raise exception 'cover_past'; end if;
  insert into public.cover_requests(assignment_id, requested_by, note) values (a.id, me, nullif(btrim(p_note), ''))
    returning id into rid;
  perform private.tell_managers(a.event_id, 'Cover needed: ' || ev.title,
    (select full_name from public.profiles where id = me) || ' cannot make ' ||
    to_char(ev.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon') || '.');
  return rid;
end;
$$;

create function public.accept_cover(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; a record; ev record; me uuid := (select auth.uid()); who text;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  select * into r from public.cover_requests where id = p_request for update;
  if not found or r.status <> 'open' then raise exception 'cover_taken'; end if;
  if r.requested_by = me then raise exception 'cover_own'; end if;
  select * into a from public.roster_assignments where id = r.assignment_id for update;
  select title, starts_at into ev from public.events where id = a.event_id;
  if ev.starts_at <= now() then raise exception 'cover_past'; end if;
  if exists (select 1 from public.roster_assignments where event_id = a.event_id and profile_id = me) then
    raise exception 'cover_already_on';
  end if;
  update public.roster_assignments set profile_id = me where id = a.id;
  update public.cover_requests set status = 'covered', covered_by = me, resolved_at = now() where id = r.id;
  select full_name into who from public.profiles where id = me;
  insert into public.notifications(profile_id, kind, title, body, link)
  values (r.requested_by, 'cover', 'Your cover is sorted: ' || ev.title, who || ' will serve in your place.', '/');
  perform private.tell_managers(a.event_id, 'Cover filled: ' || ev.title, who || ' is covering.');
end;
$$;

create function public.cancel_cover(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  select * into r from public.cover_requests where id = p_request and status = 'open' for update;
  if not found then raise exception 'cover_taken'; end if;
  if r.requested_by <> (select auth.uid()) and not private.is_admin() then raise exception 'not_allowed'; end if;
  update public.cover_requests set status = 'cancelled', resolved_at = now() where id = r.id;
end;
$$;

revoke execute on function public.request_cover(uuid, text), public.accept_cover(uuid), public.cancel_cover(uuid) from public, anon;
grant execute on function public.request_cover(uuid, text), public.accept_cover(uuid), public.cancel_cover(uuid) to authenticated;
