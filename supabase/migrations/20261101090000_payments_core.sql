-- Card payments (HandyPay) next to the MANUAL bank-transfer flows: the database core.
--
-- M1 of the payments work, EXPAND only: new tables, additive columns on the AI tables, the payment_*
-- functions, and the one guard each of three manual functions learns (those three are restated in a
-- later part of this file). Nothing opens on apply: payment_settings.card_mode is 'off', no
-- payment_card_items row is enabled, the provider state is 'unknown', and no Worker route reads any of
-- this until the Worker that goes with it is deployed. The manual flows keep their signatures,
-- grants and behaviour (supabase/tests/payments_manual_characterization.sql pins them).
--
-- Conventions (DESIGN-FINAL 4.1):
--   * every function is SECURITY DEFINER with search_path = pg_catalog, public, REVOKEd from
--     PUBLIC/anon/authenticated/service_role first and then GRANTed exactly what its group needs
--     (this project default-grants EXECUTE to client roles, so a missing REVOKE exposes a function):
--       M member (authenticated) | S service role | A staff (authenticated, checks inside) | I internal: nobody;
--   * errors: PT001 (payment rule refused) / PT002 (not found or not yours) carry a machine token as the
--     message; 42501 'unauthorized'; expected business outcomes come back as {"ok": false, "reason": ...};
--   * a value the processor supplies is compared with IS DISTINCT FROM and a NULL one is refused;
--   * locks: payment_checkouts first, then the domain rows (ai_subscriptions, wallet, ad_payments).
-- The Ads functions called below (ads_begin_deposit, ads_attach_payment_session, ads_complete_deposit,
-- ads_expire_deposit, ads_fail_deposit, ads_record_payment_reversal, ads_hold_account, ads_can,
-- ads_setting_int, ads_flag) are late-bound plpgsql calls: they are only resolved when a
-- purpose='ad_deposit' path runs, so this file applies before and after the Ads migration.

-- ---------------------------------------------------------------------------
-- 1. Tables (DESIGN-FINAL 4.2, copied verbatim)
-- ---------------------------------------------------------------------------
-- 4.2.0 CHECK helper (immutable SQL). Must exist BEFORE the table that uses it. NULL elements are refused (S14).
create function public.payment_is_currency_list(p_list text[]) returns boolean
language sql immutable parallel safe set search_path = pg_catalog
as $$ select coalesce(bool_and(c is not null and c ~ '^[a-z]{3}$'), false) from unnest($1) as c $$;

-- 4.2.1 The singleton switch panel. Read only through payment_card_gate / payment_admin_state.
create table public.payment_settings (
  id boolean primary key default true check (id),
  card_mode text not null default 'off' check (card_mode in ('off', 'admin', 'on')),
  card_purposes text[] not null default '{}'
    check (card_purposes <@ array['credit_pack', 'ai_plan', 'ad_deposit']::text[] and array_position(card_purposes, null::text) is null),
  card_currencies text[] not null default array['usd']::text[]
    check (card_currencies <@ array['usd']::text[] and cardinality(card_currencies) >= 1 and public.payment_is_currency_list(card_currencies)),  -- pinned for v1 (D21)
  min_account_age_hours integer not null default 24 check (min_account_age_hours between 0 and 720),              -- D44
  reuse_minutes integer not null default 30 check (reuse_minutes between 5 and 1440),                             -- D22; raise to the observed session lifetime after probe P3
  renewal_confirm_hours integer not null default 3 check (renewal_confirm_hours between 0 and 48),                -- D41; set from probes P5 to P7
  replace_manual_max_days integer not null default 3 check (replace_manual_max_days between 0 and 30),            -- D47
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (id) values (true) on conflict do nothing;

-- 4.2.2 Which packs and plans may be paid by card (owner flips these; nothing opens by itself)
create table public.payment_card_items (
  purpose text not null check (purpose in ('credit_pack', 'ai_plan')),
  item_id uuid not null,                       -- ai_credit_packages.id / ai_plans.id (no FK: polymorphic)
  enabled boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (purpose, item_id)
);

-- 4.2.3 Routing + ledger of card checkouts (D03). One row per attempt, created BEFORE the HandyPay session.
create table public.payment_checkouts (
  id uuid primary key default gen_random_uuid(),            -- OUR id: metadata.order_id and the return URL
  purpose text not null check (purpose in ('credit_pack', 'ai_plan', 'ad_deposit')),
  livemode boolean not null,
  user_id uuid references public.profiles(id) on delete set null,   -- the payment record outlives the profile (report 03 W17)
  reference_id uuid not null,                               -- credit_pack: ai_credit_packages.id; ai_plan: ai_plans.id; ad_deposit: ad_payments.id
  ad_account_id uuid,                                       -- ad_deposit only; no FK on purpose (D03)
  amount_minor bigint not null check (amount_minor > 0),    -- the EXPECTED total, frozen at creation
  currency text not null check (currency ~ '^[a-z]{3}$'),
  snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) <= 2048),
  status text not null default 'creating'
    check (status in ('creating', 'open', 'completed', 'expired', 'failed', 'review', 'refunded', 'closed')),
  failure_code text check (failure_code is null or failure_code ~ '^[a-z0-9_]{1,64}$'),
  provider_session_id text unique
    check (provider_session_id is null or provider_session_id ~ '^cs_[A-Za-z0-9_-]{6,200}$'),
  checkout_url text                                         -- nulled when the row becomes terminal: a payment link is not needed afterwards (S20)
    check (checkout_url is null or (char_length(checkout_url) <= 2048 and checkout_url ~ '^https://[^[:space:]]+$')),
  provider_subscription_id text
    check (provider_subscription_id is null or provider_subscription_id ~ '^sub_[A-Za-z0-9_-]{6,200}$'),
  provider_customer_id text
    check (provider_customer_id is null or provider_customer_id ~ '^cus_[A-Za-z0-9_-]{6,200}$'),
  provider_payment_intent text
    check (provider_payment_intent is null or provider_payment_intent ~ '^pi_[A-Za-z0-9_-]{6,200}$'),
  reversed_minor bigint not null default 0 check (reversed_minor >= 0 and reversed_minor <= amount_minor),
  review_reason text check (review_reason is null or review_reason ~ '^[a-z0-9_]{1,64}$'),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 500),
  last_provider_status text check (last_provider_status is null or last_provider_status ~ '^[a-z_]{1,40}$'),            -- what HandyPay last said, as a sanitised word (O18)
  last_provider_payment_status text check (last_provider_payment_status is null or last_provider_payment_status ~ '^[a-z_]{1,40}$'),
  created_at timestamptz not null default now(),
  opened_at timestamptz,
  completed_at timestamptz,
  returned_at timestamptz,                                  -- EVIDENCE: the member came back from the hosted page (confirm was called)
  provider_open_at timestamptz,                             -- the last time HandyPay itself said the session is still open (reuse rule, D22)
  last_checked_at timestamptz,                              -- the last HandyPay GET for this row: the throttle (D06)
  check_attempts integer not null default 0 check (check_attempts >= 0),
  constraint payment_checkouts_open_has_session check (status <> 'open' or provider_session_id is not null),
  constraint payment_checkouts_completed_has_time check (status <> 'completed' or completed_at is not null)
);
create index payment_checkouts_user_idx on public.payment_checkouts (user_id, created_at desc);
create unique index payment_checkouts_one_live_idx
  on public.payment_checkouts (user_id, purpose, reference_id) where status in ('creating', 'open') and purpose <> 'ad_deposit';
create index payment_checkouts_live_user_idx on public.payment_checkouts (user_id) where status in ('creating', 'open');   -- the 3-live cap
create index payment_checkouts_ad_reuse_idx
  on public.payment_checkouts (user_id, ad_account_id, amount_minor) where status = 'open' and purpose = 'ad_deposit';
create index payment_checkouts_sweep_idx on public.payment_checkouts (status, created_at) where status in ('creating', 'open');
create index payment_checkouts_review_idx on public.payment_checkouts (created_at desc) where status = 'review' or review_reason is not null;
create index payment_checkouts_subscription_idx on public.payment_checkouts (provider_subscription_id) where provider_subscription_id is not null;
create index payment_checkouts_intent_idx on public.payment_checkouts (provider_payment_intent) where provider_payment_intent is not null;

