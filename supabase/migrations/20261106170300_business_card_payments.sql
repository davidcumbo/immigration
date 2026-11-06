-- HIMMIH Business: plans and Panfilo.ai for business credits paid by card, through the platform's card payments
-- (HandyPay, 20261106120000_payments_core.sql), the way HIMMIH Ads deposits are (purpose 'ad_deposit'). Bank transfer
-- stays exactly as it is: no transfer function, table or screen is touched.
--
-- WHAT THIS DOES
--   1. Two purposes, 'business_plan' and 'business_credits', in the two CHECKs that list purposes (payment_settings.
--      card_purposes and payment_checkouts.purpose; their names are read from the catalog, never assumed).
--   2. payment_checkouts.organization_id (nullable; set exactly for the two Business purposes, and then equal to
--      reference_id, a CHECK says so). reference_id of a Business checkout IS the organization: the existing live-row
--      index (user_id, purpose, reference_id) therefore gives one live attempt per member, purpose and organization,
--      and the Ads index is untouched. No foreign key, like ad_account_id (D03): the payment record outlives the row.
--   3. The Business gate, catalogue and begin, NEW functions beside the existing ones (whose signatures and bodies
--      stay as they are, so the HIMMIH and Ads card paths are not touched at all):
--        payment_card_gate_business(purpose, org, code)     internal: the generic gate first (switch, purpose, provider,
--                                                           account age), then business_plan_purchasable /
--                                                           business_credit_purchasable, then the currency;
--        payment_card_catalog_business(purpose, org)        member: one verdict per plan or pack, reasons for admins;
--        payment_begin_business_checkout(purpose, org, code, livemode)  member: the row, at the price read HERE.
--      Plans and packs are keyed by their text `code`; payment_card_gate's p_item_id is a uuid, which is why the Business
--      purposes have their own entry points instead of a second meaning for its arguments.
--   4. payment_apply_session, payment_flag_reversal, payment_finish_refund, payment_admin_set_card and
--      payment_admin_list are restated with explicit branches for every purpose. Before, anything that was not a credit
--      pack or a plan fell into the Ads branch (an `else`); now 'ad_deposit' is named, the two Business purposes have
--      their own branches, and an unknown purpose RAISES. Every other line is payments_core's, unchanged.
--   5. Two internal Business functions take a card payment back, keyed by OUR checkout id (never a provider reference):
--      business_plan_card_reversal and business_credit_card_reversal (cumulative, like ads_record_payment_reversal).
--   6. The Stripe-era Business card functions (business_plan_* / business_credit_* begin, attach, complete, expire and
--      record_reversal) are DROPPED: nothing calls them, and business_*_begin_checkout was still granted to members. Their
--      tables (business_plan_checkouts, business_credit_checkouts) are left as they are: RLS on, no client grant, no
--      writer any more; dropping a table is not reversible and is not needed.
--   7. The switch `business.plans.cardPayments.enabled` is RETIRED: its row is deleted (and kept in the rollback table).
--      The ONE switch for the Business card is payment_settings.card_purposes, which the owner sets in Admin ›
--      Pagamentos together with the master card_mode. The `card` keys that business_plan_status, business_plan_overview,
--      business_admin_plans and business_panfilo_status still return now read a flag that does not exist (false); the
--      pages no longer read them (the card verdict comes from payment_card_catalog_business), and those four functions
--      are not restated here to keep this file to the payment functions.
--
-- HOW A PAYMENT IS DELIVERED (payment_apply_session, after the generic checks: terminal first, the facts recorded, mode,
-- paid, metadata, amount and currency equal to what was frozen):
--   business_plan     business_plan_extend(org, code, name, months, amount, 'card', null, checkout id, null, null): the
--                     period starts where what the organization already has ends; the plan, name, length and price are the
--                     snapshot frozen at the start, never today's catalogue. business_plan_payments.checkout_id is unique:
--                     a replay finds the row completed (terminal) and, should a row ever be reopened by hand, the existing
--                     payment, and never extends twice.
--   business_credits  business_credit_record_purchase(org, pack code, name, credits, amount, 'card', null, checkout id, ...)
--                     with the same guarantees (business_credit_purchases.checkout_id is unique).
--   An organization that no longer exists, a snapshot that is not whole, or a plan code gone from the catalogue sends the
--   row to review; nothing is delivered and the staff are told (the existing review tail; no subscription, nothing bills
--   again).
--
-- REVERSALS (keyed by OUR checkout id; the Business payment row is found by business_*.checkout_id):
--   refund (payment_finish_refund, the cumulative amount refunded so far):
--     full     -> plan: the payment is marked reversed and its time is taken out (business_plan_remove_time);
--                 credits: the purchase is marked reversed and its credits still in the wallet are taken back, unless the
--                 staff chose "keep" (credits_action) when they refunded;
--     partial  -> recorded only (an audit line with the cumulative amount); a later slice that completes the refund
--                 reverses it as above.
--   dispute opened (payment_flag_reversal, the deterministic hold Ads applies by suspending the account): the time or the
--     credits are taken back at once, whatever the amount, so nothing contested can be used while it is contested. A
--     dispute later won is the staff's to restore (business_admin_grant_plan / business_admin_grant_credits), exactly as
--     staff release an Ads hold by hand. dispute closed and refund events only flag the row, as for every purpose.
--   A checkout in review delivered nothing, so a refund of it takes nothing back.
--
-- ORDER: database first (nothing opens: the two purposes are off until the owner switches them on), then the Worker
-- that names the new functions (worker/billing/payments/business.ts), then the Business pages.
--
-- GUARD: nothing changes unless every function this file replaces, and every function its Business branches rely on,
-- is the definition it was written against (or the one this file writes, so the file can be applied twice). The
-- Business ones are checked only where the Business product exists (production, the Business test database); the
-- relocation test database, which has no Business tables, applies this file on top of payments_core to prove the HIMMIH
-- and Ads paths are unchanged. md5(pg_get_functiondef(...)) computed with the migrations of this branch applied in order
-- (payments_core 20261106120000 is the last file that defines the payment ones; the Business ones are 20261106160000 and
-- 160100's):
--   replaced   payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz, boolean)
--                                                                         e74d29eb0230bf97591744ef7593bbd0
--              payment_flag_reversal(uuid, text, text)                    b67a63a435d92d59e4e11f943e879787
--              payment_finish_refund(uuid, text, text)                    30a0a7098bd9d6d00510e9b41cc52370
--              payment_admin_set_card(text, text[], text, integer)        0e321300da73075543175c9ed5308064
--              payment_admin_list(text, text, integer, timestamptz)       840e088df70d1ad13f8b6935dd5e959a
--   relied on  payment_card_gate(text, uuid, uuid)                        1366cd2bedf3b7e1a2dc4f93fa94eace
--              business_plan_extend(uuid, text, text, integer, integer, text, uuid, uuid, text, text)
--                                                                         ea6231f3b8cdb488b4018fde8caaf660
--              business_plan_remove_time(business_plan_payments)          08f738f0a06eecdd1e4dfc870d3e63d7
--              business_plan_purchasable(uuid, text)                      a8d9c8b4ae18b3d9f3d96d13361290cb
--              business_credit_purchasable(uuid, text)                    931d64f73157cb6289cfc65478307909
--              business_credit_record_purchase(uuid, text, text, integer, integer, text, uuid, uuid, text, text)
--                                                                         d835bcb3c5fbbc2689bd06ac2f260418
--              business_ai_move_credits(uuid, integer, text, text, uuid, uuid)
--                                                                         315e04c3ea1aad888fb3d8463f6851f2
--   20261106130000_plan_switch.sql (branch feat/plan-switch, not applied) restates payment_card_gate and
--   payment_apply_session too: whichever of the two is applied second must be rebased on the other first; this guard
--   refuses to run after it, and it must be given the same guard before it runs after this file.
--
-- ROLLBACK (as postgres, in one transaction, after both purposes are switched off in Admin › Pagamentos):
--   update public.payment_settings
--      set card_purposes = array(select x from unnest(card_purposes) x where x not in ('business_plan', 'business_credits'));
--   do $$ declare d jsonb; begin for d in select definition from public.ops_business_card_rollback_20261106170300
--     where signature like 'public.%' loop execute d #>> '{}'; end loop; end $$;
--     -- the five payment functions come back with their grants (CREATE OR REPLACE keeps an ACL); the ten Business ones
--     -- are created again, so their grants are restated:
--   revoke all on function public.business_plan_begin_checkout(uuid, text), public.business_credit_begin_checkout(uuid, text)
--     from public, anon;
--   grant execute on function public.business_plan_begin_checkout(uuid, text), public.business_credit_begin_checkout(uuid, text)
--     to authenticated;
--   revoke all on function public.business_plan_attach_checkout(uuid, text), public.business_plan_complete_checkout(uuid, text, integer, text, text),
--     public.business_plan_expire_checkout(text), public.business_plan_record_reversal(text, integer, text, text),
--     public.business_credit_attach_checkout(uuid, text), public.business_credit_complete_checkout(uuid, text, integer, text, text),
--     public.business_credit_expire_checkout(text), public.business_credit_record_reversal(text, integer, text, text)
--     from public, anon, authenticated;
--   grant execute on function (the same eight) to service_role;
--   insert into public.business_settings select (jsonb_populate_record(null::public.business_settings, definition)).*
--     from public.ops_business_card_rollback_20261106170300 where signature = 'setting:business.plans.cardPayments.enabled';
--   drop function public.payment_begin_business_checkout(text, uuid, text, boolean), public.payment_card_catalog_business(text, uuid),
--     public.payment_card_gate_business(text, uuid, text), public.business_plan_card_reversal(uuid, bigint, text),
--     public.business_credit_card_reversal(uuid, bigint, text, boolean);
--   -- Only while no Business card checkout exists (select count(*) from public.payment_checkouts where purpose in
--   -- ('business_plan', 'business_credits')) = 0; a paid one is a payment record and stays, with this file's schema:
--   alter table public.payment_checkouts drop constraint payment_checkouts_purpose_check,
--     drop constraint payment_checkouts_organization_check, drop column organization_id,
--     add constraint payment_checkouts_purpose_check check (purpose in ('credit_pack', 'ai_plan', 'ad_deposit'));
--   alter table public.payment_settings drop constraint payment_settings_card_purposes_check,
--     add constraint payment_settings_card_purposes_check
--     check (card_purposes <@ array['credit_pack', 'ai_plan', 'ad_deposit']::text[] and array_position(card_purposes, null::text) is null);
--   drop table public.ops_business_card_rollback_20261106170300;
--   delete from supabase_migrations.schema_migrations where version = '20261106170300';
--   WARNING: once any Business card checkout exists, the restored functions route its later webhooks (a refund, a
--   dispute) down the Ads path (ads_complete_deposit / ads_record_payment_reversal with the organization's id): they
--   fail into review and take nothing back. After the first Business card payment, prefer switching the two purposes
--   off over this rollback.
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0. The guard
-- ---------------------------------------------------------------------------
do $guard$
declare
  v_fn record;
  v_found text;
  v_business boolean := to_regclass('public.business_plans') is not null;
begin
  for v_fn in
    select f.signature, f.accepted, f.business
      from (values
        -- replaced: the definition this was written against, then the one this file writes
        ('public.payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz, boolean)',
         array['e74d29eb0230bf97591744ef7593bbd0', '6cb5c1268411bededbe93ab7f43df5f0'], false),
        ('public.payment_flag_reversal(uuid, text, text)', array['b67a63a435d92d59e4e11f943e879787', '62227be22744e96b4f7a90d175b10725'], false),
        ('public.payment_finish_refund(uuid, text, text)', array['30a0a7098bd9d6d00510e9b41cc52370', '62ac364482ea3fb52ebc2b73085bcbaa'], false),
        ('public.payment_admin_set_card(text, text[], text, integer)', array['0e321300da73075543175c9ed5308064', 'b48e989d97faf5e0fe4332535d0e28d0'], false),
        ('public.payment_admin_list(text, text, integer, timestamptz)', array['840e088df70d1ad13f8b6935dd5e959a', '8c84f72f675e43fb6c1642e9f8390e6b'], false),
        -- relied on, not replaced
        ('public.payment_card_gate(text, uuid, uuid)', array['1366cd2bedf3b7e1a2dc4f93fa94eace'], false),
        ('public.business_plan_extend(uuid, text, text, integer, integer, text, uuid, uuid, text, text)', array['ea6231f3b8cdb488b4018fde8caaf660'], true),
        ('public.business_plan_remove_time(public.business_plan_payments)', array['08f738f0a06eecdd1e4dfc870d3e63d7'], true),
        ('public.business_plan_purchasable(uuid, text)', array['a8d9c8b4ae18b3d9f3d96d13361290cb'], true),
        ('public.business_credit_purchasable(uuid, text)', array['931d64f73157cb6289cfc65478307909'], true),
        ('public.business_credit_record_purchase(uuid, text, text, integer, integer, text, uuid, uuid, text, text)', array['d835bcb3c5fbbc2689bd06ac2f260418'], true),
        ('public.business_ai_move_credits(uuid, integer, text, text, uuid, uuid)', array['315e04c3ea1aad888fb3d8463f6851f2'], true)
      ) as f(signature, accepted, business)
  loop
    -- Without the Business product (the relocation test database) its functions cannot be asked for: their argument
    -- types do not exist. The Business branches cannot run there either, and payment_admin_set_card refuses to open them.
    continue when v_fn.business and not v_business;
    v_found := md5(pg_get_functiondef(to_regprocedure(v_fn.signature)));
    if v_found is null or not (v_found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261106170300 was written against (md5 %), refusing to change anything',
        v_fn.signature, coalesce(v_found, 'missing');
    end if;
  end loop;
end
$guard$;

-- What this file replaces or drops, for the rollback above: read by postgres only.
create table if not exists public.ops_business_card_rollback_20261106170300 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.ops_business_card_rollback_20261106170300 enable row level security;
revoke all on public.ops_business_card_rollback_20261106170300 from public, anon, authenticated, service_role;
insert into public.ops_business_card_rollback_20261106170300 (signature, definition)
select f.sig, to_jsonb(pg_get_functiondef(to_regprocedure(f.sig)))
  from (values
    ('public.payment_apply_session(text, text, text, bigint, text, boolean, text, text, text, timestamptz, timestamptz, boolean)'),
    ('public.payment_flag_reversal(uuid, text, text)'),
    ('public.payment_finish_refund(uuid, text, text)'),
    ('public.payment_admin_set_card(text, text[], text, integer)'),
    ('public.payment_admin_list(text, text, integer, timestamptz)'),
    ('public.business_plan_begin_checkout(uuid, text)'),
    ('public.business_plan_attach_checkout(uuid, text)'),
    ('public.business_plan_complete_checkout(uuid, text, integer, text, text)'),
    ('public.business_plan_expire_checkout(text)'),
    ('public.business_plan_record_reversal(text, integer, text, text)'),
    ('public.business_credit_begin_checkout(uuid, text)'),
    ('public.business_credit_attach_checkout(uuid, text)'),
    ('public.business_credit_complete_checkout(uuid, text, integer, text, text)'),
    ('public.business_credit_expire_checkout(text)'),
    ('public.business_credit_record_reversal(text, integer, text, text)')
  ) as f(sig)
 where to_regprocedure(f.sig) is not null
on conflict (signature) do nothing;

-- ---------------------------------------------------------------------------
-- 1. The purposes, and the organization of a Business checkout
-- ---------------------------------------------------------------------------
do $$
declare
  v_name name;
begin
  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.payment_settings'::regclass and con.contype = 'c' and att.attname = 'card_purposes'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.payment_settings drop constraint %I', v_name);
  end loop;
  alter table public.payment_settings add constraint payment_settings_card_purposes_check
    check (card_purposes <@ array['credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits']::text[]
           and array_position(card_purposes, null::text) is null);

  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.payment_checkouts'::regclass and con.contype = 'c' and att.attname = 'purpose'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.payment_checkouts drop constraint %I', v_name);
  end loop;
  alter table public.payment_checkouts add constraint payment_checkouts_purpose_check
    check (purpose in ('credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits'));
