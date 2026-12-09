-- Push device tokens (sender edge function comes later)
create table if not exists public.device_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  updated_at timestamptz not null default now()
);
create index if not exists device_tokens_profile_idx on public.device_tokens (profile_id);
alter table public.device_tokens enable row level security;
create policy device_tokens_own on public.device_tokens for all to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

create or replace function public.register_device(p_token text, p_platform text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into public.device_tokens (token, profile_id, platform) values (p_token, auth.uid(), p_platform)
  on conflict (token) do update set profile_id = auth.uid(), platform = excluded.platform, updated_at = now();
end $$;

-- Guards: let delete_my_account() through. The flag is set inside that function's own transaction only.
create or replace function private.guard_message()
 returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if tg_op = 'UPDATE' and current_setting('hlvt.deleting_account', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if not private.can_read_channel(new.channel_id) or exists (select 1 from public.channels where id = new.channel_id and archived) then
      raise exception 'chat_not_allowed';
    end if;
    if new.reply_to is not null and not exists (select 1 from public.messages where id = new.reply_to and channel_id = new.channel_id) then raise exception 'chat_not_allowed'; end if;
    new.body := btrim(new.body);
    if new.body = '' then raise exception 'chat_empty'; end if;
    return new;
  end if;
  if new.body is distinct from old.body then
    if old.sender_id <> (select auth.uid()) or old.deleted_at is not null then raise exception 'chat_not_allowed'; end if;
    if old.first_read_at is not null and now() > old.first_read_at + interval '1 minute' then raise exception 'chat_edit_window'; end if;
    new.body := btrim(new.body);
    new.edited_at := now();
  end if;
  if new.deleted_at is not null and old.deleted_at is null then
    if old.sender_id = (select auth.uid()) and old.first_read_at is not null and now() > old.first_read_at + interval '5 minutes' then raise exception 'chat_delete_window'; end if;
    new.body := '[removed]';
  elsif new.deleted_at is distinct from old.deleted_at then
    new.deleted_at := old.deleted_at;
  end if;
  return new;
end;
$function$;

create or replace function private.guard_profile_update()
 returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if current_setting('hlvt.deleting_account', true) = 'on' then return new; end if;
  if (select auth.uid()) is not null and not private.is_admin() then
    if new.id is distinct from old.id or new.role is distinct from old.role
       or new.status is distinct from old.status or new.email is distinct from old.email then
      raise exception 'not_allowed';
    end if;
  end if;
  return new;
end;
$function$;

-- In-app account deletion (App Store rule 5.1.1(v)).
-- Personal details are erased and sign-in is disabled for good. Money records stay, unlinked from any name.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.app_role;
begin
  if me is null then raise exception 'Not signed in'; end if;
  select role into r from public.profiles where id = me;
  if r in ('hod', 'assistant_hod') then
    raise exception 'Hand over your role to another leader before deleting your account.';
  end if;
  if exists (select 1 from public.wallet_withdrawals where requested_by = me and status in ('requested', 'approved')) then
    raise exception 'Cancel your pending withdrawal before deleting your account.';
  end if;
  if exists (select 1 from public.inventory_checkouts where profile_id = me and returned_at is null) then
    raise exception 'Return the gear you have checked out before deleting your account.';
  end if;

  perform set_config('hlvt.deleting_account', 'on', true);
  delete from public.device_tokens where profile_id = me;
  delete from public.team_members where profile_id = me;
  delete from public.channel_members where profile_id = me;
  delete from public.notifications where profile_id = me;
  update public.messages set body = '[removed]', deleted_at = coalesce(deleted_at, now()) where sender_id = me;
  update public.profiles set full_name = 'Former member', email = null, phone = null, avatar_path = null,
    birth_month = null, birth_day = null, status = 'suspended', role = 'assimilation_member', updated_at = now()
  where id = me;
  update auth.users set email = 'deleted-' || me::text || '@deleted.invalid', phone = null,
    encrypted_password = '', banned_until = 'infinity', raw_user_meta_data = '{}'::jsonb, updated_at = now()
  where id = me;
  delete from auth.sessions where user_id = me;
  delete from auth.identities where user_id = me;
  perform set_config('hlvt.deleting_account', 'off', true);
end $$;

revoke all on function public.register_device(text, text), public.delete_my_account() from public, anon;
grant execute on function public.register_device(text, text), public.delete_my_account() to authenticated;