-- 4.2.4 The webhook claim and the shape record (D04, D05). Never stores the body.
create table public.payment_events (
  event_id text primary key check (event_id ~ '^[A-Za-z0-9_-]{6,200}$'),   -- prefix not enforced: the id alphabet is unobserved (S11); a delivery with no usable id is claimed as hash_<40 hex>
  type text not null check (char_length(type) between 1 and 80),
  livemode boolean,                                         -- NULL when the key is absent at claim time (S15); never defaulted to true
  provider_created_at timestamptz,                          -- the envelope's `created`: used for the freshness window (14 days back, 10 minutes ahead), a tiebreaker otherwise
  received_at timestamptz not null default now(),
  body_sha256 text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  shape jsonb check (shape is null or (jsonb_typeof(shape) = 'array' and pg_column_size(shape) <= 16000)),   -- jsonb: outside the text trigger (S2); key paths + value TYPES, no values; first 20 per type
  subject jsonb not null default '{}'::jsonb
    check (jsonb_typeof(subject) = 'object' and pg_column_size(subject) <= 2048),  -- ids only
  status text not null default 'received'
    check (status in ('received', 'processing', 'done', 'deferred', 'unmatched', 'ignored', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  lease_until timestamptz,
  next_attempt_at timestamptz not null default now(),
  outcome jsonb check (outcome is null or pg_column_size(outcome) <= 2048),
  processed_at timestamptz
);
create index payment_events_due_idx on public.payment_events (next_attempt_at)
  where status in ('received', 'processing', 'deferred');
create index payment_events_type_idx on public.payment_events (type, received_at desc);
create index payment_events_session_idx on public.payment_events ((subject ->> 'session_id')) where subject ? 'session_id';   -- evidence lookup (sweeper order)
create index payment_events_subscription_idx on public.payment_events ((subject ->> 'subscription_id'), received_at desc) where subject ? 'subscription_id';   -- invoice.paid evidence (D41)

-- 4.2.5 Health of the provider as the Worker last saw it (single row); closes card creation by itself (D08, D46)
create table public.payment_provider_state (
  id boolean primary key default true check (id),
  status text not null default 'unknown' check (status in ('unknown', 'ok', 'degraded', 'down')),
  code text check (code is null or code ~ '^[a-z0-9_]{1,64}$'),
  degraded_until timestamptz,
  failures_in_window integer not null default 0 check (failures_in_window >= 0),   -- D46: HandyPay-originated failures in the current 5-minute window
  failures_window_start timestamptz,
  webhook_active boolean,                                   -- null = never polled
  webhook_consecutive_failures integer check (webhook_consecutive_failures is null or webhook_consecutive_failures >= 0),
  livemode boolean,
  previous_secret_since timestamptz,                        -- first poll that saw a _PREVIOUS secret; cleared when it is gone (S15)
  checked_at timestamptz,                                   -- set only by the endpoint health poll
  updated_at timestamptz not null default now()
);
insert into public.payment_provider_state (id) values (true) on conflict do nothing;

-- 4.2.6 Outbox of things HandyPay must be told (D11). Today only: cancel a subscription.
create table public.payment_tasks (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('cancel_subscription')),
  provider_subscription_id text not null check (provider_subscription_id ~ '^sub_[A-Za-z0-9_-]{6,200}$'),
  at_period_end boolean not null default false,
  reason text check (reason is null or reason ~ '^[a-z0-9_]{1,64}$'),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_code text check (last_code is null or last_code ~ '^[a-z0-9_]{1,64}$'),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create unique index payment_tasks_one_open_idx on public.payment_tasks (kind, provider_subscription_id) where status = 'pending';
create index payment_tasks_due_idx on public.payment_tasks (next_attempt_at) where status = 'pending';

-- 4.2.7 Refund reservations (D42). The amount is reserved BEFORE HandyPay is asked; there is no refund GET to reconcile with later.
create table public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null references public.payment_checkouts(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  credits_action text not null default 'claw_back_unspent' check (credits_action in ('claw_back_unspent', 'keep')),
  reason text check (reason is null or reason in ('duplicate', 'fraudulent', 'requested_by_customer')),
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'rejected', 'unknown')),
  provider_ref text check (provider_ref is null or provider_ref ~ '^re_[A-Za-z0-9_-]{6,200}$'),
  requested_by uuid references public.profiles(id) on delete set null,
  requested_at timestamptz not null default now(),
  finished_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolve_note text check (resolve_note is null or char_length(resolve_note) <= 500)
);
create unique index payment_refunds_one_open_idx on public.payment_refunds (checkout_id) where status in ('pending', 'unknown');

-- 4.2.8 One row per PAID period of a card subscription (D41): the evidence, the included-credits dedupe key and the trace of a renewal dispute.
create table public.payment_subscription_periods (
  provider_subscription_id text not null check (provider_subscription_id ~ '^sub_[A-Za-z0-9_-]{6,200}$'),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  currency text check (currency is null or currency ~ '^[a-z]{3}$'),
  evidence text not null check (evidence in ('first_payment', 'invoice_paid', 'delay_confirmed')),
  recorded_at timestamptz not null default now(),
  primary key (provider_subscription_id, period_start)
);

-- Every new table: RLS on, no policy and no client grant at all (clients reach payment state only
-- through the functions below). service_role keeps select/insert/update for the suites and for
-- forensics; the default privileges would also give it delete and truncate, so those are taken back.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['payment_settings', 'payment_card_items', 'payment_checkouts', 'payment_events',
    'payment_provider_state', 'payment_tasks', 'payment_refunds', 'payment_subscription_periods']
  loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', v_table);
    execute format('grant select, insert, update on public.%I to service_role', v_table);
  end loop;
end $$;

-- The gate counts unusable authentic deliveries and looks for a processed one on every evaluation, and the
-- catalog evaluates it once per item: both are index range scans over the last day, not table scans.
create index payment_events_ignored_idx on public.payment_events (received_at desc) where status = 'ignored';
create index payment_events_done_idx on public.payment_events (processed_at desc) where status = 'done';

-- ---------------------------------------------------------------------------
-- 2. The existing tables learn about card payments (DESIGN-FINAL 4.3, copied verbatim)
-- ---------------------------------------------------------------------------
-- ai_subscriptions: provider-neutral columns next to the Stripe ones (dropped in S3). Zero card rows exist (report 03 §1.1).
alter table public.ai_subscriptions
  add column if not exists provider_subscription_id text
    check (provider_subscription_id is null or provider_subscription_id ~ '^sub_[A-Za-z0-9_-]{6,200}$'),
  add column if not exists provider_customer_id text
    check (provider_customer_id is null or provider_customer_id ~ '^cus_[A-Za-z0-9_-]{6,200}$'),
  add column if not exists provider_period_end timestamptz,     -- what the processor says; current_period_end stays the PAID-THROUGH boundary every reader trusts (D41)
  add column if not exists provider_checked_at timestamptz;      -- the subscription sweep throttle
create unique index if not exists ai_subscriptions_provider_subscription_idx
  on public.ai_subscriptions (provider_subscription_id) where provider_subscription_id is not null;
-- 'source' accepts 'card' (the constraint name is resolved from pg_constraint, see 4.9)
--   check (source in ('manual', 'stripe', 'card'))     -- M1;   check (source in ('manual', 'card'))  -- S3

-- A deleted member must not keep being billed (S9). payment_tasks has no foreign key, so the task survives the cascade.
create function public.payment_enqueue_cancel_on_subscription_delete() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if old.source = 'card' and old.provider_subscription_id is not null then
    perform public.payment_enqueue_provider_cancel(old.provider_subscription_id, false, 'row_deleted');
  end if;
  return old;
end $$;
create trigger payment_cancel_on_subscription_delete before delete on public.ai_subscriptions
  for each row execute function public.payment_enqueue_cancel_on_subscription_delete();
revoke all on function public.payment_enqueue_cancel_on_subscription_delete() from public, anon, authenticated;

-- ai_credit_purchases: the card purchase record (member-visible history). Completed rows only are written (4.5.3).
alter table public.ai_credit_purchases
  add column if not exists checkout_id uuid unique references public.payment_checkouts(id) on delete set null,
  add column if not exists provider_session_id text unique
    check (provider_session_id is null or provider_session_id ~ '^cs_[A-Za-z0-9_-]{6,200}$'),
  add column if not exists provider_payment_intent text,
  add column if not exists reversed_cents integer not null default 0 check (reversed_cents >= 0);
alter table public.ai_credit_purchases alter column stripe_session_id drop not null;   -- dropped in S3

-- The CHECKs that gain a value. Their names are looked up, never assumed.
do $$
declare
  v_name name;
begin
  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.ai_subscriptions'::regclass and con.contype = 'c' and att.attname = 'source'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.ai_subscriptions drop constraint %I', v_name);
  end loop;
  alter table public.ai_subscriptions
    add constraint ai_subscriptions_source_check check (source in ('manual', 'stripe', 'card'));

  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.ai_credit_purchase_requests'::regclass and con.contype = 'c' and att.attname = 'status'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.ai_credit_purchase_requests drop constraint %I', v_name);
  end loop;
  alter table public.ai_credit_purchase_requests
    add constraint ai_credit_purchase_requests_status_check
    check (status in ('pending', 'approved', 'rejected', 'cancelled', 'superseded'));

  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.ai_subscription_requests'::regclass and con.contype = 'c' and att.attname = 'status'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.ai_subscription_requests drop constraint %I', v_name);
  end loop;
  alter table public.ai_subscription_requests
    add constraint ai_subscription_requests_status_check
    check (status in ('pending', 'approved', 'rejected', 'cancelled', 'superseded'));
end $$;

-- ---------------------------------------------------------------------------
-- 3. Group I: internal helpers. No role may execute them; the other definers and the trigger do.
-- ---------------------------------------------------------------------------
-- The two helpers of the tables above. payment_is_currency_list is the CHECK helper (4.2.0) and the delete
-- trigger function is in 4.3: the tables are written only by definers, so nobody else needs EXECUTE.
revoke all on function public.payment_is_currency_list(text[]) from public, anon, authenticated, service_role;
revoke all on function public.payment_enqueue_cancel_on_subscription_delete() from public, anon, authenticated, service_role;

-- 31. Decimal places of a currency, from the platform's own currency table (XOF and XAF have none).
create function public.payment_minor_units(p_currency text) returns integer
language sql stable security definer set search_path = pg_catalog, public
as $$
  select c.minor_units::integer from public.financial_currencies c where c.code = upper(p_currency)
$$;
revoke all on function public.payment_minor_units(text) from public, anon, authenticated, service_role;