end $$;

alter table public.payment_checkouts add column if not exists organization_id uuid;   -- business_plan / business_credits only; no FK on purpose (D03)
alter table public.payment_checkouts drop constraint if exists payment_checkouts_organization_check;
alter table public.payment_checkouts add constraint payment_checkouts_organization_check
  check ((purpose in ('business_plan', 'business_credits')) = (organization_id is not null)
         and (organization_id is null or organization_id = reference_id));
comment on column public.payment_checkouts.organization_id is
  'HIMMIH Business checkouts only (business_plan, business_credits): the organization that pays and receives. It is also the row''s reference_id, so the live-row index allows one live attempt per member, purpose and organization.';

-- ---------------------------------------------------------------------------
-- 2. The retired switch, and the Stripe-era Business card functions
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.business_settings') is not null then
    insert into public.ops_business_card_rollback_20261106170300 (signature, definition)
    select 'setting:' || s.key, to_jsonb(s) from public.business_settings s where s.key = 'business.plans.cardPayments.enabled'
    on conflict (signature) do nothing;
    delete from public.business_settings where key = 'business.plans.cardPayments.enabled';
  end if;
end $$;

drop function if exists public.business_plan_begin_checkout(uuid, text);
drop function if exists public.business_plan_attach_checkout(uuid, text);
drop function if exists public.business_plan_complete_checkout(uuid, text, integer, text, text);
drop function if exists public.business_plan_expire_checkout(text);
drop function if exists public.business_plan_record_reversal(text, integer, text, text);
drop function if exists public.business_credit_begin_checkout(uuid, text);
drop function if exists public.business_credit_attach_checkout(uuid, text);
drop function if exists public.business_credit_complete_checkout(uuid, text, integer, text, text);
drop function if exists public.business_credit_expire_checkout(text);
drop function if exists public.business_credit_record_reversal(text, integer, text, text);

