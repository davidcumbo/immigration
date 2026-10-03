-- Migration: token-metered AI turns (reserve → settle)
-- Created At: 2026-10-03
--
-- Phase 2 of the AI assistant v2 plan. Today every call costs a flat, per-feature number of
-- credits (consume_ai_usage: chat = 1, Gemini = 10): a one-word reply and a 1,500-token answer
-- cost the same, and the GLM reasoning tokens the provider bills never show up anywhere.
--
-- A streamed answer's size is only known after it ends, so this adds the payments pattern of
-- a card pre-authorisation:
--
--   ai_begin_turn    → reserves the most the turn can cost (estimated input + max output),
--                      against the plan allowance first and the credit wallet second — the
--                      same order and the same locks as consume_ai_usage.
--   ai_settle_turn   → charges what the provider reported, NEVER more than was reserved, and
--                      gives the difference back. Idempotent.
--   ai_release_turn  → gives everything back when the model produced nothing.
--
-- A reservation nobody settles (the Worker died mid-stream) expires and is settled lazily at
-- the reserved amount the next time that user starts a turn — no cron (see the pg_cron rules
-- for this instance in the project notes).
--
-- Credits stay integers and existing balances are untouched:
--     credits per turn = max(1, ceil(real model cost in USD / ai_settings.credit_value_usd))
-- With credit_value_usd = 0.001 a typical Panfilo turn (~6k input + ~800 output tokens on
-- GLM-4.7-Flash ≈ US$0.0007) still costs 1 credit, so the plans' current session/week numbers
-- keep their meaning; long turns cost proportionally more.
--
-- Purely additive: consume_ai_usage / refund_ai_usage and every live caller are unchanged. The
-- new functions are only called by the v2 assistant (worker/ai/), which ships behind a flag.

-- ====================================================================
-- 1. MODEL PRICES (admin-tunable; the provider's own price list is the source of truth)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.ai_model_prices (
    model_id TEXT PRIMARY KEY CHECK (model_id ~ '^[A-Za-z0-9@/._:-]{3,120}$'),
    label TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 2 AND 80),
    input_usd_per_mtok NUMERIC(12, 6) NOT NULL CHECK (input_usd_per_mtok >= 0),
    output_usd_per_mtok NUMERIC(12, 6) NOT NULL CHECK (output_usd_per_mtok >= 0),
    is_active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ai_model_prices_updated_by_idx ON public.ai_model_prices (updated_by);

-- Workers AI prices verified on developers.cloudflare.com on 2026-10-03. The Google/OpenAI
-- fallback prices are conservative estimates — confirm them in Admin > Créditos.
INSERT INTO public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok) VALUES
    ('@cf/zai-org/glm-4.7-flash',          'GLM-4.7-Flash (texto, raciocínio)', 0.0605, 0.40),
    ('@cf/meta/llama-3.2-3b-instruct',     'Llama 3.2 3B (texto, rápido)',      0.0509, 0.335),
    ('@cf/google/gemma-4-26b-a4b-it',      'Gemma 4 26B (visão)',               0.10,   0.30),
    ('google-ai-studio/gemini-2.5-flash',  'Gemini Flash (fallback)',           0.30,   2.50),
    ('gpt-4.1-mini',                       'GPT-4.1 mini (fallback)',           0.40,   1.60)
ON CONFLICT (model_id) DO NOTHING;

