-- HIMMIH Ads: card deposits through HandyPay, and bank-transfer deposits beside them (WS-E, slice S2).
--
-- WHAT THIS DOES
--   1. ad_payments: the provider becomes 'handypay' and the session id format admits its ids.
--   2. The deposit functions the payments module reaches (it is the only caller, through the payment_*
--      definer functions) are hardened: NULL-safe comparisons, strict attach, a FAILED state, a reversal
--      keyed by OUR payment id instead of a provider reference, and the deterministic dispute hold.
--   3. ads_admin_money gains ONE guard: a card-funded balance is refunded through the payments panel.
--   4. ad_manual_deposits and six RPCs: the advertiser asks for a bank-transfer deposit, staff confirm
--      the amount that ARRIVED. The whole path stays closed until billing.manual_deposits_enabled is true.
--
-- WHAT THIS DOES NOT DO
--   * It does not touch ads_create_account: every Ads account stays EUR (the USD work is a later slice).
--   * It does not touch the existing ledger rows (the staff credits stay as they are).
--   * It refers to no payment_* object: the payments migration calls INTO these functions, late-bound.
--
-- ORDER OF DEPLOY: the database first, then the Worker. The previous Worker answers 503 on the deposit
-- route before it reaches any function changed here.

-- ---------------------------------------------------------------------------
-- 1. ad_payments: provider and session id format
-- ---------------------------------------------------------------------------
-- Constraint names are resolved from the catalogue, never assumed. A row from another provider would make
-- the new check fail half way, so the migration refuses to start instead: production has no deposit yet.

do $$
declare
  v_name text;
begin
  if exists (select 1 from public.ad_payments p where p.provider is distinct from 'handypay') then
    raise exception 'ad_payments holds a row from another provider; migrate it before this migration';
  end if;

  for v_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.ad_payments'::regclass and c.contype = 'c'
      and exists (select 1 from pg_attribute a
                  where a.attrelid = c.conrelid and a.attnum = any (c.conkey) and a.attname in ('provider', 'provider_session_id'))
  loop
    execute format('alter table public.ad_payments drop constraint %I', v_name);
  end loop;
end $$;

alter table public.ad_payments alter column provider set default 'handypay';
alter table public.ad_payments
  add constraint ad_payments_provider_check check (provider in ('handypay')),
  add constraint ad_payments_provider_session_id_check
    check (provider_session_id is null or provider_session_id ~ '^cs_[A-Za-z0-9_-]{6,200}$');

-- ---------------------------------------------------------------------------
-- 2. Settings (none public)
-- ---------------------------------------------------------------------------

