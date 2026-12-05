-- 0003_events: calendar events and settable reminders
create table public.events (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  team_id uuid references public.teams(id) on delete cascade,
  type text not null default 'other' check (type in ('service','shoot','rehearsal','meeting','other')),
  title text not null check (char_length(title) between 1 and 140),
  description text check (char_length(description) <= 2000),
  venue text check (char_length(venue) <= 200),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  radius_m integer not null default 150 check (radius_m between 20 and 2000),
  starts_at timestamptz not null,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index events_starts_idx on public.events(starts_at);
create index events_team_idx on public.events(team_id);
create index events_creator_idx on public.events(created_by);

create table public.event_reminders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  minutes_before integer not null check (minutes_before between 5 and 10080),
  sent_at timestamptz,
  unique (event_id, minutes_before)
);
create index event_reminders_pending_idx on public.event_reminders(event_id) where sent_at is null;

create trigger events_updated_at before update on public.events
  for each row execute function private.set_updated_at();

-- moving an event re-arms its reminders
create function private.rearm_reminders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.starts_at is distinct from old.starts_at then
    update public.event_reminders set sent_at = null where event_id = new.id;
  end if;
  return new;
end;
$$;
revoke execute on function private.rearm_reminders() from public, anon, authenticated;
create trigger events_rearm after update on public.events
  for each row execute function private.rearm_reminders();

-- due reminders become in-app notifications (called on a schedule)
create function private.send_due_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select er.id as rid, e.title, e.team_id, e.starts_at
    from public.event_reminders er join public.events e on e.id = er.event_id
    where er.sent_at is null and e.starts_at > now()
      and e.starts_at - make_interval(mins => er.minutes_before) <= now()
    for update of er skip locked
  loop
    insert into public.notifications (profile_id, kind, title, body, link)
    select p.id, 'event_reminder', 'Reminder: ' || r.title,
           'Starts ' || to_char(r.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI'), '/calendar'
    from public.profiles p
    where p.status = 'active' and (r.team_id is null or exists (
      select 1 from public.team_members tm where tm.team_id = r.team_id and tm.profile_id = p.id));
    update public.event_reminders set sent_at = now() where id = r.rid;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function private.send_due_reminders() from public, anon, authenticated;

alter table public.events enable row level security;
alter table public.event_reminders enable row level security;

create policy events_select on public.events for select to authenticated using (private.can_see_team(team_id));
create policy events_insert on public.events for insert to authenticated
  with check (created_by = (select auth.uid()) and (private.is_admin() or (team_id is not null and private.is_lead_of(team_id))));
create policy events_update on public.events for update to authenticated
  using (private.is_admin() or (team_id is not null and private.is_lead_of(team_id)))
  with check (private.is_admin() or (team_id is not null and private.is_lead_of(team_id)));
create policy events_delete on public.events for delete to authenticated
  using (private.is_admin() or (team_id is not null and private.is_lead_of(team_id)));

create policy reminders_select on public.event_reminders for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id));
create policy reminders_insert on public.event_reminders for insert to authenticated
  with check (exists (select 1 from public.events e where e.id = event_id
    and (private.is_admin() or (e.team_id is not null and private.is_lead_of(e.team_id)))));
create policy reminders_delete on public.event_reminders for delete to authenticated
  using (exists (select 1 from public.events e where e.id = event_id
    and (private.is_admin() or (e.team_id is not null and private.is_lead_of(e.team_id)))));
