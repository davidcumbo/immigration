-- Pricing management + reporting-period reset RPCs.
--
-- Both are "sensitive financial operations" per spec: they require finance
-- manager authority (fin_can_manage) AND the platform_security_codes second
-- factor already built for post-moderation toggling. Reused, not duplicated —
-- each sensitive action gets its own `key` in that table
-- ('financial_pricing', 'financial_reset') so rotating one code never affects
-- the other, and admin_set_security_code/admin_has_security_code work as-is.

-- ---------------------------------------------------------------------------
-- Pricing plans: create / update / deactivate, versioned
-- ---------------------------------------------------------------------------
-- "Editing" a price never mutates the row a past transaction points to
-- (financial_transactions.pricing_plan_id is a permanent pointer to the exact
-- terms that were charged) — it deactivates the old version and inserts a new
-- one carrying supersedes_id, so `financial_pricing_plans` is itself a small
-- ledger of pricing history.

create or replace function public.fin_set_pricing_plan(
  p_category_code text,
  p_name text,
  p_amount numeric,
  p_currency text,
  p_billing_interval text,
  p_grace_days integer,
  p_security_code text,
  p_effective_from timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_category_id uuid;
  v_hash text;
  v_failures integer;
  v_previous public.financial_pricing_plans%rowtype;
  v_new_id uuid;
  v_version integer;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  if p_amount is null or p_amount < 0 then
    raise exception 'Amount must be zero or greater' using errcode = '22023';
  end if;
  if p_billing_interval not in ('one_time', 'monthly', 'quarterly', 'semiannual', 'annual') then
    raise exception 'Invalid billing interval' using errcode = '22023';
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'financial_pricing' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'financial_pricing';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;

  if p_security_code is null or v_hash <> extensions.crypt(p_security_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_pricing', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_pricing', v_uid, true);

  select id into v_category_id from public.financial_categories where code = p_category_code and is_active;
  if v_category_id is null then
    raise exception 'Unknown or inactive category %', p_category_code using errcode = 'P0002';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;
  -- Fail fast if nobody has set a rate for this currency yet — better to reject
  -- the price change now than to let a later charge blow up.
  perform public.fin_usd_rate(p_currency);

  select * into v_previous
  from public.financial_pricing_plans
  where category_id = v_category_id and billing_interval = p_billing_interval and is_active
  for update;

  v_version := coalesce(v_previous.version, 0) + 1;

  if v_previous.id is not null then
    update public.financial_pricing_plans
    set is_active = false, deactivated_at = now(), deactivated_by = v_uid, updated_at = now(), updated_by = v_uid
    where id = v_previous.id;
  end if;

  insert into public.financial_pricing_plans (
    category_id, name, amount, currency, billing_interval, grace_days,
    effective_from, is_active, version, supersedes_id, created_by, updated_by
  ) values (
    v_category_id, p_name, p_amount, p_currency, p_billing_interval, coalesce(p_grace_days, 0),
    coalesce(p_effective_from, now()), true, v_version, v_previous.id, v_uid, v_uid
  ) returning id into v_new_id;

  perform public.fin_audit('price_set', 'financial_pricing_plan', v_new_id, jsonb_build_object(
    'category', p_category_code, 'amount', p_amount, 'currency', p_currency,
    'billing_interval', p_billing_interval, 'previous_plan_id', v_previous.id, 'version', v_version
  ));

  return jsonb_build_object('ok', true, 'plan_id', v_new_id, 'version', v_version);
end;
$$;

revoke all on function public.fin_set_pricing_plan(text, text, numeric, text, text, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.fin_set_pricing_plan(text, text, numeric, text, text, integer, text, timestamptz) to authenticated;

create or replace function public.fin_deactivate_pricing_plan(
  p_plan_id uuid,
  p_security_code text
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
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'financial_pricing' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'financial_pricing';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if p_security_code is null or v_hash <> extensions.crypt(p_security_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_pricing', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_pricing', v_uid, true);

  update public.financial_pricing_plans
  set is_active = false, deactivated_at = now(), deactivated_by = v_uid, updated_at = now(), updated_by = v_uid
  where id = p_plan_id and is_active;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found_or_inactive');
  end if;

  perform public.fin_audit('price_deactivated', 'financial_pricing_plan', p_plan_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_deactivate_pricing_plan(uuid, text) from public, anon, authenticated;
grant execute on function public.fin_deactivate_pricing_plan(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Manual exchange rate entry (finance managers only, no security code needed —
-- setting a rate doesn't move money by itself, only future charges use it)
-- ---------------------------------------------------------------------------

create or replace function public.fin_set_exchange_rate(
  p_currency text,
  p_rate numeric,
  p_source text default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;
  if p_rate is null or p_rate <= 0 then
    raise exception 'Rate must be positive' using errcode = '22023';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;
  if p_currency = 'USD' then
    raise exception 'USD is the accounting currency and always has rate 1' using errcode = '22023';
  end if;

  insert into public.financial_exchange_rates (base_currency, quote_currency, rate, source, created_by)
  values (p_currency, 'USD', p_rate, coalesce(p_source, 'manual'), auth.uid())
  returning id into v_id;

  perform public.fin_audit('exchange_rate_set', 'financial_exchange_rate', v_id,
    jsonb_build_object('currency', p_currency, 'rate', p_rate));

  return jsonb_build_object('ok', true, 'rate_id', v_id);
end;
$$;

revoke all on function public.fin_set_exchange_rate(text, numeric, text) from public, anon, authenticated;
grant execute on function public.fin_set_exchange_rate(text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Categories: create / toggle (finance managers; no security code — creating a
-- category has no monetary effect until a price is attached to it)
-- ---------------------------------------------------------------------------

create or replace function public.fin_upsert_category(
  p_code text,
  p_name_pt text,
  p_name_en text,
  p_entity_type text default null,
  p_is_recurring boolean default false,
  p_description text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  insert into public.financial_categories (code, name_pt, name_en, entity_type, is_recurring, description, created_by, updated_by)
  values (p_code, p_name_pt, p_name_en, p_entity_type, coalesce(p_is_recurring, false), p_description, auth.uid(), auth.uid())
  on conflict (code) do update
    set name_pt = excluded.name_pt, name_en = excluded.name_en, entity_type = excluded.entity_type,
        is_recurring = excluded.is_recurring, description = excluded.description,
        updated_at = now(), updated_by = auth.uid()
  returning id into v_id;

  perform public.fin_audit('category_upsert', 'financial_category', v_id, jsonb_build_object('code', p_code));
  return jsonb_build_object('ok', true, 'category_id', v_id);
end;
$$;

revoke all on function public.fin_upsert_category(text, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.fin_upsert_category(text, text, text, text, boolean, text) to authenticated;

create or replace function public.fin_set_category_active(p_category_id uuid, p_active boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  update public.financial_categories
  set is_active = p_active, updated_at = now(), updated_by = auth.uid()
  where id = p_category_id;

  if not found then
    raise exception 'Category not found' using errcode = 'P0002';
  end if;

  perform public.fin_audit('category_active_set', 'financial_category', p_category_id, jsonb_build_object('active', p_active));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_set_category_active(uuid, boolean) from public, anon, authenticated;
grant execute on function public.fin_set_category_active(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Reporting-period reset ("Reset Current Period" from §20)
-- ---------------------------------------------------------------------------
-- Closes the open period and opens a fresh one. No transaction is touched —
-- financial_transactions.period_id keeps pointing at the closed period
-- forever, which is exactly how historical reports stay queryable. Requires
-- CEO authority (highest tier) plus the security code, since this changes
-- what "today's dashboard" means platform-wide.

create or replace function public.fin_reset_period(
  p_security_code text,
  p_new_period_name text default null,
  p_reason text default null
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
  v_old public.financial_reporting_periods%rowtype;
  v_new_id uuid;
begin
  if not (select public.fin_is_ceo()) then
    raise exception 'CEO authority only' using errcode = '42501';
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'financial_reset' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'financial_reset';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if p_security_code is null or v_hash <> extensions.crypt(p_security_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_reset', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_reset', v_uid, true);

  select * into v_old from public.financial_reporting_periods where status = 'open' for update;
  if v_old.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_open_period');
  end if;

  update public.financial_reporting_periods
  set status = 'closed', ends_at = now(), closed_at = now(), closed_by = v_uid,
      reason = coalesce(p_reason, reason)
  where id = v_old.id;

  insert into public.financial_reporting_periods (name, period_type, starts_at, status, opened_by)
  values (coalesce(nullif(btrim(p_new_period_name), ''), 'Período ' || to_char(now(), 'YYYY-MM-DD HH24:MI')),
          'custom', now(), 'open', v_uid)
  returning id into v_new_id;

  perform public.fin_audit('reporting_period_reset', 'financial_reporting_period', v_new_id, jsonb_build_object(
    'previous_period_id', v_old.id, 'previous_period_name', v_old.name,
    'new_period_id', v_new_id, 'reason', p_reason
  ));

  return jsonb_build_object('ok', true, 'previous_period_id', v_old.id, 'new_period_id', v_new_id);
end;
$$;

revoke all on function public.fin_reset_period(text, text, text) from public, anon, authenticated;
grant execute on function public.fin_reset_period(text, text, text) to authenticated;
