-- 0040: delete rules by rank; everyone in the audience sees who has read;
-- an announcement clears 48h after half of its audience has seen it (greetings keep their own timer).
create function private.can_delete_announcement(p_author uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_hod()
    or (private.is_active() and p_author is not distinct from (select auth.uid()))
    or (private.is_admin() and exists (select 1 from public.profiles where id = p_author and role not in ('hod','assistant_hod')));
$$;
revoke execute on function private.can_delete_announcement(uuid) from public, anon;
grant execute on function private.can_delete_announcement(uuid) to authenticated;

drop policy announcements_delete on public.announcements;
create policy announcements_delete on public.announcements for delete to authenticated using (private.can_delete_announcement(author_id));
drop policy announcements_update on public.announcements;
create policy announcements_update on public.announcements for update to authenticated
  using (private.can_delete_announcement(author_id))
  with check (private.can_delete_announcement(author_id) and (private.is_admin() or (team_id is not null and private.is_lead_of(team_id))));

create or replace function private.announcement_lifecycle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- depth > 1: the update comes from the read trigger, which is allowed to start the clock
  if (select auth.uid()) is not null and pg_trigger_depth() = 1 then
    if tg_op = 'INSERT' then new.kind := 'manual'; new.expires_at := null;
    else new.kind := old.kind; new.expires_at := old.expires_at; end if;
  end if;
  return new;
end;
$$;

create function private.announcement_audience(p_id uuid) returns table (profile_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id from public.announcements a join public.profiles p
    on p.status = 'active' and not p.is_dev and p.id is distinct from a.author_id
    and (a.team_id is null or exists (select 1 from public.team_members tm where tm.team_id = a.team_id and tm.profile_id = p.id))
  where a.id = p_id;
$$;

create function private.start_announcement_clock(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.announcements set expires_at = now() + interval '48 hours'
  where id = p_id and kind = 'manual' and expires_at is null
    and (select count(r.profile_id) * 2 >= count(*) and count(*) > 0
         from private.announcement_audience(p_id) au
         left join public.announcement_reads r on r.announcement_id = p_id and r.profile_id = au.profile_id);
$$;

create function private.on_announcement_read() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.start_announcement_clock(new.announcement_id);
  return new;
end;
$$;
create trigger announcement_reads_clock after insert on public.announcement_reads
  for each row execute function private.on_announcement_read();

-- the hourly job also rechecks, since an audience can shrink after the last read
create or replace function private.purge_announcements() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.start_announcement_clock(id) from public.announcements where kind = 'manual' and expires_at is null;
  delete from public.announcements where expires_at is not null and expires_at < now();
end;
$$;

create function public.announcement_meta(p_ids uuid[]) returns table (id uuid, can_delete boolean, seen integer, audience integer)
language sql stable security definer set search_path = '' as $$
  select a.id, private.can_delete_announcement(a.author_id), count(r.profile_id)::int, count(au.profile_id)::int
  from public.announcements a
  left join lateral private.announcement_audience(a.id) au on true
  left join public.announcement_reads r on r.announcement_id = a.id and r.profile_id = au.profile_id
  where a.id = any(p_ids) and private.can_see_team(a.team_id)
  group by a.id;
$$;
create function public.announcement_readers(p_id uuid) returns table (full_name text, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.full_name, r.read_at from public.announcements a
  join public.announcement_reads r on r.announcement_id = a.id
  join private.announcement_audience(p_id) au on au.profile_id = r.profile_id
  join public.profiles p on p.id = r.profile_id
  where a.id = p_id and private.can_see_team(a.team_id) order by r.read_at;
$$;
revoke execute on function private.announcement_audience(uuid), private.start_announcement_clock(uuid), private.on_announcement_read() from public, anon, authenticated;
revoke execute on function public.announcement_meta(uuid[]), public.announcement_readers(uuid) from public, anon;
grant execute on function public.announcement_meta(uuid[]), public.announcement_readers(uuid) to authenticated;

update public.announcements set expires_at = null where kind = 'manual';
