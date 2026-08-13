-- Bank accounts, payment claims/verification, and chat payment assistance
-- (§15-19). Reuses the existing single-admin support conversation model in
-- MessagesPage.tsx (`admin_user_messages`, keyed by the non-admin party's id —
-- there is one hardcoded support identity, `fetchAdminId()` in that file) so a
-- "conversation" here is identified by that same counterpart user id, not a
-- new conversation/thread concept.
--
-- The critical distinction this migration enforces end-to-end, per §19:
--   instructions shown  -> audit event only, no money implication
--   payment claimed     -> a user's say-so, recorded, ledger untouched
--   payment verified    -> the ONLY path that creates ledger rows (charge+payment)
--   payment rejected    -> claim closed, ledger untouched
--   payment refunded     -> a further ledger row against the now-settled charge
-- A claim amount is exactly that — a claim. It never becomes a financial fact
-- until an authorized admin verifies it (fin_record is never reachable from a
-- plain user action).

-- ---------------------------------------------------------------------------
-- Bank accounts
-- ---------------------------------------------------------------------------

create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  bank_name text not null,
  account_number text not null,
  account_holder text not null,
  instructions text,
  currency text not null references public.financial_currencies(code),
  country text,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  deactivated_at timestamptz,
  deactivated_by uuid references public.profiles(id) on delete set null
);

alter table public.bank_accounts enable row level security;
revoke all on public.bank_accounts from anon, authenticated;
grant select on public.bank_accounts to authenticated;