-- ====================================================================
-- 2. SETTINGS (single row)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.ai_settings (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
    -- How much real model cost one credit covers. The margin lives here.
    credit_value_usd NUMERIC(12, 6) NOT NULL DEFAULT 0.001 CHECK (credit_value_usd > 0),
    -- How long a reservation may stay open before it is settled at the reserved amount.
    reservation_ttl_minutes INT NOT NULL DEFAULT 15 CHECK (reservation_ttl_minutes BETWEEN 2 AND 120),
    -- Hard ceilings on what one turn may claim, whatever the caller passes.
    max_input_tokens INT NOT NULL DEFAULT 200000 CHECK (max_input_tokens BETWEEN 1000 AND 2000000),
    max_output_tokens INT NOT NULL DEFAULT 16384 CHECK (max_output_tokens BETWEEN 256 AND 200000),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ai_settings_updated_by_idx ON public.ai_settings (updated_by);

INSERT INTO public.ai_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- ====================================================================
-- 3. RESERVATIONS
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.ai_turn_reservations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    feature TEXT NOT NULL REFERENCES public.ai_credit_costs(feature_key),
    model_id TEXT NOT NULL REFERENCES public.ai_model_prices(model_id),
    is_advanced BOOLEAN NOT NULL DEFAULT false,
    held_units INT NOT NULL CHECK (held_units > 0),
    source TEXT NOT NULL CHECK (source IN ('plan', 'credits')),
    plan_id UUID REFERENCES public.ai_plans(id) ON DELETE SET NULL,
    session_id UUID REFERENCES public.ai_usage_sessions(id) ON DELETE SET NULL,
    week_start TIMESTAMPTZ,
    credit_transaction_id UUID REFERENCES public.ai_credit_transactions(id) ON DELETE SET NULL,
    estimated_input_tokens INT NOT NULL CHECK (estimated_input_tokens >= 0),
    max_output_tokens INT NOT NULL CHECK (max_output_tokens > 0),
    status TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'settled', 'released', 'expired')),
    settled_model_id TEXT REFERENCES public.ai_model_prices(model_id),
    input_tokens INT CHECK (input_tokens >= 0),
    output_tokens INT CHECK (output_tokens >= 0),
    settled_units INT CHECK (settled_units >= 0),
    usage_event_id UUID,
    release_reason TEXT CHECK (char_length(release_reason) <= 200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    settled_at TIMESTAMPTZ,
    CONSTRAINT ai_turn_reservations_settlement_consistent CHECK (
        (status = 'held' AND settled_at IS NULL AND settled_units IS NULL)
        OR (status <> 'held' AND settled_at IS NOT NULL AND settled_units IS NOT NULL AND settled_units <= held_units)
    )
);

CREATE INDEX IF NOT EXISTS ai_turn_reservations_user_held_idx
    ON public.ai_turn_reservations (user_id, expires_at) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS ai_turn_reservations_user_created_idx
    ON public.ai_turn_reservations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_turn_reservations_feature_idx ON public.ai_turn_reservations (feature);
CREATE INDEX IF NOT EXISTS ai_turn_reservations_model_id_idx ON public.ai_turn_reservations (model_id);
CREATE INDEX IF NOT EXISTS ai_turn_reservations_settled_model_id_idx ON public.ai_turn_reservations (settled_model_id);
CREATE INDEX IF NOT EXISTS ai_turn_reservations_plan_id_idx ON public.ai_turn_reservations (plan_id);
CREATE INDEX IF NOT EXISTS ai_turn_reservations_session_id_idx ON public.ai_turn_reservations (session_id);
CREATE INDEX IF NOT EXISTS ai_turn_reservations_credit_transaction_id_idx ON public.ai_turn_reservations (credit_transaction_id);

-- ====================================================================
-- 4. USAGE EVENTS — token detail for metered turns (nullable: legacy events have none)
-- ====================================================================
ALTER TABLE public.ai_usage_events
    ADD COLUMN IF NOT EXISTS model_id TEXT,
    ADD COLUMN IF NOT EXISTS input_tokens INT CHECK (input_tokens >= 0),
    ADD COLUMN IF NOT EXISTS output_tokens INT CHECK (output_tokens >= 0),
    ADD COLUMN IF NOT EXISTS tokens_estimated BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS prompt_version TEXT CHECK (char_length(prompt_version) <= 64),
    ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.ai_turn_reservations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ai_usage_events_reservation_id_idx ON public.ai_usage_events (reservation_id);

ALTER TABLE public.ai_turn_reservations
    DROP CONSTRAINT IF EXISTS ai_turn_reservations_usage_event_id_fkey;
