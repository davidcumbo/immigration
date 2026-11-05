-- ROLLBACK of the card payments core (20261101130000_payments_core.sql, M1). Run in ONE transaction, only with the
-- owner's go, and only on a database that never took a payment: the guard below refuses otherwise.
--
-- Why a guard. After the first real payment the payment_checkouts row is the only record that links a HandyPay payment to
-- the credits or the plan it bought, and payment_refunds / payment_subscription_periods are the only trace of what was
-- refunded or paid for. Dropping them would erase the proof of money that moved. So once a real payment exists the ONLY
-- rollback is to close card, which is instant and complete for members (nothing in this file is needed for it):
--
--     update public.payment_settings set card_mode = 'off';     -- run as service_role in the Supabase SQL editor
--
-- and, if the whole feature must go, the order of DESIGN-FINAL 9.8: mode off, wait for open checkouts to settle,
-- delete the HandyPay webhook endpoint, THEN redeploy the previous Worker.
--
-- What this script does on a database that never took a payment (every checkout failed or expired, test mode only
-- or none): it restores the three manual functions to the bodies production had before M1 (copied verbatim from the
-- migrations that last defined them), puts back the narrower CHECKs and NOT NULL, removes the columns M1 added, and
-- drops the delete trigger, every payment_ function and the eight tables. It does NOT undo S3
-- (20261101130200_payments_contract_drop_stripe.sql): dropped Stripe columns and tables cannot be brought back, which
-- is why S3 is applied last. It does not touch the Ads migration either.
--
-- Rehearse it first inside BEGIN ... ROLLBACK like any migration: everything below sits between begin and commit, so for the
-- rehearsal change the LAST statement of the file from commit to rollback, run it, and check afterwards that nothing changed.
begin;
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0. The guard: nothing here runs if money, or a trace of it, exists.
-- ---------------------------------------------------------------------------
do $guard$
declare
  v_count bigint;
begin
  if to_regclass('public.payment_checkouts') is null then
    raise exception 'payments rollback: the payment objects are not there (already rolled back, or the migration was never applied)';
  end if;
  select count(*) into v_count from public.payment_checkouts where livemode or status not in ('failed', 'expired');
  if v_count > 0 then
    raise exception 'payments rollback REFUSED: % checkout(s) are live-mode or ended in a status other than failed or expired. After a payment the only rollback is: update public.payment_settings set card_mode = ''off'';', v_count;
  end if;
  select count(*) into v_count from public.payment_refunds;
  if v_count > 0 then
    raise exception 'payments rollback REFUSED: % refund row(s) exist; they are the only trace of money returned', v_count;
  end if;
  select count(*) into v_count from public.payment_subscription_periods;
  if v_count > 0 then
    raise exception 'payments rollback REFUSED: % paid subscription period(s) exist; they are the evidence of what was paid for', v_count;
  end if;
  -- Rows the card flow wrote into the existing tables: the columns and CHECK values about to be removed are their only meaning.
  select count(*) into v_count from public.ai_subscriptions where source = 'card' or provider_subscription_id is not null;
  if v_count > 0 then
    raise exception 'payments rollback REFUSED: % card subscription row(s) exist', v_count;
  end if;
  select count(*) into v_count from public.ai_credit_purchases where checkout_id is not null or provider_session_id is not null or stripe_session_id is null;
  if v_count > 0 then
    raise exception 'payments rollback REFUSED: % card credit purchase(s) exist (or a purchase has no stripe_session_id, which NOT NULL would refuse)', v_count;
  end if;
  select count(*) into v_count from (
    select 1 from public.ai_subscription_requests where status = 'superseded'
    union all
    select 1 from public.ai_credit_purchase_requests where status = 'superseded') s;
  if v_count > 0 then
    raise exception 'payments rollback REFUSED: % manual request(s) were superseded by a card payment', v_count;
  end if;
end
$guard$;

