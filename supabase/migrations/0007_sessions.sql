-- 0007: one event per service day, with sessions (used for rosters and attendance).
-- Staging held only generated events and seed templates when this ran; both are rebuilt below.
delete from public.events where template_id is not null;
delete from public.event_templates;

drop table private.event_skips;
alter table public.events drop column origin_starts_at;
alter table public.events add column origin_date date;
alter table public.events add column sessions jsonb not null default '[]'::jsonb
  check (jsonb_typeof(sessions) = 'array' and jsonb_array_length(sessions) <= 8);
create unique index events_template_day_idx on public.events(template_id, origin_date) where template_id is not null;

create table private.event_skips (
  template_id uuid not null references public.event_templates(id) on delete cascade,
  origin_date date not null,
  primary key (template_id, origin_date)
);

alter table public.event_templates drop column start_time, drop column duration_minutes, drop column call_minutes_before;
alter table public.event_templates add column sessions jsonb not null default '[]'::jsonb
  check (jsonb_typeof(sessions) = 'array' and jsonb_array_length(sessions) between 1 and 8);
-- template sessions look like: [{"label":"Service 1","start":"07:15","minutes":null,"call":60}]

create function private.build_sessions(p_sessions jsonb, p_date date) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', n, 'label', label, 'starts_at', st, 'call_at', cl, 'ends_at', en) order by n), '[]'::jsonb)
  from (
    select n, label, st,
      case when call_min > 0 then st - make_interval(mins => call_min) end as cl,
      case when dur is not null then st + make_interval(mins => dur) end as en
    from (
      select e.ordinality::int as n, e.value->>'label' as label,
        ((p_date + (e.value->>'start')::time)::timestamp at time zone 'Africa/Lagos') as st,
        coalesce(nullif(e.value->>'call', '')::int, 0) as call_min,
        nullif(e.value->>'minutes', '')::int as dur
      from jsonb_array_elements(p_sessions) with ordinality as e(value, ordinality)
    ) a
  ) b;
$$;
create function private.sess_min(p jsonb, k text) returns timestamptz
language sql immutable set search_path = '' as $$ select min((x->>k)::timestamptz) from jsonb_array_elements(p) x $$;
create function private.sess_max(p jsonb, k text) returns timestamptz
language sql immutable set search_path = '' as $$ select max((x->>k)::timestamptz) from jsonb_array_elements(p) x $$;

create or replace function private.skip_deleted_occurrence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.template_id is not null and old.origin_date is not null
     and coalesce(current_setting('hlvt.sync', true), '0') <> '1' then
    insert into private.event_skips (template_id, origin_date) values (old.template_id, old.origin_date) on conflict do nothing;
  end if;
  return old;
end;
$$;

create or replace function private.generate_events(p_weeks integer default 8) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; d0 date := (now() at time zone 'Africa/Lagos')::date;
begin
  insert into public.events (template_id, origin_date, type, title, description, venue_id, venue, lat, lng, radius_m,
                             starts_at, ends_at, call_at, team_id, sessions)
  select t.id, s.d, t.type, t.title, t.description, t.venue_id, v.name, v.lat, v.lng, coalesce(v.radius_m, 150),
         private.sess_min(b.sess, 'starts_at'), private.sess_max(b.sess, 'ends_at'), private.sess_min(b.sess, 'call_at'),
         t.team_id, b.sess
  from public.event_templates t
  left join public.venues v on v.id = t.venue_id
  cross join lateral (
    select g::date as d from generate_series(d0::timestamp, (d0 + p_weeks * 7)::timestamp, interval '1 day') g
    where extract(dow from g) = t.weekday
  ) s
  cross join lateral (select private.build_sessions(t.sessions, s.d) as sess) b
  where t.active and private.sess_min(b.sess, 'starts_at') > now()
    and not exists (select 1 from private.event_skips k where k.template_id = t.id and k.origin_date = s.d)
  on conflict (template_id, origin_date) where template_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function private.template_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.weekday is distinct from old.weekday then
      perform set_config('hlvt.sync', '1', true);
      delete from public.events where template_id = new.id and starts_at > now();
      perform set_config('hlvt.sync', '0', true);
    else
      update public.events e set
        type = new.type, title = new.title, description = new.description, team_id = new.team_id,
        venue_id = new.venue_id, venue = v.name, lat = v.lat, lng = v.lng, radius_m = coalesce(v.radius_m, 150),
        sessions = private.build_sessions(new.sessions, e.origin_date),
        starts_at = private.sess_min(private.build_sessions(new.sessions, e.origin_date), 'starts_at'),
        ends_at = private.sess_max(private.build_sessions(new.sessions, e.origin_date), 'ends_at'),
        call_at = private.sess_min(private.build_sessions(new.sessions, e.origin_date), 'call_at')
      from (select 1) x left join public.venues v on v.id = new.venue_id
      where e.template_id = new.id and e.starts_at > now();
    end if;
  end if;
  perform private.generate_events();
  return new;
end;
$$;

revoke execute on function private.build_sessions(jsonb, date), private.sess_min(jsonb, text), private.sess_max(jsonb, text),
  private.skip_deleted_occurrence(), private.generate_events(integer), private.template_changed()
  from public, anon, authenticated;
