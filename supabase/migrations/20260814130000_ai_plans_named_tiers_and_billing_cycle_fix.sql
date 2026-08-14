-- Migration: named launch plans (Passaporte, Visa) + billing-cycle correctness fix
-- Created At: 2026-08-14 (follow-up to ai_plans_session_and_weekly_limits)
--
-- Two fixes bundled with the new seed plans, both caught before any frontend/RPC callers exist
-- yet (safe to change signatures now):
--
--   1. The first migration's ai_admin_activate_subscription/ai_request_subscription treated
--      "p_months" as literal calendar months regardless of the PLAN's own billing_interval. That
--      is correct for a monthly plan but wrong for anything else: one paid cycle of a QUARTERLY
--      plan (the new "Visa" plan below) must grant 3 months of access, not 1. Renamed the concept
--      to "cycles" (number of the plan's own billing periods) throughout, and duration is now
--      derived from ai_plan_cycle_months(plan.billing_interval) * cycles.
--   2. Plans need a free-text "perks" field for benefits that aren't AI usage at all — the Visa
--      plan bundles human travel-specialist support (SMS + WhatsApp call), which has nothing to
--      do with session/week/credit limits.

-- ====================================================================
-- 1. SCHEMA: perks + cycles rename
-- ====================================================================
ALTER TABLE public.ai_plans
    ADD COLUMN IF NOT EXISTS perks_pt TEXT,
    ADD COLUMN IF NOT EXISTS perks_en TEXT;

COMMENT ON COLUMN public.ai_plans.perks_pt IS 'Newline-separated extra benefits shown as bullets (e.g. human support channels) — independent of the AI session/week/credit limits.';
COMMENT ON COLUMN public.ai_plans.perks_en IS 'English mirror of perks_pt.';

ALTER TABLE public.ai_subscription_requests RENAME COLUMN months TO cycles;
COMMENT ON COLUMN public.ai_subscription_requests.cycles IS 'Number of billing cycles of the PLAN''s own interval (e.g. 2 cycles of a quarterly plan = 6 months) — not calendar months.';

CREATE OR REPLACE FUNCTION public.ai_plan_cycle_months(p_billing_interval TEXT)
RETURNS INT
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
    SELECT CASE p_billing_interval
        WHEN 'monthly' THEN 1
        WHEN 'quarterly' THEN 3
        WHEN 'semiannual' THEN 6
        WHEN 'annual' THEN 12
        ELSE 1
    END;
$$;

REVOKE ALL ON FUNCTION public.ai_plan_cycle_months(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_plan_cycle_months(TEXT) TO authenticated;

-- ====================================================================
-- 2. ai_usage_state: expose perks alongside the rest of the plan shape
-- ====================================================================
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

    v_session_resets := COALESCE(v_session.expires_at, now() + make_interval(hours => COALESCE(v_plan.session_window_hours, 5)));

    SELECT * INTO v_week
    FROM public.ai_usage_weeks
    WHERE user_id = p_user_id AND week_start = v_week_start;

    SELECT balance INTO v_balance FROM public.ai_credit_wallets WHERE id = p_user_id;

    SELECT to_jsonb(r) - 'user_id' INTO v_request
    FROM (
        SELECT req.id, req.plan_id, req.cycles, req.status, req.created_at, p.code AS plan_code, p.name AS plan_name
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
            'weekly_advanced_limit', v_plan.weekly_advanced_limit,
            'perks_pt', v_plan.perks_pt,
            'perks_en', v_plan.perks_en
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

-- ====================================================================
-- 3. ai_request_subscription: p_months -> p_cycles (param name change -> drop first)
-- ====================================================================
DROP FUNCTION IF EXISTS public.ai_request_subscription(UUID, INT, TEXT);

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

-- ====================================================================
-- 4. ai_admin_activate_subscription: duration derived from the plan's own interval
-- ====================================================================
DROP FUNCTION IF EXISTS public.ai_admin_activate_subscription(UUID, UUID, INT, UUID, UUID, TEXT);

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

-- ====================================================================
-- 5. ai_admin_upsert_plan: add perks params (signature change -> drop old overload first)
-- ====================================================================
DROP FUNCTION IF EXISTS public.ai_admin_upsert_plan(UUID, TEXT, TEXT, NUMERIC, TEXT, INT, INT, INT, INT, TEXT, INT, TEXT, TEXT, BOOLEAN, BOOLEAN, INT);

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
    p_sort_order INT DEFAULT 100,
    p_perks_pt TEXT DEFAULT NULL,
    p_perks_en TEXT DEFAULT NULL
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

    IF p_is_default THEN
        UPDATE public.ai_plans SET is_default = false WHERE is_default AND (p_id IS NULL OR id <> p_id);
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.ai_plans (
            code, name, description_pt, description_en, price_amount, currency, billing_interval,
            session_window_hours, session_limit, weekly_limit, weekly_advanced_limit,
            included_credits, is_default, is_active, sort_order, perks_pt, perks_en
        ) VALUES (
            lower(btrim(p_code)), btrim(p_name), p_description_pt, p_description_en, p_price_amount, p_currency, p_billing_interval,
            p_session_window_hours, p_session_limit, p_weekly_limit, p_weekly_advanced_limit,
            p_included_credits, p_is_default, p_is_active, p_sort_order, p_perks_pt, p_perks_en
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
            sort_order = p_sort_order,
            perks_pt = p_perks_pt,
            perks_en = p_perks_en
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

REVOKE ALL ON FUNCTION public.ai_admin_upsert_plan(UUID, TEXT, TEXT, NUMERIC, TEXT, INT, INT, INT, INT, TEXT, INT, TEXT, TEXT, BOOLEAN, BOOLEAN, INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_upsert_plan(UUID, TEXT, TEXT, NUMERIC, TEXT, INT, INT, INT, INT, TEXT, INT, TEXT, TEXT, BOOLEAN, BOOLEAN, INT, TEXT, TEXT) TO authenticated;

-- ====================================================================
-- 6. SEED: replace the generic placeholder tiers with the two real launch plans
-- ====================================================================
DELETE FROM public.ai_plans WHERE code IN ('base', 'pro', 'max');

INSERT INTO public.ai_plans (
    code, name, description_pt, description_en, price_amount, currency, billing_interval,
    session_window_hours, session_limit, weekly_limit, weekly_advanced_limit,
    included_credits, is_default, is_active, sort_order, perks_pt, perks_en
) VALUES
    ('passaporte', 'Passaporte',
     'Plano mensal para quem está a preparar pedidos de passaporte e documentação: mais conversas com o assistente e mais análises de documentos todas as semanas.',
     'Monthly plan for passport and document preparation: more assistant conversations and more document analysis every week.',
     14.99, 'EUR', 'monthly',
     5, 150, 1200, 100,
     0, false, true, 10, NULL, NULL),
    ('visa', 'Visa',
     'Plano trimestral para processos de visto: limites de IA alargados durante 3 meses, mais o acompanhamento humano de um especialista de viagem.',
     'Quarterly plan for visa processes: extended AI limits for 3 months, plus human support from a travel specialist.',
     74.99, 'EUR', 'quarterly',
     5, 300, 2500, 250,
     0, false, true, 20,
     E'Suporte de um especialista de viagem via SMS\nChamada telefónica via WhatsApp com um especialista de viagem',
     E'Support from a travel specialist via SMS\nWhatsApp phone call with a travel specialist')
ON CONFLICT (code) DO NOTHING;
