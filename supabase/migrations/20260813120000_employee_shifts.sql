-- Employee shift system (§10-13, §29).
--
-- Only two timestamps are ever stored — open and close — never a running
-- timer, per spec ("must NOT display a continuously running real-time work
-- timer"). Both are set by `now()` inside SECURITY DEFINER functions, never
-- accepted as a parameter from the client, so a tampered request cannot
-- backdate a shift.

create table if not exists public.employee_shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  status text not null default 'open' check (status in ('open', 'closed')),
  -- Cached at close time so the historical summary (§29) never has to
  -- recompute from mutable "current state" later — it reads back exactly what
  -- was true at the moment the shift ended.
  summary jsonb,
  created_at timestamptz not null default now(),
  constraint employee_shifts_closed_shape check (
    (status = 'open' and closed_at is null)
    or (status = 'closed' and closed_at is not null and closed_at >= opened_at)
  )
);

alter table public.employee_shifts enable row level security;
revoke all on public.employee_shifts from anon, authenticated;
grant select on public.employee_shifts to authenticated;

-- One open shift per employee, platform-wide — this is what actually prevents
-- "multiple simultaneous open shifts" (§11), not application logic.
create unique index if not exists employee_shifts_one_open_per_employee
  on public.employee_shifts (employee_id) where status = 'open';
create index if not exists employee_shifts_employee_idx
  on public.employee_shifts (employee_id, opened_at desc);

drop policy if exists employee_shifts_select on public.employee_shifts;
create policy employee_shifts_select
  on public.employee_shifts for select to authenticated
  using (employee_id = (select auth.uid()) or (select public.fin_can_view()));

-- Ledger rows are never rewritten once closed, matching the immutability rule
-- for everything else financial. A shift can only be opened or closed through
-- the RPCs below, which is also where the immutability is enforced (no UPDATE
-- grant exists at all for clients).

create or replace function public.employee_open_shift()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if not (select public.fin_my_rank() >= 1) then
    raise exception 'Employee access required' using errcode = '42501';
  end if;

  if exists (select 1 from public.employee_shifts where employee_id = v_uid and status = 'open') then
    return jsonb_build_object('ok', false, 'reason', 'already_open');
  end if;

  insert into public.employee_shifts (employee_id, opened_at, status)
  values (v_uid, now(), 'open')
  returning id into v_id;

  perform public.fin_audit('employee_shift_opened', 'employee_shift', v_id, '{}'::jsonb);

  return jsonb_build_object('ok', true, 'shift_id', v_id, 'opened_at', now());
exception
  -- Concurrent double-click racing past the existence check above.
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'already_open');
end;
$$;

revoke all on function public.employee_open_shift() from public, anon;
grant execute on function public.employee_open_shift() to authenticated;

-- Builds the professional close-out summary (§29) from the ledger and
-- approval-side records, freezes it onto the row, and closes the shift.
create or replace function public.employee_close_shift()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_shift public.employee_shifts%rowtype;
  v_summary jsonb;
begin
  if not (select public.fin_my_rank() >= 1) then
    raise exception 'Employee access required' using errcode = '42501';
  end if;

  select * into v_shift from public.employee_shifts
  where employee_id = v_uid and status = 'open'
  for update;

  if v_shift.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_open_shift');
  end if;

  select jsonb_build_object(
    'opened_at', v_shift.opened_at,
    'closed_at', now(),
    'total_approvals', coalesce(count(*) filter (where t.kind = 'charge'), 0),
    'revenue_generated_usd', coalesce(sum(t.amount_usd) filter (where t.kind = 'charge'), 0),
    'by_category', coalesce(jsonb_object_agg(c.code, cat_totals.amount) filter (where c.code is not null), '{}'::jsonb)
  ) into v_summary
  from public.employee_shifts s
  left join public.financial_transactions t
    on t.employee_id = s.employee_id and t.kind = 'charge'
    and t.occurred_at >= s.opened_at and t.occurred_at <= now()
  left join public.financial_categories c on c.id = t.category_id
  left join lateral (
    select sum(t2.amount_usd) as amount
    from public.financial_transactions t2
    where t2.employee_id = s.employee_id and t2.kind = 'charge' and t2.category_id = t.category_id
      and t2.occurred_at >= s.opened_at and t2.occurred_at <= now()
  ) cat_totals on true
  where s.id = v_shift.id
  group by s.id;

  update public.employee_shifts
  set status = 'closed', closed_at = now(), summary = v_summary
  where id = v_shift.id;

  perform public.fin_audit('employee_shift_closed', 'employee_shift', v_shift.id, v_summary);

  return jsonb_build_object('ok', true, 'shift_id', v_shift.id, 'summary', v_summary);
end;
$$;

revoke all on function public.employee_close_shift() from public, anon;
grant execute on function public.employee_close_shift() to authenticated;

-- ---------------------------------------------------------------------------
-- Employee financial activity — derived view, never a mutable counter
-- ---------------------------------------------------------------------------
-- Powers §9 ("Employee A: Today: 12 approvals, $125 revenue...") and §28's
-- admin comparison table. Every row is read straight from
-- financial_transactions; there is nothing here for an employee to edit,
-- because there is nothing here but a SELECT over immutable rows.