-- ---------------------------------------------------------------------------
-- 3. Taking a Business card payment back (internal: only the payment definers below call them)
-- ---------------------------------------------------------------------------
-- p_total_reversed_minor is the CUMULATIVE amount given back so far (payment_checkouts.reversed_minor after this refund),
-- or the whole amount for a dispute. Safe to call again: a reversed payment answers 'replayed'. 'not_granted' means the
-- checkout never delivered (it went to review), so there is nothing to take back. Business tables are read through SQL
-- statements and `record` variables only, so these definitions compile where the Business product does not exist.
create or replace function public.business_plan_card_reversal(p_checkout_id uuid, p_total_reversed_minor bigint, p_kind text)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_payment record;
begin
  if p_checkout_id is null or p_total_reversed_minor is null or p_total_reversed_minor <= 0
     or p_kind is null or p_kind not in ('refund', 'dispute') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;
  select p.id, p.organization_id, p.amount_cents, p.status into v_payment
    from public.business_plan_payments p where p.checkout_id = p_checkout_id and p.source = 'card' for update;
  if not found then
    return jsonb_build_object('ok', true, 'result', 'not_granted');
  end if;
  if v_payment.status = 'reversed' then
    return jsonb_build_object('ok', true, 'result', 'replayed');
  end if;
  if p_kind = 'refund' and p_total_reversed_minor < v_payment.amount_cents then
    perform public.business_audit('plan.partial_refund', v_payment.organization_id, 'business_plan_payment', v_payment.id,
      jsonb_build_object('refunded_cents', p_total_reversed_minor, 'checkout_id', p_checkout_id), 'system');
    return jsonb_build_object('ok', true, 'result', 'partial');
  end if;
  update public.business_plan_payments
     set status = 'reversed', reversed_at = now(), reversal_kind = p_kind
   where id = v_payment.id;
  perform public.business_plan_remove_time(p) from public.business_plan_payments p where p.id = v_payment.id;
  perform public.business_audit('plan.payment_reversed', v_payment.organization_id, 'business_plan_payment', v_payment.id,
    jsonb_build_object('kind', p_kind, 'checkout_id', p_checkout_id), 'system');
  return jsonb_build_object('ok', true, 'result', 'reversed');
end;
$$;
revoke all on function public.business_plan_card_reversal(uuid, bigint, text) from public, anon, authenticated, service_role;

-- As above for a credit purchase. Only credits still in the wallet come back (what was spent on answers is spent), and
-- none when p_take_back is false (the staff refunded with "keep").
create or replace function public.business_credit_card_reversal(p_checkout_id uuid, p_total_reversed_minor bigint, p_kind text, p_take_back boolean)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_purchase record;
  v_balance integer;
  v_taken integer := 0;
