-- Web Push (installed PWA, Android, desktop). Applied to staging by an earlier session; recorded here so production can replay it.
-- After applying on a NEW project: update push_config.base_url to that project's URL, deploy the push-send function,
-- then call private.push_init() once (it creates the VAPID signing keys).
create extension if not exists pg_net with schema extensions;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index push_subscriptions_profile_idx on public.push_subscriptions(profile_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create table public.push_config (key text primary key, value text not null);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config(key, value) values
  ('secret', encode(extensions.gen_random_bytes(32), 'hex')),
  ('base_url', 'https://REPLACE-WITH-PROJECT-REF.supabase.co'),
  ('subject', 'mailto:hlvt.team@gmail.com');

create function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$
  select value from public.push_config where key = 'vapid_public' and (select auth.uid()) is not null;
$$;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not private.is_member() then raise exception 'not_allowed'; end if;
  insert into public.push_subscriptions(profile_id, endpoint, p256dh, auth, user_agent)
  values (me, p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update set profile_id = me, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end;
$$;

create function public.remove_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and profile_id = (select auth.uid());
$$;

create function private.push_send(p_profile uuid, p_title text, p_body text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare s text; base text;
begin
  if not exists (select 1 from public.push_subscriptions where profile_id = p_profile) then return; end if;
  select value into s from public.push_config where key = 'secret';
  select value into base from public.push_config where key = 'base_url';
  perform net.http_post(url := base || '/functions/v1/push-send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s),
    body := jsonb_build_object('profile_id', p_profile, 'title', p_title, 'body', coalesce(p_body, ''), 'url', coalesce(p_url, '/')));
exception when others then null;
end;
$$;

create function private.push_init() returns void
language plpgsql security definer set search_path = '' as $$
declare s text; base text;
begin
  select value into s from public.push_config where key = 'secret';
  select value into base from public.push_config where key = 'base_url';
  perform net.http_post(url := base || '/functions/v1/push-send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s), body := jsonb_build_object('init', true));
end;
$$;

create function private.push_on_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push_send(new.profile_id, new.title, new.body, new.link);
  return new;
exception when others then return new;
end;
$$;
create trigger notifications_push after insert on public.notifications for each row execute function private.push_on_notification();

create function private.push_on_dm() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nm text; r record;
begin
  if exists (select 1 from public.channels c where c.id = new.channel_id and c.kind = 'dm') then
    select split_part(full_name, ' ', 1) into nm from public.profiles where id = new.sender_id;
    for r in select profile_id from public.channel_members where channel_id = new.channel_id and profile_id <> new.sender_id loop
      perform private.push_send(r.profile_id, coalesce(nm, 'New message'), left(new.body, 90), '/chat/' || new.channel_id);
    end loop;
  end if;
  return new;
exception when others then return new;
end;
$$;
create trigger messages_push after insert on public.messages for each row execute function private.push_on_dm();

revoke execute on function public.push_public_key(), public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) from public, anon;
grant execute on function public.push_public_key(), public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) to authenticated;
revoke execute on function private.push_send(uuid, text, text, text), private.push_init(), private.push_on_notification(), private.push_on_dm() from public, anon, authenticated;
