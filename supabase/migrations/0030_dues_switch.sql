-- 0030: dues are off until the HOD switches them on (Paystack compliance pending).
-- Turn on later with: update public.dues_settings set enabled = true;
alter table public.dues_settings add column enabled boolean not null default false;
create function public.dues_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from public.dues_settings limit 1), false);
$$;
revoke execute on function public.dues_enabled() from public, anon;
grant execute on function public.dues_enabled() to authenticated;
