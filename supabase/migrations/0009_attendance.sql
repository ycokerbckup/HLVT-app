-- 0009_attendance: location + time check-in for rostered people, with manual marking for leads/admins.
-- One record per person per event. Timing is measured against the call time of the first service they serve.
-- Penalty rules are intentionally not part of this migration.

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('on_time','late','excused','absent')),
  checked_in_at timestamptz,
  minutes_late integer check (minutes_late >= 0),
  distance_m integer check (distance_m >= 0),
  method text not null default 'self' check (method in ('self','manual')),
  marked_by uuid references public.profiles(id) on delete set null,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  unique (event_id, profile_id)
);
create index attendance_profile_idx on public.attendance(profile_id);
create index attendance_marked_by_idx on public.attendance(marked_by);

alter table public.attendance enable row level security;
create policy attendance_select on public.attendance for select to authenticated
  using (private.is_active() and (profile_id = (select auth.uid()) or private.can_manage_event(event_id)));
revoke all on public.attendance from anon, authenticated;
grant select on public.attendance to authenticated;

-- the time window that applies to one person's duty at one event
create function private.duty_window(p_event uuid, p_nos integer[])
returns table (call_at timestamptz, opens_at timestamptz, closes_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare ev record; f jsonb; l jsonb;
begin
  select starts_at, ends_at, sessions into ev from public.events where id = p_event;
  if jsonb_array_length(ev.sessions) = 0 or cardinality(p_nos) = 0 then
    call_at := ev.starts_at;
    opens_at := ev.starts_at - interval '90 minutes';
    closes_at := coalesce(ev.ends_at, ev.starts_at + interval '3 hours');
  else
    select s into f from jsonb_array_elements(ev.sessions) s where (s->>'no')::int = any(p_nos) order by (s->>'no')::int limit 1;
    select s into l from jsonb_array_elements(ev.sessions) s where (s->>'no')::int = any(p_nos) order by (s->>'no')::int desc limit 1;
    call_at := coalesce((f->>'call_at')::timestamptz, (f->>'starts_at')::timestamptz);
    opens_at := call_at - interval '60 minutes';
    closes_at := coalesce((l->>'ends_at')::timestamptz, (l->>'starts_at')::timestamptz + interval '2 hours');
  end if;
  return next;
end;
$$;
revoke execute on function private.duty_window(uuid, integer[]) from public, anon, authenticated;

create function public.check_in(p_event uuid, p_lat double precision, p_lng double precision, p_accuracy double precision default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a record; ev record; w record;
  dist double precision; late integer; st text;
  dlat double precision; dlng double precision; h double precision;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  select * into a from public.roster_assignments where event_id = p_event and profile_id = me;
  if not found then raise exception 'attendance_not_rostered'; end if;
  select lat, lng, radius_m into ev from public.events where id = p_event;
  if ev.lat is null or ev.lng is null then raise exception 'attendance_no_venue'; end if;
  if exists (select 1 from public.attendance where event_id = p_event and profile_id = me) then raise exception 'attendance_done'; end if;
  select * into w from private.duty_window(p_event, a.session_nos);
  if now() < w.opens_at then raise exception 'attendance_too_early'; end if;
  if now() > w.closes_at then raise exception 'attendance_closed'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'attendance_bad_location'; end if;
  if coalesce(p_accuracy, 0) > 200 then raise exception 'attendance_weak_gps'; end if;
  -- haversine, metres
  dlat := radians(p_lat - ev.lat); dlng := radians(p_lng - ev.lng);
  h := sin(dlat / 2) ^ 2 + cos(radians(ev.lat)) * cos(radians(p_lat)) * sin(dlng / 2) ^ 2;
  dist := 2 * 6371000 * asin(least(1, sqrt(h)));
  if dist > ev.radius_m then raise exception 'attendance_too_far'; end if;
  late := greatest(0, ceil(extract(epoch from (now() - w.call_at)) / 60)::int - 5);
  st := case when late > 0 then 'late' else 'on_time' end;
  insert into public.attendance(event_id, profile_id, status, checked_in_at, minutes_late, distance_m, method)
  values (p_event, me, st, now(), late, round(dist)::int, 'self');
  return jsonb_build_object('status', st, 'minutes_late', late, 'distance_m', round(dist)::int);
end;
$$;

-- leads and admins correct or fill in a record; a null status clears it
create function public.mark_attendance(p_event uuid, p_profile uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.can_manage_event(p_event) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.roster_assignments where event_id = p_event and profile_id = p_profile) then
    raise exception 'attendance_not_rostered';
  end if;
  if p_status is null then
    delete from public.attendance where event_id = p_event and profile_id = p_profile;
    return;
  end if;
  if p_status not in ('on_time','late','excused','absent') then raise exception 'attendance_bad_status'; end if;
  insert into public.attendance(event_id, profile_id, status, checked_in_at, method, marked_by, note)
  values (p_event, p_profile, p_status, case when p_status in ('on_time','late') then now() end, 'manual', me, nullif(btrim(p_note), ''))
  on conflict (event_id, profile_id) do update
    set status = excluded.status, method = 'manual', marked_by = me, note = excluded.note,
        checked_in_at = coalesce(public.attendance.checked_in_at, excluded.checked_in_at);
end;
$$;

revoke execute on function public.check_in(uuid, double precision, double precision, double precision), public.mark_attendance(uuid, uuid, text, text) from public, anon;
grant execute on function public.check_in(uuid, double precision, double precision, double precision), public.mark_attendance(uuid, uuid, text, text) to authenticated;
