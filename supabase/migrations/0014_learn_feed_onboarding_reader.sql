-- 0014: server-side read markers, Learn channels/videos/uploads, in-app onboarding reader

-- chat read marker uses the server clock (device clocks drift and left badges stuck)
create function public.mark_channel_read(p_channel uuid) returns void
language sql set search_path = '' as $$
  insert into public.channel_reads (channel_id, profile_id, last_read_at)
  values (p_channel, (select auth.uid()), now())
  on conflict (channel_id, profile_id) do update set last_read_at = now();
$$;
revoke execute on function public.mark_channel_read(uuid) from public, anon;
grant execute on function public.mark_channel_read(uuid) to authenticated;

-- Learn: uploads
alter table public.learning_posts
  add column file_path text check (char_length(file_path) <= 300),
  add column file_name text check (char_length(file_name) <= 200),
  add column file_size bigint;
do $$ declare c text; begin
  for c in select conname from pg_constraint
    where conrelid = 'public.learning_posts'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%body IS NOT NULL%' and pg_get_constraintdef(oid) not like '%file_path%'
  loop execute format('alter table public.learning_posts drop constraint %I', c); end loop;
end $$;
alter table public.learning_posts add constraint learning_posts_has_content
  check (url is not null or body is not null or file_path is not null);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('learning-files', 'learning-files', false, 20971520, array[
  'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain','image/png','image/jpeg'])
on conflict (id) do nothing;
create policy learning_files_read on storage.objects for select to authenticated
  using (bucket_id = 'learning-files' and private.is_active());
create policy learning_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'learning-files' and private.is_admin());
create policy learning_files_update on storage.objects for update to authenticated
  using (bucket_id = 'learning-files' and private.is_admin());
create policy learning_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'learning-files' and private.is_admin());

-- Learn: YouTube channels and their latest videos (filled by the youtube-sync function)
create table public.learning_channels (
  id uuid primary key default gen_random_uuid(),
  youtube_id text not null unique check (youtube_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  name text not null check (char_length(name) between 1 and 200),
  handle text check (char_length(handle) <= 100),
  last_synced_at timestamptz,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index learning_channels_by_idx on public.learning_channels (created_by);
create table public.learning_videos (
  video_id text primary key check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  channel_id uuid not null references public.learning_channels(id) on delete cascade,
  title text not null,
  description text,
  published_at timestamptz not null,
  fetched_at timestamptz not null default now()
);
create index learning_videos_pub_idx on public.learning_videos (published_at desc);
create index learning_videos_channel_idx on public.learning_videos (channel_id, published_at desc);
alter table public.learning_channels enable row level security;
alter table public.learning_videos enable row level security;
create policy lc_select on public.learning_channels for select to authenticated using (private.is_active());
create policy lc_delete on public.learning_channels for delete to authenticated using (private.is_admin());
create policy lv_select on public.learning_videos for select to authenticated using (private.is_active());
revoke all on public.learning_channels, public.learning_videos from anon, authenticated;
grant select on public.learning_channels, public.learning_videos to authenticated;
grant delete on public.learning_channels to authenticated;

-- Onboarding: steps can carry readable content with a timed read gate, and a link into the app
alter table public.onboarding_steps
  add column content text check (char_length(content) <= 20000),
  add column link_path text check (link_path is null or link_path ~ '^/[a-z]');

create table public.onboarding_reads (
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  step_id uuid not null references public.onboarding_steps(id) on delete cascade,
  started_at timestamptz not null default now(),
  primary key (profile_id, step_id)
);
create index onboarding_reads_step_idx on public.onboarding_reads (step_id);
alter table public.onboarding_reads enable row level security;
revoke all on public.onboarding_reads from anon, authenticated;

drop policy op_insert on public.onboarding_progress;
drop policy op_delete on public.onboarding_progress;
create policy op_insert on public.onboarding_progress for insert to authenticated
  with check (profile_id = (select auth.uid()) and private.is_active()
    and exists (select 1 from public.onboarding_steps s where s.id = step_id and s.content is null));
create policy op_delete on public.onboarding_progress for delete to authenticated
  using (profile_id = (select auth.uid())
    and exists (select 1 from public.onboarding_steps s where s.id = step_id and s.content is null));

-- minimum reading time: 0.2 seconds per word, measured on the server clock
create function private.read_seconds(p_content text) returns numeric
language sql immutable set search_path = '' as $$
  select 0.2 * coalesce(array_length(regexp_split_to_array(btrim(p_content), '\s+'), 1), 0);
$$;

create function public.begin_onboarding_read(p_step uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_content text;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  select content into v_content from public.onboarding_steps where id = p_step;
  if v_content is null then raise exception 'onboard_no_content'; end if;
  insert into public.onboarding_reads (profile_id, step_id, started_at)
  values ((select auth.uid()), p_step, now())
  on conflict (profile_id, step_id) do update set started_at = now();
  return ceil(private.read_seconds(v_content));
end;
$$;

create function public.complete_onboarding_step(p_step uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_content text; v_started timestamptz;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  select content into v_content from public.onboarding_steps where id = p_step;
  if not found then raise exception 'onboard_missing'; end if;
  if v_content is not null then
    select started_at into v_started from public.onboarding_reads
      where profile_id = (select auth.uid()) and step_id = p_step;
    if v_started is null then raise exception 'onboard_too_fast'; end if;
    if extract(epoch from now() - v_started) < private.read_seconds(v_content) then
      raise exception 'onboard_too_fast';
    end if;
    delete from public.onboarding_reads where profile_id = (select auth.uid()) and step_id = p_step;
  end if;
  insert into public.onboarding_progress (profile_id, step_id) values ((select auth.uid()), p_step)
  on conflict do nothing;
end;
$$;
revoke execute on function public.begin_onboarding_read(uuid), public.complete_onboarding_step(uuid) from public, anon;
grant execute on function public.begin_onboarding_read(uuid), public.complete_onboarding_step(uuid) to authenticated;

update public.onboarding_steps set link_path = '/chat' where title = 'Join the team chat';
update public.onboarding_steps set link_path = '/calendar' where title = 'Check the roster';
update public.onboarding_steps set link_path = '/inventory' where title = 'Learn the gear you will use';
update public.onboarding_steps set content = $g$# Department guidelines (draft)

Welcome to the Harvesters Lekki Videography Team. Serving in this department is a ministry first and a technical job second. Please read these guidelines carefully. Your department head can update them at any time.

## Punctuality
Arrive at or before your call time. Call time is when you must be at your station with your gear ready, not when you leave home. If you cannot make it, request a cover in the app as early as you can and tell your team lead.

## Conduct
Dress modestly and neatly as communicated by the department. Keep phones for work during services. Be respectful to ushers, the sound team, the choir and the congregation. Never record or share footage outside the department without approval.

## Equipment
Check gear out in the app before you take it and return it the same day unless told otherwise. Report any damage immediately. Never lend department equipment to anyone outside the team.

## Communication
Use the team chat for department matters. Check announcements regularly. Confirm your roster each week and respond when your lead asks for updates.

## Growth
Make use of the Learn section, ask questions, and be willing to be corrected. We grow together.

By agreeing below you confirm that you have read these guidelines and will keep them.$g$ where title = 'Read the department guidelines';