create or replace view public.employee_financial_activity
with (security_invoker = true) as
select
  t.employee_id,
  date_trunc('day', t.occurred_at) as activity_date,
  c.code as category_code,
  c.name_pt as category_name_pt,
  t.currency,
  count(*) filter (where t.kind = 'charge') as approvals_count,
  sum(t.amount_usd) filter (where t.kind = 'charge') as revenue_usd,
  sum(t.amount_original) filter (where t.kind = 'charge') as revenue_original
from public.financial_transactions t
join public.financial_categories c on c.id = t.category_id
where t.employee_id is not null
group by t.employee_id, date_trunc('day', t.occurred_at), c.code, c.name_pt, t.currency;

revoke all on public.employee_financial_activity from anon, authenticated;
grant select on public.employee_financial_activity to authenticated;

-- Underlying table already restricts SELECT via employee_id/fin_can_view, and
-- security_invoker views re-check the caller's own RLS — but views have no RLS
-- policies of their own, so wrap access through a small function that mirrors
-- the same rule for the one case a view can't express: "my own rows only,
-- unless I can view finance broadly."

create or replace function public.fin_employee_performance(
  p_employee_id uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  employee_id uuid,
  approvals_count bigint,
  revenue_usd numeric
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_target uuid := coalesce(p_employee_id, auth.uid());
begin
  if v_target <> auth.uid() and not (select public.fin_can_view()) then
    raise exception 'Not authorized to view this employee''s performance' using errcode = '42501';
  end if;

  return query
  select t.employee_id,
         count(*) filter (where t.kind = 'charge')::bigint,
         coalesce(sum(t.amount_usd) filter (where t.kind = 'charge'), 0)
  from public.financial_transactions t
  where t.employee_id = v_target
    and (p_from is null or t.occurred_at >= p_from)
    and (p_to is null or t.occurred_at <= p_to)
  group by t.employee_id;
end;
$$;

revoke all on function public.fin_employee_performance(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.fin_employee_performance(uuid, timestamptz, timestamptz) to authenticated;

-- Admin-facing roster: every employee's current shift + rolled-up performance,
-- for the "Admin Employee Control Panel" (§28). One call instead of N+1.
create or replace function public.fin_employee_roster()
returns table (
  employee_id uuid,
  full_name text,
  avatar_url text,
  financial_role text,
  shift_status text,
  shift_opened_at timestamptz,
  shift_closed_at timestamptz,
  today_approvals bigint,
  today_revenue_usd numeric,
  week_approvals bigint,
  week_revenue_usd numeric,
  month_approvals bigint,
  month_revenue_usd numeric
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_view()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  select
    ur.user_id,
    p.full_name,
    p.avatar_url,
    ur.financial_role,
    coalesce(s.status, 'closed'),
    s.opened_at,
    s.closed_at,
    coalesce(td.cnt, 0), coalesce(td.rev, 0),
    coalesce(wk.cnt, 0), coalesce(wk.rev, 0),
    coalesce(mo.cnt, 0), coalesce(mo.rev, 0)
  from public.user_roles ur
  join public.profiles p on p.id = ur.user_id
  left join lateral (
    select status, opened_at, closed_at from public.employee_shifts
    where employee_id = ur.user_id order by opened_at desc limit 1
  ) s on true
  left join lateral (
    select count(*) filter (where kind = 'charge') as cnt, sum(amount_usd) filter (where kind = 'charge') as rev
    from public.financial_transactions where employee_id = ur.user_id and occurred_at >= date_trunc('day', now())
  ) td on true
  left join lateral (
    select count(*) filter (where kind = 'charge') as cnt, sum(amount_usd) filter (where kind = 'charge') as rev
    from public.financial_transactions where employee_id = ur.user_id and occurred_at >= date_trunc('week', now())
  ) wk on true
  left join lateral (
    select count(*) filter (where kind = 'charge') as cnt, sum(amount_usd) filter (where kind = 'charge') as rev
    from public.financial_transactions where employee_id = ur.user_id and occurred_at >= date_trunc('month', now())
  ) mo on true
  where ur.financial_role is not null
  order by p.full_name;
end;
$$;

revoke all on function public.fin_employee_roster() from public, anon;
grant execute on function public.fin_employee_roster() to authenticated;

-- ---------------------------------------------------------------------------
-- Assigning financial roles (CEO only — this is who gets to touch money)
-- ---------------------------------------------------------------------------

create or replace function public.fin_set_employee_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_is_ceo()) and not (select public.is_admin()) then
    raise exception 'CEO or admin authority only' using errcode = '42501';
  end if;
  if p_role is not null and p_role not in ('employee', 'finance_admin', 'ceo') then
    raise exception 'Invalid financial role' using errcode = '22023';
  end if;
  -- Assigning 'ceo' is reserved to an existing CEO (an admin cannot mint a CEO).
  if p_role = 'ceo' and not (select public.fin_is_ceo()) then
    raise exception 'Only an existing CEO can appoint another CEO' using errcode = '42501';
  end if;

  insert into public.user_roles (user_id, financial_role)
  values (p_user_id, p_role)
  on conflict (user_id) do update set financial_role = excluded.financial_role, updated_at = now();

  perform public.fin_audit('employee_financial_role_set', 'user', p_user_id, jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'financial_role', p_role);
end;
$$;

revoke all on function public.fin_set_employee_role(uuid, text) from public, anon, authenticated;
grant execute on function public.fin_set_employee_role(uuid, text) to authenticated;
