-- 0026: automatic attendance reminders. 'open' when check-in opens, 'late' 10 minutes after call time, each sent once,
-- only to people expected at the event who have not marked attendance and are not marked unavailable.
create table public.attendance_nudges (
  event_id uuid not null references public.events(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('open','late')),
  sent_at timestamptz not null default now(),
  primary key (event_id, profile_id, kind)
);
alter table public.attendance_nudges enable row level security;
revoke all on public.attendance_nudges from anon, authenticated;

create function private.send_attendance_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare c integer;
begin
  with due as (
    select e.id as event_id, a.profile_id, k.kind, k.at
    from public.events e
    join public.roster_assignments a on a.event_id = e.id
    join public.profiles p on p.id = a.profile_id and p.status = 'active'
    cross join lateral private.duty_window(e.id, a.session_nos) w
    cross join lateral (values ('open', w.opens_at), ('late', w.call_at + interval '10 minutes')) k(kind, at)
    where not e.is_online and e.starts_at between now() - interval '1 day' and now() + interval '1 day'
      and now() >= k.at and now() < w.closes_at
    union all
    select e.id, p.id, k.kind, k.at
    from public.events e
    join public.profiles p on p.status in ('active','suspended')
      and (e.team_id is null or exists (select 1 from public.team_members tm where tm.team_id = e.team_id and tm.profile_id = p.id))
    cross join lateral (values ('open', e.starts_at - interval '30 minutes'), ('late', e.starts_at + interval '10 minutes')) k(kind, at)
    where e.is_online and e.starts_at between now() - interval '1 day' and now() + interval '1 day'
      and now() >= k.at and now() < coalesce(e.ends_at, e.starts_at + interval '3 hours')
  ), todo as (
    select distinct on (d.event_id, d.profile_id) d.event_id, d.profile_id, d.kind
    from due d
    where not exists (select 1 from public.attendance t where t.event_id = d.event_id and t.profile_id = d.profile_id)
      and not exists (select 1 from public.member_unavailability u join public.events ev on ev.id = d.event_id
        where u.profile_id = d.profile_id and u.starts_on <= (ev.starts_at at time zone 'Africa/Lagos')::date
          and (u.ends_on is null or u.ends_on >= (ev.starts_at at time zone 'Africa/Lagos')::date))
    order by d.event_id, d.profile_id, d.at desc
  ), fresh as (
    insert into public.attendance_nudges(event_id, profile_id, kind) select event_id, profile_id, kind from todo
    on conflict do nothing returning event_id, profile_id, kind
  )
  insert into public.notifications(profile_id, kind, title, body, link)
  select f.profile_id, 'attendance',
    case f.kind when 'open' then 'Check-in is open: ' else 'Have you checked in? ' end || e.title,
    case f.kind when 'open' then 'Mark your attendance when you arrive.' else 'You have not marked attendance yet. Do it now before check-in closes.' end,
    '/calendar'
  from fresh f join public.events e on e.id = f.event_id;
  get diagnostics c = row_count;
  return c;
end;
$$;
revoke execute on function private.send_attendance_reminders() from public, anon, authenticated;
select cron.schedule('attendance-reminders', '*/5 * * * *', 'select private.send_attendance_reminders()');
