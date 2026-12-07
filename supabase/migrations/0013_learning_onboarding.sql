-- 0013_learning_onboarding: learning feed and new-member onboarding checklist

create table public.learning_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 140),
  kind text not null default 'article' check (kind in ('video','article','doc','note')),
  url text check (url is null or (url ~* '^https?://' and char_length(url) <= 500)),
  body text check (char_length(body) <= 3000),
  category text check (char_length(category) <= 40),
  pinned boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (url is not null or body is not null)
);
create index learning_posts_created_idx on public.learning_posts (pinned desc, created_at desc);
create index learning_posts_by_idx on public.learning_posts (created_by);

create table public.onboarding_steps (
  id uuid primary key default gen_random_uuid(),
  position int not null default 0,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  detail text check (char_length(detail) <= 500),
  post_id uuid references public.learning_posts(id) on delete set null,
  created_at timestamptz not null default now()
);
create index onboarding_steps_pos_idx on public.onboarding_steps (position, created_at);
create index onboarding_steps_post_idx on public.onboarding_steps (post_id);

create table public.onboarding_progress (
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  step_id uuid not null references public.onboarding_steps(id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (profile_id, step_id)
);
create index onboarding_progress_step_idx on public.onboarding_progress (step_id);

alter table public.learning_posts enable row level security;
alter table public.onboarding_steps enable row level security;
alter table public.onboarding_progress enable row level security;

create policy lp_select on public.learning_posts for select to authenticated using (private.is_active());
create policy lp_insert on public.learning_posts for insert to authenticated with check (private.is_admin());
create policy lp_update on public.learning_posts for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy lp_delete on public.learning_posts for delete to authenticated using (private.is_admin());

create policy os_select on public.onboarding_steps for select to authenticated using (private.is_active());
create policy os_insert on public.onboarding_steps for insert to authenticated with check (private.is_admin());
create policy os_update on public.onboarding_steps for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy os_delete on public.onboarding_steps for delete to authenticated using (private.is_admin());

create policy op_select on public.onboarding_progress for select to authenticated
  using (profile_id = (select auth.uid()) or private.is_admin());
create policy op_insert on public.onboarding_progress for insert to authenticated
  with check (profile_id = (select auth.uid()) and private.is_active());
create policy op_delete on public.onboarding_progress for delete to authenticated
  using (profile_id = (select auth.uid()));

revoke all on public.learning_posts, public.onboarding_steps, public.onboarding_progress from anon;
grant select, insert, update, delete on public.learning_posts, public.onboarding_steps to authenticated;
grant select, insert, delete on public.onboarding_progress to authenticated;

insert into public.onboarding_steps (position, title, detail) values
 (1, 'Read the department guidelines', 'Ask your team lead if you have not been given them.'),
 (2, 'Meet your team lead', 'Introduce yourself and find out which team you are on.'),
 (3, 'Join the team chat', 'Open Chat and say hello in General and your team channel.'),
 (4, 'Check the roster', 'See which services you are on and when your call time is.'),
 (5, 'Learn the gear you will use', 'Ask for a walkthrough before your first shoot.');
