-- 0019: profile pictures, birthdays, celebrations, 1-to-1 DMs (approved change request)

alter table public.profiles
  add column avatar_path text check (char_length(avatar_path) <= 200),
  add column birth_month smallint check (birth_month between 1 and 12),
  add column birth_day smallint check (birth_day between 1 and 31);

-- avatars: small public images, each person writes only inside their own folder
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create function public.set_my_profile(p_avatar text, p_month int, p_day int, p_clear_avatar boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.is_member() then raise exception 'not_allowed'; end if;
  if (p_month is null) <> (p_day is null) then raise exception 'birthday_incomplete'; end if;
  if p_month is not null and p_day > extract(day from (make_date(2024, p_month, 1) + interval '1 month - 1 day')) then raise exception 'birthday_invalid'; end if;
  if p_avatar is not null and split_part(p_avatar, '/', 1) <> me::text then raise exception 'not_allowed'; end if;
  update public.profiles set
    avatar_path = case when p_clear_avatar then null else coalesce(p_avatar, avatar_path) end,
    birth_month = p_month, birth_day = p_day
  where id = me;
end;
$$;
revoke execute on function public.set_my_profile(text, int, int, boolean) from public, anon;
grant execute on function public.set_my_profile(text, int, int, boolean) to authenticated;

-- who is celebrating today (Lagos): birthdays, 6-month membership milestones, graduation from assimilation
create function private.celebrations(p_day date) returns table (profile_id uuid, kind text, label text)
language sql stable security definer set search_path = '' as $$
  select p.id, 'birthday', 'Birthday'
  from public.profiles p
  where p.status in ('active','suspended') and p.birth_month is not null
    and p.birth_month = extract(month from p_day) and p.birth_day = extract(day from p_day)
  union all
  select p.id, 'graduation', 'Joined the team'
  from public.profiles p
  where p.status = 'active' and p.promoted_at is not null and (p.promoted_at at time zone 'Africa/Lagos')::date = p_day
  union all
  select x.id, 'milestone', case when x.m % 12 = 0 then (x.m / 12) || (case when x.m = 12 then ' year' else ' years' end) || ' in the team'
                                 when x.m > 12 then (x.m / 12) || 'y ' || (x.m % 12) || 'm in the team' else x.m || ' months in the team' end
  from (
    select p.id, p.joined_at,
      ((extract(year from p_day) - extract(year from (p.joined_at at time zone 'Africa/Lagos')))::int * 12
       + extract(month from p_day)::int - extract(month from (p.joined_at at time zone 'Africa/Lagos'))::int) as m
    from public.profiles p where p.status = 'active' and p.joined_at is not null and p.role <> 'assimilation_member'
  ) x
  where x.m > 0 and x.m % 6 = 0
    and extract(day from p_day) = least(extract(day from (x.joined_at at time zone 'Africa/Lagos')),
        extract(day from (date_trunc('month', p_day) + interval '1 month - 1 day')));
$$;
revoke execute on function private.celebrations(date) from public, anon, authenticated;

create function public.celebrations_today() returns table (profile_id uuid, kind text, label text)
language sql stable security definer set search_path = '' as $$
  select * from private.celebrations(private.lagos_today()) where private.is_member();
$$;
revoke execute on function public.celebrations_today() from public, anon;
grant execute on function public.celebrations_today() to authenticated;

create function private.send_celebrations() returns void
language plpgsql security definer set search_path = '' as $$
declare t date := private.lagos_today(); c record; v_title text; v_body text;
begin
  for c in select ce.*, p.full_name from private.celebrations(t) ce join public.profiles p on p.id = ce.profile_id loop
    v_title := case c.kind when 'birthday' then 'It''s ' || c.full_name || '''s birthday'
                           when 'graduation' then c.full_name || ' has joined the team'
                           else c.full_name || ': ' || c.label end;
    v_body := 'Tap to send a message.';
    insert into public.notifications(profile_id, kind, title, body, link)
    select p.id, 'celebration', v_title, v_body, '/chat/dm/' || c.profile_id
    from public.profiles p
    where p.status = 'active' and p.id <> c.profile_id
      and not exists (select 1 from public.notifications n where n.profile_id = p.id and n.kind = 'celebration'
        and n.title = v_title and (n.created_at at time zone 'Africa/Lagos')::date = t);
    insert into public.notifications(profile_id, kind, title, body, link)
    select c.profile_id, 'celebration', case c.kind when 'birthday' then 'Happy birthday, ' else 'Congratulations, ' end || split_part(c.full_name, ' ', 1) || '!', c.label, '/'
    where not exists (select 1 from public.notifications n where n.profile_id = c.profile_id and n.kind = 'celebration'
        and n.link = '/' and n.body = c.label and (n.created_at at time zone 'Africa/Lagos')::date = t);
  end loop;
end;
$$;
revoke execute on function private.send_celebrations() from public, anon, authenticated;
select cron.schedule('send-celebrations', '30 6 * * *', $$select private.send_celebrations()$$);

-- 1-to-1 DMs live in channels of kind 'dm'; only the two people can read them (admins included: no bypass)
alter table public.channels drop constraint channels_kind_check;
alter table public.channels add constraint channels_kind_check check (kind in ('department','team','custom','dm'));

create or replace function private.can_read_channel(p_channel uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and exists (
    select 1 from public.channels c
    where c.id = p_channel and (
      c.kind = 'department'
      or (c.kind <> 'dm' and private.is_admin())
      or (c.kind = 'team' and exists (select 1 from public.team_members tm where tm.team_id = c.team_id and tm.profile_id = (select auth.uid())))
      or (c.kind in ('custom','dm') and exists (select 1 from public.channel_members m where m.channel_id = c.id and m.profile_id = (select auth.uid())))
    ));
$$;

drop policy cmembers_insert on public.channel_members;
create policy cmembers_insert on public.channel_members for insert to authenticated
  with check (private.is_admin() and not exists (select 1 from public.channels c where c.id = channel_id and c.kind = 'dm'));
drop policy cmembers_delete on public.channel_members;
create policy cmembers_delete on public.channel_members for delete to authenticated
  using (private.is_admin() and not exists (select 1 from public.channels c where c.id = channel_id and c.kind = 'dm'));

create function public.open_dm(p_other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); k text; ch uuid;
begin
  if not private.is_active() or p_other is null or p_other = me
     or not exists (select 1 from public.profiles where id = p_other and status = 'active') then raise exception 'dm_not_allowed'; end if;
  k := 'dm-' || md5(least(me::text, p_other::text) || greatest(me::text, p_other::text));
  select id into ch from public.channels where kind = 'dm' and name = k;
  if ch is null then
    insert into public.channels(name, kind, created_by) values (k, 'dm', me) returning id into ch;
    insert into public.channel_members(channel_id, profile_id) values (ch, me), (ch, p_other);
  end if;
  return ch;
end;
$$;
revoke execute on function public.open_dm(uuid) from public, anon;
grant execute on function public.open_dm(uuid) to authenticated;

create function public.my_dms() returns table (channel_id uuid, other_id uuid, other_name text, other_avatar text)
language sql stable security definer set search_path = '' as $$
  select c.id, o.id, o.full_name, o.avatar_path
  from public.channels c
  join public.channel_members me on me.channel_id = c.id and me.profile_id = (select auth.uid())
  join public.channel_members om on om.channel_id = c.id and om.profile_id <> (select auth.uid())
  join public.profiles o on o.id = om.profile_id
  where c.kind = 'dm' and private.is_active();
$$;
revoke execute on function public.my_dms() from public, anon;
grant execute on function public.my_dms() to authenticated;
