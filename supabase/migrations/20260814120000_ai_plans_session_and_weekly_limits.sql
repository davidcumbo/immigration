-- Migration: AI plans with session + weekly limits (Claude-Code-style usage model)
-- Created At: 2026-08-14
-- Description: turns the pay-as-you-go AI credits system (20260726000000_ai_credits_system.sql)
-- into a subscription model shaped exactly like Claude Code's:
--
--   * a monthly PLAN gives an allowance per rolling SESSION (a 5-hour window that opens on the
--     first AI action and closes 5h later) and per WEEK (a rolling 7-day window anchored on the
--     subscription's period start), plus a separate, smaller weekly allowance for the expensive
--     model (the "advanced" features — Gemini generation/vision — the analogue of Claude's
--     separate weekly Opus limit);
--   * when an allowance is exhausted the user is NOT cut off if they hold purchased credits:
--     usage silently falls through to the existing ai_credit_wallets balance (Claude Code's
--     "extra usage" purchase), and only when both are empty is the call refused;
--   * every refusal carries WHICH limit was hit and WHEN it resets, so the chat UI can render
--     the same kind of "limite atingido · repõe às 14:32" notice Claude Code shows.
--
-- Money: plans are paid MANUALLY (bank transfer), not by card. Choosing a plan writes an
-- ai_subscription_requests row and opens the support conversation; staff then activate payment
-- assistance (payment_assistance_sessions, 20260813130000) so the IBAN appears, verify the
-- payment claim through the existing immutable ledger, and finally call
-- ai_admin_activate_subscription(). Nothing in this file can create money by itself.
--
-- No pg_cron anywhere: subscription expiry is evaluated lazily inside the RPCs (an every-minute
-- cron job took the whole site down once on this free-tier instance — never again).
--
-- Security conventions repeated from the ai_credits migration, all deliberate:
--   * Supabase's ALTER DEFAULT PRIVILEGES grants ALL on new public tables to anon+authenticated,
--     so every table below is REVOKEd first and then granted SELECT only — all writes go through
--     SECURITY DEFINER RPCs with the authorization re-checked inside the function body.
--   * search_path is pinned on every function; row locks (FOR UPDATE) guard every counter.

-- ====================================================================
-- 0. FEATURE CLASSIFICATION
-- ====================================================================
-- Which AI features count against the *advanced* weekly allowance. Admin-tunable like the cost
-- itself, rather than hardcoding the feature names in the RPC below.
ALTER TABLE public.ai_credit_costs
    ADD COLUMN IF NOT EXISTS is_advanced BOOLEAN NOT NULL DEFAULT false;

UPDATE public.ai_credit_costs SET is_advanced = true
    WHERE feature_key IN ('gemini_generate', 'gemini_vision') AND is_advanced = false;

-- ====================================================================
-- 1. TABLES
-- ====================================================================

-- 1.1 The plans themselves. Limits are expressed in the same "units" as ai_credit_costs
-- (glm_chat = 1, gemini_* = 10), so one price list drives both the plan allowances and the
-- pay-as-you-go credit spend — there is never a second, divergent notion of cost.
CREATE TABLE IF NOT EXISTS public.ai_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]{2,32}$'),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) >= 2),
    description_pt TEXT,
    description_en TEXT,
    price_amount NUMERIC(20, 4) NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
    currency TEXT NOT NULL DEFAULT 'EUR' REFERENCES public.financial_currencies(code),
    billing_interval TEXT NOT NULL DEFAULT 'monthly'
        CHECK (billing_interval IN ('monthly', 'quarterly', 'semiannual', 'annual')),
    -- The rolling session window, in hours. 5 = Claude Code's session block.
    session_window_hours INT NOT NULL DEFAULT 5 CHECK (session_window_hours BETWEEN 1 AND 24),
    session_limit INT NOT NULL DEFAULT 0 CHECK (session_limit >= 0),
    weekly_limit INT NOT NULL DEFAULT 0 CHECK (weekly_limit >= 0),
    weekly_advanced_limit INT NOT NULL DEFAULT 0 CHECK (weekly_advanced_limit >= 0),
    -- Credits handed to the wallet each time the plan is activated/renewed (0 = none).
    included_credits INT NOT NULL DEFAULT 0 CHECK (included_credits >= 0),
    -- The fallback plan applied to everyone without an active subscription.
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INT NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Exactly one free/fallback plan can exist at a time.
CREATE UNIQUE INDEX IF NOT EXISTS ai_plans_single_default_idx
    ON public.ai_plans ((is_default)) WHERE is_default;