-- Active accounts are visible to any signed-in user who reaches the Pay modal;
-- inactive/deactivated ones are finance-only. Never exposed to anon — bank
-- details are not public-crawlable content (§18: "Do not expose
-- inactive/deactivated bank accounts").
drop policy if exists bank_accounts_select on public.bank_accounts;
create policy bank_accounts_select
  on public.bank_accounts for select to authenticated
  using (is_active or (select public.fin_can_view()));

create index if not exists bank_accounts_active_idx
  on public.bank_accounts (sort_order) where is_active;

create or replace function public.fin_upsert_bank_account(
  p_id uuid,
  p_bank_name text,
  p_account_number text,
  p_account_holder text,
  p_currency text,
  p_country text,
  p_instructions text,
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
  v_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;
  if p_bank_name is null or btrim(p_bank_name) = '' then
    raise exception 'Bank name is required' using errcode = '22023';
  end if;
  if p_account_number is null or btrim(p_account_number) = '' then
    raise exception 'Account number/IBAN is required' using errcode = '22023';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'financial_bank_accounts' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'financial_bank_accounts';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if p_security_code is null or v_hash <> extensions.crypt(p_security_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_bank_accounts', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_bank_accounts', v_uid, true);

  if p_id is null then
    insert into public.bank_accounts (bank_name, account_number, account_holder, currency, country, instructions, created_by, updated_by)
    values (btrim(p_bank_name), btrim(p_account_number), btrim(p_account_holder), p_currency, p_country, p_instructions, v_uid, v_uid)
    returning id into v_id;
    perform public.fin_audit('bank_account_added', 'bank_account', v_id, jsonb_build_object('bank_name', p_bank_name));
  else
    update public.bank_accounts
    set bank_name = btrim(p_bank_name), account_number = btrim(p_account_number), account_holder = btrim(p_account_holder),
        currency = p_currency, country = p_country, instructions = p_instructions,
        updated_at = now(), updated_by = v_uid
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Bank account not found' using errcode = 'P0002';
    end if;
    perform public.fin_audit('bank_account_edited', 'bank_account', v_id, jsonb_build_object('bank_name', p_bank_name));
  end if;

  return jsonb_build_object('ok', true, 'bank_account_id', v_id);
end;
$$;

revoke all on function public.fin_upsert_bank_account(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.fin_upsert_bank_account(uuid, text, text, text, text, text, text, text) to authenticated;

create or replace function public.fin_set_bank_account_active(
  p_id uuid,
  p_active boolean,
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
  where key = 'financial_bank_accounts' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'financial_bank_accounts';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if p_security_code is null or v_hash <> extensions.crypt(p_security_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_bank_accounts', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values ('financial_bank_accounts', v_uid, true);

  update public.bank_accounts
  set is_active = p_active,
      deactivated_at = case when p_active then null else now() end,
      deactivated_by = case when p_active then null else v_uid end,
      updated_at = now(), updated_by = v_uid
  where id = p_id;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  perform public.fin_audit(
    case when p_active then 'bank_account_activated' else 'bank_account_deactivated' end,
    'bank_account', p_id, '{}'::jsonb
  );
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_set_bank_account_active(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.fin_set_bank_account_active(uuid, boolean, text) to authenticated;

create or replace function public.fin_reorder_bank_accounts(p_ordered_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_pos integer := 0;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  foreach v_id in array p_ordered_ids loop
    update public.bank_accounts set sort_order = v_pos, updated_at = now(), updated_by = auth.uid() where id = v_id;
    v_pos := v_pos + 1;
  end loop;

  perform public.fin_audit('bank_accounts_reordered', 'bank_account', null, jsonb_build_object('order', p_ordered_ids));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_reorder_bank_accounts(uuid[]) from public, anon, authenticated;
grant execute on function public.fin_reorder_bank_accounts(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Chat payment assistance (§16-18)
-- ---------------------------------------------------------------------------
-- One row per support conversation (= per non-admin counterpart, matching the
-- existing single-admin-inbox model). `active` gates the user-facing "Pay"
-- button; the backend, not the frontend, is the source of truth for it (§17).

create table if not exists public.payment_assistance_sessions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  active boolean not null default false,
  activated_by uuid references public.profiles(id) on delete set null,
  activated_at timestamptz,
  deactivated_by uuid references public.profiles(id) on delete set null,
  deactivated_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.payment_assistance_sessions enable row level security;
revoke all on public.payment_assistance_sessions from anon, authenticated;
grant select on public.payment_assistance_sessions to authenticated;

-- The user needs to know their own Pay button should show; staff need to see
-- state across all conversations they handle.
drop policy if exists payment_assistance_sessions_select on public.payment_assistance_sessions;
create policy payment_assistance_sessions_select
  on public.payment_assistance_sessions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fin_can_view()) or (select public.is_admin()));

-- Reserved to admins/finance managers, not every employee — activating this
-- opens a channel for a user to declare a payment made, so it stays with
-- staff who can also be trusted with bank details.
create or replace function public.fin_set_payment_assistance(
  p_user_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.is_admin()) and not (select public.fin_can_manage()) then
    raise exception 'Admin or financial manager only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  insert into public.payment_assistance_sessions (user_id, active, activated_by, activated_at, deactivated_by, deactivated_at, updated_at)
  values (
    p_user_id, p_active,
    case when p_active then v_uid else null end, case when p_active then now() else null end,
    case when p_active then null else v_uid end, case when p_active then null else now() end,
    now()
  )
  on conflict (user_id) do update set
    active = excluded.active,
    activated_by = case when excluded.active then excluded.activated_by else payment_assistance_sessions.activated_by end,
    activated_at = case when excluded.active then now() else payment_assistance_sessions.activated_at end,
    deactivated_by = case when excluded.active then payment_assistance_sessions.deactivated_by else v_uid end,
    deactivated_at = case when excluded.active then payment_assistance_sessions.deactivated_at else now() end,
    updated_at = now();

  perform public.fin_audit(
    case when p_active then 'payment_assistance_activated' else 'payment_assistance_deactivated' end,
    'payment_assistance_session', p_user_id, '{}'::jsonb
  );

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'active', p_active);
end;
$$;

revoke all on function public.fin_set_payment_assistance(uuid, boolean) from public, anon, authenticated;
grant execute on function public.fin_set_payment_assistance(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Payment claims
-- ---------------------------------------------------------------------------

create table if not exists public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  bank_account_id uuid references public.bank_accounts(id) on delete set null,
  category_id uuid references public.financial_categories(id) on delete set null,
  amount_claimed numeric(20, 4) not null check (amount_claimed > 0),
  currency text not null references public.financial_currencies(code),
  note text,
  status text not null default 'claimed' check (status in ('claimed', 'verified', 'rejected', 'refunded')),
  charge_transaction_id uuid references public.financial_transactions(id) on delete set null,
  payment_transaction_id uuid references public.financial_transactions(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

alter table public.payment_claims enable row level security;
revoke all on public.payment_claims from anon, authenticated;
grant select on public.payment_claims to authenticated;

drop policy if exists payment_claims_select on public.payment_claims;
create policy payment_claims_select
  on public.payment_claims for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fin_can_view()));

create index if not exists payment_claims_user_idx on public.payment_claims (user_id, created_at desc);
create index if not exists payment_claims_status_idx on public.payment_claims (status, created_at desc);

-- Claims themselves are allowed to be corrected by staff review, so unlike the
-- ledger they are ordinary mutable rows — but every transition is audited, and
-- once 'verified' the money side is already immutable in financial_transactions.

-- User declares "I paid". No ledger effect; purely informational until staff
-- act on it. Requires an active payment-assistance session — a user cannot
-- self-declare a claim that was never offered a Pay button.
create or replace function public.fin_create_payment_claim(
  p_bank_account_id uuid,
  p_amount numeric,
  p_currency text,
  p_category_code text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_category_id uuid;
  v_id uuid;
begin
  if not exists (select 1 from public.payment_assistance_sessions where user_id = v_uid and active) then
    raise exception 'Payment assistance is not active for your conversation' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;
  if not exists (select 1 from public.bank_accounts where id = p_bank_account_id and is_active) then
    raise exception 'Bank account not found or inactive' using errcode = 'P0002';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;

  if p_category_code is not null then
    select id into v_category_id from public.financial_categories where code = p_category_code;
  end if;

  insert into public.payment_claims (user_id, bank_account_id, category_id, amount_claimed, currency, note)
  values (v_uid, p_bank_account_id, v_category_id, p_amount, p_currency, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;

  perform public.fin_audit('payment_claimed', 'payment_claim', v_id, jsonb_build_object('amount', p_amount, 'currency', p_currency));

  return jsonb_build_object('ok', true, 'claim_id', v_id);
end;
$$;

revoke all on function public.fin_create_payment_claim(uuid, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.fin_create_payment_claim(uuid, numeric, text, text, text) to authenticated;

-- Staff confirms a claim really was paid. This is the ONLY path that turns a
-- claim into money: it records a charge (category + admin-confirmed amount —
-- never the raw client claim, though it will usually match what was reviewed)
-- and a payment settling it, atomically, idempotent on the claim id so double
-- clicking "Verify" cannot double-book revenue.
create or replace function public.fin_verify_payment_claim(
  p_claim_id uuid,
  p_category_code text,
  p_confirmed_amount numeric default null,
  p_confirmed_currency text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_claim public.payment_claims%rowtype;
  v_amount numeric(20, 4);
  v_currency text;
  v_charge_id uuid;
  v_payment_id uuid;
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  select * into v_claim from public.payment_claims where id = p_claim_id for update;
  if v_claim.id is null then
    raise exception 'Claim not found' using errcode = 'P0002';
  end if;
  if v_claim.status <> 'claimed' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_claim.status);
  end if;

  v_amount := coalesce(p_confirmed_amount, v_claim.amount_claimed);
  v_currency := coalesce(p_confirmed_currency, v_claim.currency);

  v_charge_id := public.fin_record(
    p_kind => 'charge', p_category_code => p_category_code,
    p_idempotency_key => 'payment_claim_charge:' || p_claim_id::text,
    p_amount => v_amount, p_currency => v_currency,
    p_entity_type => 'payment_claim', p_entity_id => p_claim_id,
    p_subject_user_id => v_claim.user_id, p_description => 'Payment claim verified'
  );

  v_payment_id := public.fin_record(
    p_kind => 'payment', p_category_code => p_category_code,
    p_idempotency_key => 'payment_claim_payment:' || p_claim_id::text,
    p_amount => v_amount, p_currency => v_currency,
    p_entity_type => 'payment_claim', p_entity_id => p_claim_id,
    p_subject_user_id => v_claim.user_id, p_description => 'Bank payment verified',
    p_settles => v_charge_id
  );

  update public.payment_claims
  set status = 'verified', charge_transaction_id = v_charge_id, payment_transaction_id = v_payment_id,
      reviewed_by = v_uid, reviewed_at = now(), review_note = p_note
  where id = p_claim_id;

  perform public.fin_audit('payment_verified', 'payment_claim', p_claim_id,
    jsonb_build_object('amount', v_amount, 'currency', v_currency, 'charge_id', v_charge_id, 'payment_id', v_payment_id));

  return jsonb_build_object('ok', true, 'claim_id', p_claim_id, 'charge_id', v_charge_id, 'payment_id', v_payment_id);
end;
$$;

revoke all on function public.fin_verify_payment_claim(uuid, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.fin_verify_payment_claim(uuid, text, numeric, text, text) to authenticated;

create or replace function public.fin_reject_payment_claim(p_claim_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  update public.payment_claims
  set status = 'rejected', reviewed_by = v_uid, reviewed_at = now(), review_note = p_note
  where id = p_claim_id and status = 'claimed';

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  perform public.fin_audit('payment_rejected', 'payment_claim', p_claim_id, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_reject_payment_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.fin_reject_payment_claim(uuid, text) to authenticated;

-- Reverses a verified claim's payment. Idempotent on the claim id, so a
-- retried refund click cannot double-refund.
create or replace function public.fin_refund_payment_claim(p_claim_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_claim public.payment_claims%rowtype;
  v_category_code text;
  v_refund_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  select * into v_claim from public.payment_claims where id = p_claim_id for update;
  if v_claim.id is null then
    raise exception 'Claim not found' using errcode = 'P0002';
  end if;
  if v_claim.status <> 'verified' or v_claim.charge_transaction_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_verified');
  end if;

  select c.code into v_category_code
  from public.financial_transactions t join public.financial_categories c on c.id = t.category_id
  where t.id = v_claim.charge_transaction_id;

  v_refund_id := public.fin_record(
    p_kind => 'refund', p_category_code => v_category_code,
    p_idempotency_key => 'payment_claim_refund:' || p_claim_id::text,
    p_amount => v_claim.amount_claimed, p_currency => v_claim.currency,
    p_entity_type => 'payment_claim', p_entity_id => p_claim_id,
    p_subject_user_id => v_claim.user_id, p_description => coalesce(p_reason, 'Refund'),
    p_settles => v_claim.charge_transaction_id
  );

  update public.payment_claims set status = 'refunded', reviewed_by = v_uid, reviewed_at = now(), review_note = p_reason
  where id = p_claim_id;

  perform public.fin_audit('payment_refunded', 'payment_claim', p_claim_id, jsonb_build_object('refund_id', v_refund_id, 'reason', p_reason));
  return jsonb_build_object('ok', true, 'refund_id', v_refund_id);
end;
$$;

revoke all on function public.fin_refund_payment_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.fin_refund_payment_claim(uuid, text) to authenticated;

-- "Payment instructions shown" (§19) — an audit event only, fired when a user
-- opens a bank's accordion in the Pay modal. No table of its own: it carries
-- no state to query later beyond the audit trail itself.
create or replace function public.fin_log_payment_instructions_shown(p_bank_account_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.bank_accounts where id = p_bank_account_id and is_active) then
    return;
  end if;
  perform public.fin_audit('payment_instructions_shown', 'bank_account', p_bank_account_id, '{}'::jsonb);
end;
$$;

revoke all on function public.fin_log_payment_instructions_shown(uuid) from public, anon;
grant execute on function public.fin_log_payment_instructions_shown(uuid) to authenticated;
