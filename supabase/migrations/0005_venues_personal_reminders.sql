-- 0005: saved venues, and reminders become personal (each person sets their own)
create table public.venues (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radius_m integer not null default 150 check (radius_m between 20 and 2000),
  created_at timestamptz not null default now()
);
alter table public.venues enable row level security;
create policy venues_select on public.venues for select to authenticated using (private.is_active());
create policy venues_admin_insert on public.venues for insert to authenticated with check (private.is_admin());
create policy venues_admin_update on public.venues for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy venues_admin_delete on public.venues for delete to authenticated using (private.is_admin());

alter table public.events add column venue_id uuid references public.venues(id) on delete set null;
create index events_venue_idx on public.events(venue_id);

-- reminders: one row per person per event per lead time (table was empty when this ran)
delete from public.event_reminders;
drop policy reminders_select on public.event_reminders;
drop policy reminders_insert on public.event_reminders;
drop policy reminders_delete on public.event_reminders;
alter table public.event_reminders drop constraint event_reminders_event_id_minutes_before_key;
drop index public.event_reminders_pending_idx;
alter table public.event_reminders
  add column profile_id uuid not null references public.profiles(id) on delete cascade;
alter table public.event_reminders
  add constraint event_reminders_unique unique (event_id, profile_id, minutes_before);
create index event_reminders_profile_idx on public.event_reminders(profile_id);
create index event_reminders_pending_idx on public.event_reminders(event_id) where sent_at is null;

create policy reminders_select on public.event_reminders for select to authenticated
  using (profile_id = (select auth.uid()));
create policy reminders_insert on public.event_reminders for insert to authenticated
  with check (profile_id = (select auth.uid()) and exists (select 1 from public.events e where e.id = event_id));
create policy reminders_delete on public.event_reminders for delete to authenticated
  using (profile_id = (select auth.uid()));

create or replace function private.send_due_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select er.id as rid, er.profile_id, e.title, e.starts_at
    from public.event_reminders er
    join public.events e on e.id = er.event_id
    join public.profiles p on p.id = er.profile_id and p.status = 'active'
    where er.sent_at is null and e.starts_at > now()
      and e.starts_at - make_interval(mins => er.minutes_before) <= now()
    for update of er skip locked
  loop
    insert into public.notifications (profile_id, kind, title, body, link)
    values (r.profile_id, 'event_reminder', 'Reminder: ' || r.title,
            'Starts ' || to_char(r.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI'), '/calendar');
    update public.event_reminders set sent_at = now() where id = r.rid;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function private.send_due_reminders() from public, anon, authenticated;
