-- Recurring business/page billing (§6) + a daily scheduled job to process it.
--
-- CRON FREQUENCY — this project is on a capacity-constrained instance that
-- went fully down on 2026-08-07 from an every-minute job; every existing
-- schedule was consolidated to once daily specifically to protect headroom.
-- Billing cycles here are monthly/quarterly/semiannual/annual, so daily
-- granularity is already far finer than needed — this job runs once a day at
-- 07:00 UTC, deliberately offset from the other five daily jobs (01:00,
-- 03:00, 04:00, 05:00, 06:00, 09:00).
--
-- "Charge generated" vs "payment received" (§6) stays a hard line here too:
-- this job only ever inserts `charge` rows via fin_record. It NEVER inserts a
-- `payment` row and never flips a business back to inactive on non-payment —
-- auto-deactivating a live business page on a missed payment is a real
-- product-policy decision (do existing pages lose visibility the moment a
-- free-tier grace period lapses?) that needs an explicit owner decision, not
-- an assumption baked into a migration. See the implementation summary.

create table if not exists public.billing_cycles (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.business_profiles(id) on delete cascade,
  pricing_plan_id uuid not null references public.financial_pricing_plans(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'past_due', 'cancelled')),
  next_billing_at timestamptz not null,
  grace_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null
);

alter table public.billing_cycles enable row level security;
revoke all on public.billing_cycles from anon, authenticated;
grant select on public.billing_cycles to authenticated;

drop policy if exists billing_cycles_select on public.billing_cycles;
create policy billing_cycles_select
  on public.billing_cycles for select to authenticated
  using (
    (select public.fin_can_view())
    or exists (select 1 from public.business_profiles b where b.id = business_id and b.owner_id = (select auth.uid()))
  );

create index if not exists billing_cycles_due_idx
  on public.billing_cycles (next_billing_at) where status = 'active';

-- Maps a billing_interval to a calendar step. Kept as a function (not inline
-- arithmetic) so it is the single place that defines cadence.
create or replace function public.fin_billing_interval_step(p_interval text)
returns interval language sql immutable
set search_path = pg_catalog, public
as $$
  select case p_interval
    when 'monthly' then interval '1 month'
    when 'quarterly' then interval '3 months'
    when 'semiannual' then interval '6 months'
    when 'annual' then interval '1 year'
    else null
  end;
$$;

revoke all on function public.fin_billing_interval_step(text) from public, anon;
grant execute on function public.fin_billing_interval_step(text) to authenticated;

-- Starts (or re-starts) a business's recurring billing clock against
-- whichever recurring plan is currently active for 'business_activation'. A
-- no-op if no recurring plan is configured (one-time-only pricing is valid).
-- Called from the approval hook below and available to finance staff directly
-- (e.g. moving a business onto a different cadence).
create or replace function public.fin_start_billing_cycle(p_business_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan public.financial_pricing_plans%rowtype;
  v_step interval;
  v_id uuid;
begin
  select pp.* into v_plan
  from public.financial_pricing_plans pp
  join public.financial_categories c on c.id = pp.category_id
  where c.code = 'business_activation' and pp.is_active and pp.billing_interval <> 'one_time'
  limit 1;

  if v_plan.id is null then
    return null;
  end if;

  v_step := public.fin_billing_interval_step(v_plan.billing_interval);

  insert into public.billing_cycles (business_id, pricing_plan_id, status, next_billing_at)
  values (p_business_id, v_plan.id, 'active', now() + v_step)
  on conflict (business_id) do update set
    pricing_plan_id = excluded.pricing_plan_id,
    status = 'active',
    next_billing_at = greatest(billing_cycles.next_billing_at, now() + v_step),
    cancelled_at = null, cancelled_by = null,
    updated_at = now()
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.fin_start_billing_cycle(uuid) from public, anon, authenticated;

-- Wire it into the existing activation-approval path: on the SAME transition
-- that charges the one-time activation fee, also start recurring billing if a
-- recurring plan exists. Kept as a small addendum function rather than
-- re-editing moderate_business again, called from a lightweight trigger so
-- the moderate_business body from the previous migration is untouched here.
create or replace function public.fin_on_business_activated()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'active' and old.status is distinct from 'active' then
    perform public.fin_start_billing_cycle(new.id);
  end if;
  return new;
end;
$$;

revoke all on function public.fin_on_business_activated() from public, anon, authenticated;

drop trigger if exists trg_fin_on_business_activated on public.business_profiles;
create trigger trg_fin_on_business_activated
  after update on public.business_profiles
  for each row execute function public.fin_on_business_activated();

create or replace function public.fin_set_billing_status(p_business_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;
  if p_status not in ('active', 'past_due', 'cancelled') then
    raise exception 'Invalid billing status' using errcode = '22023';
  end if;

  update public.billing_cycles
  set status = p_status, updated_at = now(),
      cancelled_at = case when p_status = 'cancelled' then now() else null end,
      cancelled_by = case when p_status = 'cancelled' then auth.uid() else null end
  where business_id = p_business_id;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_billing_cycle');
  end if;

  perform public.fin_audit('billing_cycle_status_set', 'billing_cycle', p_business_id, jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_set_billing_status(uuid, text) from public, anon, authenticated;
grant execute on function public.fin_set_billing_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The scheduled processor
-- ---------------------------------------------------------------------------
-- Idempotent: the idempotency key includes next_billing_at (the specific due
-- date being billed), so if the job is re-run for any reason before
-- next_billing_at has advanced, fin_record's ON CONFLICT DO NOTHING makes the
-- retry a no-op rather than a second charge. Retry-safe and failure-tolerant:
-- each subscription is processed in its own sub-transaction (nested BEGIN),
-- so one bad row (e.g. a plan deactivated mid-flight) cannot abort billing
-- for every other business that cycle.

create or replace function public.fin_process_recurring_billing()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row record;
  v_step interval;
  v_processed integer := 0;
  v_failed integer := 0;
begin
  for v_row in
    select bc.id, bc.business_id, bc.next_billing_at, pp.amount, pp.currency, pp.billing_interval, pp.id as plan_id
    from public.billing_cycles bc
    join public.financial_pricing_plans pp on pp.id = bc.pricing_plan_id
    where bc.status = 'active' and bc.next_billing_at <= now()
    order by bc.next_billing_at
  loop
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'business_activation',
        p_idempotency_key => 'recurring:' || v_row.id::text || ':' || v_row.next_billing_at::text,
        p_entity_type => 'billing_cycle', p_entity_id => v_row.id,
        p_business_id => v_row.business_id, p_description => 'Recurring business page fee (' || v_row.billing_interval || ')'
      );

      v_step := public.fin_billing_interval_step(v_row.billing_interval);
      update public.billing_cycles
      set next_billing_at = v_row.next_billing_at + v_step, updated_at = now()
      where id = v_row.id;

      v_processed := v_processed + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'Recurring billing failed for billing_cycle %: %', v_row.id, sqlerrm;
    end;
  end loop;

  perform public.fin_audit('recurring_billing_run', 'billing_cycle', null,
    jsonb_build_object('processed', v_processed, 'failed', v_failed));

  return jsonb_build_object('ok', true, 'processed', v_processed, 'failed', v_failed);
end;
$$;

-- Not granted to any client role — cron runs as the migration/definer context.
revoke all on function public.fin_process_recurring_billing() from public, anon, authenticated;

select cron.schedule(
  'financial-recurring-billing',
  '0 7 * * *',
  $$ select public.fin_process_recurring_billing(); $$
);
