-- 0015_wallet: department ledger. Paystack collections in, manual withdrawals with treasurer request, HOD approval, treasurer confirmation.

create function private.is_hod() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'active' and role = 'hod');
$$;

create table public.wallet_treasurers (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  set_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index wallet_treasurers_by_idx on public.wallet_treasurers (set_by);

create function private.is_treasurer() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and exists (select 1 from public.wallet_treasurers where profile_id = (select auth.uid()));
$$;
revoke execute on function private.is_hod(), private.is_treasurer() from public, anon;
grant execute on function private.is_hod(), private.is_treasurer() to authenticated;

create table public.wallet_payments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo between 10000 and 100000000),
  purpose text not null check (purpose in ('dues','equipment','event','other')),
  note text check (char_length(note) <= 200),
  reference text not null unique,
  status text not null default 'pending' check (status in ('pending','success','failed')),
  fee_kobo bigint not null default 0 check (fee_kobo >= 0),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index wallet_payments_profile_idx on public.wallet_payments (profile_id, created_at desc);

create table public.wallet_withdrawals (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.profiles(id) on delete restrict,
  amount_kobo bigint not null check (amount_kobo > 0),
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  status text not null default 'requested' check (status in ('requested','approved','rejected','disbursed','cancelled')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 300),
  disbursed_at timestamptz,
  created_at timestamptz not null default now()
);
create index wallet_withdrawals_by_idx on public.wallet_withdrawals (requested_by);
create index wallet_withdrawals_decided_idx on public.wallet_withdrawals (decided_by);
create index wallet_withdrawals_status_idx on public.wallet_withdrawals (status, created_at desc);

create table public.wallet_ledger (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('contribution','fee','withdrawal')),
  direction text not null check (direction in ('in','out')),
  amount_kobo bigint not null check (amount_kobo > 0),
  profile_id uuid references public.profiles(id) on delete set null,
  payment_id uuid references public.wallet_payments(id) on delete restrict,
  withdrawal_id uuid references public.wallet_withdrawals(id) on delete restrict,
  memo text,
  created_at timestamptz not null default now(),
  check ((kind = 'contribution' and direction = 'in') or (kind <> 'contribution' and direction = 'out')),
  unique (payment_id, kind),
  unique (withdrawal_id, kind)
);
create index wallet_ledger_profile_idx on public.wallet_ledger (profile_id, created_at desc);
create index wallet_ledger_created_idx on public.wallet_ledger (created_at desc);

create function private.ledger_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'wallet_ledger_immutable'; end;
$$;
create trigger wallet_ledger_no_change before update or delete on public.wallet_ledger
  for each row execute function private.ledger_immutable();

alter table public.wallet_treasurers enable row level security;
alter table public.wallet_payments enable row level security;
alter table public.wallet_withdrawals enable row level security;
alter table public.wallet_ledger enable row level security;

create policy wt_select on public.wallet_treasurers for select to authenticated using (private.is_active());
create policy wp_select on public.wallet_payments for select to authenticated
  using (profile_id = (select auth.uid()) or private.is_admin() or private.is_treasurer());
create policy ww_select on public.wallet_withdrawals for select to authenticated
  using (private.is_admin() or private.is_treasurer());
create policy wl_select on public.wallet_ledger for select to authenticated
  using (private.is_admin() or private.is_treasurer() or (kind = 'contribution' and profile_id = (select auth.uid())));

revoke all on public.wallet_treasurers, public.wallet_payments, public.wallet_withdrawals, public.wallet_ledger from anon, authenticated;
grant select on public.wallet_treasurers, public.wallet_payments, public.wallet_withdrawals, public.wallet_ledger to authenticated;

create function private.wallet_balance() returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(case when direction = 'in' then amount_kobo else -amount_kobo end), 0)::bigint from public.wallet_ledger;
$$;
create function private.wallet_committed(p_except uuid default null) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(amount_kobo), 0)::bigint from public.wallet_withdrawals
  where status in ('requested','approved') and id is distinct from p_except;
$$;
revoke execute on function private.wallet_balance(), private.wallet_committed(uuid) from public, anon, authenticated;

create function public.wallet_summary() returns table (balance_kobo bigint, committed_kobo bigint)
language sql stable security definer set search_path = '' as $$
  select private.wallet_balance(),
         case when private.is_admin() or private.is_treasurer() then private.wallet_committed() else 0::bigint end
  where private.is_active();
$$;
revoke execute on function public.wallet_summary() from public, anon;
grant execute on function public.wallet_summary() to authenticated;

