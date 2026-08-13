-- Dashboard/reporting read RPCs (§8, §30) + the "Enable Real Payment Notices"
-- switch (§14), built as a second key on the same platform_settings /
-- platform_security_codes pattern already used for post-moderation — not a
-- new mechanism, just a new `key` value.
--
-- Every RPC here is a pure aggregate over financial_transactions /
-- financial_charge_status — nothing here is a new source of truth, matching
-- §37 ("dashboard totals are derived views").

create or replace function public.fin_set_real_payment_notices(
  p_enabled boolean,
  p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_failures integer;
begin
  if not (select public.fin_can_manage()) and not (select public.is_admin()) then
    raise exception 'Admin or financial manager only' using errcode = '42501';
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'real_payment_notices_enabled' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'real_payment_notices_enabled';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if p_code is null or v_hash <> extensions.crypt(p_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('real_payment_notices_enabled', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values ('real_payment_notices_enabled', v_uid, true);

  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values ('real_payment_notices_enabled', p_enabled, now(), v_uid)
  on conflict (key) do update set bool_value = excluded.bool_value, updated_at = now(), updated_by = excluded.updated_by;

  perform public.fin_audit(
    case when p_enabled then 'real_payment_notices_enabled' else 'real_payment_notices_disabled' end,
    'platform_setting', null, '{}'::jsonb
  );

  return jsonb_build_object('ok', true, 'real_payment_notices_enabled', p_enabled);
end;
$$;

revoke all on function public.fin_set_real_payment_notices(boolean, text) from public, anon, authenticated;
grant execute on function public.fin_set_real_payment_notices(boolean, text) to authenticated;

insert into public.platform_settings (key, bool_value)
values ('real_payment_notices_enabled', false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Dashboard aggregates
-- ---------------------------------------------------------------------------

create or replace function public.fin_revenue_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'charge_count', count(*),
    'gross_usd', coalesce(sum(amount_usd), 0),
    'confirmed_usd', coalesce(sum(paid_usd), 0),
    'pending_usd', coalesce(sum(outstanding_usd) filter (where settlement_status in ('pending', 'partial')), 0),
    'reversed_usd', coalesce(sum(reversed_usd), 0)
  ) into v_result
  from public.financial_charge_status
  where (p_from is null or occurred_at >= p_from)
    and (p_to is null or occurred_at <= p_to);

  return v_result;
end;
$$;

revoke all on function public.fin_revenue_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.fin_revenue_summary(timestamptz, timestamptz) to authenticated;

create or replace function public.fin_category_breakdown(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  category_code text,
  category_name_pt text,
  category_name_en text,
  charge_count bigint,
  gross_usd numeric,
  confirmed_usd numeric,
  pending_usd numeric
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  return query
  select c.code, c.name_pt, c.name_en,
         count(cs.charge_id),
         coalesce(sum(cs.amount_usd), 0),
         coalesce(sum(cs.paid_usd), 0),
         coalesce(sum(cs.outstanding_usd) filter (where cs.settlement_status in ('pending', 'partial')), 0)
  from public.financial_categories c
  left join public.financial_charge_status cs
    on cs.category_id = c.id
    and (p_from is null or cs.occurred_at >= p_from)
    and (p_to is null or cs.occurred_at <= p_to)
  group by c.code, c.name_pt, c.name_en, c.sort_order
  order by c.sort_order;
end;
$$;

revoke all on function public.fin_category_breakdown(timestamptz, timestamptz) from public, anon;
grant execute on function public.fin_category_breakdown(timestamptz, timestamptz) to authenticated;

create or replace function public.fin_revenue_timeseries(
  p_from timestamptz,
  p_to timestamptz,
  p_bucket text default 'day'
)
returns table (
  bucket timestamptz,
  gross_usd numeric,
  confirmed_usd numeric,
  charge_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;
  if p_bucket not in ('hour', 'day', 'week', 'month') then
    raise exception 'Invalid bucket' using errcode = '22023';
  end if;

  return query
  select date_trunc(p_bucket, cs.occurred_at) as bucket,
         coalesce(sum(cs.amount_usd), 0),
         coalesce(sum(cs.paid_usd), 0),
         count(*)
  from public.financial_charge_status cs
  where cs.occurred_at >= p_from and cs.occurred_at <= p_to
  group by date_trunc(p_bucket, cs.occurred_at)
  order by 1;
end;
$$;

revoke all on function public.fin_revenue_timeseries(timestamptz, timestamptz, text) from public, anon;
grant execute on function public.fin_revenue_timeseries(timestamptz, timestamptz, text) to authenticated;

create or replace function public.fin_revenue_by_currency(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  currency text,
  gross_original numeric,
  gross_usd numeric,
  charge_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  return query
  select t.currency, sum(t.amount_original), sum(t.amount_usd), count(*)
  from public.financial_transactions t
  where t.kind = 'charge'
    and (p_from is null or t.occurred_at >= p_from)
    and (p_to is null or t.occurred_at <= p_to)
  group by t.currency
  order by sum(t.amount_usd) desc;
end;
$$;

revoke all on function public.fin_revenue_by_currency(timestamptz, timestamptz) from public, anon;
grant execute on function public.fin_revenue_by_currency(timestamptz, timestamptz) to authenticated;

create or replace function public.fin_revenue_by_employee(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 20
)
returns table (
  employee_id uuid,
  full_name text,
  avatar_url text,
  approvals_count bigint,
  revenue_usd numeric
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  return query
  select t.employee_id, p.full_name, p.avatar_url, count(*), coalesce(sum(t.amount_usd), 0)
  from public.financial_transactions t
  join public.profiles p on p.id = t.employee_id
  where t.kind = 'charge' and t.employee_id is not null
    and (p_from is null or t.occurred_at >= p_from)
    and (p_to is null or t.occurred_at <= p_to)
  group by t.employee_id, p.full_name, p.avatar_url
  order by sum(t.amount_usd) desc
  limit greatest(coalesce(p_limit, 20), 1);
end;
$$;

revoke all on function public.fin_revenue_by_employee(timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.fin_revenue_by_employee(timestamptz, timestamptz, integer) to authenticated;

-- Pending-approval counts per module, for the employee dashboard's priority
-- section (§13). Hardcodes the known moderation queues (there is no generic
-- registry of "modules with a status column" to introspect safely), but stays
-- data-driven on counts.
create or replace function public.fin_pending_approval_modules()
returns table (module text, pending_count bigint)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  select 'accommodations'::text, count(*) from public.accommodations where status = 'pending'
  union all
  select 'businesses'::text, count(*) from public.business_profiles where status = 'pending'
  union all
  select 'services'::text, count(*) from public.services where status = 'pending'
  union all
  select 'menus'::text, count(*) from public.interactive_menus where status = 'pending'
  union all
  select 'posts'::text, count(*) from public.posts where status = 'pending';
end;
$$;

revoke all on function public.fin_pending_approval_modules() from public, anon;
grant execute on function public.fin_pending_approval_modules() to authenticated;
