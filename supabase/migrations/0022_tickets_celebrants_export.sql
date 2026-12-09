-- 0022: tickets (gear + general), member export, upcoming celebrants.
-- Recorded from the staging database, where it was applied in an earlier session (as 0022_tickets_celebrants_export).
create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'general' check (kind in ('general','gear')),
  item_id uuid references public.inventory_items(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  body text check (char_length(body) <= 1000),
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  admin_note text check (char_length(admin_note) <= 500),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index tickets_status_idx on public.tickets(status, created_at desc);
alter table public.tickets enable row level security;
revoke all on public.tickets from anon, authenticated;
grant select on public.tickets to authenticated;
create policy tickets_select on public.tickets for select to authenticated
  using (created_by = (select auth.uid()) or private.is_admin());

create function public.create_ticket(p_kind text, p_title text, p_body text, p_item uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); t uuid; nm text;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  if p_kind not in ('general','gear') or (p_kind = 'gear') <> (p_item is not null) then raise exception 'ticket_invalid'; end if;
  insert into public.tickets(created_by, kind, item_id, title, body) values (me, p_kind, p_item, btrim(p_title), nullif(btrim(coalesce(p_body, '')), '')) returning id into t;
  select full_name into nm from public.profiles where id = me;
  insert into public.notifications(profile_id, kind, title, body, link)
  select id, 'ticket', 'New ticket: ' || btrim(p_title), 'From ' || coalesce(nm, 'a member'), '/tickets'
  from public.profiles where status = 'active' and role in ('hod','assistant_hod') and id <> me;
  return t;
end;
$$;

create function public.set_ticket_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.tickets;
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_status not in ('open','in_progress','resolved') then raise exception 'ticket_invalid'; end if;
  update public.tickets set status = p_status, admin_note = nullif(btrim(coalesce(p_note, '')), ''),
    resolved_at = case when p_status = 'resolved' then now() else null end
  where id = p_id returning * into r;
  if r.id is not null and r.created_by <> (select auth.uid()) then
    insert into public.notifications(profile_id, kind, title, body, link)
    values (r.created_by, 'ticket', 'Your ticket is ' || replace(p_status, '_', ' '), r.title, '/tickets');
  end if;
end;
$$;

create function public.export_members() returns table (full_name text, email text, phone text, role text, status text, teams text, joined date, birth_month smallint, birth_day smallint)
language sql stable security definer set search_path = '' as $$
  select p.full_name, p.email, p.phone, p.role::text, p.status::text,
    coalesce((select string_agg(t.name, '; ' order by t.name) from public.team_members tm join public.teams t on t.id = tm.team_id where tm.profile_id = p.id), ''),
    (p.joined_at at time zone 'Africa/Lagos')::date, p.birth_month, p.birth_day
  from public.profiles p where private.is_admin() and p.status in ('active','suspended') order by p.full_name;
$$;

create function public.upcoming_celebrations() returns table (on_date date, profile_id uuid, full_name text, kind text, label text)
language sql stable security definer set search_path = '' as $$
  select d::date, c.profile_id, p.full_name, c.kind, c.label
  from generate_series(private.lagos_today(), private.lagos_today() + 6, interval '1 day') d
  cross join lateral private.celebrations(d::date) c
  join public.profiles p on p.id = c.profile_id
  where private.is_admin() order by d, p.full_name;
$$;
revoke execute on function public.create_ticket(text, text, text, uuid), public.set_ticket_status(uuid, text, text), public.export_members(), public.upcoming_celebrations() from public, anon;
grant execute on function public.create_ticket(text, text, text, uuid), public.set_ticket_status(uuid, text, text), public.export_members(), public.upcoming_celebrations() to authenticated;
