-- Shift open/close ("turno") is being surfaced to EVERY worker now, not just
-- financial_role holders — the owner explicitly wants it as a simple clock-
-- in/clock-out record for all staff, validated server-side (not just hidden
-- in the UI). employee_open_shift()/employee_close_shift() previously gated
-- on fin_my_rank() >= 1 (financial_role or admin only); widened to also
-- accept any active `workers` row, regardless of which permissions it holds.
--
-- Reads (getMyOpenShift/getMyRecentShifts in financeClient.ts) already work
-- for any worker without changes: employee_shifts_select's RLS policy is
-- `employee_id = auth.uid() OR fin_can_view()`, and self-access needs no
-- special role. Only the two WRITE RPCs needed widening.

create or replace function public.worker_is_active()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.workers where id = auth.uid() and is_active);
$$;

revoke all on function public.worker_is_active() from public, anon;
grant execute on function public.worker_is_active() to authenticated;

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
  if not (select public.fin_my_rank() >= 1 or public.worker_is_active()) then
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
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'already_open');
end;
$$;

revoke all on function public.employee_open_shift() from public, anon;
grant execute on function public.employee_open_shift() to authenticated;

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
  if not (select public.fin_my_rank() >= 1 or public.worker_is_active()) then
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