begin
  if p_checkout_id is null or p_total_reversed_minor is null or p_total_reversed_minor <= 0
     or p_kind is null or p_kind not in ('refund', 'dispute') or p_take_back is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;
  select p.id, p.organization_id, p.amount_cents, p.credits, p.status into v_purchase
    from public.business_credit_purchases p where p.checkout_id = p_checkout_id and p.source = 'card' for update;
  if not found then
    return jsonb_build_object('ok', true, 'result', 'not_granted', 'credits_target', 0, 'credits_taken', 0);
  end if;
  if v_purchase.status = 'reversed' then
    return jsonb_build_object('ok', true, 'result', 'replayed', 'credits_target', 0, 'credits_taken', 0);
  end if;
  if p_kind = 'refund' and p_total_reversed_minor < v_purchase.amount_cents then
    perform public.business_audit('panfilo.credits_partial_refund', v_purchase.organization_id, 'business_credit_purchase', v_purchase.id,
      jsonb_build_object('refunded_cents', p_total_reversed_minor, 'checkout_id', p_checkout_id), 'system');
    return jsonb_build_object('ok', true, 'result', 'partial', 'credits_target', 0, 'credits_taken', 0);
  end if;
  update public.business_credit_purchases
     set status = 'reversed', reversed_at = now(), reversal_kind = p_kind
   where id = v_purchase.id;
  if p_take_back and v_purchase.organization_id is not null then
    select w.balance into v_balance from public.business_ai_wallets w where w.organization_id = v_purchase.organization_id for update;
    v_taken := least(coalesce(v_balance, 0), v_purchase.credits);
    if v_taken > 0 then
      perform public.business_ai_move_credits(v_purchase.organization_id, -v_taken, 'reversal',
        'Pagamento de créditos devolvido ou contestado', null, v_purchase.id);
    end if;
  end if;
  perform public.business_audit('panfilo.credits_reversed', v_purchase.organization_id, 'business_credit_purchase', v_purchase.id,
    jsonb_build_object('kind', p_kind, 'credits_taken', v_taken, 'kept', not p_take_back, 'checkout_id', p_checkout_id), 'system');
  return jsonb_build_object('ok', true, 'result', 'reversed',
    'credits_target', case when p_take_back then v_purchase.credits else 0 end, 'credits_taken', v_taken);
end;
$$;
revoke all on function public.business_credit_card_reversal(uuid, bigint, text, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The Business gate, catalogue and begin
-- ---------------------------------------------------------------------------
-- May THIS caller pay THIS plan or pack of THIS organization by card, now? Never raises; `reason` is NULL when open.
--   1-5. The generic gate, payment_card_gate(p_purpose, null, null): signed in, the master switch, the purpose switched on
--        in card_purposes, the provider healthy, the account old enough and confirmed. It has no item step for a Business
--        purpose, so once those pass it stops at its step 7 with 'currency_not_allowed' (no item, so no currency): that
--        answer, and only that one, means "the generic checks passed". Any other answer is its verdict and closes this
--        gate; an open answer is impossible and is treated as a failure too (closed).
--   6.   The item: business_plan_purchasable / business_credit_purchasable (billing.manage in the organization, plans or
--        Panfilo.ai for business open, a verified organization, the plan's or pack's row active), and no bank-transfer
--        request of the same kind still waiting for the organization (it would be paid twice).
--   7.   The currency is one the owner allowed (v1: usd only, D21); the price is whole cents of a two-decimal currency.
create or replace function public.payment_card_gate_business(p_purpose text, p_org_id uuid, p_code text)
returns table (open boolean, reason text, amount_minor bigint, currency text, name_key text, snapshot jsonb)
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_reason text;
  v_generic_open boolean;
  v_generic_reason text;
  v_code text;
  v_name text;
  v_count integer;
  v_price integer;
  v_currency text;
  v_amount bigint;
  v_name_key text;
  v_snapshot jsonb := '{}'::jsonb;
  v_currencies text[];
begin
  <<judge>>
  begin
    if p_purpose is null or p_purpose not in ('business_plan', 'business_credits') then v_reason := 'purpose_off'; exit judge; end if;

    select g.open, g.reason into v_generic_open, v_generic_reason from public.payment_card_gate(p_purpose, null, null) g;
    if v_generic_open is not false or v_generic_reason is distinct from 'currency_not_allowed' then
      v_reason := coalesce(case when v_generic_open is false then v_generic_reason end, 'gate_unexpected'); exit judge;
    end if;

    if p_org_id is null or p_code is null then v_reason := 'item_not_found'; exit judge; end if;
    begin
      if p_purpose = 'business_plan' then
        select x.code, x.name, x.duration_months, x.price_cents, lower(x.currency)
          into v_code, v_name, v_count, v_price, v_currency
          from public.business_plan_purchasable(p_org_id, p_code) x;
      else
        select x.code, x.name, x.credits, x.price_cents, lower(x.currency)
          into v_code, v_name, v_count, v_price, v_currency
          from public.business_credit_purchasable(p_org_id, p_code) x;
      end if;
    exception
      when insufficient_privilege then v_reason := 'forbidden';
      when no_data_found then v_reason := 'not_found';
    end;
    if v_reason is not null then exit judge; end if;
    if v_code is null then v_reason := 'item_not_found'; exit judge; end if;
    if p_purpose = 'business_plan' then
      if exists (select 1 from public.business_plan_requests r where r.organization_id = p_org_id and r.status = 'pending') then
        v_reason := 'transfer_pending'; exit judge;
      end if;
      v_name_key := 'business_plan';
      v_snapshot := jsonb_build_object('code', v_code, 'name', v_name, 'months', v_count);
    else
      if exists (select 1 from public.business_credit_requests r where r.organization_id = p_org_id and r.status = 'pending') then
        v_reason := 'transfer_pending'; exit judge;
      end if;
      v_name_key := 'business_credits';
      v_snapshot := jsonb_build_object('code', v_code, 'name', v_name, 'credits', v_count);
    end if;
    -- price_cents counts hundredths: only a two-decimal currency can be charged from it as it stands.
    if public.payment_minor_units(v_currency) is distinct from 2 then v_reason := 'currency_not_supported'; exit judge; end if;
    if v_price is null or v_price < 1 or v_price > 99999999 then v_reason := 'price_not_representable'; exit judge; end if;
    v_amount := v_price;

    select st.card_currencies into v_currencies from public.payment_settings st where st.id;
    if not coalesce(v_currency = any (v_currencies), false) then v_reason := 'currency_not_allowed'; exit judge; end if;
  end;

  return query select v_reason is null, v_reason,
    case when v_reason is null then v_amount end, v_currency,
    case when v_reason is null then v_name_key end,
    case when v_reason is null then v_snapshot else '{}'::jsonb end;
end;
$$;
revoke all on function public.payment_card_gate_business(text, uuid, text) from public, anon, authenticated, service_role;

-- The Business plan or credits page asks: one verdict per plan or pack on sale (at most 50), from the same gate. While
-- the master switch is closed for the caller the answer is known without the gate (the words of its step 2). Any member
-- can call it straight through PostgREST, so the reasons and the admin flag are stripped HERE (S18).
create or replace function public.payment_card_catalog_business(p_purpose text, p_org_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  v_admin boolean := coalesce(public.is_admin(), false);
  v_items jsonb := '[]'::jsonb;
  v_open boolean := false;
  v_mode text;
  v_closed text;
  r record;
  g record;
begin
  if auth.uid() is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if not coalesce(p_purpose = any (array['business_plan', 'business_credits']), false) or p_org_id is null then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  select s.card_mode into v_mode from public.payment_settings s where s.id;
  v_closed := case when v_mode = 'on' or (v_mode = 'admin' and v_admin) then null
                   when v_mode = 'admin' then 'mode_admin_only' else 'mode_off' end;
  for r in
    select bp.code, bp.sort_order as ord from public.business_plans bp where p_purpose = 'business_plan' and bp.is_active
    union all
    select pk.code, pk.sort_order from public.business_ai_credit_packs pk where p_purpose = 'business_credits' and pk.is_active
    order by ord, code
    limit 50
  loop
    if v_closed is not null then
      v_items := v_items || jsonb_build_array(jsonb_build_object('code', r.code, 'open', false, 'amount_minor', null,
        'currency', null, 'reason', case when v_admin then v_closed end));
      continue;
    end if;
    select * into g from public.payment_card_gate_business(p_purpose, p_org_id, r.code);
    v_open := v_open or coalesce(g.open, false);
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'code', r.code,
      'open', coalesce(g.open, false),
      'amount_minor', g.amount_minor,
      'currency', case when g.open then g.currency end,
      'reason', case when v_admin then g.reason end));
  end loop;
  return jsonb_build_object('open', v_open, 'is_admin', v_admin, 'items', v_items);
