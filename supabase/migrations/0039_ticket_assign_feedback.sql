-- 0039: gear tickets can be assigned to a person; feedback form for everyone.
alter table public.tickets add column assigned_to uuid references public.profiles(id) on delete set null;
create index tickets_assigned_idx on public.tickets(assigned_to);
drop policy tickets_select on public.tickets;
create policy tickets_select on public.tickets for select to authenticated
  using (created_by = (select auth.uid()) or (assigned_to = (select auth.uid()) and private.is_active()) or private.is_admin());

create function public.assign_ticket(p_id uuid, p_profile uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.tickets;
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_profile is not null and not exists (select 1 from public.profiles where id = p_profile and status = 'active') then raise exception 'ticket_invalid'; end if;
  update public.tickets set assigned_to = p_profile where id = p_id and kind = 'gear' returning * into r;
  if r.id is null then raise exception 'ticket_invalid'; end if;
  if p_profile is not null and p_profile <> (select auth.uid()) then
    insert into public.notifications(profile_id, kind, title, body, link)
    values (p_profile, 'ticket', 'Ticket assigned to you', r.title, '/tickets');
  end if;
end;
$$;

create or replace function public.set_ticket_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.tickets; me uuid := (select auth.uid());
begin
  if not (private.is_admin() or (private.is_active() and exists (select 1 from public.tickets where id = p_id and assigned_to = me))) then raise exception 'not_allowed'; end if;
  if p_status not in ('open','in_progress','resolved') then raise exception 'ticket_invalid'; end if;
  update public.tickets set status = p_status, admin_note = nullif(btrim(coalesce(p_note, '')), ''),
    resolved_at = case when p_status = 'resolved' then now() else null end
  where id = p_id returning * into r;
  if r.id is not null and r.created_by <> me then
    insert into public.notifications(profile_id, kind, title, body, link)
    values (r.created_by, 'ticket', 'Your ticket is ' || replace(p_status, '_', ' '), r.title, '/tickets');
  end if;
end;
$$;

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 3 and 2000),
  created_at timestamptz not null default now()
);
create index feedback_created_idx on public.feedback(created_at desc);
create index feedback_profile_idx on public.feedback(profile_id);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;
grant insert (body) on public.feedback to authenticated;
create policy feedback_select on public.feedback for select to authenticated using (profile_id = (select auth.uid()) or private.is_admin());
create policy feedback_insert on public.feedback for insert to authenticated with check (profile_id = (select auth.uid()) and private.is_member());

revoke execute on function public.assign_ticket(uuid, uuid) from public, anon;
grant execute on function public.assign_ticket(uuid, uuid) to authenticated;
