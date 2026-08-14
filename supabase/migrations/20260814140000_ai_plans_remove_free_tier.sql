-- Migration: remove the free/default AI plan
-- Created At: 2026-08-14
--
-- Owner decision: no separate "Grátis" plan tier — every new user already receives 20 free
-- AI credits on signup (ai_credit_wallets default, Stage 5), so a redundant free PLAN just
-- confused the pricing story. Unsubscribed users now draw purely from their credit wallet
-- (initial 20 + whatever they buy) until they choose Passaporte or Visa.
--
-- Safe to hard-delete: ai_usage_sessions.plan_id / ai_usage_events.plan_id both have
-- ON DELETE SET NULL, so any historical usage already recorded against the free plan just
-- loses that (non-essential) tag rather than breaking. Nothing could ever hold an
-- ai_subscriptions/ai_subscription_requests row against it — both ai_request_subscription
-- and ai_admin_activate_subscription only ever operate on non-default, priced plans.
DELETE FROM public.ai_plans WHERE code = 'gratuito';

-- Bug this removal would otherwise expose: consume_ai_usage() determines WHICH allowance
-- was hit (for the error shown to the user) by checking advanced -> week -> session ->
-- credits in order. That logic implicitly assumed a plan always exists. With no default
-- plan, every unsubscribed user now has v_plan.id IS NULL, which makes v_week_ok/v_session_ok
-- structurally false (not because a real limit was reached, but because there is no plan at
-- all) — so a planless user who also ran out of credits would have been told they hit their
-- "weekly limit" when the real (and only correct) reason is "you're out of credits". Fixed by
-- checking v_plan.id IS NULL first and reporting 'credits' immediately in that case.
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
        -- say "fora do limite do plano — a usar créditos"). No plan at all is reported as a
        -- 'credits'-only case from the start, never mislabeled as a week/session limit.
        IF v_plan.id IS NULL THEN
            v_limit_hit := 'credits';
            v_resets_at := NULL;
        ELSIF NOT v_advanced_ok THEN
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