end;
$$;
revoke all on function public.payment_card_catalog_business(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_card_catalog_business(text, uuid) to authenticated;

-- Start a Business card payment: the gate, then reuse a payable attempt / ask the Worker to verify an old one / insert a
-- new `creating` row BEFORE HandyPay is called, exactly as payment_begin_checkout does for a pack or a plan. The price,
-- the currency and what is bought are read here, from the catalogue at this instant, and frozen in the row; nothing the
-- browser sends is an amount. The row's reference_id and organization_id are the organization.
create or replace function public.payment_begin_business_checkout(
  p_purpose text,
  p_org_id uuid,
  p_code text,
  p_livemode boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  s public.payment_settings%rowtype;
  g record;
  v_live public.payment_checkouts%rowtype;
  v_id uuid;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if not coalesce(p_purpose = any (array['business_plan', 'business_credits']), false) or p_livemode is null
     or p_org_id is null or p_code is null then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  -- A test-mode checkout is for platform admins only (D23): a test key never reaches the public.
  if p_livemode is not true and not coalesce(public.is_admin(), false) then
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;
  -- The Worker's per-member backstops, repeated where they cannot be bypassed (S18, D44).
  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.purpose = p_purpose and c.created_at > now() - interval '1 hour';
  if v_count > 10 then
    raise exception 'too_many_attempts' using errcode = 'PT400';
  end if;

  select * into g from public.payment_card_gate_business(p_purpose, p_org_id, p_code);
  if g.open is not true then
    -- The reason goes to an admin only: any member can call this function straight through PostgREST (S18).
    if coalesce(public.is_admin(), false) then
      raise exception 'card_unavailable' using errcode = 'PT400', detail = coalesce(g.reason, 'unknown');
    end if;
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;
  select * into s from public.payment_settings st where st.id;

  select * into v_live from public.payment_checkouts c
   where c.user_id = v_uid and c.purpose = p_purpose and c.reference_id = p_org_id and c.status in ('creating', 'open')
     for update;
  if found then
    if v_live.status = 'open' then
      if v_live.checkout_url is not null and v_live.amount_minor = g.amount_minor and v_live.currency = g.currency
         and v_live.livemode = p_livemode and v_live.snapshot = g.snapshot
         and greatest(v_live.created_at, v_live.provider_open_at) > now() - make_interval(mins => s.reuse_minutes) then
        return jsonb_build_object('checkout_id', v_live.id, 'purpose', v_live.purpose, 'amount_minor', v_live.amount_minor,
          'currency', v_live.currency, 'livemode', v_live.livemode, 'name_key', g.name_key, 'snapshot', v_live.snapshot,
          'reused', true, 'checkout_url', v_live.checkout_url);
      end if;
      if v_live.amount_minor is distinct from g.amount_minor or v_live.currency is distinct from g.currency
         or v_live.livemode is distinct from p_livemode or v_live.snapshot is distinct from g.snapshot then
        -- Another plan or pack, or another price, than the session was made with: sending the member to the old page would
        -- sell something else (L1-10). The old session stops being the member's attempt; a late payment still completes
        -- ITS OWN row, with what it froze.
        update public.payment_checkouts set status = 'expired', checkout_url = null where id = v_live.id;
      else
        -- An attempt HandyPay has not confirmed open lately is never abandoned unseen: the Worker reads it once (D22).
        return jsonb_build_object('needs_verify', true, 'checkout_id', v_live.id,
          'provider_session_id', v_live.provider_session_id, 'checkout_url', v_live.checkout_url);
      end if;
    else
      if v_live.created_at > now() - interval '60 seconds' then
        raise exception 'checkout_in_progress' using errcode = 'PT400';
      end if;
      update public.payment_checkouts set status = 'failed', failure_code = 'create_unconfirmed', checkout_url = null
       where id = v_live.id;
    end if;
  end if;

  -- A member holds at most 3 live attempts.
  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.status in ('creating', 'open');
  if v_count >= 3 then
    raise exception 'too_many_attempts' using errcode = 'PT400';
  end if;

  begin
    insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, organization_id, amount_minor, currency, snapshot)
    values (p_purpose, p_livemode, v_uid, p_org_id, p_org_id, g.amount_minor, g.currency, g.snapshot)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'checkout_in_progress' using errcode = 'PT400';
  end;
  return jsonb_build_object('checkout_id', v_id, 'purpose', p_purpose, 'amount_minor', g.amount_minor, 'currency', g.currency,
    'livemode', p_livemode, 'name_key', g.name_key, 'snapshot', g.snapshot, 'reused', false, 'checkout_url', null);
end;
$$;
revoke all on function public.payment_begin_business_checkout(text, uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.payment_begin_business_checkout(text, uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The money function, with a branch per purpose (payments_core's body; the lines marked 170300 are new)
-- ---------------------------------------------------------------------------
create or replace function public.payment_apply_session(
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
  p_period_end timestamptz default null,
  -- False when the session HandyPay returned does not carry OUR order id and purpose in its metadata. A paid session like
  -- that is never delivered, but it must not be dropped quietly either: it goes to review like every other refusal, so the
  -- staff hear of it, the row stops being polled and a plan's subscription is not left billing (L1-4).
  p_metadata_ok boolean default true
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
  v_code text;      -- 170300: a Business plan's or pack's code, name and months or credits, from the snapshot
  v_name text;
  v_units integer;
begin
  -- 1. Nothing the processor supplies may be NULL where we decide on it, and a period must be a real one (4.1).
  if p_provider_session_id is null or p_payment_status is null or p_livemode is null
     or (p_period_end is not null and (p_period_end < timestamptz '2020-01-01' or p_period_end > now() + interval '3 years'))
     or (p_period_start is not null and p_period_start < timestamptz '2020-01-01')
     or (p_period_start is not null and p_period_end is not null and p_period_start >= p_period_end)
     or p_metadata_ok is null then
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
         first_paid_at = case when p_payment_status = 'paid' then coalesce(first_paid_at, now()) else first_paid_at end,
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

    -- 6b. Paid, but the session is not tagged with this order: never delivered, and never forgotten (L1-4).
    if not p_metadata_ok then
      v_review := 'foreign_session'; exit judge;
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
      -- The manual fulfilment (ai_admin_fulfill_credit_purchase, unchanged by R1) locks the REQUEST row and then the wallet.
      -- This path takes them in the same order, requests first, so the two can never wait for each other (L5-1).
      -- R4a: a manual request for the same pack that is still waiting is overtaken by this payment, and says so.
      update public.ai_credit_purchase_requests
         set status = 'superseded', handled_at = now(), handled_note = 'card:' || c.id::text
       where user_id = c.user_id and package_id = c.reference_id and status = 'pending';
      -- S7: staff already granted the same pack by hand after this checkout began: the member now has it twice.
      v_duplicate := exists (
        select 1 from public.ai_credit_purchase_requests r
         where r.user_id = c.user_id and r.package_id = c.reference_id and r.status = 'approved' and r.handled_at >= c.created_at);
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
      perform public.fin_audit('ai_credit_purchase_card', 'ai_credit_purchase', v_purchase_id,
        jsonb_build_object('checkout_id', c.id, 'credits', v_credits, 'amount_minor', c.amount_minor, 'currency', c.currency));

    elsif c.purpose = 'ai_plan' then
      if v_sub is null then
        -- HandyPay says paid but has not told us the subscription yet: the event stays deferred, for a day from the
        -- first time it said "paid" (a session can be paid long after it was created; review is sticky).
        if c.first_paid_at < now() - interval '24 hours' then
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

    elsif c.purpose = 'ad_deposit' then   -- 170300: named, no longer the `else` of every other purpose
      -- ad_deposit: the Ads ledger credits itself under its own lock and key (deposit:<session>).
      v_ads := public.ads_complete_deposit(c.reference_id, p_provider_session_id, p_amount_total, upper(p_currency),
                                           c.provider_payment_intent);
      if coalesce((v_ads ->> 'ok')::boolean, false) is not true then
        v_review := 'ads_' || coalesce(case when v_ads ->> 'reason' ~ '^[a-z_]{1,50}$' then v_ads ->> 'reason' end, 'failed');
        exit judge;
      end if;

    elsif c.purpose in ('business_plan', 'business_credits') then   -- 170300
      -- What the organization bought is the snapshot frozen when the checkout began, never today's catalogue. The
      -- payer may have left the platform since: the organization receives it.
      if c.organization_id is null or not exists (select 1 from public.organizations o where o.id = c.organization_id) then
        v_review := 'organization_gone'; exit judge;
      end if;
      v_code := c.snapshot ->> 'code';
      v_name := c.snapshot ->> 'name';
      v_units := case when c.purpose = 'business_plan'
                        then case when jsonb_typeof(c.snapshot -> 'months') = 'number' and (c.snapshot ->> 'months') ~ '^[0-9]{1,2}$'
                                  then (c.snapshot ->> 'months')::integer end
                        else case when jsonb_typeof(c.snapshot -> 'credits') = 'number' and (c.snapshot ->> 'credits') ~ '^[0-9]{1,8}$'
                                  then (c.snapshot ->> 'credits')::integer end end;
      if v_code is null or v_name is null or coalesce(v_units, 0) <= 0
         or (c.purpose = 'business_plan' and v_units > 36) then
        v_review := 'item_gone'; exit judge;
      end if;
      -- The Business tables hold whole US cents.
      if c.currency is distinct from 'usd' or c.amount_minor > 2147483647 then
        v_review := 'currency_mismatch'; exit judge;
      end if;
      if c.purpose = 'business_plan' then
        if not exists (select 1 from public.business_plans bp where bp.code = v_code) then
          v_review := 'plan_gone'; exit judge;
        end if;
        -- business_plan_payments.checkout_id is unique: a row moved out of `completed` by hand never extends twice.
        if not exists (select 1 from public.business_plan_payments p where p.checkout_id = c.id) then
          perform public.business_plan_extend(c.organization_id, v_code, v_name, v_units, c.amount_minor::integer,
                                              'card', null, c.id, null, null);
        end if;
      else
        if not exists (select 1 from public.business_credit_purchases p where p.checkout_id = c.id) then
          perform public.business_credit_record_purchase(c.organization_id,
            (select pk.code from public.business_ai_credit_packs pk where pk.code = v_code), v_name, v_units,
            c.amount_minor::integer, 'card', null, c.id, null, null);
        end if;
      end if;
      perform public.fin_audit('business_card_payment', 'payment_checkout', c.id,
        jsonb_build_object('purpose', c.purpose, 'organization_id', c.organization_id, 'code', v_code,
                           'amount_minor', c.amount_minor, 'currency', c.currency));

    else   -- 170300: a purpose this function does not know is a bug, never an Ads deposit
      raise exception 'payment_apply_session: unknown purpose %', c.purpose;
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
  if c.purpose = 'ai_plan' then   -- 170300: one branch per purpose
    if v_sub is not null then
      perform public.payment_enqueue_provider_cancel(v_sub, false, 'review_' || v_review);
    end if;
  elsif c.purpose = 'ad_deposit' then
    if v_review in ('incomplete_facts', 'amount_mismatch', 'currency_mismatch') then
      perform public.ads_hold_account(c.reference_id, 'payment_mismatch');
    end if;
  elsif c.purpose in ('credit_pack', 'business_plan', 'business_credits') then
    null;   -- nothing was delivered and nothing bills again
  else
    raise exception 'payment_apply_session: unknown purpose %', c.purpose;
  end if;
  perform public.fin_audit('payment_review', 'payment_checkout', c.id,
    jsonb_build_object('purpose', c.purpose, 'reason', v_review));
  perform public.payment_notify_admins('review', c.id::text, 'Pagamento por cartão por rever',
    'Um pagamento por cartão ficou em revisão (' || v_review || '). Nada foi entregue ao membro.');
  return jsonb_build_object('ok', false, 'reason', 'mismatch', 'review_reason', v_review);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Reversals, with a branch per purpose (payments_core's bodies; the lines marked 170300 are new)
-- ---------------------------------------------------------------------------
create or replace function public.payment_flag_reversal(p_checkout_id uuid, p_kind text, p_provider_ref text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  v_reason text;
  v_ref text;
  v_hold boolean;
  v_business jsonb;   -- 170300
begin
  if p_kind is null or p_kind not in ('refund', 'dispute_opened', 'dispute_closed') then
    raise exception 'invalid_argument' using errcode = 'PT400';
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
    if c.purpose = 'ai_plan' then   -- 170300: one branch per purpose
      if c.provider_subscription_id is not null then
        update public.ai_subscriptions
           set status = 'cancelled', cancelled_at = now(), updated_at = now()
         where provider_subscription_id = c.provider_subscription_id and status = 'active';
        perform public.payment_enqueue_provider_cancel(c.provider_subscription_id, false, 'dispute');
      end if;
    elsif c.purpose = 'ad_deposit' then
      perform public.ads_hold_account(c.reference_id, 'dispute');
    elsif c.purpose = 'business_plan' then
      -- The deterministic hold of a Business payment: the contested time is taken out at once (staff restore it by hand
      -- if the dispute is won).
      v_business := public.business_plan_card_reversal(c.id, c.amount_minor, 'dispute');
    elsif c.purpose = 'business_credits' then
      v_business := public.business_credit_card_reversal(c.id, c.amount_minor, 'dispute', true);
    elsif c.purpose = 'credit_pack' then
      null;   -- the money question is the refund's (payment_finish_refund)
    else
      raise exception 'payment_flag_reversal: unknown purpose %', c.purpose;
    end if;
  end if;
  perform public.fin_audit('payment_reversal_flagged', 'payment_checkout', c.id,
    jsonb_build_object('purpose', c.purpose, 'kind', p_kind, 'provider_ref', v_ref, 'held', v_hold)
    || case when v_business is null then '{}'::jsonb else jsonb_build_object('business', v_business) end);   -- 170300
  perform public.payment_notify_admins('reversal', c.id::text || ':' || p_kind, 'Pagamento por cartão contestado ou reembolsado',
    'O HandyPay indicou um reembolso ou uma disputa (' || p_kind || ') num pagamento por cartão. Vê o painel de pagamentos.');
  return jsonb_build_object('ok', true, 'result', case when v_hold then 'held' else 'flagged' end);
end;
$$;

create or replace function public.payment_finish_refund(p_refund_id uuid, p_outcome text, p_provider_ref text default null) returns jsonb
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
  v_claw_amount bigint;
  v_clawed bigint;
  v_balance integer;
  v_ads jsonb;
  v_status text;
  v_business jsonb;   -- 170300
begin
  if p_outcome is null or p_outcome not in ('succeeded', 'rejected', 'unknown') then
    raise exception 'invalid_argument' using errcode = 'PT400';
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
    raise exception 'invalid_argument' using errcode = 'PT400';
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
        -- The share of the CUMULATIVE refund that earlier slices have not taken yet (a floor per slice would let a series of
        -- small refunds return the whole price and take back nothing, L1-8). A shortfall of an earlier slice is tried again.
        select coalesce(sum(f.amount_minor), 0), coalesce(sum(f.credits_taken_back), 0) into v_claw_amount, v_clawed
          from public.payment_refunds f
         where f.checkout_id = c.id and f.status = 'succeeded' and f.credits_action = 'claw_back_unspent' and f.id <> r.id;
        v_target := greatest((v_purchase.credits_amount::bigint * (v_claw_amount + r.amount_minor) / c.amount_minor - v_clawed)::integer, 0);
        -- Only credits still unspent can come back: the wallet never goes below zero, and the shortfall is audited.
        select w.balance into v_balance from public.ai_credit_wallets w where w.id = v_purchase.user_id for update;
        v_debit := least(coalesce(v_balance, 0), v_target);
        if v_debit > 0 then
          update public.ai_credit_wallets set balance = balance - v_debit where id = v_purchase.user_id
          returning balance into v_balance;
          insert into public.ai_credit_transactions (user_id, type, amount, balance_after, reason, related_purchase_id)
          values (v_purchase.user_id, 'admin_adjustment', -v_debit, v_balance, 'Reembolso por cartão: créditos retirados', v_purchase.id);
          update public.payment_refunds set credits_taken_back = v_debit where id = r.id;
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
  elsif c.purpose = 'ad_deposit' then   -- 170300: named, no longer the `else` of every other purpose
    if c.status <> 'review' then
      -- A `review` row never credited the advertiser (like a pack): taking the refund off the balance would destroy value
      -- that was never added (L1-5). The ledger function refuses an uncredited deposit as well.
      v_ads := public.ads_record_payment_reversal(c.reference_id, v_new_reversed, 'refund', v_ref);
      if coalesce((v_ads ->> 'ok')::boolean, false) is not true then
        -- HandyPay has already paid the money back: the settlement is recorded, the Ads side goes to staff.
        update public.payment_checkouts set review_reason = 'ads_reversal_failed' where id = c.id;
        perform public.payment_notify_admins('ads_reversal', c.id::text, 'Reembolso de depósito de anúncios por registar',
          'O reembolso foi feito no HandyPay mas o saldo de anúncios não foi corrigido. Corrige-o à mão.');
      end if;
    end if;
  elsif c.purpose in ('business_plan', 'business_credits') then   -- 170300
    -- The cumulative refund: a full one takes the time (or the unspent credits, unless staff chose "keep") back, a
    -- partial one is recorded. A `review` row delivered nothing and answers 'not_granted'.
    if c.purpose = 'business_plan' then
      v_business := public.business_plan_card_reversal(c.id, v_new_reversed, 'refund');
    else
      v_business := public.business_credit_card_reversal(c.id, v_new_reversed, 'refund', r.credits_action = 'claw_back_unspent');
      v_target := coalesce((v_business ->> 'credits_target')::integer, 0);
      v_debit := coalesce((v_business ->> 'credits_taken')::integer, 0);
      if v_debit > 0 then
        update public.payment_refunds set credits_taken_back = v_debit where id = r.id;
      end if;
    end if;
    if coalesce((v_business ->> 'ok')::boolean, false) is not true then
      -- HandyPay has already paid the money back: the settlement is recorded, the Business side goes to staff.
      update public.payment_checkouts set review_reason = 'business_reversal_failed' where id = c.id;
      perform public.payment_notify_admins('business_reversal', c.id::text, 'Reembolso do HIMMIH Business por registar',
        'O reembolso foi feito no HandyPay mas o plano ou os créditos da organização não foram corrigidos. Corrige-os à mão.');
    end if;
  else   -- 170300
    raise exception 'payment_finish_refund: unknown purpose %', c.purpose;
  end if;
  perform public.fin_audit('payment_refund_succeeded', 'payment_checkout', c.id,
    jsonb_build_object('refund_id', r.id, 'amount_minor', r.amount_minor, 'credits_action', r.credits_action,
                       'credits_target', v_target, 'credits_taken_back', v_debit, 'credits_shortfall', v_target - v_debit));
  return jsonb_build_object('ok', true, 'state', 'succeeded', 'reversed_minor', v_new_reversed, 'checkout_status', v_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Staff: the switch accepts the Business purposes, the list names the organization (lines marked 170300)
-- ---------------------------------------------------------------------------
create or replace function public.payment_admin_set_card(
  p_mode text,
  p_purposes text[] default null,
  p_code text default null,
  p_min_account_age_hours integer default null
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
  v_purposes text[];
  v_settings jsonb;
begin
  if (select public.is_admin()) is distinct from true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('off', 'admin', 'on')
     or (p_purposes is not null and (array_position(p_purposes, null::text) is not null
                                     or not (p_purposes <@ array['credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits']::text[])))   -- 170300
     or (p_min_account_age_hours is not null and p_min_account_age_hours not between 0 and 720) then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  if p_purposes @> array['ad_deposit']::text[] and to_regprocedure('public.ads_fail_deposit(uuid)') is null then
    raise exception 'invalid_argument' using errcode = 'PT400', detail = 'ads_not_ready';
  end if;
  -- 170300: the Business purposes need the Business functions their payments are delivered and taken back with.
  if p_purposes && array['business_plan', 'business_credits']::text[]
     and (to_regprocedure('public.business_plan_extend(uuid, text, text, integer, integer, text, uuid, uuid, text, text)') is null
          or to_regprocedure('public.business_credit_record_purchase(uuid, text, text, integer, integer, text, uuid, uuid, text, text)') is null) then
    raise exception 'invalid_argument' using errcode = 'PT400', detail = 'business_not_ready';
  end if;
  if p_mode <> 'off' or p_min_account_age_hours is not null then
    v_refusal := public.platform_check_security_code('card_payments', p_code);
    if v_refusal is not null then
      return jsonb_build_object('ok', false, 'reason', v_refusal);
    end if;
  end if;
  v_purposes := (select coalesce(array_agg(distinct x order by x), '{}'::text[]) from unnest(p_purposes) x);

  update public.payment_settings s
     set card_mode = p_mode,
         card_purposes = case when p_purposes is null then s.card_purposes else v_purposes end,
         min_account_age_hours = coalesce(p_min_account_age_hours, s.min_account_age_hours),
         updated_by = v_uid, updated_at = now()
   where s.id;
  select jsonb_build_object('card_mode', s.card_mode, 'card_purposes', to_jsonb(s.card_purposes),
                            'card_currencies', to_jsonb(s.card_currencies), 'min_account_age_hours', s.min_account_age_hours,
                            'updated_at', s.updated_at)
    into v_settings from public.payment_settings s where s.id;
  perform public.worker_log_action('ai_credits', 'payment_card_mode_changed', 'payment_settings', null);
  perform public.fin_audit('payment_card_mode_changed', 'payment_settings', null,
    jsonb_build_object('mode', p_mode, 'purposes', v_settings -> 'card_purposes', 'min_account_age_hours', p_min_account_age_hours));
  return jsonb_build_object('ok', true, 'settings', v_settings);
end;
$$;

create or replace function public.payment_admin_list(
  p_status text default null,
  p_flag text default null,
  p_limit integer default 50,
  p_before timestamptz default null
) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_items jsonb;
  v_more boolean;
  v_next timestamptz;
begin
  if not coalesce(public.is_admin() or public.ai_can_manage() or public.fin_can_view(), false) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if (p_status is not null and p_status not in ('creating', 'open', 'completed', 'expired', 'failed', 'review', 'refunded', 'closed'))
     or (p_flag is not null and p_flag not in ('review', 'superseded', 'unknown_refund')) then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;

  with page as (
    select k.* from public.payment_checkouts k
     where (p_status is null or k.status = p_status)
       and (p_before is null or k.created_at < p_before)
       and (p_flag is null
            or (p_flag = 'review' and (k.status = 'review' or k.review_reason is not null))
            or (p_flag = 'unknown_refund' and exists (select 1 from public.payment_refunds f where f.checkout_id = k.id and f.status = 'unknown'))
            or (p_flag = 'superseded' and (exists (select 1 from public.ai_credit_purchase_requests r
                                                    where r.status = 'superseded' and r.handled_note = 'card:' || k.id::text)
                                           or exists (select 1 from public.ai_subscription_requests r
                                                       where r.status = 'superseded' and r.handled_note = 'card:' || k.id::text))))
     order by k.created_at desc, k.id desc
     limit v_limit + 1
  ), shown as (
    select * from page order by created_at desc, id desc limit v_limit
  ), built as (
    select s.created_at, s.id,
           jsonb_build_object(
             'id', s.id, 'purpose', s.purpose, 'user_id', s.user_id, 'display_name', pr.full_name,
             'summary', case s.purpose
                          when 'credit_pack' then coalesce(s.snapshot ->> 'credits', '?') || ' credits'
                          when 'ai_plan' then (select pl.name || ' (' || pl.billing_interval || ')' from public.ai_plans pl where pl.id = s.reference_id)
                          when 'ad_deposit' then (select a.name from public.ad_accounts a where a.id = s.ad_account_id)   -- 170300: named
                          -- 170300: the organization, then the plan and its months or the pack's credits, as frozen
                          when 'business_plan' then coalesce((select o.name from public.organizations o where o.id = s.organization_id), '?')
                            || ' · ' || coalesce(s.snapshot ->> 'name', s.snapshot ->> 'code', '?') || ' (' || coalesce(s.snapshot ->> 'months', '?') || ' months)'
                          when 'business_credits' then coalesce((select o.name from public.organizations o where o.id = s.organization_id), '?')
                            || ' · ' || coalesce(s.snapshot ->> 'credits', '?') || ' Panfilo.ai credits'
                        end,
             'amount_minor', s.amount_minor, 'currency', s.currency, 'livemode', s.livemode, 'status', s.status,
             'review_reason', s.review_reason, 'failure_code', s.failure_code,
             'last_provider_status', s.last_provider_status, 'last_provider_payment_status', s.last_provider_payment_status,
             'reversed_minor', s.reversed_minor,
             'refund_state', (select f.status from public.payment_refunds f where f.checkout_id = s.id and f.status in ('pending', 'unknown') limit 1),
             'refund_id', (select f.id from public.payment_refunds f where f.checkout_id = s.id and f.status in ('pending', 'unknown') limit 1),
             'superseded_request_id', sup.request_id,
             'has_verified_claim', case when sup.request_id is not null then
                                      exists (select 1 from public.payment_claims pc
                                               where pc.user_id = s.user_id and pc.status = 'verified' and pc.created_at > now() - interval '30 days') end,
             'created_at', s.created_at, 'completed_at', s.completed_at) as j
      from shown s
      left join public.profiles pr on pr.id = s.user_id
      left join lateral (
        select coalesce(
          (select r.id from public.ai_credit_purchase_requests r
            where s.purpose = 'credit_pack' and r.status = 'superseded' and r.handled_note = 'card:' || s.id::text limit 1),
          (select r.id from public.ai_subscription_requests r
            where s.purpose = 'ai_plan' and r.status = 'superseded' and r.handled_note = 'card:' || s.id::text limit 1)) as request_id) sup on true
  )
  select coalesce((select jsonb_agg(b.j order by b.created_at desc, b.id desc) from built b), '[]'::jsonb),
         (select count(*) from page) > v_limit,
         (select min(sh.created_at) from shown sh)
    into v_items, v_more, v_next;
  return jsonb_build_object('items', v_items, 'next_before', case when v_more then v_next end);
end;
$$;