insert into public.ads_settings (key, value, is_public, description) values
  ('billing.manual_deposits_enabled', 'false', false, 'Advertisers may ask for a bank-transfer deposit. Staff confirm it after the transfer is verified.'),
  ('billing.manual_deposit_claim_required_cents', '100000', false, 'From this amount a bank-transfer deposit needs a verified bank claim to be confirmed.'),
  ('billing.card_refund_hold_days', '120', false, 'Days a card-funded balance is refunded through the payments panel only.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Card deposit functions (service role only)
-- ---------------------------------------------------------------------------

/**
 * Points the payment at its hosted session. Strict: attaching nothing is an error unless the payment
 * already carries THIS session (a retry), so a lost attach can never look like a success.
 */
create or replace function public.ads_attach_payment_session(p_payment_id uuid, p_session_id text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ad_payments set provider_session_id = p_session_id
  where id = p_payment_id and status = 'PENDING' and provider_session_id is null;
  if not found and not exists (
    select 1 from public.ad_payments p where p.id = p_payment_id and p.provider_session_id is not distinct from p_session_id
      and p_session_id is not null
  ) then
    raise exception 'ads: payment not found or already attached' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.ads_attach_payment_session(uuid, text) from public, anon, authenticated;
grant execute on function public.ads_attach_payment_session(uuid, text) to service_role;

/**
 * Credits a paid deposit. Idempotent: the payment row is locked, a second call sees SUCCEEDED, and the
 * ledger key 'deposit:<session>' makes a duplicate credit impossible even if two calls race.
 * The session, amount and currency the provider reports must equal what was started; a NULL on either
 * side matches nothing (IS DISTINCT FROM), and a NULL argument is refused before any row is read.
 */
create or replace function public.ads_complete_deposit(
  p_payment_id uuid, p_session_id text, p_amount_cents bigint, p_currency text, p_payment_intent text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_p public.ad_payments%rowtype;
  v_post jsonb;
begin
  if p_payment_id is null or p_session_id is null or p_amount_cents is null or p_currency is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;
  select * into v_p from public.ad_payments where id = p_payment_id for update;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  if v_p.status = 'SUCCEEDED' then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;
  if v_p.status <> 'PENDING' and v_p.status <> 'EXPIRED' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;
  if v_p.provider_session_id is distinct from p_session_id
     or v_p.amount_cents is distinct from p_amount_cents
     or v_p.currency is distinct from upper(p_currency) then
    insert into public.ad_moderation_cases (kind, ad_account_id, note)
    values ('BILLING_REVIEW', v_p.ad_account_id, 'Card payment amount/currency/session mismatch for payment ' || v_p.id::text);
    return jsonb_build_object('ok', false, 'reason', 'mismatch');
  end if;

  v_post := public.ads_ledger_post(v_p.ad_account_id, null, 'DEPOSIT', v_p.amount_cents,
    'deposit:' || p_session_id, p_session_id, 'Card deposit');
  update public.ad_payments
     set status = 'SUCCEEDED', provider_payment_intent = p_payment_intent,
         completed_at = now(), ledger_transaction_id = (v_post ->> 'transaction_id')::uuid
   where id = v_p.id;
  perform public.ads_audit('payment.succeeded', v_p.ad_account_id, 'ad_payment', v_p.id,
    jsonb_build_object('amount_cents', v_p.amount_cents), 'system');
  return jsonb_build_object('ok', true, 'replayed', false);
end;
$$;
revoke all on function public.ads_complete_deposit(uuid, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.ads_complete_deposit(uuid, text, bigint, text, text) to service_role;

/** A checkout that never produced a payable session: PENDING -> FAILED so the advertiser can start again. */
create or replace function public.ads_fail_deposit(p_payment_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ad_payments set status = 'FAILED', completed_at = now()
  where id = p_payment_id and status = 'PENDING';
end;
$$;
revoke all on function public.ads_fail_deposit(uuid) from public, anon, authenticated;
grant execute on function public.ads_fail_deposit(uuid) to service_role;

/**
 * Provider-side reversal of a card deposit, keyed by OUR payment id. p_total_reversed_cents is the
 * CUMULATIVE figure the payments module computed, so only the increase since the last call is posted:
 * redelivered or out-of-order calls cannot double-debit. The balance may go negative here (the money may
 * already be spent); running campaigns are paused and staff get a billing case.
 * The old signature took the provider's PaymentIntent; it is dropped so nothing can reach the weaker one.
 */
drop function if exists public.ads_record_payment_reversal(text, bigint, text, text);
create function public.ads_record_payment_reversal(
  p_payment_id uuid, p_total_reversed_cents bigint, p_kind text, p_provider_ref text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_p public.ad_payments%rowtype;
  v_delta bigint;
begin
  if p_payment_id is null or p_total_reversed_cents is null or p_total_reversed_cents <= 0 or p_kind is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;
  if p_kind not in ('refund', 'dispute') then
    raise exception 'ads: invalid reversal kind' using errcode = '22023';
  end if;
  select * into v_p from public.ad_payments where id = p_payment_id for update;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  -- Only a deposit that was credited can be taken back: refunding a card that paid a deposit the ledger refused
  -- (FAILED, still PENDING) would otherwise debit money the advertiser never received.
  if v_p.status not in ('SUCCEEDED', 'DISPUTED', 'REFUNDED') then
    return jsonb_build_object('ok', false, 'reason', 'not_credited');
  end if;
  v_delta := least(p_total_reversed_cents, v_p.amount_cents) - v_p.refunded_cents;
  if v_delta <= 0 then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;

  perform public.ads_ledger_post(v_p.ad_account_id, null, 'REFUND', v_delta,
    'reversal:' || v_p.id::text || ':' || (v_p.refunded_cents + v_delta)::text, p_provider_ref,
    'Provider ' || p_kind, 1, true);
  update public.ad_payments
     set refunded_cents = refunded_cents + v_delta,
         status = case when p_kind = 'dispute' then 'DISPUTED' else 'REFUNDED' end
   where id = v_p.id;

  if (select l.available_cents from public.ad_ledger_accounts l where l.ad_account_id = v_p.ad_account_id) < 0 then
    update public.ad_campaigns set status = 'PAUSED', version = version + 1, updated_at = now()
    where ad_account_id = v_p.ad_account_id and status in ('ACTIVE', 'APPROVED', 'LIMITED');
  end if;
  insert into public.ad_moderation_cases (kind, ad_account_id, note)
  values ('BILLING_REVIEW', v_p.ad_account_id, 'Provider ' || p_kind || ' of ' || v_delta::text || ' cents on payment ' || v_p.id::text);
  perform public.ads_audit('payment.reversed', v_p.ad_account_id, 'ad_payment', v_p.id,
    jsonb_build_object('kind', p_kind, 'amount_cents', v_delta), 'system');
  return jsonb_build_object('ok', true, 'replayed', false, 'reversed_cents', v_delta);
end;
$$;
revoke all on function public.ads_record_payment_reversal(uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function public.ads_record_payment_reversal(uuid, bigint, text, text) to service_role;

/**
 * The deterministic hold when a card deposit is disputed: no human has looked yet, but no new money may
 * be spent on a payment the cardholder is contesting. The account becomes SUSPENDED (the write guard of
 * ads_require then refuses every change except reads), running campaigns are paused and staff get a
 * billing case that names the level to go back to. NO ledger movement: the money question is the
 * reversal's. Staff release the hold with ads_admin_set_account_level. Safe to call twice.
 */
create or replace function public.ads_hold_account(p_payment_id uuid, p_kind text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account_id uuid;
  v_previous text;
  v_note text;
begin
  if p_payment_id is null or p_kind is null or p_kind !~ '^[a-z_]{1,32}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;
  select p.ad_account_id into v_account_id from public.ad_payments p where p.id = p_payment_id;
  if v_account_id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  select a.verification_level into v_previous from public.ad_accounts a where a.id = v_account_id for update;

  v_note := 'Account held after a ' || p_kind || ' on payment ' || p_payment_id::text || '; previous level ' || v_previous;
  -- The second call finds the case it wrote the first time and changes nothing.
  if exists (select 1 from public.ad_moderation_cases k
             where k.ad_account_id = v_account_id and k.kind = 'BILLING_REVIEW' and k.status = 'OPEN'
               and k.note like 'Account held after a ' || p_kind || ' on payment ' || p_payment_id::text || '; previous level %') then
    return jsonb_build_object('ok', true, 'replayed', true, 'previous_level', v_previous);
  end if;

  if v_previous <> 'SUSPENDED' then
    update public.ad_accounts set verification_level = 'SUSPENDED', updated_at = now() where id = v_account_id;
  end if;
  update public.ad_campaigns set status = 'PAUSED', version = version + 1, updated_at = now()
  where ad_account_id = v_account_id and status in ('ACTIVE', 'APPROVED', 'LIMITED');
  insert into public.ad_moderation_cases (kind, ad_account_id, note)
  values ('BILLING_REVIEW', v_account_id, v_note);
  perform public.ads_audit('payment.held', v_account_id, 'ad_payment', p_payment_id,
    jsonb_build_object('kind', p_kind, 'previous_level', v_previous), 'system');
  return jsonb_build_object('ok', true, 'replayed', false, 'previous_level', v_previous);
end;
$$;
revoke all on function public.ads_hold_account(uuid, text) from public, anon, authenticated;
grant execute on function public.ads_hold_account(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. ads_admin_money: one added guard
-- ---------------------------------------------------------------------------
-- Restated from 20260924120200 with a single addition. A card-funded balance goes back to the card through
-- the payments panel, not as a staff REFUND that the cardholder could ALSO get from the bank.

create or replace function public.ads_admin_money(
  p_account_id uuid, p_type text, p_direction integer, p_amount_cents bigint, p_reason text, p_idempotency_key text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_post jsonb;
begin
  perform public.ads_admin_require(true);
  if p_type not in ('CREDIT', 'ADJUSTMENT', 'REFUND') then
    raise exception 'ads: invalid operation' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 10000000 then
    raise exception 'ads: amount out of range' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 or char_length(p_reason) > 500 then
    raise exception 'ads: a reason is required' using errcode = '22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'ads: invalid idempotency key' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_accounts a where a.id = p_account_id) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  -- Card-funded and not yet fully reversed: a payment whose reversal is still possible at the provider.
  if p_type = 'REFUND' and exists (
    select 1 from public.ad_payments p
    where p.ad_account_id = p_account_id
      and p.status in ('SUCCEEDED', 'DISPUTED', 'REFUNDED')
      and p.refunded_cents < p.amount_cents
      and coalesce(p.completed_at, p.created_at) > now() - make_interval(days => public.ads_setting_int('billing.card_refund_hold_days', 120)::integer)
  ) then
    raise exception 'ads: refund of a card-funded balance goes through the payments panel' using errcode = '22023';
  end if;

  v_post := public.ads_ledger_post(p_account_id, null, p_type, p_amount_cents, 'staff:' || p_idempotency_key,
    null, btrim(p_reason), case when p_type = 'ADJUSTMENT' then coalesce(p_direction, 1) else 1 end);
  if not (v_post ->> 'replayed')::boolean then
    perform public.ads_audit('billing.' || lower(p_type), p_account_id, 'ad_ledger_entry', (v_post ->> 'transaction_id')::uuid,
      jsonb_build_object('amount_cents', p_amount_cents, 'direction', coalesce(p_direction, 1)), 'staff');
  end if;
  return v_post;
end;
$$;
revoke all on function public.ads_admin_money(uuid, text, integer, bigint, text, text) from public, anon;
grant execute on function public.ads_admin_money(uuid, text, integer, bigint, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Bank-transfer deposits
-- ---------------------------------------------------------------------------
-- The advertiser asks, transfers the money quoting the reference, and staff confirm what ARRIVED. The
-- ledger is credited with the received amount, never the requested one. Nothing reaches this table except
-- the RPCs below: RLS is on, no policy, no client grant.

create table if not exists public.ad_manual_deposits (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete restrict,
  -- The text the advertiser writes on the transfer.
  reference text not null unique check (reference ~ '^HADS-[0-9A-F]{8}$'),
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'PENDING' check (status in ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED')),
  note text check (note is null or char_length(note) <= 500),
  requested_by uuid not null references auth.users(id) on delete restrict,
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  handled_note text check (handled_note is null or char_length(handled_note) <= 500),
  -- What staff verified at the bank: never above the request, in the account's currency.
  received_cents bigint check (received_cents is null or (received_cents > 0 and received_cents <= amount_cents)),
  received_currency text check (received_currency is null or received_currency ~ '^[A-Z]{3}$'),
  payer_reference text check (payer_reference is null or char_length(payer_reference) <= 200),
  -- The verified bank claim. No foreign key: payment_claims lives in the platform schema, not in the Ads shim;
  -- the confirm function validates it when the table exists.
  payment_claim_id uuid,
  ledger_transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ad_manual_deposits_claim_idx on public.ad_manual_deposits (payment_claim_id) where payment_claim_id is not null;
create index if not exists ad_manual_deposits_account_idx on public.ad_manual_deposits (ad_account_id, created_at desc);
create index if not exists ad_manual_deposits_pending_idx on public.ad_manual_deposits (created_at) where status = 'PENDING';
create index if not exists ad_manual_deposits_requester_idx on public.ad_manual_deposits (requested_by);
create index if not exists ad_manual_deposits_handler_idx on public.ad_manual_deposits (handled_by) where handled_by is not null;

alter table public.ad_manual_deposits enable row level security;
revoke all on public.ad_manual_deposits from public, anon, authenticated, service_role;
grant select, insert, update on public.ad_manual_deposits to service_role;

/** The advertiser asks for a bank-transfer deposit. Closed until staff turn billing.manual_deposits_enabled on. */
create or replace function public.ads_request_manual_deposit(p_account_id uuid, p_amount_cents bigint, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account public.ad_accounts%rowtype;
  v_min bigint := public.ads_setting_int('billing.min_deposit_cents', 2000);
  v_max bigint := public.ads_setting_int('billing.max_deposit_cents', 1000000);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.ad_manual_deposits%rowtype;
  v_attempt integer := 0;
begin
  perform public.ads_require(p_account_id, 'billing.write');
  if not public.ads_flag('billing.manual_deposits_enabled') then
    raise exception 'ads: bank transfers are not available yet' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents < v_min or p_amount_cents > v_max then
    raise exception 'ads: deposits must be between % and % cents', v_min, v_max using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'ads: note is too long' using errcode = '22023';
  end if;
  -- The account row serialises two requests of the same account, so the cap below cannot be raced past.
  select * into v_account from public.ad_accounts a where a.id = p_account_id for update;
  if (select count(*) from public.ad_manual_deposits d where d.ad_account_id = p_account_id and d.status = 'PENDING') >= 3 then
    raise exception 'ads: too many pending bank transfer requests' using errcode = '54000';
  end if;

  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.ad_manual_deposits (ad_account_id, reference, amount_cents, currency, note, requested_by)
      values (p_account_id, 'HADS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
              p_amount_cents, v_account.currency, v_note, auth.uid())
      returning * into v_row;
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then raise; end if;
    end;
  end loop;

  perform public.ads_audit('manual_deposit.requested', p_account_id, 'ad_manual_deposit', v_row.id,
    jsonb_build_object('amount_cents', p_amount_cents, 'reference', v_row.reference));
  return jsonb_build_object('id', v_row.id, 'reference', v_row.reference, 'amount_cents', v_row.amount_cents,
    'currency', v_row.currency, 'status', v_row.status);
end;
$$;
revoke all on function public.ads_request_manual_deposit(uuid, bigint, text) from public, anon;
grant execute on function public.ads_request_manual_deposit(uuid, bigint, text) to authenticated;

/** The advertiser withdraws a request that staff have not handled. */
create or replace function public.ads_cancel_manual_deposit(p_deposit_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.ad_manual_deposits%rowtype;
begin
  select * into v_row from public.ad_manual_deposits d where d.id = p_deposit_id for update;
  if v_row.id is null then
    raise exception 'ads: bank transfer request not found' using errcode = 'P0002';
  end if;
  perform public.ads_require(v_row.ad_account_id, 'billing.write');
  if v_row.status <> 'PENDING' then
    raise exception 'ads: bank transfer request already handled' using errcode = '22023';
  end if;
  update public.ad_manual_deposits set status = 'CANCELLED', handled_by = auth.uid(), handled_at = now(), updated_at = now()
  where id = v_row.id;
  perform public.ads_audit('manual_deposit.cancelled', v_row.ad_account_id, 'ad_manual_deposit', v_row.id,
    jsonb_build_object('reference', v_row.reference));
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_cancel_manual_deposit(uuid) from public, anon;
grant execute on function public.ads_cancel_manual_deposit(uuid) to authenticated;

/** The account's last 25 requests, newest first, without any internal column. */
create or replace function public.ads_list_manual_deposits(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'billing.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'reference', d.reference, 'amount_cents', d.amount_cents,
                                        'currency', d.currency, 'status', d.status, 'created_at', d.created_at)
                     order by d.created_at desc)
    from (select * from public.ad_manual_deposits x where x.ad_account_id = p_account_id order by x.created_at desc limit 25) d
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_list_manual_deposits(uuid) from public, anon;
grant execute on function public.ads_list_manual_deposits(uuid) to authenticated;

/** Staff queue: requests by status with the account and the requester, and the pending count for the admin badge. */
create or replace function public.ads_admin_list_manual_deposits(p_status text default 'PENDING', p_limit integer default 50)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform public.ads_admin_require(false);
  if p_status is null or p_status not in ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED') then
    raise exception 'ads: invalid status filter' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'reference', d.reference, 'amount_cents', d.amount_cents, 'currency', d.currency, 'status', d.status,
        'created_at', d.created_at, 'account_name', a.name, 'requester_name', pr.full_name,
        'received_cents', d.received_cents, 'payment_claim_id', d.payment_claim_id) order by d.created_at)
      from (select * from public.ad_manual_deposits x where x.status = p_status order by x.created_at limit v_limit) d
      join public.ad_accounts a on a.id = d.ad_account_id
      left join public.profiles pr on pr.id = d.requested_by
    ), '[]'::jsonb),
    'pending_total', (select count(*) from public.ad_manual_deposits d where d.status = 'PENDING')
  );
end;
$$;
revoke all on function public.ads_admin_list_manual_deposits(text, integer) from public, anon;
grant execute on function public.ads_admin_list_manual_deposits(text, integer) to authenticated;

/**
 * Staff confirm a request after the transfer is verified at the bank. They enter what ARRIVED: the ledger
 * is credited with that, never with the requested amount. The currency must be the account's, the amount
 * cannot exceed the request, and from billing.manual_deposit_claim_required_cents upwards a verified bank
 * claim of the same member is mandatory (a claim backs one deposit only). Idempotent on the deposit id.
 */
create or replace function public.ads_admin_confirm_manual_deposit(
  p_deposit_id uuid, p_idempotency_key text, p_received_cents bigint, p_received_currency text,
  p_payer_reference text, p_payment_claim_id uuid default null, p_note text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.ad_manual_deposits%rowtype;
  v_threshold bigint := public.ads_setting_int('billing.manual_deposit_claim_required_cents', 100000);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payer text := nullif(btrim(coalesce(p_payer_reference, '')), '');
  v_claim_ok boolean;
  v_post jsonb;
begin
  perform public.ads_admin_require(true);
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'ads: invalid idempotency key' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'ads: note is too long' using errcode = '22023';
  end if;
  select * into v_row from public.ad_manual_deposits d where d.id = p_deposit_id for update;
  if v_row.id is null then
    raise exception 'ads: bank transfer request not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'CONFIRMED' then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;
  if v_row.status <> 'PENDING' then
    raise exception 'ads: bank transfer request already handled' using errcode = '22023';
  end if;
  if p_received_cents is null or p_received_cents <= 0 or p_received_cents > v_row.amount_cents
     or p_received_currency is null or upper(p_received_currency) is distinct from v_row.currency then
    raise exception 'ads: the received amount does not match the request' using errcode = '22023';
  end if;

  if p_payment_claim_id is null and p_received_cents >= v_threshold then
    raise exception 'ads: a verified bank claim is required for this amount' using errcode = '22023';
  end if;
  if p_payment_claim_id is not null then
    if exists (select 1 from public.ad_manual_deposits d where d.payment_claim_id = p_payment_claim_id and d.id <> v_row.id) then
      raise exception 'ads: a verified bank claim is required for this amount' using errcode = '22023';
    end if;
    -- payment_claims belongs to the platform schema; where it exists the claim must be verified, the
    -- requester's own, and for exactly the money that arrived.
    if to_regclass('public.payment_claims') is not null then
      execute 'select exists (select 1 from public.payment_claims c where c.id = $1 and c.status = ''verified'' and c.user_id = $2 '
              'and upper(c.currency) = $3 and round(c.amount_claimed * 100) = $4)'
        into v_claim_ok using p_payment_claim_id, v_row.requested_by, v_row.currency, p_received_cents;
      if not coalesce(v_claim_ok, false) then
        raise exception 'ads: a verified bank claim is required for this amount' using errcode = '22023';
      end if;
    end if;
  end if;

  v_post := public.ads_ledger_post(v_row.ad_account_id, null, 'DEPOSIT', p_received_cents,
    'manual-deposit:' || v_row.id::text, v_row.reference, 'Bank transfer deposit', 1);
  update public.ad_manual_deposits
     set status = 'CONFIRMED', received_cents = p_received_cents, received_currency = upper(p_received_currency),
         payer_reference = v_payer, payment_claim_id = p_payment_claim_id,
         ledger_transaction_id = (v_post ->> 'transaction_id')::uuid,
         handled_by = auth.uid(), handled_at = now(), handled_note = v_note, updated_at = now()
   where id = v_row.id;
  perform public.ads_audit('manual_deposit.confirmed', v_row.ad_account_id, 'ad_manual_deposit', v_row.id,
    jsonb_build_object('requested_cents', v_row.amount_cents, 'received_cents', p_received_cents, 'reference', v_row.reference), 'staff');
  return jsonb_build_object('ok', true, 'replayed', false);
end;
$$;
revoke all on function public.ads_admin_confirm_manual_deposit(uuid, text, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.ads_admin_confirm_manual_deposit(uuid, text, bigint, text, text, uuid, text) to authenticated;

/** Staff turn a request down with a reason the advertiser can read. */
create or replace function public.ads_admin_reject_manual_deposit(p_deposit_id uuid, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.ad_manual_deposits%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform public.ads_admin_require(true);
  if char_length(v_note) < 5 or char_length(v_note) > 500 then
    raise exception 'ads: explain the rejection to the advertiser' using errcode = '22023';
  end if;
  select * into v_row from public.ad_manual_deposits d where d.id = p_deposit_id for update;
  if v_row.id is null then
    raise exception 'ads: bank transfer request not found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'PENDING' then
    raise exception 'ads: bank transfer request already handled' using errcode = '22023';
  end if;
  update public.ad_manual_deposits
     set status = 'REJECTED', handled_by = auth.uid(), handled_at = now(), handled_note = v_note, updated_at = now()
   where id = v_row.id;
  perform public.ads_audit('manual_deposit.rejected', v_row.ad_account_id, 'ad_manual_deposit', v_row.id,
    jsonb_build_object('reference', v_row.reference), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_admin_reject_manual_deposit(uuid, text) from public, anon;
grant execute on function public.ads_admin_reject_manual_deposit(uuid, text) to authenticated;