-- 33. R4b guard. A member with a running card subscription cannot start a manual one, and staff cannot
-- activate one by hand: the member variant raises the token the page maps to a translated message, the
-- staff variant raises the Portuguese sentence the staff screens show as it is.
create function public.payment_assert_no_card_subscription(p_user_id uuid, p_member boolean default false) returns void
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1 from public.ai_subscriptions s
     where s.user_id = p_user_id and s.status = 'active' and s.source = 'card' and s.current_period_end > now()
  ) then
    if p_member is true then
      raise exception 'already_subscribed_by_card' using errcode = 'PT001';
    end if;
    raise exception 'O membro tem uma subscrição por cartão ativa. Cancela-a primeiro (o membro, no botão «Cancelar subscrição»; ou o staff, com «Cancelar subscrição»).'
      using errcode = 'PT001';
  end if;
end;
$$;
revoke all on function public.payment_assert_no_card_subscription(uuid, boolean) from public, anon, authenticated, service_role;

-- 34. The outbox row that tells HandyPay to stop billing a subscription. One open row per subscription:
-- asking twice is the same request. The reason is a diagnostic word and never makes the caller fail.
create function public.payment_enqueue_provider_cancel(p_provider_subscription_id text, p_at_period_end boolean, p_reason text) returns void
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
begin
  if p_provider_subscription_id is null then
    return;
  end if;
  insert into public.payment_tasks (kind, provider_subscription_id, at_period_end, reason)
  values ('cancel_subscription', p_provider_subscription_id, coalesce(p_at_period_end, false),
          case when p_reason ~ '^[a-z0-9_]{1,64}$' then p_reason end)
  on conflict (kind, provider_subscription_id) where status = 'pending' do nothing;
end;
$$;
revoke all on function public.payment_enqueue_provider_cancel(text, boolean, text) from public, anon, authenticated, service_role;

-- 35. The plan's included credits for ONE paid period, written straight to the wallet and the ledger
-- (the Stripe-era ai_stripe_grant_included_credits, which the contract migration drops). Idempotency is the
-- caller's: payment_subscription_periods holds one row per paid period and only the row that was just
-- inserted grants.
create function public.payment_grant_included_credits(p_user_id uuid, p_plan public.ai_plans, p_reason text) returns integer
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_new_balance integer;
begin
  if coalesce(p_plan.included_credits, 0) <= 0 then
    return 0;
  end if;
  insert into public.ai_credit_wallets (id) values (p_user_id) on conflict (id) do nothing;
  update public.ai_credit_wallets
     set balance = balance + p_plan.included_credits,
         lifetime_purchased = lifetime_purchased + p_plan.included_credits
   where id = p_user_id
  returning balance into v_new_balance;
  insert into public.ai_credit_transactions (user_id, type, amount, balance_after, reason)
  values (p_user_id, 'purchase', p_plan.included_credits, v_new_balance, left(p_reason, 200));
  return p_plan.included_credits;
end;
$$;
revoke all on function public.payment_grant_included_credits(uuid, public.ai_plans, text) from public, anon, authenticated, service_role;

-- 41. Tell the platform admins, inside the product, that a payment needs a human (D45): one notification
-- per admin and condition. notifications.dedupe_key is UNIQUE for the whole table, so the admin id is part of
-- the key: with the bare "payment:<kind>:<ref>" of the design only the first admin would ever be told.
create function public.payment_notify_admins(p_kind text, p_ref text, p_title text, p_body text) returns void
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_kind text := case when p_kind ~ '^[a-z0-9_]{1,40}$' then p_kind else 'unknown' end;
  v_ref text := left(coalesce(p_ref, ''), 100);
begin
  insert into public.notifications (user_id, type, title, content, status, dedupe_key)
  select a.id, 'payment_alert', left(coalesce(p_title, ''), 200), left(coalesce(p_body, ''), 1000), 'sent',
         'payment:' || v_kind || ':' || v_ref || ':' || a.id::text
    from public.profiles a
   where a.role = 'admin'
  on conflict (dedupe_key) do nothing;
end;
$$;
revoke all on function public.payment_notify_admins(text, text, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The gate and the catalog (DESIGN-FINAL 4.5.1)
-- ---------------------------------------------------------------------------
-- 32. The ONE gate: may THIS caller pay THIS item by card, now? It never raises; `reason` is NULL when open.
-- Every test is written so that a NULL operand CLOSES the gate (S14). The evaluation order is the contract.
create function public.payment_card_gate(p_purpose text, p_item_id uuid, p_ad_account_id uuid)
returns table (open boolean, reason text, amount_minor bigint, currency text, name_key text, snapshot jsonb)
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_admin boolean;
  s public.payment_settings%rowtype;
  ps public.payment_provider_state%rowtype;
  v_pack public.ai_credit_packages%rowtype;
  v_plan public.ai_plans%rowtype;
  v_reason text;
  v_amount bigint;
  v_currency text;
  v_name_key text;
  v_snapshot jsonb := '{}'::jsonb;
  v_created timestamptz;
  v_confirmed boolean;
  v_unusable integer;
  v_minor integer;
  v_scaled numeric;
  v_tier text;
  v_unit text;
  v_count integer;
  v_acct_status text;
  v_acct_level text;
  v_acct_currency text;
begin
  <<judge>>
  begin
    -- 1. Signed in.
    if v_uid is null then v_reason := 'unauthorized'; exit judge; end if;

    -- 2. The master switch. Anything but 'on' (or 'admin' for an admin) is closed.
    select * into s from public.payment_settings st where st.id;
    if not found then v_reason := 'mode_off'; exit judge; end if;
    v_admin := coalesce(public.is_admin(), false);
    if s.card_mode = 'admin' then
      if not v_admin then v_reason := 'mode_admin_only'; exit judge; end if;
    elsif s.card_mode is distinct from 'on' then
      v_reason := 'mode_off'; exit judge;
    end if;

    -- 3. The purpose is switched on (a NULL purpose, or a NULL element in the list, never matches).
    if not coalesce(p_purpose = any (s.card_purposes), false) then v_reason := 'purpose_off'; exit judge; end if;

    -- 4. The provider is known to be healthy: state ok (or a degraded window that has ended), the webhook
    --    endpoint active, polled within 75 minutes, and the authentic deliveries of the last day not all unusable.
    select * into ps from public.payment_provider_state p where p.id;
    if not found
       or not coalesce(ps.status = 'ok' or (ps.status = 'degraded' and ps.degraded_until <= now()), false)
       or ps.webhook_active is distinct from true
       or ps.checked_at is null or ps.checked_at < now() - interval '75 minutes' then
      v_reason := 'provider_unhealthy'; exit judge;
    end if;
    select count(*) into v_unusable from public.payment_events e
     where e.status = 'ignored' and e.received_at > now() - interval '24 hours'
       and e.outcome ->> 'reason' in ('malformed', 'bad_id', 'unknown_type');
    if v_unusable >= 5 and not exists (
      select 1 from public.payment_events e where e.status = 'done' and e.processed_at > now() - interval '24 hours'
    ) then
      v_reason := 'provider_unhealthy'; exit judge;
    end if;

    -- 5. The account is old enough and has a confirmed e-mail (platform admins are exempt).
    if not v_admin then
      select p.created_at into v_created from public.profiles p where p.id = v_uid;
      if v_created is null or v_created > now() - make_interval(hours => s.min_account_age_hours) then
        v_reason := 'account_too_new'; exit judge;
      end if;
      select u.email_confirmed_at is not null into v_confirmed from auth.users u where u.id = v_uid;
      if not coalesce(v_confirmed, false) then v_reason := 'account_unconfirmed'; exit judge; end if;
    end if;

    -- 6. The item.
    if p_purpose = 'credit_pack' then
      select * into v_pack from public.ai_credit_packages pk where pk.id = p_item_id and pk.is_active;
      if not found then v_reason := 'item_not_found'; exit judge; end if;
      v_currency := lower(v_pack.currency);
      v_amount := v_pack.price_cents;
      v_name_key := 'ai_credits';
      v_snapshot := jsonb_build_object('credits', v_pack.credits_amount);
      if not exists (select 1 from public.payment_card_items i
                      where i.purpose = 'credit_pack' and i.item_id = p_item_id and i.enabled) then
        v_reason := 'item_not_enabled'; exit judge;
      end if;
      -- price_cents counts hundredths: only a two-decimal currency can be charged from it as it stands.
      if public.payment_minor_units(v_currency) is distinct from 2 then v_reason := 'currency_not_supported'; exit judge; end if;

    elsif p_purpose = 'ai_plan' then
      select * into v_plan from public.ai_plans pl
       where pl.id = p_item_id and pl.is_active and not pl.is_default and pl.price_amount > 0;
      if not found then v_reason := 'item_not_found'; exit judge; end if;
      v_currency := lower(v_plan.currency);
      if not exists (select 1 from public.payment_card_items i
                      where i.purpose = 'ai_plan' and i.item_id = p_item_id and i.enabled) then
        v_reason := 'item_not_enabled'; exit judge;
      end if;
      select t.tier into v_tier from public.immitrip_plan_tiers t where t.plan_code = v_plan.code;
      v_name_key := case v_tier when 'plus' then 'ai_plus' when 'premium' then 'ai_premium' end;
      if v_name_key is null then v_reason := 'plan_unmapped'; exit judge; end if;
      v_minor := public.payment_minor_units(v_currency);
      if v_minor is null then v_reason := 'currency_not_supported'; exit judge; end if;
      -- The price is in major units (14.99); HandyPay wants an integer of minor units. A price that does not
      -- scale to a whole number, or to more than the 99,999,999 an inline line item allows, is refused.
      v_scaled := v_plan.price_amount * (10::numeric ^ v_minor);
      if v_scaled <> round(v_scaled) or v_scaled < 1 or v_scaled > 99999999 then v_reason := 'price_not_representable'; exit judge; end if;
      v_amount := v_scaled::bigint;
      select case v_plan.billing_interval when 'annual' then 'year' else 'month' end into v_unit;
      v_count := case v_plan.billing_interval when 'monthly' then 1 when 'quarterly' then 3 when 'semiannual' then 6 when 'annual' then 1 end;
      if v_count is null then v_reason := 'interval_unsupported'; exit judge; end if;
      v_snapshot := jsonb_build_object('tier', v_tier, 'interval', v_unit, 'interval_count', v_count,
                                       'included_credits', v_plan.included_credits);
      -- Paid time is never replaced silently (R4b, D47). A lapsed row that was never flipped to 'expired' is not paid time.
      if exists (select 1 from public.ai_subscriptions sub
                  where sub.user_id = v_uid and sub.status = 'active' and sub.source = 'card'
                    and sub.plan_id = p_item_id and sub.current_period_end > now()) then
        v_reason := 'already_subscribed'; exit judge;
      end if;
      if exists (select 1 from public.ai_subscriptions sub
                  where sub.user_id = v_uid and sub.status = 'active'
                    and not (sub.source = 'card' and sub.plan_id = p_item_id)
                    and sub.current_period_end > now() + make_interval(days => s.replace_manual_max_days)) then
        v_reason := 'subscription_active'; exit judge;
      end if;

    elsif p_purpose = 'ad_deposit' then
      if p_ad_account_id is null or not coalesce(public.ads_can(p_ad_account_id, 'billing.write'), false) then
        v_reason := 'forbidden'; exit judge;
      end if;
      select a.status, a.verification_level, a.currency into v_acct_status, v_acct_level, v_acct_currency
        from public.ad_accounts a where a.id = p_ad_account_id;
      if not found or v_acct_status is distinct from 'active' or coalesce(v_acct_level, 'SUSPENDED') = 'SUSPENDED' then
        v_reason := 'forbidden'; exit judge;
      end if;
      v_currency := lower(v_acct_currency);
      v_name_key := 'ads_balance';   -- the amount is the one requested; the catalog returns the bounds instead
    end if;

    -- 7. The currency is one the owner allowed (v1: usd only, D21).
    if not coalesce(v_currency = any (s.card_currencies), false) then v_reason := 'currency_not_allowed'; exit judge; end if;
  end;

  return query select v_reason is null, v_reason, v_amount, v_currency, v_name_key, v_snapshot;
end;
$$;
revoke all on function public.payment_card_gate(text, uuid, uuid) from public, anon, authenticated, service_role;

-- 1. The catalog the member's page asks: one verdict per item of the purpose, from the same gate. It reads the
-- singleton rows and loops at most 25 items with indexed lookups (the cost bound the suite asserts). Any member can
-- call it straight through PostgREST, so the reasons and the admin flag are stripped HERE, not in the Worker (S18).
create function public.payment_card_catalog(p_purpose text, p_ad_account_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  v_admin boolean := coalesce(public.is_admin(), false);
  v_items jsonb := '[]'::jsonb;
  v_open boolean := false;
  v_out jsonb;
  r record;
  g record;
begin
  if auth.uid() is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if not coalesce(p_purpose = any (array['credit_pack', 'ai_plan', 'ad_deposit']), false) then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  for r in
    select pk.id as item_id, lower(pk.currency) as cur, pk.sort_order as ord
      from public.ai_credit_packages pk where p_purpose = 'credit_pack' and pk.is_active
    union all
    select pl.id, lower(pl.currency), pl.sort_order
      from public.ai_plans pl where p_purpose = 'ai_plan' and pl.is_active and not pl.is_default
    union all
    select p_ad_account_id, null::text, 0 where p_purpose = 'ad_deposit' and p_ad_account_id is not null
    order by ord, item_id
    limit 25
  loop
    select * into g from public.payment_card_gate(p_purpose, r.item_id, p_ad_account_id);
    v_open := v_open or coalesce(g.open, false);
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'item_id', r.item_id,
      'open', coalesce(g.open, false),
      'amount_minor', g.amount_minor,
      'currency', coalesce(g.currency, r.cur),
      'reason', case when v_admin then g.reason end));
  end loop;
  v_out := jsonb_build_object('open', v_open, 'is_admin', v_admin, 'items', v_items);
  if p_purpose = 'ai_plan' then
    v_out := v_out || jsonb_build_object('subscription', public.payment_my_card_subscription());
  elsif p_purpose = 'ad_deposit' then
    v_out := v_out || jsonb_build_object('ads', jsonb_build_object(
      'min_cents', public.ads_setting_int('billing.min_deposit_cents', 2000),
      'max_cents', public.ads_setting_int('billing.max_deposit_cents', 1000000),
      'manual_open', public.ads_flag('billing.manual_deposits_enabled')));
  end if;
  return v_out;
