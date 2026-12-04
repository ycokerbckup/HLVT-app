-- 0001_foundation: roles, profiles, teams, signup approval, RLS
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create type public.app_role as enum ('hod','assistant_hod','team_lead','member','assimilation_member');
create type public.member_status as enum ('pending','active','suspended');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  role public.app_role not null default 'assimilation_member',
  status public.member_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  is_lead boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (team_id, profile_id)
);
create index team_members_profile_idx on public.team_members(profile_id);

-- helpers (private schema, not exposed through the API)
create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and status = 'active' and role in ('hod','assistant_hod')
  );
$$;

create function private.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and status = 'active'
  );
$$;

create function private.is_lead_of(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_members tm
    join public.profiles p on p.id = tm.profile_id
    where tm.team_id = p_team and tm.profile_id = (select auth.uid())
      and tm.is_lead and p.status = 'active'
  );
$$;

revoke execute on function private.is_admin(), private.is_active(), private.is_lead_of(uuid) from public, anon;
grant execute on function private.is_admin(), private.is_active(), private.is_lead_of(uuid) to authenticated;

-- new auth user -> pending profile
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone'
  );
  return new;
end;
$$;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- updated_at
create function private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- only admins may change role/status/email/id; dashboard/service sessions (no auth.uid) are allowed
create function private.guard_profile_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if new.id is distinct from old.id or new.role is distinct from old.role
       or new.status is distinct from old.status or new.email is distinct from old.email then
      raise exception 'not_allowed';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_profile_update() from public, anon, authenticated;
create trigger profiles_guard before update on public.profiles
  for each row execute function private.guard_profile_update();

-- assimilation members cannot be placed on a team until promoted
create function private.guard_team_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where id = new.profile_id and role = 'assimilation_member') then
    raise exception 'assimilation_members_cannot_join_teams';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_team_member() from public, anon, authenticated;
create trigger team_members_guard before insert or update on public.team_members
  for each row execute function private.guard_team_member();

-- RLS
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;

create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid()) or private.is_admin() or (private.is_active() and status = 'active')
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or private.is_admin())
  with check (id = (select auth.uid()) or private.is_admin());

create policy teams_select on public.teams for select to authenticated using (private.is_active());
create policy teams_admin_insert on public.teams for insert to authenticated with check (private.is_admin());
create policy teams_admin_update on public.teams for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy teams_admin_delete on public.teams for delete to authenticated using (private.is_admin());

create policy team_members_select on public.team_members for select to authenticated using (private.is_active());
create policy team_members_admin_insert on public.team_members for insert to authenticated with check (private.is_admin());
create policy team_members_admin_update on public.team_members for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy team_members_admin_delete on public.team_members for delete to authenticated using (private.is_admin());
