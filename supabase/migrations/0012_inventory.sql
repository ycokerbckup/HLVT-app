-- 0012_inventory: department gear list with check-out and return

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text not null default 'other' check (category in ('camera','lens','audio','lighting','support','power','storage','other')),
  asset_tag text check (char_length(asset_tag) <= 40),
  serial_number text check (char_length(serial_number) <= 80),
  condition text not null default 'good' check (condition in ('good','fair','needs_repair','retired')),
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create unique index inventory_tag_idx on public.inventory_items (lower(asset_tag)) where asset_tag is not null and asset_tag <> '';

create table public.inventory_checkouts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid references public.events(id) on delete set null,
  checked_out_by uuid default auth.uid() references public.profiles(id) on delete set null,
  checked_out_at timestamptz not null default now(),
  due_at timestamptz,
  note text check (char_length(note) <= 300),
  returned_at timestamptz,
  returned_by uuid references public.profiles(id) on delete set null,
  return_condition text check (return_condition in ('good','fair','needs_repair')),
  return_note text check (char_length(return_note) <= 300)
);
create unique index inventory_open_idx on public.inventory_checkouts(item_id) where returned_at is null;
create index inventory_co_item_idx on public.inventory_checkouts(item_id, checked_out_at desc);
create index inventory_co_profile_idx on public.inventory_checkouts(profile_id);
create index inventory_co_event_idx on public.inventory_checkouts(event_id);
create index inventory_co_by_idx on public.inventory_checkouts(checked_out_by);
create index inventory_co_returned_by_idx on public.inventory_checkouts(returned_by);

create function private.is_any_lead() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and exists (
    select 1 from public.team_members where profile_id = (select auth.uid()) and is_lead);
$$;
revoke execute on function private.is_any_lead() from public, anon;
grant execute on function private.is_any_lead() to authenticated;

alter table public.inventory_items enable row level security;
alter table public.inventory_checkouts enable row level security;
create policy inv_items_select on public.inventory_items for select to authenticated using (private.is_active());
create policy inv_items_insert on public.inventory_items for insert to authenticated with check (private.is_admin());
create policy inv_items_update on public.inventory_items for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy inv_items_delete on public.inventory_items for delete to authenticated using (private.is_admin());
create policy inv_co_select on public.inventory_checkouts for select to authenticated using (private.is_active());

revoke all on public.inventory_items, public.inventory_checkouts from anon, authenticated;
grant select on public.inventory_items, public.inventory_checkouts to authenticated;
grant insert (name, category, asset_tag, serial_number, condition, notes) on public.inventory_items to authenticated;
grant update (name, category, asset_tag, serial_number, condition, notes) on public.inventory_items to authenticated;
grant delete on public.inventory_items to authenticated;

create function public.checkout_item(p_item uuid, p_event uuid default null, p_due timestamptz default null, p_note text default null, p_for uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); holder uuid; it record; rid uuid;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  holder := coalesce(p_for, me);
  if holder <> me and not (private.is_admin() or private.is_any_lead()) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.profiles where id = holder and status = 'active') then raise exception 'not_allowed'; end if;
  select name, condition into it from public.inventory_items where id = p_item for update;
  if not found then raise exception 'gear_missing'; end if;
  if it.condition not in ('good','fair') then raise exception 'gear_unusable'; end if;
  if exists (select 1 from public.inventory_checkouts where item_id = p_item and returned_at is null) then raise exception 'gear_taken'; end if;
  if p_due is not null and p_due <= now() then raise exception 'gear_bad_due'; end if;
  insert into public.inventory_checkouts(item_id, profile_id, event_id, due_at, note)
  values (p_item, holder, p_event, p_due, nullif(btrim(p_note), '')) returning id into rid;
  if holder <> me then
    insert into public.notifications(profile_id, kind, title, body, link)
    values (holder, 'gear', 'Gear assigned to you: ' || it.name, 'Return it when you are done.', '/inventory');
  end if;
  return rid;
end;
$$;

create function public.return_item(p_checkout uuid, p_condition text default 'good', p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); c record; nm text; who text;
begin
  if p_condition not in ('good','fair','needs_repair') then raise exception 'gear_bad_condition'; end if;
  select * into c from public.inventory_checkouts where id = p_checkout for update;
  if not found or c.returned_at is not null then raise exception 'gear_already_returned'; end if;
  if c.profile_id <> me and not (private.is_admin() or private.is_any_lead()) then raise exception 'not_allowed'; end if;
  update public.inventory_checkouts set returned_at = now(), returned_by = me, return_condition = p_condition, return_note = nullif(btrim(p_note), '') where id = c.id;
  select name into nm from public.inventory_items where id = c.item_id;
  if p_condition = 'needs_repair' then
    update public.inventory_items set condition = 'needs_repair' where id = c.item_id and condition <> 'retired';
    select full_name into who from public.profiles where id = me;
    insert into public.notifications(profile_id, kind, title, body, link)
    select id, 'gear', 'Gear needs repair: ' || nm, who || ' returned it.' || coalesce(' ' || nullif(btrim(p_note), ''), ''), '/inventory'
    from public.profiles where status = 'active' and role in ('hod','assistant_hod');
  elsif p_condition = 'fair' then
    update public.inventory_items set condition = 'fair' where id = c.item_id and condition = 'good';
  end if;
end;
$$;

revoke execute on function public.checkout_item(uuid, uuid, timestamptz, text, uuid), public.return_item(uuid, text, text) from public, anon;
grant execute on function public.checkout_item(uuid, uuid, timestamptz, text, uuid), public.return_item(uuid, text, text) to authenticated;