-- ---------------------------------------------------------------------------
-- 1. The three manual functions, as production had them before M1 (without the R4b guard line).
--    CREATE OR REPLACE keeps the ACL; the REVOKE/GRANT lines restate it.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ai_request_subscription(
    p_plan_id UUID,
    p_cycles INT DEFAULT 1,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_plan public.ai_plans%ROWTYPE;
    v_request_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;
    IF v_plan.is_default OR v_plan.price_amount <= 0 THEN
        RAISE EXCEPTION 'Este plano não requer subscrição.' USING ERRCODE = '22023';
    END IF;
    IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.ai_subscription_requests (user_id, plan_id, cycles, note)
    VALUES (v_uid, p_plan_id, p_cycles, nullif(btrim(coalesce(p_note, '')), ''))
    ON CONFLICT (user_id) WHERE status = 'pending'
    DO UPDATE SET plan_id = EXCLUDED.plan_id,
                  cycles = EXCLUDED.cycles,
                  note = EXCLUDED.note,
                  updated_at = now()
    RETURNING id INTO v_request_id;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request_id,
        'plan_code', v_plan.code,
        'plan_name', v_plan.name,
        'price_amount', v_plan.price_amount,
        'currency', v_plan.currency,
        'billing_interval', v_plan.billing_interval,
        'cycles', p_cycles
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_request_subscription(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_request_subscription(UUID, INT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_admin_activate_subscription(
    p_user_id UUID,
    p_plan_id UUID,
    p_cycles INT DEFAULT 1,
    p_request_id UUID DEFAULT NULL,
    p_payment_claim_id UUID DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_plan public.ai_plans%ROWTYPE;
    v_existing public.ai_subscriptions%ROWTYPE;
    v_start TIMESTAMPTZ := now();
    v_end TIMESTAMPTZ;
    v_duration INTERVAL;
    v_sub_id UUID;
    v_new_balance INT;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    -- Cycles are counted in the PLAN's own billing interval: 1 cycle of a quarterly plan is 3
    -- months, not 1 — this is the bug this migration exists to fix.
    v_duration := (p_cycles * public.ai_plan_cycle_months(v_plan.billing_interval)) * INTERVAL '1 month';

    SELECT * INTO v_existing
    FROM public.ai_subscriptions
    WHERE user_id = p_user_id AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.plan_id = p_plan_id AND v_existing.current_period_end > now() THEN
            v_end := v_existing.current_period_end + v_duration;
            UPDATE public.ai_subscriptions
            SET current_period_end = v_end,
                payment_claim_id = COALESCE(p_payment_claim_id, payment_claim_id),
                activated_by = v_uid,
                note = COALESCE(p_note, note)
            WHERE id = v_existing.id
            RETURNING id INTO v_sub_id;
        ELSE
            UPDATE public.ai_subscriptions
            SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid
            WHERE id = v_existing.id;
        END IF;
    END IF;

    IF v_sub_id IS NULL THEN
        v_end := v_start + v_duration;
        INSERT INTO public.ai_subscriptions (
            user_id, plan_id, status, started_at, current_period_start, current_period_end,
            activated_by, payment_claim_id, note
        ) VALUES (
            p_user_id, p_plan_id, 'active', v_start, v_start, v_end, v_uid, p_payment_claim_id, p_note
        )
        RETURNING id INTO v_sub_id;

        UPDATE public.ai_usage_sessions SET expires_at = now()
        WHERE user_id = p_user_id AND expires_at > now();
    END IF;

    IF v_plan.included_credits > 0 THEN
        INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

        UPDATE public.ai_credit_wallets
        SET balance = balance + v_plan.included_credits,
            lifetime_purchased = lifetime_purchased + v_plan.included_credits
        WHERE id = p_user_id
        RETURNING balance INTO v_new_balance;

        INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
        VALUES (p_user_id, 'admin_grant', v_plan.included_credits, v_new_balance,
                'Créditos incluídos no plano ' || v_plan.name, v_uid);
    END IF;

    IF p_request_id IS NOT NULL THEN
        UPDATE public.ai_subscription_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(), subscription_id = v_sub_id, handled_note = p_note
        WHERE id = p_request_id AND status = 'pending';
    ELSE
        UPDATE public.ai_subscription_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(), subscription_id = v_sub_id, handled_note = p_note
        WHERE user_id = p_user_id AND plan_id = p_plan_id AND status = 'pending';
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_activated', 'ai_subscription', v_sub_id);
    PERFORM public.fin_audit('ai_subscription_activated', 'ai_subscription', v_sub_id,
        jsonb_build_object('user_id', p_user_id, 'plan', v_plan.code, 'cycles', p_cycles, 'payment_claim_id', p_payment_claim_id));

    RETURN jsonb_build_object('success', true, 'subscription_id', v_sub_id, 'current_period_end', COALESCE(v_end, now()));
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_activate_subscription(UUID, UUID, INT, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_activate_subscription(UUID, UUID, INT, UUID, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_admin_cancel_subscription(p_user_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sub_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_subscriptions
    SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, note = COALESCE(p_reason, note)
    WHERE user_id = p_user_id AND status = 'active'
    RETURNING id INTO v_sub_id;

    IF v_sub_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'reason', 'no_active_subscription');
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_cancelled', 'ai_subscription', v_sub_id);
    PERFORM public.fin_audit('ai_subscription_cancelled', 'ai_subscription', v_sub_id,
        jsonb_build_object('user_id', p_user_id, 'reason', p_reason));

    RETURN jsonb_build_object('success', true, 'subscription_id', v_sub_id);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_cancel_subscription(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_cancel_subscription(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. The trigger, the columns, the CHECKs and the NOT NULL that M1 changed
-- ---------------------------------------------------------------------------
drop trigger if exists payment_cancel_on_subscription_delete on public.ai_subscriptions;

drop index if exists public.ai_subscriptions_provider_subscription_idx;
alter table public.ai_subscriptions
  drop column if exists provider_subscription_id,
  drop column if exists provider_customer_id,
  drop column if exists provider_period_end,
  drop column if exists provider_checked_at;
-- checkout_id references payment_checkouts, so it goes before the table.
alter table public.ai_credit_purchases
  drop column if exists checkout_id,
  drop column if exists provider_session_id,
  drop column if exists provider_payment_intent,
  drop column if exists reversed_cents;
alter table public.ai_credit_purchases alter column stripe_session_id set not null;

-- The CHECKs M1 widened go back to what they were. They are found by what they constrain, never by their names.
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
    add constraint ai_subscriptions_source_check check (source in ('manual', 'stripe'));

  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.ai_credit_purchase_requests'::regclass and con.contype = 'c' and att.attname = 'status'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.ai_credit_purchase_requests drop constraint %I', v_name);
  end loop;
  alter table public.ai_credit_purchase_requests
    add constraint ai_credit_purchase_requests_status_check check (status in ('pending', 'approved', 'rejected', 'cancelled'));

  for v_name in
    select con.conname from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.ai_subscription_requests'::regclass and con.contype = 'c' and att.attname = 'status'
       and cardinality(con.conkey) = 1
  loop
    execute format('alter table public.ai_subscription_requests drop constraint %I', v_name);
  end loop;
  alter table public.ai_subscription_requests
    add constraint ai_subscription_requests_status_check check (status in ('pending', 'approved', 'rejected', 'cancelled'));
end $$;

-- ---------------------------------------------------------------------------
-- 3. The tables (nothing references them any more) and then every function
-- ---------------------------------------------------------------------------
drop table public.payment_subscription_periods;
drop table public.payment_refunds;
drop table public.payment_tasks;
drop table public.payment_events;
drop table public.payment_checkouts;
drop table public.payment_card_items;
drop table public.payment_provider_state;
drop table public.payment_settings;

-- Enumerated from the catalog, like the ACL suite, so a function added after this file was written goes too. The CHECK
-- helper had to outlive the table that used it, and platform_check_security_code was created by M1 for the staff functions.
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'payment\_%' or p.proname = 'platform_check_security_code')
  loop
    execute format('drop function %s', v_function);
  end loop;
end $$;

commit;

-- ---------------------------------------------------------------------------
-- DISABLE ONLY (keeps every table, closes card at once): run this INSTEAD of the transaction above.
-- ---------------------------------------------------------------------------
-- begin;
-- update public.payment_settings set card_mode = 'off', updated_at = now();
-- commit;
