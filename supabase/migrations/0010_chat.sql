-- 0010_chat: channels (department, team, custom group) and text messages with realtime

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('department','team','custom')),
  team_id uuid references public.teams(id) on delete cascade,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  check ((kind = 'team') = (team_id is not null))
);
create unique index channels_name_idx on public.channels (lower(btrim(name)));
create unique index channels_team_idx on public.channels (team_id) where team_id is not null;
create unique index channels_department_idx on public.channels (kind) where kind = 'department';
create index channels_created_by_idx on public.channels(created_by);

create table public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (channel_id, profile_id)
);
create index channel_members_profile_idx on public.channel_members(profile_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index messages_channel_idx on public.messages(channel_id, created_at desc);
create index messages_sender_idx on public.messages(sender_id);

create table public.channel_reads (
  channel_id uuid not null references public.channels(id) on delete cascade,
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, profile_id)
);
create index channel_reads_profile_idx on public.channel_reads(profile_id);

create function private.can_read_channel(p_channel uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and exists (
    select 1 from public.channels c
    where c.id = p_channel and (
      c.kind = 'department'
      or private.is_admin()
      or (c.kind = 'team' and exists (select 1 from public.team_members tm where tm.team_id = c.team_id and tm.profile_id = (select auth.uid())))
      or (c.kind = 'custom' and exists (select 1 from public.channel_members m where m.channel_id = c.id and m.profile_id = (select auth.uid())))
    ));
$$;
revoke execute on function private.can_read_channel(uuid) from public, anon;
grant execute on function private.can_read_channel(uuid) to authenticated;

create function private.guard_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not private.can_read_channel(new.channel_id) or exists (select 1 from public.channels where id = new.channel_id and archived) then
      raise exception 'chat_not_allowed';
    end if;
    new.body := btrim(new.body);
    if new.body = '' then raise exception 'chat_empty'; end if;
    return new;
  end if;
  -- updates: only the sender may change the text; a removal blanks it for good
  if new.body is distinct from old.body then
    if old.sender_id <> (select auth.uid()) or old.deleted_at is not null then raise exception 'chat_not_allowed'; end if;
    new.body := btrim(new.body);
    new.edited_at := now();
  end if;
  if new.deleted_at is not null and old.deleted_at is null then
    new.body := '[removed]';
  elsif new.deleted_at is distinct from old.deleted_at then
    new.deleted_at := old.deleted_at;
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_message() from public, anon, authenticated;
create trigger messages_guard before insert or update on public.messages
  for each row execute function private.guard_message();

-- every team gets its own channel
create function private.team_channel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.channels(name, kind, team_id) values (new.name, 'team', new.id)
  on conflict do nothing;
  return new;
end;
$$;
revoke execute on function private.team_channel() from public, anon, authenticated;
create trigger teams_channel after insert on public.teams for each row execute function private.team_channel();

insert into public.channels(name, kind) values ('General', 'department');
insert into public.channels(name, kind, team_id) select name, 'team', id from public.teams on conflict do nothing;

alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;
alter table public.channel_reads enable row level security;

create policy channels_select on public.channels for select to authenticated using (private.can_read_channel(id));
create policy channels_insert on public.channels for insert to authenticated with check (private.is_admin() and kind = 'custom');
create policy channels_update on public.channels for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy channels_delete on public.channels for delete to authenticated using (private.is_admin() and kind = 'custom');

create policy cmembers_select on public.channel_members for select to authenticated using (private.can_read_channel(channel_id));
create policy cmembers_insert on public.channel_members for insert to authenticated with check (private.is_admin());
create policy cmembers_delete on public.channel_members for delete to authenticated using (private.is_admin());

create policy messages_select on public.messages for select to authenticated using (private.can_read_channel(channel_id));
create policy messages_insert on public.messages for insert to authenticated with check (sender_id = (select auth.uid()));
create policy messages_update on public.messages for update to authenticated
  using (sender_id = (select auth.uid()) or private.is_admin()) with check (sender_id = (select auth.uid()) or private.is_admin());

create policy reads_select on public.channel_reads for select to authenticated using (profile_id = (select auth.uid()));
create policy reads_insert on public.channel_reads for insert to authenticated with check (profile_id = (select auth.uid()) and private.can_read_channel(channel_id));
create policy reads_update on public.channel_reads for update to authenticated using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

revoke all on public.channels, public.channel_members, public.messages, public.channel_reads from anon, authenticated;
grant select on public.channels, public.channel_members, public.messages, public.channel_reads to authenticated;
grant insert (name, kind) on public.channels to authenticated;
grant update (name, archived) on public.channels to authenticated;
grant delete on public.channels to authenticated;
grant insert, delete on public.channel_members to authenticated;
grant insert (channel_id, body) on public.messages to authenticated;
grant update (body, deleted_at) on public.messages to authenticated;
grant insert (channel_id, last_read_at), update (last_read_at) on public.channel_reads to authenticated;

create function public.chat_unread() returns table (channel_id uuid, unread bigint)
language sql stable set search_path = '' as $$
  select m.channel_id, count(*)
  from public.messages m
  left join public.channel_reads r on r.channel_id = m.channel_id and r.profile_id = (select auth.uid())
  where m.sender_id <> (select auth.uid()) and m.deleted_at is null
    and m.created_at > coalesce(r.last_read_at, '-infinity')
  group by m.channel_id;
$$;
revoke execute on function public.chat_unread() from public, anon;
grant execute on function public.chat_unread() to authenticated;

alter publication supabase_realtime add table public.messages;
