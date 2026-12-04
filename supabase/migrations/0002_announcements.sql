-- 0002_announcements: announcements, read receipts, notification queue
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete set null,
  team_id uuid references public.teams(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  body text not null check (char_length(body) between 1 and 5000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index announcements_created_idx on public.announcements(created_at desc);
create index announcements_team_idx on public.announcements(team_id);
create index announcements_author_idx on public.announcements(author_id);

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, profile_id)
);
create index announcement_reads_profile_idx on public.announcement_reads(profile_id);

-- one row per recipient; also the queue that push/email delivery will read in the next step
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  push_sent_at timestamptz,
  email_sent_at timestamptz
);
create index notifications_profile_idx on public.notifications(profile_id, created_at desc);
create index notifications_pending_idx on public.notifications(created_at) where push_sent_at is null and email_sent_at is null;

create function private.can_see_team(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and (
    p_team is null
    or private.is_admin()
    or exists (select 1 from public.team_members tm where tm.team_id = p_team and tm.profile_id = (select auth.uid()))
  );
$$;
revoke execute on function private.can_see_team(uuid) from public, anon;
grant execute on function private.can_see_team(uuid) to authenticated;

create trigger announcements_updated_at before update on public.announcements
  for each row execute function private.set_updated_at();

create function private.notify_announcement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (profile_id, kind, title, body, link)
  select p.id, 'announcement', new.title, left(new.body, 200), '/news'
  from public.profiles p
  where p.status = 'active'
    and p.id is distinct from new.author_id
    and (new.team_id is null or exists (
      select 1 from public.team_members tm where tm.team_id = new.team_id and tm.profile_id = p.id));
  return new;
end;
$$;
revoke execute on function private.notify_announcement() from public, anon, authenticated;
create trigger announcements_notify after insert on public.announcements
  for each row execute function private.notify_announcement();

alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;
alter table public.notifications enable row level security;

create policy announcements_select on public.announcements for select to authenticated
  using (private.can_see_team(team_id));
create policy announcements_insert on public.announcements for insert to authenticated
  with check (author_id = (select auth.uid())
    and (private.is_admin() or (team_id is not null and private.is_lead_of(team_id))));
create policy announcements_update on public.announcements for update to authenticated
  using (private.is_admin() or (author_id = (select auth.uid()) and team_id is not null and private.is_lead_of(team_id)))
  with check (private.is_admin() or (author_id = (select auth.uid()) and team_id is not null and private.is_lead_of(team_id)));
create policy announcements_delete on public.announcements for delete to authenticated
  using (private.is_admin() or (author_id = (select auth.uid()) and team_id is not null and private.is_lead_of(team_id)));

create policy reads_select on public.announcement_reads for select to authenticated using (
  profile_id = (select auth.uid()) or private.is_admin()
  or exists (select 1 from public.announcements a where a.id = announcement_id and a.author_id = (select auth.uid()))
);
create policy reads_insert on public.announcement_reads for insert to authenticated with check (
  profile_id = (select auth.uid())
  and exists (select 1 from public.announcements a where a.id = announcement_id)
);

create policy notifications_select on public.notifications for select to authenticated
  using (profile_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