ALTER TABLE public.ai_turn_reservations
    ADD CONSTRAINT ai_turn_reservations_usage_event_id_fkey
    FOREIGN KEY (usage_event_id) REFERENCES public.ai_usage_events(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ai_turn_reservations_usage_event_id_idx ON public.ai_turn_reservations (usage_event_id);

-- ====================================================================
-- 5. INTERNAL HELPERS (never executable by API roles)
-- ====================================================================

-- Credits for a token count on a given model. Raises if the model has no price: an unpriced
-- model must never be billed as free.
CREATE OR REPLACE FUNCTION public.ai_credits_for_tokens(p_model_id TEXT, p_input_tokens BIGINT, p_output_tokens BIGINT)
RETURNS INT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_price public.ai_model_prices%ROWTYPE;
    v_credit_value NUMERIC;
    v_cost NUMERIC;
BEGIN
    SELECT * INTO v_price FROM public.ai_model_prices WHERE model_id = p_model_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Modelo de IA sem preço configurado: %', p_model_id USING ERRCODE = 'P0002';
    END IF;
    SELECT credit_value_usd INTO v_credit_value FROM public.ai_settings WHERE id;

    v_cost := (GREATEST(p_input_tokens, 0) * v_price.input_usd_per_mtok
             + GREATEST(p_output_tokens, 0) * v_price.output_usd_per_mtok) / 1000000.0;
    RETURN GREATEST(1, CEIL(v_cost / v_credit_value))::INT;
END;
$$;

-- Gives `p_units` back to whichever allowance a reservation was taken from. Plan holds go
-- back to the SAME session/week rows the reservation was charged to (not "the current one"),
-- credit holds go back to the wallet as ONE refund row linked to the reservation's debit — the
-- existing unique index on (related_transaction_id) WHERE type = 'refund' makes a second
-- refund for the same debit impossible.
CREATE OR REPLACE FUNCTION public.ai_return_reserved_units(p_reservation public.ai_turn_reservations, p_units INT, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_new_balance INT;
BEGIN
    IF p_units IS NULL OR p_units <= 0 THEN
        RETURN;
    END IF;

    IF p_reservation.source = 'plan' THEN
        UPDATE public.ai_usage_sessions
        SET units_used = GREATEST(units_used - p_units, 0),
            advanced_units_used = GREATEST(advanced_units_used - CASE WHEN p_reservation.is_advanced THEN p_units ELSE 0 END, 0)
        WHERE id = p_reservation.session_id;

        UPDATE public.ai_usage_weeks
        SET units_used = GREATEST(units_used - p_units, 0),
            advanced_units_used = GREATEST(advanced_units_used - CASE WHEN p_reservation.is_advanced THEN p_units ELSE 0 END, 0)
        WHERE user_id = p_reservation.user_id AND week_start = p_reservation.week_start;
    ELSE
        PERFORM 1 FROM public.ai_credit_wallets WHERE id = p_reservation.user_id FOR UPDATE;

        UPDATE public.ai_credit_wallets
        SET balance = balance + p_units,
            lifetime_used = GREATEST(lifetime_used - p_units, 0)
        WHERE id = p_reservation.user_id
        RETURNING balance INTO v_new_balance;

        INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, feature, related_transaction_id, reason, actor_id)
        VALUES (p_reservation.user_id, 'refund', p_units, v_new_balance, p_reservation.feature,
                p_reservation.credit_transaction_id, LEFT(COALESCE(p_reason, 'Reserva de IA não utilizada'), 200), p_reservation.user_id);
    END IF;
END;
$$;

-- Settles the caller's abandoned reservations at the reserved amount. Called lazily by
-- ai_begin_turn — never by a cron job.
CREATE OR REPLACE FUNCTION public.ai_settle_expired_turns(p_user_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_res public.ai_turn_reservations%ROWTYPE;
    v_event_id UUID;
    v_count INT := 0;
BEGIN
    FOR v_res IN
        SELECT * FROM public.ai_turn_reservations
        WHERE user_id = p_user_id AND status = 'held' AND expires_at <= now()
        ORDER BY created_at
        FOR UPDATE SKIP LOCKED
    LOOP
        INSERT INTO public.ai_usage_events (user_id, feature, units, is_advanced, source, plan_id, session_id, week_start,
                                            credit_transaction_id, model_id, tokens_estimated, reservation_id)
        VALUES (v_res.user_id, v_res.feature, v_res.held_units, v_res.is_advanced, v_res.source, v_res.plan_id, v_res.session_id,
                v_res.week_start, v_res.credit_transaction_id, v_res.model_id, true, v_res.id)
        RETURNING id INTO v_event_id;

        UPDATE public.ai_turn_reservations
        SET status = 'expired', settled_units = held_units, settled_at = now(), usage_event_id = v_event_id
        WHERE id = v_res.id;

        v_count := v_count + 1;
    END LOOP;
    RETURN v_count;
END;
$$;

-- ====================================================================
-- 6. ai_begin_turn — reserve before the model is called
-- ====================================================================
CREATE OR REPLACE FUNCTION public.ai_begin_turn(
    p_feature TEXT,
    p_model_id TEXT,
    p_estimated_input_tokens INT,
    p_max_output_tokens INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_settings public.ai_settings%ROWTYPE;
    v_is_advanced BOOLEAN;
    v_input INT;
    v_output INT;
    v_held INT;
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
    v_source TEXT;
    v_balance INT;
    v_new_balance INT;
    v_credit_tx UUID;
    v_reservation_id UUID;
    v_expires_at TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    -- Same veto the Worker applies before any paid call, folded in here so a turn is one round trip.
    IF public.has_pending_compliance() THEN
        RAISE EXCEPTION 'Conta bloqueada por verificação pendente.' USING ERRCODE = 'D0006';
    END IF;

    SELECT is_advanced INTO v_is_advanced FROM public.ai_credit_costs WHERE feature_key = p_feature;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Funcionalidade de IA desconhecida: %', p_feature USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1 FROM public.ai_model_prices WHERE model_id = p_model_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Modelo de IA não disponível: %', p_model_id USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_settings FROM public.ai_settings WHERE id;

    IF p_estimated_input_tokens IS NULL OR p_estimated_input_tokens < 0
       OR p_max_output_tokens IS NULL OR p_max_output_tokens <= 0 THEN
        RAISE EXCEPTION 'Estimativa de tokens inválida.' USING ERRCODE = '22023';
    END IF;
    IF p_estimated_input_tokens > v_settings.max_input_tokens OR p_max_output_tokens > v_settings.max_output_tokens THEN
        RAISE EXCEPTION 'Pedido de IA demasiado grande.' USING ERRCODE = '22023';
    END IF;
    v_input := p_estimated_input_tokens;
    v_output := p_max_output_tokens;

    -- Whatever this user left open and abandoned is settled first, so it counts.
    PERFORM public.ai_settle_expired_turns(v_uid);

    v_held := public.ai_credits_for_tokens(p_model_id, v_input, v_output);

    -- From here on: the same plan → credits logic, order and locks as consume_ai_usage.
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

    v_session_ok := v_plan.id IS NOT NULL AND (v_session.units_used + v_held) <= v_plan.session_limit;
    v_week_ok := v_plan.id IS NOT NULL AND (v_week.units_used + v_held) <= v_plan.weekly_limit;
    v_advanced_ok := NOT v_is_advanced
        OR (v_plan.id IS NOT NULL AND (v_week.advanced_units_used + v_held) <= v_plan.weekly_advanced_limit);

    IF v_session_ok AND v_week_ok AND v_advanced_ok THEN
        UPDATE public.ai_usage_sessions
        SET units_used = units_used + v_held,
            advanced_units_used = advanced_units_used + CASE WHEN v_is_advanced THEN v_held ELSE 0 END
        WHERE id = v_session.id;

        UPDATE public.ai_usage_weeks
        SET units_used = units_used + v_held,
            advanced_units_used = advanced_units_used + CASE WHEN v_is_advanced THEN v_held ELSE 0 END
        WHERE user_id = v_uid AND week_start = v_week_start;

        v_source := 'plan';
    ELSE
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

        INSERT INTO public.ai_credit_wallets (id) VALUES (v_uid) ON CONFLICT (id) DO NOTHING;
        SELECT balance INTO v_balance FROM public.ai_credit_wallets WHERE id = v_uid FOR UPDATE;

        IF v_balance < v_held THEN
            -- Same structured refusal as consume_ai_usage, so the UI shows the same notice.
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
                          'cost', v_held,
                          'balance', COALESCE(v_balance, 0)
                      )::TEXT;
        END IF;

        UPDATE public.ai_credit_wallets
        SET balance = balance - v_held,
            lifetime_used = lifetime_used + v_held
        WHERE id = v_uid
        RETURNING balance INTO v_new_balance;

        INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, feature, reason, actor_id)
        VALUES (v_uid, 'usage', -v_held, v_new_balance, p_feature, 'Reserva de turno de IA', v_uid)
        RETURNING id INTO v_credit_tx;

        v_source := 'credits';
    END IF;

    v_expires_at := now() + make_interval(mins => v_settings.reservation_ttl_minutes);

    INSERT INTO public.ai_turn_reservations (user_id, feature, model_id, is_advanced, held_units, source, plan_id, session_id,
                                             week_start, credit_transaction_id, estimated_input_tokens, max_output_tokens, expires_at)
    VALUES (v_uid, p_feature, p_model_id, v_is_advanced, v_held, v_source, v_plan.id, v_session.id,
            v_week_start, v_credit_tx, v_input, v_output, v_expires_at)
    RETURNING id INTO v_reservation_id;

    RETURN jsonb_build_object(
        'success', true,
        'reservation_id', v_reservation_id,
        'held_units', v_held,
        'source', v_source,
        'limit_hit', v_limit_hit,
        'expires_at', v_expires_at,
        'status', public.ai_usage_state(v_uid)
    );
END;
$$;

-- ====================================================================
-- 7. ai_settle_turn — charge what was really used, never more than reserved
-- ====================================================================
CREATE OR REPLACE FUNCTION public.ai_settle_turn(
    p_reservation_id UUID,
    p_input_tokens INT,
    p_output_tokens INT,
    p_model_id TEXT DEFAULT NULL,
    p_tokens_estimated BOOLEAN DEFAULT false,
    p_prompt_version TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_res public.ai_turn_reservations%ROWTYPE;
    v_model TEXT;
    v_actual INT;
    v_event_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;
    IF p_input_tokens IS NULL OR p_input_tokens < 0 OR p_output_tokens IS NULL OR p_output_tokens < 0 THEN
        RAISE EXCEPTION 'Contagem de tokens inválida.' USING ERRCODE = '22023';
    END IF;

    -- Scoped to the caller: another user's reservation id is simply "not found".
    SELECT * INTO v_res
    FROM public.ai_turn_reservations
    WHERE id = p_reservation_id AND user_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reserva de IA não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    -- Idempotent: a retried settle (or one racing the lazy expiry) returns the recorded outcome.
    IF v_res.status <> 'held' THEN
        RETURN jsonb_build_object(
            'success', true,
            'reservation_id', v_res.id,
            'status', v_res.status,
            'held_units', v_res.held_units,
            'settled_units', v_res.settled_units,
            'returned_units', v_res.held_units - v_res.settled_units,
            'already_settled', true
        );
    END IF;

    -- A fallback provider may have answered instead of the reserved model; bill that model's
    -- price, but it must be a priced model and the result is still capped at the reservation.
    v_model := COALESCE(NULLIF(p_model_id, ''), v_res.model_id);
    PERFORM 1 FROM public.ai_model_prices WHERE model_id = v_model;
    IF NOT FOUND THEN
        v_model := v_res.model_id;
    END IF;

    v_actual := LEAST(v_res.held_units, public.ai_credits_for_tokens(v_model, p_input_tokens, p_output_tokens));

    PERFORM public.ai_return_reserved_units(v_res, v_res.held_units - v_actual, 'Diferença entre a reserva e o uso real');

    INSERT INTO public.ai_usage_events (user_id, feature, units, is_advanced, source, plan_id, session_id, week_start,
                                        credit_transaction_id, model_id, input_tokens, output_tokens, tokens_estimated,
                                        prompt_version, reservation_id)
    VALUES (v_uid, v_res.feature, v_actual, v_res.is_advanced, v_res.source, v_res.plan_id, v_res.session_id, v_res.week_start,
            v_res.credit_transaction_id, v_model, p_input_tokens, p_output_tokens, COALESCE(p_tokens_estimated, false),
            LEFT(p_prompt_version, 64), v_res.id)
    RETURNING id INTO v_event_id;

    UPDATE public.ai_turn_reservations
    SET status = 'settled',
        settled_model_id = v_model,
        input_tokens = p_input_tokens,
        output_tokens = p_output_tokens,
        settled_units = v_actual,
        usage_event_id = v_event_id,
        settled_at = now()
    WHERE id = v_res.id;

    RETURN jsonb_build_object(
        'success', true,
        'reservation_id', v_res.id,
        'status', 'settled',
        'held_units', v_res.held_units,
        'settled_units', v_actual,
        'returned_units', v_res.held_units - v_actual,
        'usage_event_id', v_event_id,
        'already_settled', false,
        'usage', public.ai_usage_state(v_uid)
    );
END;
$$;

-- ====================================================================
-- 8. ai_release_turn — the model produced nothing: give it all back
-- ====================================================================
CREATE OR REPLACE FUNCTION public.ai_release_turn(p_reservation_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_res public.ai_turn_reservations%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_res
    FROM public.ai_turn_reservations
    WHERE id = p_reservation_id AND user_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reserva de IA não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    IF v_res.status <> 'held' THEN
        RETURN jsonb_build_object('success', true, 'reservation_id', v_res.id, 'status', v_res.status, 'already_settled', true);
    END IF;

    PERFORM public.ai_return_reserved_units(v_res, v_res.held_units, COALESCE(p_reason, 'O modelo não respondeu'));

    UPDATE public.ai_turn_reservations
    SET status = 'released', settled_units = 0, settled_at = now(), release_reason = LEFT(COALESCE(p_reason, 'O modelo não respondeu'), 200)
    WHERE id = v_res.id;

    RETURN jsonb_build_object(
        'success', true,
        'reservation_id', v_res.id,
        'status', 'released',
        'returned_units', v_res.held_units,
        'already_settled', false,
        'usage', public.ai_usage_state(v_uid)
    );
END;
$$;

-- ====================================================================
-- 9. ADMIN — prices and settings (Admin > Créditos)
-- ====================================================================
CREATE OR REPLACE FUNCTION public.ai_admin_upsert_model_price(
    p_model_id TEXT,
    p_label TEXT,
    p_input_usd_per_mtok NUMERIC,
    p_output_usd_per_mtok NUMERIC,
    p_is_active BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok, is_active, updated_at, updated_by)
    VALUES (btrim(p_model_id), btrim(p_label), p_input_usd_per_mtok, p_output_usd_per_mtok, COALESCE(p_is_active, true), now(), auth.uid())
    ON CONFLICT (model_id) DO UPDATE
    SET label = EXCLUDED.label,
        input_usd_per_mtok = EXCLUDED.input_usd_per_mtok,
        output_usd_per_mtok = EXCLUDED.output_usd_per_mtok,
        is_active = EXCLUDED.is_active,
        updated_at = now(),
        updated_by = auth.uid();

    RETURN jsonb_build_object('success', true, 'model_id', btrim(p_model_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.ai_admin_update_settings(
    p_credit_value_usd NUMERIC,
    p_reservation_ttl_minutes INT DEFAULT NULL,
    p_max_input_tokens INT DEFAULT NULL,
    p_max_output_tokens INT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_settings
    SET credit_value_usd = COALESCE(p_credit_value_usd, credit_value_usd),
        reservation_ttl_minutes = COALESCE(p_reservation_ttl_minutes, reservation_ttl_minutes),
        max_input_tokens = COALESCE(p_max_input_tokens, max_input_tokens),
        max_output_tokens = COALESCE(p_max_output_tokens, max_output_tokens),
        updated_at = now(),
        updated_by = auth.uid()
    WHERE id;

    RETURN jsonb_build_object('success', true);
END;
$$;

-- ====================================================================
-- 10. PRIVILEGES — this project's default privileges grant ALL on new tables to anon and
-- authenticated, so every new table is revoked first; writes only ever go through the RPCs.
-- ====================================================================
ALTER TABLE public.ai_model_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_turn_reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_model_prices FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ai_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ai_turn_reservations FROM PUBLIC, anon, authenticated;

-- Staff read prices/settings in Admin > Créditos; users never need them.
GRANT SELECT ON public.ai_model_prices TO authenticated;
GRANT SELECT ON public.ai_settings TO authenticated;

DROP POLICY IF EXISTS ai_model_prices_select_staff ON public.ai_model_prices;
CREATE POLICY ai_model_prices_select_staff ON public.ai_model_prices
    FOR SELECT TO authenticated USING ((SELECT public.ai_can_manage()));

DROP POLICY IF EXISTS ai_settings_select_staff ON public.ai_settings;
CREATE POLICY ai_settings_select_staff ON public.ai_settings
    FOR SELECT TO authenticated USING ((SELECT public.ai_can_manage()));

-- ai_turn_reservations: no grants and no policies. Users see their usage through
-- ai_usage_events (own rows, already readable); reservations are bookkeeping.

REVOKE ALL ON FUNCTION public.ai_credits_for_tokens(TEXT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_return_reserved_units(public.ai_turn_reservations, INT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_settle_expired_turns(UUID) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.ai_begin_turn(TEXT, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_settle_turn(UUID, INT, INT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_release_turn(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_admin_upsert_model_price(TEXT, TEXT, NUMERIC, NUMERIC, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_admin_update_settings(NUMERIC, INT, INT, INT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.ai_begin_turn(TEXT, TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_settle_turn(UUID, INT, INT, TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_release_turn(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_upsert_model_price(TEXT, TEXT, NUMERIC, NUMERIC, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_update_settings(NUMERIC, INT, INT, INT) TO authenticated;
