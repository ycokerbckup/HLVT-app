-- 0006: weekly event templates (generated 8 weeks ahead), call times
create table public.event_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 140),
  type text not null default 'service' check (type in ('service','shoot','rehearsal','meeting','other')),
  description text check (char_length(description) <= 2000),
  weekday smallint not null check (weekday between 0 and 6),   -- 0 = Sunday
  start_time time not null,                                    -- Lagos time
  duration_minutes integer check (duration_minutes between 15 and 1440),
  call_minutes_before integer not null default 60 check (call_minutes_before between 0 and 720),
  venue_id uuid references public.venues(id) on delete set null,
  team_id uuid references public.teams(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index event_templates_venue_idx on public.event_templates(venue_id);
create index event_templates_team_idx on public.event_templates(team_id);
create trigger event_templates_updated_at before update on public.event_templates
  for each row execute function private.set_updated_at();

alter table public.events
  add column call_at timestamptz,
  add column template_id uuid references public.event_templates(id) on delete set null,
  add column origin_starts_at timestamptz,
  add constraint events_call_before_start check (call_at is null or call_at <= starts_at);
create unique index events_template_occurrence_idx on public.events(template_id, origin_starts_at) where template_id is not null;
create index events_template_idx on public.events(template_id);

-- occurrences an admin deleted must not come back
create table private.event_skips (
  template_id uuid not null references public.event_templates(id) on delete cascade,
  origin_starts_at timestamptz not null,
  primary key (template_id, origin_starts_at)
);

create function private.skip_deleted_occurrence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.template_id is not null and old.origin_starts_at is not null then
    insert into private.event_skips (template_id, origin_starts_at)
    values (old.template_id, old.origin_starts_at) on conflict do nothing;
  end if;
  return old;
end;
$$;
create trigger events_skip after delete on public.events
  for each row execute function private.skip_deleted_occurrence();

create function private.generate_events(p_weeks integer default 8) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; d0 date := (now() at time zone 'Africa/Lagos')::date;
begin
  insert into public.events (template_id, origin_starts_at, type, title, description, venue_id, venue, lat, lng,
                             radius_m, starts_at, ends_at, call_at, team_id)
  select t.id, s.at, t.type, t.title, t.description, t.venue_id, v.name, v.lat, v.lng, coalesce(v.radius_m, 150), s.at,
         case when t.duration_minutes is null then null else s.at + make_interval(mins => t.duration_minutes) end,
         case when t.call_minutes_before > 0 then s.at - make_interval(mins => t.call_minutes_before) end,
         t.team_id
  from public.event_templates t
  left join public.venues v on v.id = t.venue_id
  cross join lateral (
    select ((g::date + t.start_time)::timestamp at time zone 'Africa/Lagos') as at
    from generate_series(d0::timestamp, (d0 + p_weeks * 7)::timestamp, interval '1 day') g
    where extract(dow from g) = t.weekday
  ) s
  where t.active and s.at > now()
    and not exists (select 1 from private.event_skips k where k.template_id = t.id and k.origin_starts_at = s.at)
  on conflict (template_id, origin_starts_at) where template_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create function private.template_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.weekday is distinct from old.weekday or new.start_time is distinct from old.start_time then
      delete from public.events where template_id = new.id and starts_at > now() and starts_at = origin_starts_at;
    else
      update public.events e set
        type = new.type, title = new.title, description = new.description, team_id = new.team_id,
        venue_id = new.venue_id, venue = v.name, lat = v.lat, lng = v.lng, radius_m = coalesce(v.radius_m, 150),
        ends_at = case when new.duration_minutes is null then null else e.starts_at + make_interval(mins => new.duration_minutes) end,
        call_at = case when new.call_minutes_before > 0 then e.starts_at - make_interval(mins => new.call_minutes_before) end
      from (select 1) x left join public.venues v on v.id = new.venue_id
      where e.template_id = new.id and e.starts_at > now();
    end if;
  end if;
  perform private.generate_events();
  return new;
end;
$$;
create trigger event_templates_changed after insert or update on public.event_templates
  for each row execute function private.template_changed();

revoke execute on function private.skip_deleted_occurrence(), private.generate_events(integer), private.template_changed()
  from public, anon, authenticated;

alter table public.event_templates enable row level security;
create policy templates_admin_select on public.event_templates for select to authenticated using (private.is_admin());
create policy templates_admin_insert on public.event_templates for insert to authenticated with check (private.is_admin());
create policy templates_admin_update on public.event_templates for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy templates_admin_delete on public.event_templates for delete to authenticated using (private.is_admin());

select cron.schedule('generate-weekly-events', '0 2 * * *', $$select private.generate_events()$$);