-- 1.2 Who is on which plan, and until when. current_period_end is the single source of truth
-- for "is this still valid" — checked lazily on every read/consume, never by a cron job.
CREATE TABLE IF NOT EXISTS public.ai_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.ai_plans(id),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
    current_period_end TIMESTAMPTZ NOT NULL,
    activated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    payment_claim_id UUID REFERENCES public.payment_claims(id) ON DELETE SET NULL,
    note TEXT,
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_subscriptions_one_active_per_user_idx
    ON public.ai_subscriptions (user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS ai_subscriptions_user_idx ON public.ai_subscriptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_subscriptions_period_end_idx ON public.ai_subscriptions (current_period_end) WHERE status = 'active';

-- 1.3 "I want this plan" — created when the user presses Subscrever, which is also what sends
-- them into the support conversation. It carries no money: staff read it, agree the payment in
-- chat, and only then activate the subscription.
CREATE TABLE IF NOT EXISTS public.ai_subscription_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.ai_plans(id) ON DELETE CASCADE,
    months INT NOT NULL DEFAULT 1 CHECK (months BETWEEN 1 AND 24),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    note TEXT,
    handled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    handled_at TIMESTAMPTZ,
    handled_note TEXT,
    subscription_id UUID REFERENCES public.ai_subscriptions(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_subscription_requests_one_pending_idx
    ON public.ai_subscription_requests (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ai_subscription_requests_status_idx
    ON public.ai_subscription_requests (status, created_at DESC);

-- 1.4 The rolling session block. One open row per user at a time; a new one opens on the first
-- action after the previous expired — exactly Claude Code's "your 5-hour session started at X".
CREATE TABLE IF NOT EXISTS public.ai_usage_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES public.ai_plans(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    units_used INT NOT NULL DEFAULT 0 CHECK (units_used >= 0),
    advanced_units_used INT NOT NULL DEFAULT 0 CHECK (advanced_units_used >= 0)
);

CREATE INDEX IF NOT EXISTS ai_usage_sessions_user_open_idx
    ON public.ai_usage_sessions (user_id, expires_at DESC);

-- 1.5 The weekly bucket. week_start is derived, not stored per-event: it is the subscription's
-- period start (or the wallet's creation date for free users) advanced in whole 7-day steps, so
-- the reset instant is stable and predictable for the user.
CREATE TABLE IF NOT EXISTS public.ai_usage_weeks (
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    week_start TIMESTAMPTZ NOT NULL,
    week_end TIMESTAMPTZ NOT NULL,
    units_used INT NOT NULL DEFAULT 0 CHECK (units_used >= 0),
    advanced_units_used INT NOT NULL DEFAULT 0 CHECK (advanced_units_used >= 0),
    PRIMARY KEY (user_id, week_start)
);

-- 1.6 Per-call usage record. Plan-covered calls never touch the credit ledger, so without this
-- table plan usage would be invisible; credit-covered calls also land here, cross-referenced to
-- their immutable ai_credit_transactions row.
CREATE TABLE IF NOT EXISTS public.ai_usage_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    feature TEXT NOT NULL,
    units INT NOT NULL CHECK (units > 0),
    is_advanced BOOLEAN NOT NULL DEFAULT false,
    source TEXT NOT NULL CHECK (source IN ('plan', 'credits')),
    plan_id UUID REFERENCES public.ai_plans(id) ON DELETE SET NULL,
    session_id UUID REFERENCES public.ai_usage_sessions(id) ON DELETE SET NULL,
    week_start TIMESTAMPTZ,
    credit_transaction_id UUID REFERENCES public.ai_credit_transactions(id) ON DELETE SET NULL,
    refunded_at TIMESTAMPTZ,
    refund_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_usage_events_user_created_idx ON public.ai_usage_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_usage_events_feature_idx ON public.ai_usage_events (feature);

-- ====================================================================
-- 2. TIMESTAMP TRIGGERS
-- ====================================================================
DROP TRIGGER IF EXISTS set_updated_at_ai_plans ON public.ai_plans;
CREATE TRIGGER set_updated_at_ai_plans
    BEFORE UPDATE ON public.ai_plans
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

DROP TRIGGER IF EXISTS set_updated_at_ai_subscriptions ON public.ai_subscriptions;
CREATE TRIGGER set_updated_at_ai_subscriptions
    BEFORE UPDATE ON public.ai_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

DROP TRIGGER IF EXISTS set_updated_at_ai_subscription_requests ON public.ai_subscription_requests;
CREATE TRIGGER set_updated_at_ai_subscription_requests
    BEFORE UPDATE ON public.ai_subscription_requests
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

-- ====================================================================
-- 3. AUTHORIZATION HELPER
-- ====================================================================
-- Plans/subscriptions are managed from Admin > Créditos, which is already gated by the
-- 'ai_credits' worker permission — so a worker holding it manages plans exactly like an admin,
-- and nobody else can.
CREATE OR REPLACE FUNCTION public.ai_can_manage()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT public.is_admin() OR public.worker_has_permission('ai_credits');
$$;

REVOKE ALL ON FUNCTION public.ai_can_manage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_can_manage() TO authenticated;

-- ====================================================================
-- 4. USAGE STATE (read-only — never mutates, safe to poll from the UI)
-- ====================================================================
-- Returns everything the chat/credits UI needs to render Claude-Code-style warnings: the plan in
-- force, how much of the session/week/advanced allowances is spent, and the exact reset instants.
CREATE OR REPLACE FUNCTION public.ai_usage_state(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_plan public.ai_plans%ROWTYPE;
    v_sub public.ai_subscriptions%ROWTYPE;
    v_session public.ai_usage_sessions%ROWTYPE;
    v_week public.ai_usage_weeks%ROWTYPE;
    v_anchor TIMESTAMPTZ;
    v_week_start TIMESTAMPTZ;
    v_week_end TIMESTAMPTZ;
    v_session_resets TIMESTAMPTZ;
    v_balance INT;
    v_request JSONB;
BEGIN
    SELECT * INTO v_sub
    FROM public.ai_subscriptions
    WHERE user_id = p_user_id AND status = 'active' AND current_period_end > now();

    IF FOUND THEN
        SELECT * INTO v_plan FROM public.ai_plans WHERE id = v_sub.plan_id;
    END IF;

    IF v_plan.id IS NULL THEN
        SELECT * INTO v_plan FROM public.ai_plans WHERE is_default AND is_active;
    END IF;

    -- Week anchor: the subscription period start, or (for free users) the wallet's creation
    -- date, so the weekly reset lands on a fixed weekday/hour instead of drifting.
    v_anchor := COALESCE(
        v_sub.current_period_start,
        (SELECT created_at FROM public.ai_credit_wallets WHERE id = p_user_id),
        now()
    );
    v_week_start := v_anchor + (floor(EXTRACT(EPOCH FROM (now() - v_anchor)) / 604800) * INTERVAL '7 days');
    v_week_end := v_week_start + INTERVAL '7 days';

    SELECT * INTO v_session
    FROM public.ai_usage_sessions
    WHERE user_id = p_user_id AND expires_at > now()
    ORDER BY started_at DESC
    LIMIT 1;

    -- No open block yet: the next action opens one, so the "reset" shown is a full window ahead.
    v_session_resets := COALESCE(v_session.expires_at, now() + make_interval(hours => COALESCE(v_plan.session_window_hours, 5)));

    SELECT * INTO v_week
    FROM public.ai_usage_weeks
    WHERE user_id = p_user_id AND week_start = v_week_start;

    SELECT balance INTO v_balance FROM public.ai_credit_wallets WHERE id = p_user_id;

    SELECT to_jsonb(r) - 'user_id' INTO v_request
    FROM (
        SELECT req.id, req.plan_id, req.months, req.status, req.created_at, p.code AS plan_code, p.name AS plan_name
        FROM public.ai_subscription_requests req
        JOIN public.ai_plans p ON p.id = req.plan_id
        WHERE req.user_id = p_user_id AND req.status = 'pending'
        LIMIT 1
    ) r;

    RETURN jsonb_build_object(
        'plan', CASE WHEN v_plan.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', v_plan.id,
            'code', v_plan.code,
            'name', v_plan.name,
            'is_default', v_plan.is_default,
            'price_amount', v_plan.price_amount,
            'currency', v_plan.currency,
            'billing_interval', v_plan.billing_interval,
            'session_window_hours', v_plan.session_window_hours,
            'session_limit', v_plan.session_limit,
            'weekly_limit', v_plan.weekly_limit,
            'weekly_advanced_limit', v_plan.weekly_advanced_limit
        ) END,
        'subscription', CASE WHEN v_sub.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', v_sub.id,
            'status', v_sub.status,
            'current_period_start', v_sub.current_period_start,
            'current_period_end', v_sub.current_period_end
        ) END,
        'session', jsonb_build_object(
            'used', COALESCE(v_session.units_used, 0),
            'limit', COALESCE(v_plan.session_limit, 0),
            'remaining', GREATEST(COALESCE(v_plan.session_limit, 0) - COALESCE(v_session.units_used, 0), 0),
            'percent', CASE WHEN COALESCE(v_plan.session_limit, 0) = 0 THEN 100
                            ELSE LEAST(100, floor(COALESCE(v_session.units_used, 0) * 100.0 / v_plan.session_limit))::INT END,
            'window_hours', COALESCE(v_plan.session_window_hours, 5),
            'started_at', v_session.started_at,
            'resets_at', v_session_resets
        ),
        'week', jsonb_build_object(
            'used', COALESCE(v_week.units_used, 0),
            'limit', COALESCE(v_plan.weekly_limit, 0),
            'remaining', GREATEST(COALESCE(v_plan.weekly_limit, 0) - COALESCE(v_week.units_used, 0), 0),
            'percent', CASE WHEN COALESCE(v_plan.weekly_limit, 0) = 0 THEN 100
                            ELSE LEAST(100, floor(COALESCE(v_week.units_used, 0) * 100.0 / v_plan.weekly_limit))::INT END,
            'starts_at', v_week_start,
            'resets_at', v_week_end
        ),
        'advanced', jsonb_build_object(
            'used', COALESCE(v_week.advanced_units_used, 0),
            'limit', COALESCE(v_plan.weekly_advanced_limit, 0),
            'remaining', GREATEST(COALESCE(v_plan.weekly_advanced_limit, 0) - COALESCE(v_week.advanced_units_used, 0), 0),
            'percent', CASE WHEN COALESCE(v_plan.weekly_advanced_limit, 0) = 0 THEN 100
                            ELSE LEAST(100, floor(COALESCE(v_week.advanced_units_used, 0) * 100.0 / v_plan.weekly_advanced_limit))::INT END,
            'resets_at', v_week_end
        ),
        'credits', jsonb_build_object('balance', COALESCE(v_balance, 0)),
        'pending_request', v_request
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_usage_state(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_usage_state(UUID) TO service_role;

-- Self-scoped wrapper: the only version the browser may call.
CREATE OR REPLACE FUNCTION public.ai_my_usage_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;
    RETURN public.ai_usage_state(v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_my_usage_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_my_usage_status() TO authenticated;

-- Staff view of any user's usage, for the admin Credits tab.
CREATE OR REPLACE FUNCTION public.ai_admin_usage_status(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    RETURN public.ai_usage_state(p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_usage_status(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_usage_status(UUID) TO authenticated;

-- ====================================================================
-- 5. CONSUMPTION — the single entry point the Worker calls before every AI request
-- ====================================================================
-- Order of precedence, mirroring Claude Code:
--   1. plan allowance (session + week + advanced week) — free at point of use;
--   2. purchased credits — the "extra usage" path, debited through the existing immutable ledger;
--   3. refusal, carrying which limit was hit and when it resets (ERRCODE D0005, DETAIL = JSON).
CREATE OR REPLACE FUNCTION public.consume_ai_usage(p_feature TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_cost INT;
    v_is_advanced BOOLEAN;
    v_plan public.ai_plans%ROWTYPE;
    v_sub public.ai_subscriptions%ROWTYPE;
    v_session public.ai_usage_sessions%ROWTYPE;
    v_week public.ai_usage_weeks%ROWTYPE;
    v_anchor TIMESTAMPTZ;
    v_week_start TIMESTAMPTZ;
    v_week_end TIMESTAMPTZ;
    v_session_ok BOOLEAN;
    v_week_ok BOOLEAN;
    v_advanced_ok BOOLEAN;
    v_limit_hit TEXT;
    v_resets_at TIMESTAMPTZ;
    v_deduction JSONB;
    v_event_id UUID;
    v_source TEXT;
    v_credit_tx UUID;
    v_balance INT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT credit_cost, is_advanced INTO v_cost, v_is_advanced
    FROM public.ai_credit_costs WHERE feature_key = p_feature;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Funcionalidade de IA desconhecida: %', p_feature USING ERRCODE = 'P0002';
    END IF;

    -- Lazy expiry (no cron): a lapsed subscription stops counting the moment it is touched.
    UPDATE public.ai_subscriptions
    SET status = 'expired'
    WHERE user_id = v_uid AND status = 'active' AND current_period_end <= now();

    SELECT * INTO v_sub
    FROM public.ai_subscriptions
    WHERE user_id = v_uid AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        SELECT * INTO v_plan FROM public.ai_plans WHERE id = v_sub.plan_id;
    END IF;

    IF v_plan.id IS NULL THEN
        SELECT * INTO v_plan FROM public.ai_plans WHERE is_default AND is_active;
    END IF;

    v_anchor := COALESCE(
        v_sub.current_period_start,
        (SELECT created_at FROM public.ai_credit_wallets WHERE id = v_uid),
        now()
    );
    v_week_start := v_anchor + (floor(EXTRACT(EPOCH FROM (now() - v_anchor)) / 604800) * INTERVAL '7 days');
    v_week_end := v_week_start + INTERVAL '7 days';

    -- Open session block, or start a fresh one.
    SELECT * INTO v_session
    FROM public.ai_usage_sessions
    WHERE user_id = v_uid AND expires_at > now()
    ORDER BY started_at DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        INSERT INTO public.ai_usage_sessions (user_id, plan_id, started_at, expires_at)
        VALUES (v_uid, v_plan.id, now(), now() + make_interval(hours => COALESCE(v_plan.session_window_hours, 5)))
        RETURNING * INTO v_session;
    END IF;

    INSERT INTO public.ai_usage_weeks (user_id, week_start, week_end)
    VALUES (v_uid, v_week_start, v_week_end)
    ON CONFLICT (user_id, week_start) DO NOTHING;

    SELECT * INTO v_week
    FROM public.ai_usage_weeks
    WHERE user_id = v_uid AND week_start = v_week_start
    FOR UPDATE;

    v_session_ok := v_plan.id IS NOT NULL AND (v_session.units_used + v_cost) <= v_plan.session_limit;
    v_week_ok := v_plan.id IS NOT NULL AND (v_week.units_used + v_cost) <= v_plan.weekly_limit;
    v_advanced_ok := NOT v_is_advanced
        OR (v_plan.id IS NOT NULL AND (v_week.advanced_units_used + v_cost) <= v_plan.weekly_advanced_limit);

    IF v_session_ok AND v_week_ok AND v_advanced_ok THEN
        UPDATE public.ai_usage_sessions
        SET units_used = units_used + v_cost,
            advanced_units_used = advanced_units_used + CASE WHEN v_is_advanced THEN v_cost ELSE 0 END
        WHERE id = v_session.id
        RETURNING * INTO v_session;

        UPDATE public.ai_usage_weeks
        SET units_used = units_used + v_cost,
            advanced_units_used = advanced_units_used + CASE WHEN v_is_advanced THEN v_cost ELSE 0 END
        WHERE user_id = v_uid AND week_start = v_week_start
        RETURNING * INTO v_week;

        v_source := 'plan';
    ELSE
        -- Which allowance ran out (reported even when credits then cover the call, so the UI can
        -- say "fora do limite do plano — a usar créditos").
        IF NOT v_advanced_ok THEN
            v_limit_hit := 'advanced';
            v_resets_at := v_week_end;
        ELSIF NOT v_week_ok THEN
            v_limit_hit := 'week';
            v_resets_at := v_week_end;
        ELSIF NOT v_session_ok THEN
            v_limit_hit := 'session';
            v_resets_at := v_session.expires_at;
        ELSE
            v_limit_hit := 'credits';
            v_resets_at := NULL;
        END IF;

        BEGIN
            -- Reuses the audited pay-as-you-go path: wallet lock, balance check, immutable
            -- ledger row. Self-scoped by auth.uid() exactly like this function.
            v_deduction := public.deduct_ai_credits(p_feature);
        EXCEPTION WHEN SQLSTATE 'D0004' THEN
            RAISE EXCEPTION 'Limite de uso de IA atingido.'
                USING ERRCODE = 'D0005',
                      DETAIL = jsonb_build_object(
                          'limit_type', v_limit_hit,
                          'resets_at', v_resets_at,
                          'plan_code', v_plan.code,
                          'plan_name', v_plan.name,
                          'session_limit', COALESCE(v_plan.session_limit, 0),
                          'weekly_limit', COALESCE(v_plan.weekly_limit, 0),
                          'weekly_advanced_limit', COALESCE(v_plan.weekly_advanced_limit, 0),
                          'cost', v_cost,
                          'balance', COALESCE((SELECT balance FROM public.ai_credit_wallets WHERE id = v_uid), 0)
                      )::TEXT;
        END;

        v_credit_tx := (v_deduction ->> 'transaction_id')::UUID;
        v_source := 'credits';
    END IF;

    INSERT INTO public.ai_usage_events (user_id, feature, units, is_advanced, source, plan_id, session_id, week_start, credit_transaction_id)
    VALUES (v_uid, p_feature, v_cost, v_is_advanced, v_source, v_plan.id, v_session.id, v_week_start, v_credit_tx)
    RETURNING id INTO v_event_id;

    SELECT balance INTO v_balance FROM public.ai_credit_wallets WHERE id = v_uid;

    RETURN jsonb_build_object(
        'success', true,
        'source', v_source,
        'cost', v_cost,
        'is_advanced', v_is_advanced,
        'usage_event_id', v_event_id,
        'credit_transaction_id', v_credit_tx,
        'limit_hit', v_limit_hit,
        'balance', COALESCE(v_balance, 0),
        'status', public.ai_usage_state(v_uid)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_usage(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_usage(TEXT) TO authenticated;

-- Reverses one specific consumption when the AI call itself failed. Plan-covered usage gives the
-- units back to the same session/week buckets; credit-covered usage delegates to the existing
-- refund_ai_credits (which is itself protected against double refunds by a unique index).
CREATE OR REPLACE FUNCTION public.refund_ai_usage(p_usage_event_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_event public.ai_usage_events%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_event
    FROM public.ai_usage_events
    WHERE id = p_usage_event_id AND user_id = v_uid AND refunded_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Registo de uso não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF v_event.source = 'credits' AND v_event.credit_transaction_id IS NOT NULL THEN
        PERFORM public.refund_ai_credits(v_event.credit_transaction_id, COALESCE(p_reason, 'Falha na chamada de IA'));
    ELSE
        UPDATE public.ai_usage_sessions
        SET units_used = GREATEST(units_used - v_event.units, 0),
            advanced_units_used = GREATEST(advanced_units_used - CASE WHEN v_event.is_advanced THEN v_event.units ELSE 0 END, 0)
        WHERE id = v_event.session_id;

        UPDATE public.ai_usage_weeks
        SET units_used = GREATEST(units_used - v_event.units, 0),
            advanced_units_used = GREATEST(advanced_units_used - CASE WHEN v_event.is_advanced THEN v_event.units ELSE 0 END, 0)
        WHERE user_id = v_uid AND week_start = v_event.week_start;
    END IF;

    UPDATE public.ai_usage_events
    SET refunded_at = now(), refund_reason = p_reason
    WHERE id = p_usage_event_id;

    RETURN jsonb_build_object('success', true, 'usage_event_id', p_usage_event_id);
END;
$$;

REVOKE ALL ON FUNCTION public.refund_ai_usage(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_ai_usage(UUID, TEXT) TO authenticated;

-- ====================================================================
-- 6. SUBSCRIPTION REQUESTS (user side — the "Subscrever" button)
-- ====================================================================
CREATE OR REPLACE FUNCTION public.ai_request_subscription(
    p_plan_id UUID,
    p_months INT DEFAULT 1,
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
    IF p_months IS NULL OR p_months < 1 OR p_months > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    -- One pending request per user: choosing another plan updates the open one instead of
    -- queueing a second (the unique partial index enforces this at the DB level too).
    INSERT INTO public.ai_subscription_requests (user_id, plan_id, months, note)
    VALUES (v_uid, p_plan_id, p_months, nullif(btrim(coalesce(p_note, '')), ''))
    ON CONFLICT (user_id) WHERE status = 'pending'
    DO UPDATE SET plan_id = EXCLUDED.plan_id,
                  months = EXCLUDED.months,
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
        'months', p_months
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_request_subscription(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_request_subscription(UUID, INT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_cancel_my_request()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_subscription_requests
    SET status = 'cancelled', handled_at = now()
    WHERE user_id = v_uid AND status = 'pending';

    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_cancel_my_request() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_cancel_my_request() TO authenticated;

-- ====================================================================
-- 7. ADMIN / WORKER MANAGEMENT
-- ====================================================================
CREATE OR REPLACE FUNCTION public.ai_admin_upsert_plan(
    p_id UUID,
    p_code TEXT,
    p_name TEXT,
    p_price_amount NUMERIC,
    p_currency TEXT,
    p_session_limit INT,
    p_weekly_limit INT,
    p_weekly_advanced_limit INT,
    p_session_window_hours INT DEFAULT 5,
    p_billing_interval TEXT DEFAULT 'monthly',
    p_included_credits INT DEFAULT 0,
    p_description_pt TEXT DEFAULT NULL,
    p_description_en TEXT DEFAULT NULL,
    p_is_active BOOLEAN DEFAULT true,
    p_is_default BOOLEAN DEFAULT false,
    p_sort_order INT DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    IF p_price_amount IS NULL OR p_price_amount < 0 THEN
        RAISE EXCEPTION 'Preço inválido.' USING ERRCODE = '22023';
    END IF;
    IF p_currency NOT IN (SELECT code FROM public.financial_currencies) THEN
        RAISE EXCEPTION 'Moeda desconhecida: %', p_currency USING ERRCODE = '22023';
    END IF;

    -- Only one default plan may exist; setting a new one demotes the old.
    IF p_is_default THEN
        UPDATE public.ai_plans SET is_default = false WHERE is_default AND (p_id IS NULL OR id <> p_id);
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.ai_plans (
            code, name, description_pt, description_en, price_amount, currency, billing_interval,
            session_window_hours, session_limit, weekly_limit, weekly_advanced_limit,
            included_credits, is_default, is_active, sort_order
        ) VALUES (
            lower(btrim(p_code)), btrim(p_name), p_description_pt, p_description_en, p_price_amount, p_currency, p_billing_interval,
            p_session_window_hours, p_session_limit, p_weekly_limit, p_weekly_advanced_limit,
            p_included_credits, p_is_default, p_is_active, p_sort_order
        )
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.ai_plans
        SET code = lower(btrim(p_code)),
            name = btrim(p_name),
            description_pt = p_description_pt,
            description_en = p_description_en,
            price_amount = p_price_amount,
            currency = p_currency,
            billing_interval = p_billing_interval,
            session_window_hours = p_session_window_hours,
            session_limit = p_session_limit,
            weekly_limit = p_weekly_limit,
            weekly_advanced_limit = p_weekly_advanced_limit,
            included_credits = p_included_credits,
            is_default = p_is_default,
            is_active = p_is_active,
            sort_order = p_sort_order
        WHERE id = p_id
        RETURNING id INTO v_id;

        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Plano não encontrado.' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    PERFORM public.worker_log_action('ai_credits', CASE WHEN p_id IS NULL THEN 'ai_plan_created' ELSE 'ai_plan_updated' END, 'ai_plan', v_id);
    RETURN jsonb_build_object('success', true, 'plan_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_upsert_plan(UUID, TEXT, TEXT, NUMERIC, TEXT, INT, INT, INT, INT, TEXT, INT, TEXT, TEXT, BOOLEAN, BOOLEAN, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_upsert_plan(UUID, TEXT, TEXT, NUMERIC, TEXT, INT, INT, INT, INT, TEXT, INT, TEXT, TEXT, BOOLEAN, BOOLEAN, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_admin_set_plan_active(p_plan_id UUID, p_active BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_plans SET is_active = p_active WHERE id = p_plan_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.worker_log_action('ai_credits', CASE WHEN p_active THEN 'ai_plan_activated' ELSE 'ai_plan_deactivated' END, 'ai_plan', p_plan_id);
    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_set_plan_active(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_set_plan_active(UUID, BOOLEAN) TO authenticated;

-- Grants (or extends) a plan after the bank payment was confirmed. Deliberately NOT reachable
-- from any user action: the money side is settled beforehand through payment_claims /
-- fin_verify_payment_claim, and p_payment_claim_id records which verified claim paid for it.
CREATE OR REPLACE FUNCTION public.ai_admin_activate_subscription(
    p_user_id UUID,
    p_plan_id UUID,
    p_months INT DEFAULT 1,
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
    v_sub_id UUID;
    v_new_balance INT;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    IF p_months IS NULL OR p_months < 1 OR p_months > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_existing
    FROM public.ai_subscriptions
    WHERE user_id = p_user_id AND status = 'active'
    FOR UPDATE;

    -- Renewing the SAME plan extends the running period instead of truncating it; switching plans
    -- starts a clean period now (and, with it, a fresh weekly window).
    IF FOUND THEN
        IF v_existing.plan_id = p_plan_id AND v_existing.current_period_end > now() THEN
            v_end := v_existing.current_period_end + make_interval(months => p_months);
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
        v_end := v_start + make_interval(months => p_months);
        INSERT INTO public.ai_subscriptions (
            user_id, plan_id, status, started_at, current_period_start, current_period_end,
            activated_by, payment_claim_id, note
        ) VALUES (
            p_user_id, p_plan_id, 'active', v_start, v_start, v_end, v_uid, p_payment_claim_id, p_note
        )
        RETURNING id INTO v_sub_id;

        -- New period → close any open session block so the new allowance applies immediately.
        UPDATE public.ai_usage_sessions SET expires_at = now()
        WHERE user_id = p_user_id AND expires_at > now();
    END IF;

    -- Bundled credits, if the plan includes any. Written straight to the wallet + immutable
    -- ledger here rather than via admin_grant_credits(), which is admin-only — a worker with the
    -- 'ai_credits' permission must be able to complete an activation end to end.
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
        jsonb_build_object('user_id', p_user_id, 'plan', v_plan.code, 'months', p_months, 'payment_claim_id', p_payment_claim_id));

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

CREATE OR REPLACE FUNCTION public.ai_admin_reject_request(p_request_id UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_subscription_requests
    SET status = 'rejected', handled_by = v_uid, handled_at = now(), handled_note = p_note
    WHERE id = p_request_id AND status = 'pending';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'reason', 'not_pending');
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_request_rejected', 'ai_subscription_request', p_request_id);
    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_reject_request(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_reject_request(UUID, TEXT) TO authenticated;

-- ====================================================================
-- 8. ROW LEVEL SECURITY
-- ====================================================================
ALTER TABLE public.ai_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_subscription_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_plans_select ON public.ai_plans;
CREATE POLICY ai_plans_select ON public.ai_plans
    FOR SELECT TO authenticated
    USING (is_active OR (SELECT public.ai_can_manage()));

DROP POLICY IF EXISTS ai_subscriptions_select ON public.ai_subscriptions;
CREATE POLICY ai_subscriptions_select ON public.ai_subscriptions
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.ai_can_manage()) OR (SELECT public.fin_can_view()));

DROP POLICY IF EXISTS ai_subscription_requests_select ON public.ai_subscription_requests;
CREATE POLICY ai_subscription_requests_select ON public.ai_subscription_requests
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.ai_can_manage()) OR (SELECT public.fin_can_view()));

DROP POLICY IF EXISTS ai_usage_sessions_select ON public.ai_usage_sessions;
CREATE POLICY ai_usage_sessions_select ON public.ai_usage_sessions
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.ai_can_manage()));

DROP POLICY IF EXISTS ai_usage_weeks_select ON public.ai_usage_weeks;
CREATE POLICY ai_usage_weeks_select ON public.ai_usage_weeks
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.ai_can_manage()));

DROP POLICY IF EXISTS ai_usage_events_select ON public.ai_usage_events;
CREATE POLICY ai_usage_events_select ON public.ai_usage_events
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.ai_can_manage()));

-- ====================================================================
-- 9. TABLE PRIVILEGES
-- ====================================================================
-- Supabase's default privileges already granted ALL on these new tables to anon/authenticated —
-- revoke first, then hand back SELECT only. Every write path is an RPC above.
REVOKE ALL ON public.ai_plans FROM anon, authenticated;
REVOKE ALL ON public.ai_subscriptions FROM anon, authenticated;
REVOKE ALL ON public.ai_subscription_requests FROM anon, authenticated;
REVOKE ALL ON public.ai_usage_sessions FROM anon, authenticated;
REVOKE ALL ON public.ai_usage_weeks FROM anon, authenticated;
REVOKE ALL ON public.ai_usage_events FROM anon, authenticated;

GRANT SELECT ON public.ai_plans TO authenticated;
GRANT SELECT ON public.ai_subscriptions TO authenticated;
GRANT SELECT ON public.ai_subscription_requests TO authenticated;
GRANT SELECT ON public.ai_usage_sessions TO authenticated;
GRANT SELECT ON public.ai_usage_weeks TO authenticated;
GRANT SELECT ON public.ai_usage_events TO authenticated;

-- ====================================================================
-- 10. SEED DATA
-- ====================================================================
-- A recurring financial category so a verified plan payment books against revenue like every
-- other paid product on the platform. entity_type is constrained to the fixed approval-queue
-- set by financial_categories' own CHECK — a plan subscription isn't one of those queues (it's
-- verified manually via payment_claims, not auto-approved), so it's tagged 'other' like any
-- non-approval-queue revenue line.
INSERT INTO public.financial_categories (code, name_pt, name_en, description, entity_type, is_recurring, sort_order)
VALUES ('ai_subscription', 'Subscrição de IA', 'AI subscription',
        'Plano mensal de IA pago por transferência bancária', 'other', true, 15)
ON CONFLICT (code) DO NOTHING;

-- The fallback plan everyone starts on: deliberately small, and with no advanced allowance at
-- all, so document/photo analysis needs either credits or a paid plan.
INSERT INTO public.ai_plans (code, name, description_pt, description_en, price_amount, currency,
                             session_window_hours, session_limit, weekly_limit, weekly_advanced_limit,
                             included_credits, is_default, is_active, sort_order)
VALUES ('gratuito', 'Grátis',
        'Uso ocasional do assistente de IA, com limites por sessão de 5 horas e por semana.',
        'Occasional AI assistant use, with 5-hour session and weekly limits.',
        0, 'EUR', 5, 10, 25, 0, 0, true, true, 0)
ON CONFLICT (code) DO NOTHING;

-- Paid tiers. Prices/limits are starting points the owner edits in Admin > Créditos — the plan
-- row is the source of truth, nothing here is hardcoded anywhere else.
INSERT INTO public.ai_plans (code, name, description_pt, description_en, price_amount, currency,
                             session_window_hours, session_limit, weekly_limit, weekly_advanced_limit,
                             included_credits, is_default, is_active, sort_order)
VALUES
    ('base', 'Base',
     'Para quem prepara a emigração com regularidade: conversas com o assistente e análises de documentos todas as semanas.',
     'For steady weekly use: assistant conversations and document analysis every week.',
     12.99, 'EUR', 5, 100, 800, 60, 0, false, true, 10),
    ('pro', 'Pro',
     'Uso intensivo: entrevistas simuladas, geração de documentos e análises sem estar sempre a olhar para o saldo.',
     'Heavy use: mock interviews, document generation and analysis without watching the balance.',
     29.99, 'EUR', 5, 300, 2500, 250, 0, false, true, 20),
    ('max', 'Max',
     'O limite mais alto disponível, para quem trata de vários processos ao mesmo tempo.',
     'The highest available allowance, for handling several immigration cases at once.',
     89.99, 'EUR', 5, 900, 8000, 900, 0, false, true, 30)
ON CONFLICT (code) DO NOTHING;
