-- 0025: announcements expire after 48h (festive ones carry their own time), festive greetings are posted by the system,
-- and only the HOD or the creator can delete an announcement or a Learn resource.
alter table public.announcements add column kind text not null default 'manual' check (kind in ('manual','festive')), add column expires_at timestamptz;
create index announcements_expires_idx on public.announcements(expires_at);
update public.announcements set expires_at = now() + interval '48 hours';

create function private.announcement_lifecycle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    if tg_op = 'INSERT' then new.kind := 'manual'; new.expires_at := now() + interval '48 hours';
    else new.kind := old.kind; new.expires_at := old.expires_at; end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.announcement_lifecycle() from public, anon, authenticated;
create trigger announcements_lifecycle before insert or update on public.announcements for each row execute function private.announcement_lifecycle();

drop policy announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to authenticated
  using (private.can_see_team(team_id) and (expires_at is null or expires_at > now()));
drop policy announcements_delete on public.announcements;
create policy announcements_delete on public.announcements for delete to authenticated
  using (private.is_hod() or author_id = (select auth.uid()));
drop policy lp_delete on public.learning_posts;
create policy lp_delete on public.learning_posts for delete to authenticated using (private.is_hod() or created_by = (select auth.uid()));
drop policy lc_delete on public.learning_channels;
create policy lc_delete on public.learning_channels for delete to authenticated using (private.is_hod() or created_by = (select auth.uid()));

create table public.festive_days (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  on_date date not null,
  title text not null,
  body text not null,
  keep_hours int not null default 72 check (keep_hours between 1 and 240),
  posted_at timestamptz
);
create index festive_days_date_idx on public.festive_days(on_date);
alter table public.festive_days enable row level security;
revoke all on public.festive_days from anon, authenticated;

create function private.seed_festive(p_year int) returns void
language plpgsql security definer set search_path = '' as $$
declare a int := p_year % 19; b int := p_year / 100; c int := p_year % 100; d int := b / 4; e int := b % 4; f int := (b + 8) / 25;
  g int := (b - f + 1) / 3; h int := (19 * a + b - d - g + 15) % 30; i int := c / 4; k int := c % 4; l int := (32 + 2 * e + 2 * i - h - k) % 7;
  m int := (a + 11 * h + 22 * l) / 451; easter date := make_date(p_year, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
begin
  insert into public.festive_days(slug, on_date, title, body, keep_hours) values
  ('newyear-' || p_year, make_date(p_year, 1, 1), 'Happy New Year, team', 'Thank you for serving with excellence. May this year bring growth, favour and great stories through the lens.', 72),
  ('palm-' || p_year, easter - 7, 'Blessed Palm Sunday', 'As we enter Holy Week, may we serve with joy and humility.', 48),
  ('goodfriday-' || p_year, easter - 2, 'Blessed Good Friday', 'We remember the sacrifice of Christ today. Wishing you a quiet and reflective day.', 48),
  ('easter-' || p_year, easter, 'He is risen! Happy Easter', 'Wishing you and your family a joyful Easter. Thank you for all you do for the house.', 72),
  ('eastermon-' || p_year, easter + 1, 'Happy Easter Monday', 'Rest well and enjoy the holiday with your loved ones.', 48),
  ('ascension-' || p_year, easter + 39, 'Blessed Ascension Day', 'Christ has gone before us. Walk in faith and serve with purpose.', 48),
  ('pentecost-' || p_year, easter + 49, 'Blessed Pentecost Sunday', 'May the Holy Spirit empower you in all you do this season.', 48),
  ('workers-' || p_year, make_date(p_year, 5, 1), 'Happy Workers'' Day', 'Thank you for the time and skill you give to this team. Enjoy the holiday.', 48),
  ('democracy-' || p_year, make_date(p_year, 6, 12), 'Happy Democracy Day, Nigeria', 'Wishing everyone a peaceful holiday. Let us keep praying for our nation.', 48),
  ('independence-' || p_year, make_date(p_year, 10, 1), 'Happy Independence Day, Nigeria', 'Let us keep praying for our country. Enjoy the holiday.', 48),
  ('christmas-' || p_year, make_date(p_year, 12, 25), 'Merry Christmas', 'Wishing you and your family joy, peace and the love of Christ this season. Thank you for a great year of service.', 96),
  ('boxing-' || p_year, make_date(p_year, 12, 26), 'Happy Boxing Day', 'Rest well and enjoy the holiday.', 48),
  ('yearend-' || p_year, make_date(p_year, 12, 31), 'Thank God for the year', 'Thank you for serving faithfully this year. See you in the new one.', 48)
  on conflict (slug) do nothing;
  insert into public.festive_days(slug, on_date, title, body, keep_hours)
  select 'month-' || p_year || '-' || lpad(mo::text, 2, '0'), make_date(p_year, mo, 1), 'Happy new month',
    'Welcome to ' || trim(to_char(make_date(p_year, mo, 1), 'Month')) || ', team. May it bring fresh grace, new opportunities and great stories through our cameras.', 48
  from generate_series(2, 12) mo on conflict (slug) do nothing;
end;
$$;

create function private.post_festive() returns void
language plpgsql security definer set search_path = '' as $$
declare y int := extract(year from private.lagos_today())::int; r record;
begin
  perform private.seed_festive(y); perform private.seed_festive(y + 1);
  for r in select * from public.festive_days where on_date = private.lagos_today() and posted_at is null order by on_date, slug loop
    insert into public.announcements(author_id, team_id, title, body, kind, expires_at)
    values (null, null, r.title, r.body, 'festive', now() + make_interval(hours => r.keep_hours));
    update public.festive_days set posted_at = now() where id = r.id;
  end loop;
end;
$$;

create function private.purge_announcements() returns void
language sql security definer set search_path = '' as $$ delete from public.announcements where expires_at is not null and expires_at < now(); $$;
revoke execute on function private.seed_festive(int), private.post_festive(), private.purge_announcements() from public, anon, authenticated;
select private.seed_festive(2026); select private.seed_festive(2027); select private.seed_festive(2028);
select cron.schedule('post-festive', '0 5 * * *', 'select private.post_festive()');
select cron.schedule('purge-announcements', '5 * * * *', 'select private.purge_announcements()');
