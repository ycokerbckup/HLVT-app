-- 0017_dashboards: numbers for the admin and team lead home screens

create function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t date := private.lagos_today();
  cur date := date_trunc('month', private.lagos_today())::date;
  people jsonb; dues jsonb; wallet jsonb; items jsonb; att jsonb; evs jsonb; months jsonb; owing_top jsonb;
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;

  select jsonb_build_object(
    'active', count(*) filter (where status = 'active'),
    'suspended', count(*) filter (where status = 'suspended'),
    'pending', count(*) filter (where status = 'pending'),
    'assimilation', count(*) filter (where status = 'active' and role = 'assimilation_member'),
    'unavailable', (select count(distinct profile_id) from public.member_unavailability u where u.starts_on <= t and (u.ends_on is null or u.ends_on >= t)))
  into people from public.profiles;

  select jsonb_build_object(
    'rate_member', s.member_kobo, 'rate_leader', s.leader_kobo,
    'month_paid', coalesce(sum(1) filter (where g.status = 'paid'), 0),
    'month_owing', coalesce(sum(1) filter (where g.status = 'owing'), 0),
    'month_collected', (select coalesce(sum(d.amount_kobo), 0) from public.dues_payments d where d.month = cur))
  into dues from private.dues_grid(cur, cur) g cross join public.dues_settings s group by s.member_kobo, s.leader_kobo;
  if dues is null then
    select jsonb_build_object('rate_member', member_kobo, 'rate_leader', leader_kobo, 'month_paid', 0, 'month_owing', 0, 'month_collected', 0) into dues from public.dues_settings;
  end if;

  select jsonb_build_object('people', count(distinct profile_id), 'months', count(*), 'kobo', coalesce(sum(rate_kobo), 0))
  into owing_top from private.dues_grid((cur - interval '36 months')::date, cur) where status = 'owing';
  dues := dues || jsonb_build_object('all_owing', owing_top);

  select coalesce(jsonb_agg(x), '[]'::jsonb) into owing_top from (
    select jsonb_build_object('id', g.profile_id, 'name', p.full_name, 'months', count(*), 'kobo', sum(g.rate_kobo)) x
    from private.dues_grid((cur - interval '36 months')::date, cur) g join public.profiles p on p.id = g.profile_id
    where g.status = 'owing' group by g.profile_id, p.full_name order by count(*) desc, p.full_name limit 5) q;
  dues := dues || jsonb_build_object('top_owing', owing_top);

  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'paid', m.paid, 'owing', m.owing) order by m.month), '[]'::jsonb)
  into months from public.dues_by_month((cur - interval '5 months')::date, cur) m;
  dues := dues || jsonb_build_object('months', months);

  select jsonb_build_object('balance_kobo', private.wallet_balance(), 'committed_kobo', private.wallet_committed(),
    'in_month_kobo', coalesce((select sum(amount_kobo) from public.wallet_ledger where kind = 'contribution' and (created_at at time zone 'Africa/Lagos')::date >= cur), 0),
    'awaiting_approval', (select count(*) from public.wallet_withdrawals where status = 'requested'),
    'awaiting_cash', (select count(*) from public.wallet_withdrawals where status = 'approved'))
  into wallet;

  select jsonb_build_object(
    'pending_people', (select count(*) from public.profiles where status = 'pending'),
    'open_covers', (select count(*) from public.cover_requests c join public.roster_assignments a on a.id = c.assignment_id join public.events e on e.id = a.event_id where c.status = 'open' and e.starts_at >= now()),
    'gear_overdue', (select count(*) from public.inventory_checkouts where returned_at is null and due_at is not null and due_at < now()),
    'gear_repair', (select count(*) from public.inventory_items where condition = 'needs_repair'),
    'unrostered', (select count(*) from public.events e where e.starts_at >= now() and e.starts_at < now() + interval '7 days'
                    and not exists (select 1 from public.roster_assignments r where r.event_id = e.id)))
  into items;

  select jsonb_build_object(
    'on_time', count(*) filter (where a.status = 'on_time'), 'late', count(*) filter (where a.status = 'late'),
    'absent', count(*) filter (where a.status = 'absent'), 'excused', count(*) filter (where a.status = 'excused'))
  into att from public.attendance a join public.events e on e.id = a.event_id where e.starts_at >= now() - interval '30 days';

  select coalesce(jsonb_agg(x order by (x->>'starts_at')), '[]'::jsonb) into evs from (
    select jsonb_build_object('id', e.id, 'title', e.title, 'starts_at', e.starts_at,
      'rostered', (select count(*) from public.roster_assignments r where r.event_id = e.id)) x
    from public.events e where e.starts_at >= now() order by e.starts_at limit 4) q;

  return jsonb_build_object('people', people, 'dues', dues, 'wallet', wallet, 'items', items, 'attendance', att, 'events', evs);
end;
$$;

create function public.lead_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); t date := private.lagos_today(); cur date := date_trunc('month', private.lagos_today())::date; res jsonb;
begin
  if not private.is_active() then raise exception 'not_allowed'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', tm.team_id, 'name', tm.name,
    'members', (select count(*) from public.team_members x join public.profiles p on p.id = x.profile_id where x.team_id = tm.team_id and p.status = 'active'),
    'unavailable', (select count(distinct u.profile_id) from public.team_members x join public.member_unavailability u on u.profile_id = x.profile_id
                    where x.team_id = tm.team_id and u.starts_on <= t and (u.ends_on is null or u.ends_on >= t)),
    'upcoming', (select count(*) from public.events e where e.team_id = tm.team_id and e.starts_at >= now() and e.starts_at < now() + interval '14 days'),
    'unrostered', (select count(*) from public.events e where e.team_id = tm.team_id and e.starts_at >= now() and e.starts_at < now() + interval '14 days'
                    and not exists (select 1 from public.roster_assignments r where r.event_id = e.id)),
    'open_covers', (select count(*) from public.cover_requests c join public.roster_assignments a on a.id = c.assignment_id join public.events e on e.id = a.event_id
                    where c.status = 'open' and e.team_id = tm.team_id and e.starts_at >= now()),
    'on_time', (select count(*) from public.attendance a join public.events e on e.id = a.event_id where e.team_id = tm.team_id and e.starts_at >= now() - interval '30 days' and a.status = 'on_time'),
    'late', (select count(*) from public.attendance a join public.events e on e.id = a.event_id where e.team_id = tm.team_id and e.starts_at >= now() - interval '30 days' and a.status = 'late'),
    'absent', (select count(*) from public.attendance a join public.events e on e.id = a.event_id where e.team_id = tm.team_id and e.starts_at >= now() - interval '30 days' and a.status = 'absent'),
    'dues_owing', (select count(distinct g.profile_id) from private.dues_grid((cur - interval '36 months')::date, cur) g
                   where g.status = 'owing' and g.profile_id in (select x.profile_id from public.team_members x where x.team_id = tm.team_id)),
    'next', (select jsonb_build_object('title', e.title, 'starts_at', e.starts_at) from public.events e where e.team_id = tm.team_id and e.starts_at >= now() order by e.starts_at limit 1)
  ) order by tm.name), '[]'::jsonb)
  into res
  from (select x.team_id, t2.name from public.team_members x join public.teams t2 on t2.id = x.team_id where x.profile_id = me and x.is_lead) tm;
  return res;
end;
$$;
revoke execute on function public.admin_dashboard(), public.lead_dashboard() from public, anon;
grant execute on function public.admin_dashboard(), public.lead_dashboard() to authenticated;
