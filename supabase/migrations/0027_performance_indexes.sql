-- Cover foreign keys the advisor flagged (chat tables grow fastest)
create index if not exists attendance_nudges_profile_idx on public.attendance_nudges (profile_id);
create index if not exists message_reactions_channel_idx on public.message_reactions (channel_id);
create index if not exists message_reactions_profile_idx on public.message_reactions (profile_id);
create index if not exists message_reads_profile_idx on public.message_reads (profile_id);
create index if not exists message_saves_profile_idx on public.message_saves (profile_id);
create index if not exists messages_pinned_by_idx on public.messages (pinned_by) where pinned_by is not null;
create index if not exists messages_reply_to_idx on public.messages (reply_to) where reply_to is not null;

-- One SELECT policy on events instead of two (each is evaluated per row otherwise)
drop policy if exists events_online_member on public.events;
drop policy if exists events_select on public.events;
create policy events_select on public.events for select to authenticated
  using ((select private.can_see_team(team_id)) or (is_online and (select private.is_member())));
