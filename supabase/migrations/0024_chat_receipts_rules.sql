-- 0024: chat read receipts, edit (1 min) and delete (5 min) windows after read, replies, pins, saves, reactions, 48h purge
alter table public.messages
  add column reply_to uuid references public.messages(id) on delete set null,
  add column pinned_at timestamptz, add column pinned_by uuid references public.profiles(id) on delete set null,
  add column first_read_at timestamptz, add column read_count int not null default 0;
create index messages_pinned_idx on public.messages(channel_id) where pinned_at is not null;
create index messages_created_idx on public.messages(created_at);
grant insert (reply_to) on public.messages to authenticated;

create table public.message_reads (message_id uuid not null references public.messages(id) on delete cascade, profile_id uuid not null references public.profiles(id) on delete cascade, read_at timestamptz not null default now(), primary key (message_id, profile_id));
alter table public.message_reads enable row level security;
revoke all on public.message_reads from anon, authenticated;

create table public.message_reactions (message_id uuid not null references public.messages(id) on delete cascade, channel_id uuid not null references public.channels(id) on delete cascade, profile_id uuid not null references public.profiles(id) on delete cascade, emoji text not null, created_at timestamptz not null default now(), primary key (message_id, profile_id));
alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated;
grant select on public.message_reactions to authenticated;
create policy reactions_select on public.message_reactions for select to authenticated using (private.can_read_channel(channel_id));
alter table public.message_reactions replica identity full;
alter publication supabase_realtime add table public.message_reactions;

create table public.message_saves (message_id uuid not null references public.messages(id) on delete cascade, profile_id uuid not null references public.profiles(id) on delete cascade, saved_at timestamptz not null default now(), primary key (message_id, profile_id));
alter table public.message_saves enable row level security;
revoke all on public.message_saves from anon, authenticated;
grant select on public.message_saves to authenticated;
create policy saves_select on public.message_saves for select to authenticated using (profile_id = (select auth.uid()));

create or replace function private.guard_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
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
$$;

create or replace function public.mark_channel_read(p_channel uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not private.can_read_channel(p_channel) then return; end if;
  insert into public.channel_reads (channel_id, profile_id, last_read_at) values (p_channel, me, now())
  on conflict (channel_id, profile_id) do update set last_read_at = now();
  with fresh as (
    insert into public.message_reads(message_id, profile_id)
    select m.id, me from public.messages m where m.channel_id = p_channel and m.sender_id <> me and m.deleted_at is null
    on conflict do nothing returning message_id)
  update public.messages m set read_count = m.read_count + 1, first_read_at = coalesce(m.first_read_at, now())
  from fresh f where m.id = f.message_id;
end;
$$;

create function public.react_message(p_message uuid, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); ch uuid; cur text;
begin
  select channel_id into ch from public.messages where id = p_message and deleted_at is null;
  if ch is null or not private.can_read_channel(ch) or p_emoji not in ('👍','❤️','🙏','😂','🎉','🔥') then raise exception 'chat_not_allowed'; end if;
  select emoji into cur from public.message_reactions where message_id = p_message and profile_id = me;
  if cur = p_emoji then delete from public.message_reactions where message_id = p_message and profile_id = me;
  else insert into public.message_reactions(message_id, channel_id, profile_id, emoji) values (p_message, ch, me, p_emoji)
    on conflict (message_id, profile_id) do update set emoji = excluded.emoji, created_at = now(); end if;
end;
$$;

create function public.save_message(p_message uuid, p_saved boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); ch uuid;
begin
  select channel_id into ch from public.messages where id = p_message and deleted_at is null;
  if ch is null or not private.can_read_channel(ch) then raise exception 'chat_not_allowed'; end if;
  if p_saved then insert into public.message_saves(message_id, profile_id) values (p_message, me) on conflict do nothing;
  else delete from public.message_saves where message_id = p_message and profile_id = me; end if;
end;
$$;

create function public.pin_message(p_message uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); ch uuid;
begin
  select channel_id into ch from public.messages where id = p_message and deleted_at is null;
  if ch is null or not private.can_read_channel(ch) then raise exception 'chat_not_allowed'; end if;
  if p_pinned and (select count(*) from public.messages where channel_id = ch and pinned_at is not null and deleted_at is null) >= 5 then raise exception 'chat_pin_limit'; end if;
  update public.messages set pinned_at = case when p_pinned then now() end, pinned_by = case when p_pinned then me end where id = p_message;
end;
$$;

create function private.purge_chat() returns void
language sql security definer set search_path = '' as $$
  delete from public.messages m where m.created_at < now() - interval '48 hours'
    and not exists (select 1 from public.message_saves s where s.message_id = m.id);
$$;
revoke execute on function private.purge_chat() from public, anon, authenticated;
revoke execute on function public.react_message(uuid, text), public.save_message(uuid, boolean), public.pin_message(uuid, boolean), public.mark_channel_read(uuid) from public, anon;
grant execute on function public.react_message(uuid, text), public.save_message(uuid, boolean), public.pin_message(uuid, boolean), public.mark_channel_read(uuid) to authenticated;
select cron.schedule('purge-chat', '15 * * * *', 'select private.purge_chat()');