end;
$$;
revoke all on function public.payment_card_catalog(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_card_catalog(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The member's side: begin a checkout, read it back, read the card subscription (4.5.2)
-- ---------------------------------------------------------------------------
-- 4. The member's running card subscription, with no provider id in it.
create function public.payment_my_card_subscription() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_plan uuid;
  v_end timestamptz;
  v_cancel boolean;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  select s.plan_id, s.current_period_end, s.cancel_at_period_end into v_plan, v_end, v_cancel
    from public.ai_subscriptions s
   where s.user_id = v_uid and s.status = 'active' and s.source = 'card' and s.current_period_end > now()
   limit 1;
  return jsonb_build_object('card_active', found, 'plan_id', v_plan, 'current_period_end', v_end, 'cancel_at_period_end', v_cancel);
end;
$$;
revoke all on function public.payment_my_card_subscription() from public, anon, authenticated, service_role;
grant execute on function public.payment_my_card_subscription() to authenticated;

-- 3. The member's own checkout, client-safe: absent and not-yours answer the same (PT002 not_found).
create function public.payment_my_checkout(p_checkout_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  c public.payment_checkouts%rowtype;
  v_superseded boolean := false;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  select * into c from public.payment_checkouts k where k.id = p_checkout_id and k.user_id = v_uid;
  if not found then
    raise exception 'not_found' using errcode = 'PT002';
  end if;
  if c.purpose = 'credit_pack' then
    v_superseded := exists (select 1 from public.ai_credit_purchase_requests r
                             where r.user_id = v_uid and r.status = 'superseded' and r.handled_note = 'card:' || c.id::text);
  elsif c.purpose = 'ai_plan' then
    v_superseded := exists (select 1 from public.ai_subscription_requests r
                             where r.user_id = v_uid and r.status = 'superseded' and r.handled_note = 'card:' || c.id::text);
  end if;
  return jsonb_build_object('id', c.id, 'purpose', c.purpose, 'status', c.status, 'amount_minor', c.amount_minor,
    'currency', c.currency, 'completed_at', c.completed_at, 'failure_code', c.failure_code, 'superseded_request', v_superseded);
end;
$$;
revoke all on function public.payment_my_checkout(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_my_checkout(uuid) to authenticated;

-- 2. Start a card payment: the gate, then reuse a payable attempt / ask the Worker to verify an old one / insert a
-- new `creating` row BEFORE HandyPay is called. The price is read here, from the catalogue at this instant, and
-- frozen in the row; nothing the browser sends is an amount (except an Ads deposit, bounded by the Ads rules).
create function public.payment_begin_checkout(
  p_purpose text,
  p_item_id uuid default null,
  p_ad_account_id uuid default null,
  p_amount_minor bigint default null,
  p_livemode boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  s public.payment_settings%rowtype;
  g record;
  v_live public.payment_checkouts%rowtype;
  v_reference uuid;
  v_currency text;
  v_amount bigint;
  v_pay jsonb;
  v_id uuid;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if not coalesce(p_purpose = any (array['credit_pack', 'ai_plan', 'ad_deposit']), false) or p_livemode is null then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  -- A test-mode checkout is for platform admins only (D23): a test key never reaches the public.
  if p_livemode is not true and not coalesce(public.is_admin(), false) then
    raise exception 'card_unavailable' using errcode = 'PT001';
  end if;
  -- The Worker's per-member backstops, repeated where they cannot be bypassed (S18, D44).
  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.purpose = p_purpose and c.created_at > now() - interval '1 hour';
  if v_count > 10 then
    raise exception 'too_many_attempts' using errcode = 'PT001';
  end if;

  -- The gate first, for every purpose: closing card (mode off, provider down) takes effect on a payable attempt too.
  select * into g from public.payment_card_gate(p_purpose, p_item_id, p_ad_account_id);
  if g.open is not true then
    if g.reason = 'already_subscribed' then
      raise exception 'already_subscribed' using errcode = 'PT001';
    end if;
    raise exception 'card_unavailable' using errcode = 'PT001', detail = coalesce(g.reason, 'unknown');
  end if;
  select * into s from public.payment_settings st where st.id;

  if p_purpose = 'ad_deposit' then
    if p_amount_minor is null or p_amount_minor <= 0 then
      raise exception 'invalid_argument' using errcode = 'PT001';
    end if;
    select * into v_live from public.payment_checkouts c
     where c.user_id = v_uid and c.purpose = 'ad_deposit' and c.ad_account_id = p_ad_account_id
       and c.amount_minor = p_amount_minor and c.status = 'open' and c.checkout_url is not null
       and c.livemode = p_livemode
       and greatest(c.created_at, c.provider_open_at) > now() - make_interval(mins => s.reuse_minutes)
     order by c.created_at desc limit 1 for update;
    if found then
      return jsonb_build_object('checkout_id', v_live.id, 'purpose', v_live.purpose, 'amount_minor', v_live.amount_minor,
        'currency', v_live.currency, 'livemode', v_live.livemode, 'name_key', g.name_key, 'snapshot', v_live.snapshot,
        'reused', true, 'checkout_url', v_live.checkout_url);
    end if;
  else
    select * into v_live from public.payment_checkouts c
     where c.user_id = v_uid and c.purpose = p_purpose and c.reference_id = p_item_id and c.status in ('creating', 'open')
       for update;
    if found then
      if v_live.status = 'open' then
        if v_live.checkout_url is not null and v_live.amount_minor = g.amount_minor and v_live.currency = g.currency
           and v_live.livemode = p_livemode
           and greatest(v_live.created_at, v_live.provider_open_at) > now() - make_interval(mins => s.reuse_minutes) then
          return jsonb_build_object('checkout_id', v_live.id, 'purpose', v_live.purpose, 'amount_minor', v_live.amount_minor,
            'currency', v_live.currency, 'livemode', v_live.livemode, 'name_key', g.name_key, 'snapshot', v_live.snapshot,
            'reused', true, 'checkout_url', v_live.checkout_url);
        end if;
        -- An attempt HandyPay has not confirmed open lately is never abandoned unseen: the Worker reads it once (D22).
        return jsonb_build_object('needs_verify', true, 'checkout_id', v_live.id,
          'provider_session_id', v_live.provider_session_id, 'checkout_url', v_live.checkout_url);
      end if;
      if v_live.created_at > now() - interval '60 seconds' then
        raise exception 'checkout_in_progress' using errcode = 'PT001';
      end if;
      update public.payment_checkouts set status = 'failed', failure_code = 'create_unconfirmed', checkout_url = null
       where id = v_live.id;
    end if;
  end if;

  -- A member holds at most 3 live attempts.
  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.status in ('creating', 'open');
  if v_count >= 3 then
    raise exception 'too_many_attempts' using errcode = 'PT001';
  end if;

  if p_purpose = 'ad_deposit' then
    v_pay := public.ads_begin_deposit(p_ad_account_id, p_amount_minor);
    v_reference := (v_pay ->> 'payment_id')::uuid;
    v_currency := lower(v_pay ->> 'currency');
    v_amount := p_amount_minor;
  else
    v_reference := p_item_id;
    v_currency := g.currency;
    v_amount := g.amount_minor;
  end if;
  begin
    insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, ad_account_id, amount_minor, currency, snapshot)
    values (p_purpose, p_livemode, v_uid, v_reference, case when p_purpose = 'ad_deposit' then p_ad_account_id end,
            v_amount, v_currency, g.snapshot)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'checkout_in_progress' using errcode = 'PT001';
  end;
  return jsonb_build_object('checkout_id', v_id, 'purpose', p_purpose, 'amount_minor', v_amount, 'currency', v_currency,
    'livemode', p_livemode, 'name_key', g.name_key, 'snapshot', g.snapshot, 'reused', false, 'checkout_url', null);
end;
$$;
revoke all on function public.payment_begin_checkout(text, uuid, uuid, bigint, boolean) from public, anon, authenticated, service_role;
grant execute on function public.payment_begin_checkout(text, uuid, uuid, bigint, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The Worker's side of one checkout: attach, fail, find, throttle (group S: service role only)
-- ---------------------------------------------------------------------------
-- 5. HandyPay answered: the `creating` row becomes `open` with the session and the payment link. A second attach with
-- another session id is a conflict, never an overwrite; the same id again is the same answer.
create function public.payment_attach_session(p_checkout_id uuid, p_session_id text, p_checkout_url text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
begin
  if p_session_id is null or p_session_id !~ '^cs_[A-Za-z0-9_-]{6,200}$'
     or p_checkout_url is null or char_length(p_checkout_url) > 2048 or p_checkout_url !~ '^https://[^[:space:]]+$' then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_creating');
  end if;
  if c.status = 'open' and c.provider_session_id = p_session_id then
    return jsonb_build_object('ok', true, 'status', 'open');
  end if;
  if c.status <> 'creating' then
    return jsonb_build_object('ok', false, 'reason', 'not_creating');
  end if;
  if exists (select 1 from public.payment_checkouts k where k.provider_session_id = p_session_id and k.id <> c.id) then
    return jsonb_build_object('ok', false, 'reason', 'session_conflict');
  end if;
  if c.purpose = 'ad_deposit' then
    -- The Ads payment takes the session strictly: it refuses a payment that already holds another one (22023).
    begin
      perform public.ads_attach_payment_session(c.reference_id, p_session_id);
    exception when sqlstate '22023' then
      return jsonb_build_object('ok', false, 'reason', 'session_conflict');
    end;
  end if;
  update public.payment_checkouts
     set status = 'open', provider_session_id = p_session_id, checkout_url = p_checkout_url,
         opened_at = now(), provider_open_at = now()
   where id = c.id;
  return jsonb_build_object('ok', true, 'status', 'open');
end;
$$;
revoke all on function public.payment_attach_session(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_attach_session(uuid, text, text) to service_role;

-- 6. HandyPay could not make the session (or the row sat in `creating`): the attempt is over. A row that is already
-- terminal is left exactly as it is.
create function public.payment_fail_checkout(p_checkout_id uuid, p_code text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
begin
  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PT002';
  end if;
  if c.status not in ('creating', 'open') then
    return jsonb_build_object('ok', true, 'status', c.status);
  end if;
  update public.payment_checkouts
     set status = 'failed', checkout_url = null,
         failure_code = case when p_code ~ '^[a-z0-9_]{1,64}$' then p_code else 'unknown' end
   where id = c.id;
  if c.purpose = 'ad_deposit' then
    perform public.ads_fail_deposit(c.reference_id);
  end if;
  return jsonb_build_object('ok', true, 'status', 'failed');
end;
$$;
revoke all on function public.payment_fail_checkout(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_fail_checkout(uuid, text) to service_role;

-- 7. ONE lookup for every id an event or a return can carry; exactly one argument may be given. A row of ours is the
-- only thing a processor id is ever allowed to point at.
create function public.payment_resolve_subject(
  p_session_id text default null,
  p_subscription_id text default null,
  p_order_id uuid default null,
  p_payment_intent text default null
) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
begin
  if (p_session_id is not null)::integer + (p_subscription_id is not null)::integer
     + (p_order_id is not null)::integer + (p_payment_intent is not null)::integer <> 1 then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  if p_session_id is not null then
    select * into c from public.payment_checkouts k where k.provider_session_id = p_session_id;
  elsif p_subscription_id is not null then
    select * into c from public.payment_checkouts k where k.provider_subscription_id = p_subscription_id
     order by k.created_at desc limit 1;
  elsif p_order_id is not null then
    select * into c from public.payment_checkouts k where k.id = p_order_id;
  else
    select * into c from public.payment_checkouts k where k.provider_payment_intent = p_payment_intent
     order by k.created_at desc limit 1;
  end if;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object('found', true, 'checkout_id', c.id, 'purpose', c.purpose, 'status', c.status,
    'livemode', c.livemode, 'provider_session_id', c.provider_session_id,
    'provider_subscription_id', c.provider_subscription_id, 'created_at', c.created_at);
end;
$$;
revoke all on function public.payment_resolve_subject(text, text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_resolve_subject(text, text, uuid, text) to service_role;

-- 8. The throttle of HandyPay reads (D06): `allowed` is true at most once per interval for a row that can still change
-- (open, or expired and possibly paid late); the slot is taken here. `p_evidence` records that the member came back
-- from the hosted page, which the sweeper reads as a reason to look sooner. A throttled call still records it.
create function public.payment_touch_check(p_checkout_id uuid, p_min_interval_seconds integer, p_evidence boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  v_allowed boolean;
begin
  if p_min_interval_seconds is null or p_min_interval_seconds < 0 then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PT002';
  end if;
  v_allowed := c.status in ('open', 'expired') and c.provider_session_id is not null
    and (c.last_checked_at is null or c.last_checked_at <= now() - make_interval(secs => p_min_interval_seconds));
  update public.payment_checkouts
     set returned_at = case when p_evidence is true then now() else returned_at end,
         last_checked_at = case when v_allowed then now() else last_checked_at end
   where id = c.id;
  return jsonb_build_object('allowed', v_allowed, 'status', c.status, 'provider_session_id', c.provider_session_id);
end;
$$;
revoke all on function public.payment_touch_check(uuid, integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.payment_touch_check(uuid, integer, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 7. The money function (DESIGN-FINAL 4.5.3): webhook, confirm, verify and sweeper all end here
-- ---------------------------------------------------------------------------
-- 9. The facts are what the Worker fetched from HandyPay. The order is the contract: terminal first (so a row read with a
-- key of the other mode can never be rewritten), the facts recorded BEFORE they are judged (so a paid plan that lands in
-- review still names its subscription and can be cancelled), then mode, paid, amount, and only then the purpose. Every
-- refusal sets v_review and leaves the labelled block; one tail writes the review, rings the staff and cancels the
-- subscription HandyPay would keep billing.
create function public.payment_apply_session(
  p_provider_session_id text,
  p_payment_status text,
  p_session_status text,
  p_amount_total bigint,
  p_currency text,
  p_livemode boolean,
  p_provider_subscription_id text default null,
  p_provider_customer_id text default null,
  p_provider_payment_intent text default null,
  p_period_start timestamptz default null,
  p_period_end timestamptz default null
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  s public.payment_settings%rowtype;
  v_review text;
  v_result jsonb;
  v_sub text;
  v_credits integer;
  v_pack_name text;
  v_pack_id uuid;
  v_purchase_id uuid;
  v_balance integer;
  v_duplicate boolean := false;
  v_plan public.ai_plans%rowtype;
  v_existing public.ai_subscriptions%rowtype;
  v_old public.ai_subscriptions%rowtype;
  v_new_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_ads jsonb;
begin
  -- 1. Nothing the processor supplies may be NULL where we decide on it, and a period must be a real one (4.1).
  if p_provider_session_id is null or p_payment_status is null or p_livemode is null
     or (p_period_end is not null and (p_period_end < timestamptz '2020-01-01' or p_period_end > now() + interval '3 years'))
     or (p_period_start is not null and p_period_start < timestamptz '2020-01-01')
     or (p_period_start is not null and p_period_end is not null and p_period_start >= p_period_end) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;

  -- 2. The row, locked first (4.1 locking order).
  select * into c from public.payment_checkouts k where k.provider_session_id = p_provider_session_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_session');
  end if;

  -- 3. Terminal first. These answer before ANY other check, the mode check included (S3 d); review is sticky (S3 c).
  if c.status = 'completed' then
    return jsonb_build_object('ok', true, 'result', 'already_completed');
  elsif c.status in ('refunded', 'closed') then
    return jsonb_build_object('ok', true, 'result', 'already_handled');
  elsif c.status = 'review' then
    return jsonb_build_object('ok', false, 'reason', 'mismatch', 'review_reason', coalesce(c.review_reason, 'unknown'));
  end if;

  -- 4. Record the facts BEFORE judging them, on every path. A value that is not shaped like an id is not recorded
  --    (the column CHECKs would otherwise turn a odd answer into an exception that rolls the facts back too).
  update public.payment_checkouts
     set provider_subscription_id = coalesce(case when p_provider_subscription_id ~ '^sub_[A-Za-z0-9_-]{6,200}$'
                                                  then p_provider_subscription_id end, provider_subscription_id),
         provider_customer_id = coalesce(case when p_provider_customer_id ~ '^cus_[A-Za-z0-9_-]{6,200}$'
                                              then p_provider_customer_id end, provider_customer_id),
         provider_payment_intent = coalesce(case when p_provider_payment_intent ~ '^pi_[A-Za-z0-9_-]{6,200}$'
                                                 then p_provider_payment_intent end, provider_payment_intent),
         last_provider_status = case when p_session_status ~ '^[a-z_]{1,40}$' then p_session_status end,
         last_provider_payment_status = case when p_payment_status ~ '^[a-z_]{1,40}$' then p_payment_status end,
         check_attempts = check_attempts + 1
   where id = c.id
  returning * into c;
  v_sub := c.provider_subscription_id;

  <<judge>>
  begin
    -- 5. The mode of the key that performed the GET must be the mode the row was created in.
    if c.livemode is distinct from p_livemode then
      v_review := 'livemode_mismatch'; exit judge;
    end if;

    -- 6. Not paid. 'no_payment_required' and every unknown word are "not paid" (D19).
    if p_payment_status is distinct from 'paid' then
      if p_session_status = 'expired' then
        if c.status = 'open' then
          update public.payment_checkouts set status = 'expired', checkout_url = null, last_checked_at = now() where id = c.id;
        end if;
        if c.purpose = 'ad_deposit' then
          perform public.ads_expire_deposit(p_provider_session_id);
        end if;
        return jsonb_build_object('ok', true, 'result', 'expired');
      end if;
      update public.payment_checkouts
         set last_checked_at = now(),
             provider_open_at = case when p_session_status = 'open' then now() else provider_open_at end
       where id = c.id;
      return jsonb_build_object('ok', true, 'result', 'not_paid');
    end if;

    -- 7. Amount, currency: both present and equal to what was frozen when the checkout began.
    if p_amount_total is null or p_currency is null then
      v_review := 'incomplete_facts'; exit judge;
    elsif p_amount_total is distinct from c.amount_minor then
      v_review := 'amount_mismatch'; exit judge;
    elsif lower(p_currency) is distinct from c.currency then
      v_review := 'currency_mismatch'; exit judge;
    end if;

    -- 8. What the payment buys.
    if c.purpose = 'credit_pack' then
      -- The credited amount is the snapshot taken when the checkout began, never today's catalogue (report 03 W2).
      if c.user_id is null or not exists (select 1 from public.profiles p where p.id = c.user_id) then
        v_review := 'user_gone'; exit judge;
      end if;
      v_credits := case when jsonb_typeof(c.snapshot -> 'credits') = 'number' and (c.snapshot ->> 'credits') ~ '^[0-9]{1,9}$'
                        then (c.snapshot ->> 'credits')::integer end;
      if coalesce(v_credits, 0) <= 0 then
        v_review := 'item_gone'; exit judge;
      end if;
      select pk.id, pk.name into v_pack_id, v_pack_name from public.ai_credit_packages pk where pk.id = c.reference_id;
      insert into public.ai_credit_purchases (user_id, package_id, credits_amount, amount_cents, currency, status,
                                              checkout_id, provider_session_id, provider_payment_intent)
      values (c.user_id, v_pack_id, v_credits, c.amount_minor::integer, c.currency, 'completed',
              c.id, p_provider_session_id, c.provider_payment_intent)
      returning id into v_purchase_id;
      insert into public.ai_credit_wallets (id) values (c.user_id) on conflict (id) do nothing;
      update public.ai_credit_wallets
         set balance = balance + v_credits, lifetime_purchased = lifetime_purchased + v_credits
       where id = c.user_id
      returning balance into v_balance;
      insert into public.ai_credit_transactions (user_id, type, amount, balance_after, reason, related_purchase_id)
      values (c.user_id, 'purchase', v_credits, v_balance, left('Compra por cartão: ' || coalesce(v_pack_name, 'pacote de créditos'), 200), v_purchase_id);
      -- R4a: a manual request for the same pack that is still waiting is overtaken by this payment, and says so.
      update public.ai_credit_purchase_requests
         set status = 'superseded', handled_at = now(), handled_note = 'card:' || c.id::text
       where user_id = c.user_id and package_id = c.reference_id and status = 'pending';
      -- S7: staff already granted the same pack by hand after this checkout began: the member now has it twice.
      v_duplicate := exists (
        select 1 from public.ai_credit_purchase_requests r
         where r.user_id = c.user_id and r.package_id = c.reference_id and r.status = 'approved' and r.handled_at >= c.created_at);
      perform public.fin_audit('ai_credit_purchase_card', 'ai_credit_purchase', v_purchase_id,
        jsonb_build_object('checkout_id', c.id, 'credits', v_credits, 'amount_minor', c.amount_minor, 'currency', c.currency));

    elsif c.purpose = 'ai_plan' then
      if v_sub is null then
        -- HandyPay says paid but has not told us the subscription yet: the event stays deferred, for a day.
        if c.created_at < now() - interval '24 hours' then
          v_review := 'subscription_missing'; exit judge;
        end if;
        return jsonb_build_object('ok', false, 'reason', 'not_ready');
      end if;
      select * into v_plan from public.ai_plans pl where pl.id = c.reference_id;
      if not found then
        v_review := 'plan_gone'; exit judge;
      end if;
      if c.user_id is null or not exists (select 1 from public.profiles p where p.id = c.user_id) then
        v_review := 'user_gone'; exit judge;
      end if;
      v_start := coalesce(p_period_start, now());
      v_end := coalesce(p_period_end, v_start + public.ai_plan_cycle_months(v_plan.billing_interval) * interval '1 month');
      if v_end <= v_start or v_end > now() + interval '3 years' then
        v_review := 'period_invalid'; exit judge;
      end if;
      select * into s from public.payment_settings st where st.id;

      select * into v_existing from public.ai_subscriptions x where x.provider_subscription_id = v_sub for update;
      if found then
        -- The same subscription again (a retry, or the sweeper after the webhook): nothing to create.
        if v_existing.user_id is distinct from c.user_id then
          v_review := 'duplicate_subscription'; exit judge;
        end if;
        v_new_id := v_existing.id;
      else
        select * into v_old from public.ai_subscriptions x where x.user_id = c.user_id and x.status = 'active' for update;
        if found then
          -- D47: paid time is never replaced silently. A lapsed row that was never flipped to 'expired' is not paid time.
          if v_old.source = 'card' and v_old.plan_id = c.reference_id and v_old.current_period_end > now() then
            v_review := 'duplicate_subscription'; exit judge;
          elsif v_old.current_period_end > now() + make_interval(days => s.replace_manual_max_days) then
            v_review := 'manual_overlap'; exit judge;
          end if;
          update public.ai_subscriptions
             set status = 'cancelled', cancelled_at = now(), updated_at = now()
           where id = v_old.id;
          if v_old.source = 'card' then
            perform public.payment_enqueue_provider_cancel(v_old.provider_subscription_id, false, 'replaced');
          end if;
        end if;
        insert into public.ai_subscriptions (user_id, plan_id, status, started_at, current_period_start, current_period_end,
                                             source, provider_subscription_id, provider_customer_id, provider_period_end,
                                             provider_checked_at, note)
        values (c.user_id, c.reference_id, 'active', now(), v_start, v_end,
                'card', v_sub, c.provider_customer_id, v_end, now(), 'Pagamento com cartão ' || c.id::text)
        returning id into v_new_id;
        insert into public.payment_subscription_periods (provider_subscription_id, period_start, period_end, amount_minor, currency, evidence)
        values (v_sub, v_start, v_end, c.amount_minor, c.currency, 'first_payment')
        on conflict do nothing;
        update public.ai_usage_sessions set expires_at = now() where user_id = c.user_id and expires_at > now();
        perform public.payment_grant_included_credits(c.user_id, v_plan, 'Créditos incluídos no plano ' || v_plan.name || ' (cartão)');
        update public.ai_subscription_requests
           set status = 'superseded', handled_at = now(), handled_note = 'card:' || c.id::text, subscription_id = v_new_id
         where user_id = c.user_id and plan_id = c.reference_id and status = 'pending';
        perform public.fin_audit('ai_subscription_card_activated', 'ai_subscription', v_new_id,
          jsonb_build_object('checkout_id', c.id, 'plan', v_plan.code, 'amount_minor', c.amount_minor, 'currency', c.currency));
      end if;

    else
      -- ad_deposit: the Ads ledger credits itself under its own lock and key (deposit:<session>).
      v_ads := public.ads_complete_deposit(c.reference_id, p_provider_session_id, p_amount_total, upper(p_currency),
                                           c.provider_payment_intent);
      if coalesce((v_ads ->> 'ok')::boolean, false) is not true then
        v_review := 'ads_' || coalesce(case when v_ads ->> 'reason' ~ '^[a-z_]{1,50}$' then v_ads ->> 'reason' end, 'failed');
        exit judge;
      end if;
    end if;

    -- 10. Done. The payment link is no use any more (S20).
    update public.payment_checkouts
       set status = 'completed', completed_at = now(), checkout_url = null, last_checked_at = now(),
           review_reason = case when v_duplicate then 'duplicate_payment' end
     where id = c.id;
    if v_duplicate then
      perform public.payment_notify_admins('duplicate', c.id::text, 'Pagamento duplicado',
        'O membro pagou por cartão um pacote que o staff já tinha concedido à mão. Reembolsa o pagamento por cartão se for caso disso.');
    end if;
    return jsonb_build_object('ok', true, 'result', 'completed', 'purpose', c.purpose);
  end;

  -- 9. Any refusal: the row waits for a human, the staff are told, and a plan subscription HandyPay may keep billing is
  --    cancelled in the same transaction. Ads: an amount the account cannot take holds it (BILLING_REVIEW case).
  update public.payment_checkouts
     set status = 'review', review_reason = v_review, checkout_url = null, last_checked_at = now()
   where id = c.id;
  if c.purpose = 'ai_plan' and v_sub is not null then
    perform public.payment_enqueue_provider_cancel(v_sub, false, 'review_' || v_review);
  elsif c.purpose = 'ad_deposit' and v_review in ('incomplete_facts', 'amount_mismatch', 'currency_mismatch') then
    perform public.ads_hold_account(c.reference_id, 'payment_mismatch');
  end if;
  perform public.fin_audit('payment_review', 'payment_checkout', c.id,
    jsonb_build_object('purpose', c.purpose, 'reason', v_review));
  perform public.payment_notify_admins('review', c.id::text, 'Pagamento por cartão por rever',
    'Um pagamento por cartão ficou em revisão (' || v_review || '). Nada foi entregue ao membro.');
  return jsonb_build_object('ok', false, 'reason', 'mismatch', 'review_reason', v_review);
end;
$$;

revoke all on function public.payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- 8. Renewals and status changes of a card subscription (DESIGN-FINAL 4.5.4)
-- ---------------------------------------------------------------------------
-- 10. The processor's word is evidence, not an order: current_period_end (the boundary every reader trusts) moves only
-- when the status is exactly active/trialing, the new period is later, and either the period has stood for
-- renewal_confirm_hours while a fresh GET still says active, or an invoice.paid delivery for this subscription arrived
-- near the old end. Every other status, an unknown word included, extends nothing. An amount, currency or quantity
-- the checkout never agreed to blocks the extension and goes to staff; the ended statuses are honoured regardless.
create function public.payment_apply_subscription(
  p_provider_subscription_id text,
  p_status text,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_cancel_at_period_end boolean,
  p_amount_minor bigint,
  p_currency text,
  p_quantity integer,
  p_livemode boolean
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  sub public.ai_subscriptions%rowtype;
  s public.payment_settings%rowtype;
  v_plan public.ai_plans%rowtype;
  v_review text;
  v_out text;
  v_evidence text;
  v_pstart timestamptz;
  v_rows integer;
  v_has_checkout boolean;
begin
  if p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9_-]{6,200}$'
     or p_status is null or p_period_end is null or p_livemode is null
     or p_period_end < timestamptz '2020-01-01' or p_period_end > now() + interval '3 years'
     or (p_period_start is not null and (p_period_start < timestamptz '2020-01-01' or p_period_start >= p_period_end)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;

  -- 4.1 locking order: the checkout first, then the subscription row.
  select * into c from public.payment_checkouts k where k.provider_subscription_id = p_provider_subscription_id
   order by k.created_at desc limit 1 for update;
  v_has_checkout := found;
  select * into sub from public.ai_subscriptions x where x.provider_subscription_id = p_provider_subscription_id for update;
  if not found or not v_has_checkout then
    return jsonb_build_object('ok', false, 'reason', 'unknown_subscription');
  end if;
  select * into s from public.payment_settings st where st.id;

  if c.livemode is distinct from p_livemode then
    -- A key of the other mode saw this subscription: nothing it says is applied, the ended statuses included.
    v_review := 'livemode_mismatch';
  else
    if p_amount_minor is distinct from c.amount_minor or lower(p_currency) is distinct from c.currency
       or (p_quantity is not null and p_quantity is distinct from 1) then
      v_review := 'amount_changed';
    end if;

    if p_status in ('canceled', 'unpaid', 'incomplete_expired') then
      update public.ai_subscriptions
         set status = case when status = 'active' then 'cancelled' else status end,
             cancelled_at = case when status = 'active' then now() else cancelled_at end,
             cancel_at_period_end = false, provider_period_end = p_period_end, provider_checked_at = now(), updated_at = now()
       where id = sub.id;
      v_out := 'ended';
    else
      update public.ai_subscriptions
         set provider_period_end = p_period_end, provider_checked_at = now(), updated_at = now(),
             cancel_at_period_end = coalesce(p_cancel_at_period_end, cancel_at_period_end)
       where id = sub.id;
      if sub.status = 'cancelled' then
        -- A subscription we closed here must not go on being billed there; it is never reopened.
        perform public.payment_enqueue_provider_cancel(p_provider_subscription_id, false, 'closed_here');
        v_out := 'cancel_enqueued';
      elsif v_review is null and p_status in ('active', 'trialing') and p_period_end > sub.current_period_end then
        v_pstart := coalesce(p_period_start, sub.current_period_end);
        if exists (select 1 from public.payment_events e
                    where e.type = 'invoice.paid' and e.subject ->> 'subscription_id' = p_provider_subscription_id
                      and e.status in ('received', 'processing', 'deferred', 'done')
                      and e.received_at > sub.current_period_end - interval '1 day') then
          v_evidence := 'invoice_paid';
        elsif p_period_start is not null and now() >= p_period_start + make_interval(hours => s.renewal_confirm_hours) then
          v_evidence := 'delay_confirmed';
        end if;
        if v_evidence is null then
          v_out := 'awaiting_evidence';
        elsif sub.status = 'expired' and exists (
            select 1 from public.ai_subscriptions o where o.user_id = sub.user_id and o.status = 'active' and o.id <> sub.id) then
          -- The member took another plan while HandyPay kept billing this one: stop the billing, do not reopen.
          perform public.payment_enqueue_provider_cancel(p_provider_subscription_id, false, 'review_superseded_while_billing');
          v_review := 'superseded_while_billing';
          v_out := 'cancel_enqueued';
        else
          insert into public.payment_subscription_periods (provider_subscription_id, period_start, period_end, amount_minor, currency, evidence)
          values (p_provider_subscription_id, v_pstart, p_period_end, p_amount_minor, lower(p_currency), v_evidence)
          on conflict do nothing;
          get diagnostics v_rows = row_count;
          if v_rows = 1 then
            update public.ai_subscriptions
               set current_period_start = v_pstart, current_period_end = p_period_end, status = 'active', updated_at = now()
             where id = sub.id;
            select * into v_plan from public.ai_plans pl where pl.id = sub.plan_id;
            if found then
              perform public.payment_grant_included_credits(sub.user_id, v_plan, 'Créditos incluídos no plano ' || v_plan.name || ' (renovação)');
            end if;
            v_out := case when sub.status = 'expired' then 'reopened' else 'renewed' end;
          else
            v_out := 'updated';
          end if;
        end if;
      else
        v_out := 'updated';
      end if;
    end if;
  end if;

  if v_review is not null then
    -- The checkout is completed (terminal): it keeps its status and gains the reason for staff to read.
    update public.payment_checkouts
       set review_reason = coalesce(review_reason, v_review),
           status = case when status in ('completed', 'refunded', 'closed') then status else 'review' end
     where id = c.id;
    perform public.fin_audit('payment_review', 'payment_checkout', c.id,
      jsonb_build_object('purpose', c.purpose, 'reason', v_review));
    perform public.payment_notify_admins('review', c.id::text, 'Subscrição por cartão por rever',
      'Uma subscrição por cartão precisa de atenção (' || v_review || '). O período não foi alargado.');
    if v_out is distinct from 'ended' then
      return jsonb_build_object('ok', false, 'reason', 'mismatch', 'review_reason', v_review);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'result', v_out, 'subscription_id', sub.id);
end;
$$;
revoke all on function public.payment_apply_subscription(text, text, timestamptz, timestamptz, boolean, bigint, text, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.payment_apply_subscription(text, text, timestamptz, timestamptz, boolean, bigint, text, integer, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- 9. Reversals: the event-driven flag with its deterministic hold, and the settlement of a refund (4.5.6)
-- ---------------------------------------------------------------------------
-- 11. An event says a payment was refunded or disputed. Nothing is reversed here (an amount read from an event cannot be
-- verified): the checkout is flagged for staff, and ONLY a dispute being opened applies the hold that keeps the money
-- from being spent while it is contested. Asking twice is the same answer.
create function public.payment_flag_reversal(p_checkout_id uuid, p_kind text, p_provider_ref text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  v_reason text;
  v_ref text;
  v_hold boolean;
begin
  if p_kind is null or p_kind not in ('refund', 'dispute_opened', 'dispute_closed') then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_checkout');
  end if;
  v_reason := case p_kind when 'dispute_opened' then 'dispute_opened' else 'reversal_signal' end;
  v_ref := case when p_provider_ref ~ '^[A-Za-z0-9_-]{1,200}$' then p_provider_ref end;
  v_hold := v_reason = 'dispute_opened' and c.review_reason is distinct from 'dispute_opened';

  -- A reason already on the row stays unless this one is the dispute (a `review` row keeps the token apply_session returns).
  if c.review_reason = 'dispute_opened' or (c.review_reason is not null and v_reason is not distinct from c.review_reason)
     or (c.status = 'review' and v_reason <> 'dispute_opened') then
    return jsonb_build_object('ok', true, 'result', 'noop');
  end if;

  update public.payment_checkouts set review_reason = v_reason where id = c.id;
  if v_hold then
    if c.purpose = 'ai_plan' and c.provider_subscription_id is not null then
      update public.ai_subscriptions
         set status = 'cancelled', cancelled_at = now(), updated_at = now()
       where provider_subscription_id = c.provider_subscription_id and status = 'active';
      perform public.payment_enqueue_provider_cancel(c.provider_subscription_id, false, 'dispute');
    elsif c.purpose = 'ad_deposit' then
      perform public.ads_hold_account(c.reference_id, 'dispute');
    end if;
  end if;
  perform public.fin_audit('payment_reversal_flagged', 'payment_checkout', c.id,
    jsonb_build_object('purpose', c.purpose, 'kind', p_kind, 'provider_ref', v_ref, 'held', v_hold));
  perform public.payment_notify_admins('reversal', c.id::text || ':' || p_kind, 'Pagamento por cartão contestado ou reembolsado',
    'O HandyPay indicou um reembolso ou uma disputa (' || p_kind || ') num pagamento por cartão. Vê o painel de pagamentos.');
  return jsonb_build_object('ok', true, 'result', case when v_hold then 'held' else 'flagged' end);
end;
$$;
revoke all on function public.payment_flag_reversal(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_flag_reversal(uuid, text, text) to service_role;

-- 12. Settles a refund reservation after OUR call to HandyPay (the reservation was made by payment_admin_begin_refund).
-- succeeded: the reversal grows (monotonic), a full one closes the checkout as refunded, and each purpose takes back what
-- it delivered. rejected: the reservation is released. unknown: it stays and BLOCKS a new refund until staff reconcile it
-- (payment_admin_resolve_refund puts it back to `pending` and settles it here).
create function public.payment_finish_refund(p_refund_id uuid, p_outcome text, p_provider_ref text default null) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  r public.payment_refunds%rowtype;
  c public.payment_checkouts%rowtype;
  v_ref text := case when p_provider_ref ~ '^re_[A-Za-z0-9_-]{6,200}$' then p_provider_ref end;
  v_new_reversed bigint;
  v_purchase public.ai_credit_purchases%rowtype;
  v_target integer := 0;
  v_debit integer := 0;
  v_balance integer;
  v_ads jsonb;
  v_status text;
begin
  if p_outcome is null or p_outcome not in ('succeeded', 'rejected', 'unknown') then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  -- 4.1 locking order: the checkout, then the refund row.
  select k.* into c from public.payment_checkouts k
   where k.id = (select x.checkout_id from public.payment_refunds x where x.id = p_refund_id) for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_refund');
  end if;
  select * into r from public.payment_refunds x where x.id = p_refund_id for update;
  if r.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  if p_outcome <> 'succeeded' then
    update public.payment_refunds
       set status = p_outcome, finished_at = now(), provider_ref = coalesce(v_ref, provider_ref)
     where id = r.id;
    if p_outcome = 'unknown' then
      perform public.fin_audit('payment_refund_unknown', 'payment_checkout', c.id, jsonb_build_object('refund_id', r.id));
      perform public.payment_notify_admins('refund_unknown', r.id::text, 'Reembolso por confirmar',
        'Um reembolso por cartão ficou com resultado desconhecido e bloqueia novos reembolsos. Confirma-o no painel do HandyPay e resolve-o no painel de pagamentos.');
    end if;
    return jsonb_build_object('ok', true, 'state', p_outcome, 'reversed_minor', c.reversed_minor, 'checkout_status', c.status);
  end if;

  v_new_reversed := c.reversed_minor + r.amount_minor;
  if v_new_reversed > c.amount_minor then
    raise exception 'invalid_argument' using errcode = 'PT001';
  end if;
  update public.payment_refunds
     set status = 'succeeded', finished_at = now(), provider_ref = coalesce(v_ref, provider_ref)
   where id = r.id;
  v_status := case when v_new_reversed = c.amount_minor and c.status in ('completed', 'review') then 'refunded' else c.status end;
  update public.payment_checkouts
     set reversed_minor = v_new_reversed, status = v_status,
         checkout_url = case when v_status = 'refunded' then null else checkout_url end
   where id = c.id;

  if c.purpose = 'credit_pack' then
    -- A `review` row never credited anything: there is nothing to take back or record.
    select * into v_purchase from public.ai_credit_purchases pu where pu.checkout_id = c.id for update;
    if found then
      update public.ai_credit_purchases
         set reversed_cents = least(reversed_cents::bigint + r.amount_minor, amount_cents)::integer,
             status = case when v_new_reversed = c.amount_minor then 'refunded' else status end
       where id = v_purchase.id;
      if r.credits_action = 'claw_back_unspent' then
        -- Only credits still unspent can come back: the wallet never goes below zero, and the shortfall is audited.
        v_target := (v_purchase.credits_amount::bigint * r.amount_minor / c.amount_minor)::integer;
        select w.balance into v_balance from public.ai_credit_wallets w where w.id = v_purchase.user_id for update;
        v_debit := least(coalesce(v_balance, 0), v_target);
        if v_debit > 0 then
          update public.ai_credit_wallets set balance = balance - v_debit where id = v_purchase.user_id
          returning balance into v_balance;
          insert into public.ai_credit_transactions (user_id, type, amount, balance_after, reason, related_purchase_id)
          values (v_purchase.user_id, 'admin_adjustment', -v_debit, v_balance, 'Reembolso por cartão: créditos retirados', v_purchase.id);
        end if;
      end if;
    end if;
  elsif c.purpose = 'ai_plan' then
    if v_new_reversed = c.amount_minor and c.provider_subscription_id is not null then
      update public.ai_subscriptions
         set status = 'cancelled', cancelled_at = now(), updated_at = now()
       where provider_subscription_id = c.provider_subscription_id and status = 'active';
      perform public.payment_enqueue_provider_cancel(c.provider_subscription_id, false, 'refund');
    end if;
  else
    v_ads := public.ads_record_payment_reversal(c.reference_id, v_new_reversed, 'refund', v_ref);
    if coalesce((v_ads ->> 'ok')::boolean, false) is not true then
      -- HandyPay has already paid the money back: the settlement is recorded, the Ads side goes to staff.
      update public.payment_checkouts set review_reason = 'ads_reversal_failed' where id = c.id;
      perform public.payment_notify_admins('ads_reversal', c.id::text, 'Reembolso de depósito de anúncios por registar',
        'O reembolso foi feito no HandyPay mas o saldo de anúncios não foi corrigido. Corrige-o à mão.');
    end if;
  end if;
  perform public.fin_audit('payment_refund_succeeded', 'payment_checkout', c.id,
    jsonb_build_object('refund_id', r.id, 'amount_minor', r.amount_minor, 'credits_action', r.credits_action,
                       'credits_target', v_target, 'credits_taken_back', v_debit, 'credits_shortfall', v_target - v_debit));
  return jsonb_build_object('ok', true, 'state', 'succeeded', 'reversed_minor', v_new_reversed, 'checkout_status', v_status);
end;
$$;
revoke all on function public.payment_finish_refund(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_finish_refund(uuid, text, text) to service_role;

-- @@NEXT-PART@@
