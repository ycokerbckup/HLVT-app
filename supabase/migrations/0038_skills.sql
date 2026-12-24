-- 0038: skill questions defined by the HOD and assistant HOD. Answered on the sign-up form and in the profile.
-- A question added later has no answer yet, so it shows as an open field in each member's profile.
-- Levels: 0 not yet, 1 learning, 2 confident, 3 strong.
create table public.skill_params (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  position integer not null default 0,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index skill_params_active_name_idx on public.skill_params (lower(btrim(name))) where active;
create index skill_params_created_by_idx on public.skill_params(created_by);
alter table public.skill_params enable row level security;
revoke all on public.skill_params from anon, authenticated;
grant select on public.skill_params to authenticated;
create policy skill_params_select on public.skill_params for select to authenticated using (private.is_member());

create table public.member_skills (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  param_id uuid not null references public.skill_params(id) on delete cascade,
  level smallint not null check (level between 0 and 3),
  updated_at timestamptz not null default now(),
  primary key (profile_id, param_id)
);
create index member_skills_param_idx on public.member_skills(param_id);
alter table public.member_skills enable row level security;
revoke all on public.member_skills from anon, authenticated;
grant select on public.member_skills to authenticated;
create policy member_skills_select on public.member_skills for select to authenticated
  using (profile_id = (select auth.uid()) or private.can_view_member(profile_id));

-- Sign-up form questions: readable before an account exists. Names only.
create function public.signup_skill_params() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name from public.skill_params p where p.active order by p.position, p.name;
$$;
revoke execute on function public.signup_skill_params() from public;
grant execute on function public.signup_skill_params() to anon, authenticated;

create function public.upsert_skill_param(p_id uuid, p_name text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v_id uuid; n text := btrim(coalesce(p_name, ''));
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if char_length(n) < 2 or char_length(n) > 40 then raise exception 'skill_name_invalid'; end if;
  if p_id is null then
    insert into public.skill_params(name, position, created_by)
    values (n, coalesce((select max(position) from public.skill_params), 0) + 1, me) returning id into v_id;
  else
    update public.skill_params set name = n, active = p_active where id = p_id returning id into v_id;
    if v_id is null then raise exception 'skill_missing'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'skill_duplicate';
end;
$$;

create function public.save_my_skills(p_answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); k text; v integer;
begin
  if me is null or not private.is_member() then raise exception 'not_allowed'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'skill_invalid'; end if;
  for k in select jsonb_object_keys(p_answers) limit 50 loop
    v := (p_answers ->> k)::integer;
    if v not between 0 and 3 or not exists (select 1 from public.skill_params where id = k::uuid and active) then raise exception 'skill_invalid'; end if;
    insert into public.member_skills(profile_id, param_id, level) values (me, k::uuid, v)
    on conflict (profile_id, param_id) do update set level = excluded.level, updated_at = now();
  end loop;
end;
$$;

-- Answers given on the sign-up form arrive in the new user's metadata. Bad input is ignored and never blocks sign-up.
create function private.save_signup_skills(p_profile uuid, p_skills jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v integer;
begin
  if p_skills is null or jsonb_typeof(p_skills) <> 'object' then return; end if;
  for k in select jsonb_object_keys(p_skills) limit 50 loop
    begin
      v := (p_skills ->> k)::integer;
      if v between 0 and 3 and exists (select 1 from public.skill_params where id = k::uuid and active) then
        insert into public.member_skills(profile_id, param_id, level) values (p_profile, k::uuid, v)
        on conflict (profile_id, param_id) do update set level = excluded.level, updated_at = now();
      end if;
    exception when others then null;
    end;
  end loop;
exception when others then null;
end;
$$;
revoke execute on function private.save_signup_skills(uuid, jsonb) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  select pg_get_functiondef('private.handle_new_user()'::regprocedure) into d;
  n := replace(d, E'  return new;', E'  perform private.save_signup_skills(new.id, new.raw_user_meta_data -> ''skills'');\n  return new;');
  if n = d or position('save_signup_skills' in n) = 0 then raise exception 'handle_new_user not patched'; end if;
  execute n;
end $$;

revoke execute on function public.upsert_skill_param(uuid, text, boolean), public.save_my_skills(jsonb) from public, anon;
grant execute on function public.upsert_skill_param(uuid, text, boolean), public.save_my_skills(jsonb) to authenticated;