create function private.notify_people(p_ids uuid[], p_title text, p_body text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications(profile_id, kind, title, body, link)
  select p.id, 'wallet', p_title, p_body, '/wallet' from public.profiles p where p.id = any(p_ids) and p.status = 'active';
$$;
revoke execute on function private.notify_people(uuid[], text, text) from public, anon, authenticated;

create function public.set_treasurer(p_profile uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_hod() then raise exception 'not_allowed'; end if;
  if p_on then
    if exists (select 1 from public.profiles where id = p_profile and (role = 'hod' or status <> 'active')) then
      raise exception 'wallet_treasurer_invalid';
    end if;
    insert into public.wallet_treasurers(profile_id) values (p_profile) on conflict do nothing;
    perform private.notify_people(array[p_profile], 'You are now the treasurer', 'You can request withdrawals from the department wallet.');
  else
    delete from public.wallet_treasurers where profile_id = p_profile;
  end if;
end;
$$;

create function public.request_withdrawal(p_amount_kobo bigint, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); wid uuid;
begin
  if not private.is_treasurer() then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('wallet'));
  if p_amount_kobo is null or p_amount_kobo <= 0 then raise exception 'wallet_bad_amount'; end if;
  if p_amount_kobo > private.wallet_balance() - private.wallet_committed() then raise exception 'wallet_insufficient'; end if;
  insert into public.wallet_withdrawals(requested_by, amount_kobo, reason) values (me, p_amount_kobo, btrim(p_reason)) returning id into wid;
  perform private.notify_people((select array_agg(id) from public.profiles where role = 'hod'),
    'Withdrawal request', (select full_name from public.profiles where id = me) || ' requests NGN ' || to_char(p_amount_kobo / 100.0, 'FM999,999,990.00') || '.');
  return wid;
end;
$$;

create function public.cancel_withdrawal(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.wallet_withdrawals set status = 'cancelled'
    where id = p_id and requested_by = (select auth.uid()) and status in ('requested','approved');
  if not found then raise exception 'wallet_not_open'; end if;
end;
$$;

create function public.decide_withdrawal(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare w record; me uuid := (select auth.uid());
begin
  if not private.is_hod() then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('wallet'));
  select * into w from public.wallet_withdrawals where id = p_id for update;
  if not found or w.status <> 'requested' then raise exception 'wallet_not_open'; end if;
  if w.requested_by = me then raise exception 'wallet_self_approve'; end if;
  if p_approve and w.amount_kobo > private.wallet_balance() - private.wallet_committed(p_id) then raise exception 'wallet_insufficient'; end if;
  update public.wallet_withdrawals set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = me, decided_at = now(), decision_note = nullif(btrim(p_note), '') where id = p_id;
  perform private.notify_people(array[w.requested_by],
    case when p_approve then 'Withdrawal approved' else 'Withdrawal declined' end,
    case when p_approve then 'You can now withdraw NGN ' || to_char(w.amount_kobo / 100.0, 'FM999,999,990.00') || ' and confirm it in the app.'
         else coalesce(nullif(btrim(p_note), ''), 'The HOD declined this request.') end);
end;
$$;

create function public.confirm_disbursed(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare w record; me uuid := (select auth.uid());
begin
  if not private.is_treasurer() then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('wallet'));
  select * into w from public.wallet_withdrawals where id = p_id for update;
  if not found or w.status <> 'approved' or w.requested_by <> me then raise exception 'wallet_not_open'; end if;
  if w.amount_kobo > private.wallet_balance() then raise exception 'wallet_insufficient'; end if;
  insert into public.wallet_ledger(kind, direction, amount_kobo, profile_id, withdrawal_id, memo)
    values ('withdrawal', 'out', w.amount_kobo, me, w.id, w.reason);
  update public.wallet_withdrawals set status = 'disbursed', disbursed_at = now() where id = p_id;
  perform private.notify_people((select array_agg(id) from public.profiles where role in ('hod','assistant_hod')),
    'Withdrawal completed', (select full_name from public.profiles where id = me) || ' withdrew NGN ' || to_char(w.amount_kobo / 100.0, 'FM999,999,990.00') || ' (' || w.reason || ').');
end;
$$;
revoke execute on function public.set_treasurer(uuid, boolean), public.request_withdrawal(bigint, text), public.cancel_withdrawal(uuid),
  public.decide_withdrawal(uuid, boolean, text), public.confirm_disbursed(uuid) from public, anon;
grant execute on function public.set_treasurer(uuid, boolean), public.request_withdrawal(bigint, text), public.cancel_withdrawal(uuid),
  public.decide_withdrawal(uuid, boolean, text), public.confirm_disbursed(uuid) to authenticated;

-- called only by the payment edge functions (service role) once Paystack has confirmed a charge
create function public.record_wallet_payment(p_reference text, p_amount_kobo bigint, p_fee_kobo bigint default 0) returns text
language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  perform pg_advisory_xact_lock(hashtext('wallet'));
  select * into p from public.wallet_payments where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if p.status = 'success' then return 'already'; end if;
  if p.amount_kobo <> p_amount_kobo then return 'amount_mismatch'; end if;
  update public.wallet_payments set status = 'success', paid_at = now(), fee_kobo = greatest(coalesce(p_fee_kobo, 0), 0) where id = p.id;
  insert into public.wallet_ledger(kind, direction, amount_kobo, profile_id, payment_id, memo)
    values ('contribution', 'in', p.amount_kobo, p.profile_id, p.id, p.purpose || coalesce(': ' || p.note, ''));
  if coalesce(p_fee_kobo, 0) > 0 then
    insert into public.wallet_ledger(kind, direction, amount_kobo, profile_id, payment_id, memo)
      values ('fee', 'out', p_fee_kobo, p.profile_id, p.id, 'Paystack fee');
  end if;
  perform private.notify_people(array[p.profile_id], 'Payment received', 'Thank you. NGN ' || to_char(p.amount_kobo / 100.0, 'FM999,999,990.00') || ' was added to the department wallet.');
  return 'recorded';
end;
$$;
revoke execute on function public.record_wallet_payment(text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.record_wallet_payment(text, bigint, bigint) to service_role;

create function public.fail_wallet_payment(p_reference text) returns void
language sql security definer set search_path = '' as $$
  update public.wallet_payments set status = 'failed' where reference = p_reference and status = 'pending';
$$;
revoke execute on function public.fail_wallet_payment(text) from public, anon, authenticated;
grant execute on function public.fail_wallet_payment(text) to service_role;
