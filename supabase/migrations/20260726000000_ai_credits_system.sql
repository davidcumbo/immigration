-- Migration: AI Credits System
-- Created At: 2026-07-26
-- Description: Real-money AI credits — wallet + immutable ledger + Stripe-purchasable
-- packages that gate the paid Gemini/GLM AI backends. This is a DEDICATED, separate
-- ledger from the fake in-app "EmigrantCoins" market currency (market_wallets) — real
-- money and play money must never be conflated.
--
-- NOTE on public.is_admin(): the live DB's is_admin() has already been upgraded beyond
-- what the older repo migration files (20240410_optimization.sql etc.) show — it now
-- checks a dedicated public.user_roles(user_id, role) table (SECURITY DEFINER, search_path
-- already pinned), not profiles.role/hardcoded email. Confirmed live before writing this
-- file. No changes to is_admin() are needed; every RLS policy/RPC below just calls it.

-- ====================================================================
-- 0. EXTENSIONS
-- ====================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ====================================================================
-- 1. TABLES
-- ====================================================================

-- 1.1 Wallet — one row per profile, balance is the only mutable money field and is only
-- ever touched by the RPCs in section 3 (never a direct client UPDATE).
CREATE TABLE IF NOT EXISTS public.ai_credit_wallets (
    id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    balance INT NOT NULL DEFAULT 20 CHECK (balance >= 0),
    lifetime_purchased INT NOT NULL DEFAULT 0 CHECK (lifetime_purchased >= 0),
    lifetime_used INT NOT NULL DEFAULT 0 CHECK (lifetime_used >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.2 Admin-tunable price list: how many credits a given AI feature costs.
CREATE TABLE IF NOT EXISTS public.ai_credit_costs (
    feature_key TEXT PRIMARY KEY,
    credit_cost INT NOT NULL CHECK (credit_cost > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.3 Admin-managed Stripe-purchasable credit packs. stripe_price_id is NOT NULL: the
-- admin creates the real Stripe Price object first (source of truth for the charged
-- amount), then this row just references it — never reconstruct amount/currency here.
CREATE TABLE IF NOT EXISTS public.ai_credit_packages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(name) >= 2),
    credits_amount INT NOT NULL CHECK (credits_amount > 0),
    price_cents INT NOT NULL CHECK (price_cents > 0),
    currency TEXT NOT NULL DEFAULT 'usd',
    stripe_price_id TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.4 Payment/checkout audit record. stripe_session_id is the idempotency key that makes
-- a redelivered Stripe webhook a no-op instead of a double-credit.
CREATE TABLE IF NOT EXISTS public.ai_credit_purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    package_id UUID REFERENCES public.ai_credit_packages(id) ON DELETE SET NULL,
    credits_amount INT NOT NULL CHECK (credits_amount > 0),
    amount_cents INT NOT NULL CHECK (amount_cents > 0),
    currency TEXT NOT NULL DEFAULT 'usd',
    stripe_session_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'expired', 'refunded')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.5 Immutable ledger — every balance change of every kind is recorded here.
CREATE TABLE IF NOT EXISTS public.ai_credit_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('purchase', 'usage', 'admin_grant', 'admin_adjustment', 'refund')),
    amount INT NOT NULL, -- signed: positive = credited, negative = debited
    balance_after INT NOT NULL CHECK (balance_after >= 0),
    feature TEXT, -- e.g. 'glm_chat' | 'gemini_generate' | 'gemini_vision', null for purchase/admin rows
    related_purchase_id UUID REFERENCES public.ai_credit_purchases(id) ON DELETE SET NULL,
    related_transaction_id UUID REFERENCES public.ai_credit_transactions(id) ON DELETE SET NULL,
    reason TEXT,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- DB-level guarantee of at most one refund per usage transaction (not just app discipline) —
-- the same instinct as the existing claim_free_coins once-per-user fix.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_credit_transactions_one_refund_per_txn
    ON public.ai_credit_transactions (related_transaction_id) WHERE type = 'refund';

CREATE INDEX IF NOT EXISTS idx_ai_credit_transactions_user_created ON public.ai_credit_transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_credit_transactions_feature ON public.ai_credit_transactions (feature);
CREATE INDEX IF NOT EXISTS idx_ai_credit_purchases_user ON public.ai_credit_purchases (user_id);
CREATE INDEX IF NOT EXISTS idx_ai_credit_purchases_status ON public.ai_credit_purchases (status);

-- ====================================================================
-- 2. TIMESTAMP TRIGGERS (reuses the existing generic updated_at function)
-- ====================================================================
CREATE TRIGGER set_updated_at_ai_credit_wallets
    BEFORE UPDATE ON public.ai_credit_wallets
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

CREATE TRIGGER set_updated_at_ai_credit_costs
    BEFORE UPDATE ON public.ai_credit_costs
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

CREATE TRIGGER set_updated_at_ai_credit_packages
    BEFORE UPDATE ON public.ai_credit_packages
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

CREATE TRIGGER set_updated_at_ai_credit_purchases
    BEFORE UPDATE ON public.ai_credit_purchases
    FOR EACH ROW EXECUTE FUNCTION public.set_current_timestamp_updated_at();

-- ====================================================================
-- 3. WALLET AUTO-PROVISIONING + SEED DATA
-- ====================================================================
CREATE OR REPLACE FUNCTION public.handle_new_profile_ai_wallet()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO public.ai_credit_wallets (id, balance)
    VALUES (NEW.id, 20)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER on_profile_created_create_ai_wallet
    AFTER INSERT ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_profile_ai_wallet();

-- Backfill existing profiles with a starting wallet.
INSERT INTO public.ai_credit_wallets (id, balance)
SELECT id, 20 FROM public.profiles
ON CONFLICT (id) DO NOTHING;

-- Seed per-feature pricing (admin-tunable afterwards via the Admin > Credits tab).
INSERT INTO public.ai_credit_costs (feature_key, credit_cost) VALUES
    ('glm_chat', 1),
    ('gemini_generate', 10),
    ('gemini_vision', 10)
ON CONFLICT (feature_key) DO NOTHING;

-- ====================================================================
-- 4. SECURE TRANSACTIONAL BUSINESS LOGIC (RPCs)
-- ====================================================================

-- 4.1 Deduct credits for a paid AI call. Self-scoped via auth.uid(); the Worker calls this
-- (forwarding the caller's own bearer token) BEFORE making the actual Gemini/GLM request,
-- so an empty wallet never triggers real AI spend.
CREATE OR REPLACE FUNCTION public.deduct_ai_credits(p_feature TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_cost INT;
    v_balance INT;
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT credit_cost INTO v_cost FROM public.ai_credit_costs WHERE feature_key = p_feature;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Funcionalidade de IA desconhecida: %', p_feature USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (v_user_id) ON CONFLICT (id) DO NOTHING;

    SELECT balance INTO v_balance FROM public.ai_credit_wallets WHERE id = v_user_id FOR UPDATE;

    IF v_balance < v_cost THEN
        RAISE EXCEPTION 'Créditos de IA insuficientes.' USING ERRCODE = 'D0004';
    END IF;

    UPDATE public.ai_credit_wallets
    SET balance = balance - v_cost,
        lifetime_used = lifetime_used + v_cost
    WHERE id = v_user_id
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, feature, actor_id)
    VALUES (v_user_id, 'usage', -v_cost, v_new_balance, p_feature, v_user_id)
    RETURNING id INTO v_transaction_id;

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'transaction_id', v_transaction_id, 'cost', v_cost);
END;
$$;

-- 4.2 Refund a SPECIFIC prior deduction (never a fresh lookup by feature name — that would
-- be a refund oracle letting a bug/bad actor mint free credits by calling it repeatedly).
-- The unique index from section 1.5 makes a second refund of the same transaction fail outright.
CREATE OR REPLACE FUNCTION public.refund_ai_credits(p_transaction_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_amount INT;
    v_refund_amount INT;
    v_new_balance INT;
    v_refund_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT amount INTO v_amount
    FROM public.ai_credit_transactions
    WHERE id = p_transaction_id AND user_id = v_user_id AND type = 'usage'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transação de uso não encontrada.' USING ERRCODE = 'P0002';
    END IF;

    v_refund_amount := ABS(v_amount);

    PERFORM 1 FROM public.ai_credit_wallets WHERE id = v_user_id FOR UPDATE;

    UPDATE public.ai_credit_wallets
    SET balance = balance + v_refund_amount
    WHERE id = v_user_id
    RETURNING balance INTO v_new_balance;

    -- Unique index on (related_transaction_id) WHERE type='refund' rejects a second refund here.
    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, related_transaction_id, reason, actor_id)
    VALUES (v_user_id, 'refund', v_refund_amount, v_new_balance, p_transaction_id, p_reason, v_user_id)
    RETURNING id INTO v_refund_id;

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'refund_transaction_id', v_refund_id);
END;
$$;

-- 4.3 Admin-only grant/adjustment. Re-checks is_admin() INSIDE the function body (defense in
-- depth, matching the security_hardening precedent) even though RLS/grants also gate it.
CREATE OR REPLACE FUNCTION public.admin_grant_credits(p_user_id UUID, p_amount INT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_new_balance INT;
    v_transaction_id UUID;
    v_type TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Apenas um administrador pode ajustar créditos.' USING ERRCODE = '42501';
    END IF;

    IF p_amount = 0 THEN
        RAISE EXCEPTION 'O valor do ajuste não pode ser zero.' USING ERRCODE = '22023';
    END IF;

    IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'É necessário indicar um motivo para o ajuste.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    -- Clamped at 0, never forced negative — the requested amount is still logged in full below.
    UPDATE public.ai_credit_wallets
    SET balance = GREATEST(balance + p_amount, 0),
        lifetime_purchased = lifetime_purchased + GREATEST(p_amount, 0)
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    v_type := CASE WHEN p_amount > 0 THEN 'admin_grant' ELSE 'admin_adjustment' END;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, v_type, p_amount, v_new_balance, p_reason, auth.uid())
    RETURNING id INTO v_transaction_id;

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'transaction_id', v_transaction_id);
END;
$$;

-- 4.4 Records a checkout attempt right after the Stripe session is created, so abandoned/
-- expired checkouts leave a trace instead of vanishing silently.
CREATE OR REPLACE FUNCTION public.create_pending_credit_purchase(p_package_id UUID, p_stripe_session_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id UUID;
    v_credits INT;
    v_price_cents INT;
    v_currency TEXT;
    v_purchase_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT credits_amount, price_cents, currency
    INTO v_credits, v_price_cents, v_currency
    FROM public.ai_credit_packages
    WHERE id = p_package_id AND is_active = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote de créditos não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_purchases (user_id, package_id, credits_amount, amount_cents, currency, stripe_session_id, status)
    VALUES (v_user_id, p_package_id, v_credits, v_price_cents, v_currency, p_stripe_session_id, 'pending')
    RETURNING id INTO v_purchase_id;

    RETURN jsonb_build_object('success', true, 'purchase_id', v_purchase_id);
END;
$$;

-- 4.5 Called ONLY by the Worker's Stripe webhook handler using the service_role key (never
-- exposed to the browser). Looks up the credited amount from ai_credit_packages itself —
-- never trusts amounts a compromised/buggy Worker might forward from the webhook payload.
-- Idempotency: if create_pending_credit_purchase already inserted a 'pending' row for this
-- session, this UPDATEs it to 'completed' (and only then credits the wallet); if no pending
-- row exists yet it self-heals by inserting one directly as 'completed'. Either way, a
-- redelivered webhook for an already-completed session matches no row and is a safe no-op —
-- atomic via ON CONFLICT, never a check-then-write race.
CREATE OR REPLACE FUNCTION public.complete_credit_purchase(
    p_stripe_session_id TEXT,
    p_user_id UUID,
    p_package_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_credits INT;
    v_price_cents INT;
    v_currency TEXT;
    v_purchase_id UUID;
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    SELECT credits_amount, price_cents, currency
    INTO v_credits, v_price_cents, v_currency
    FROM public.ai_credit_packages
    WHERE id = p_package_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote de créditos não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_purchases (user_id, package_id, credits_amount, amount_cents, currency, stripe_session_id, status)
    VALUES (p_user_id, p_package_id, v_credits, v_price_cents, v_currency, p_stripe_session_id, 'completed')
    ON CONFLICT (stripe_session_id) DO UPDATE SET status = 'completed'
        WHERE public.ai_credit_purchases.status = 'pending'
    RETURNING id INTO v_purchase_id;

    IF v_purchase_id IS NULL THEN
        -- Either already completed by a prior webhook delivery, or no matching pending row —
        -- either way this delivery is a safe no-op.
        RETURN jsonb_build_object('success', true, 'already_processed', true);
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    UPDATE public.ai_credit_wallets
    SET balance = balance + v_credits,
        lifetime_purchased = lifetime_purchased + v_credits
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, related_purchase_id, actor_id)
    VALUES (p_user_id, 'purchase', v_credits, v_new_balance, v_purchase_id, p_user_id)
    RETURNING id INTO v_transaction_id;

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'purchase_id', v_purchase_id, 'transaction_id', v_transaction_id);
END;
$$;

-- 4.6 Marks an abandoned/expired Stripe Checkout session's pending row as expired. Called
-- only by the webhook (service_role) on checkout.session.expired.
CREATE OR REPLACE FUNCTION public.expire_credit_purchase(p_stripe_session_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_updated_id UUID;
BEGIN
    UPDATE public.ai_credit_purchases
    SET status = 'expired'
    WHERE stripe_session_id = p_stripe_session_id AND status = 'pending'
    RETURNING id INTO v_updated_id;

    RETURN jsonb_build_object('success', true, 'updated', v_updated_id IS NOT NULL);
END;
$$;

-- 4.7 Chargeback/dispute handling. Called only by the webhook (service_role) on
-- charge.refunded / charge.dispute.created. Can't un-run the AI calls already made, so the
-- wallet is clamped at 0 rather than forced negative — but the FULL disputed amount is
-- always logged so the ledger stays honest and an admin can review it.
CREATE OR REPLACE FUNCTION public.apply_credit_chargeback(p_user_id UUID, p_disputed_amount INT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    UPDATE public.ai_credit_wallets
    SET balance = GREATEST(balance - p_disputed_amount, 0)
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, 'admin_adjustment', -p_disputed_amount, v_new_balance, COALESCE(p_reason, 'Stripe chargeback/dispute'), NULL)
    RETURNING id INTO v_transaction_id;

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'transaction_id', v_transaction_id, 'disputed_amount', p_disputed_amount);
END;
$$;

-- ====================================================================
-- 5. PRIVILEGE HARDENING FOR SECURITY DEFINER FUNCTIONS
-- ====================================================================
REVOKE EXECUTE ON FUNCTION public.deduct_ai_credits(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_ai_credits(TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.refund_ai_credits(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_ai_credits(UUID, TEXT) TO authenticated;

-- admin_grant_credits is granted to `authenticated` because the is_admin() check happens
-- INSIDE the function body (section 4.3) — non-admin callers are rejected at runtime with an
-- exception, never silently, matching the security_hardening trigger-guard precedent.
REVOKE EXECUTE ON FUNCTION public.admin_grant_credits(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_credits(UUID, INT, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.create_pending_credit_purchase(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_pending_credit_purchase(UUID, TEXT) TO authenticated;

-- Service-role-only: only the Worker's Stripe webhook handler calls these three, using the
-- Supabase service_role key. Never grant to authenticated/anon.
REVOKE EXECUTE ON FUNCTION public.complete_credit_purchase(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_credit_purchase(TEXT, UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.expire_credit_purchase(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_credit_purchase(TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.apply_credit_chargeback(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_credit_chargeback(UUID, INT, TEXT) TO service_role;

-- Trigger function: system-invoked only, no client role needs EXECUTE on it.
REVOKE EXECUTE ON FUNCTION public.handle_new_profile_ai_wallet() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_profile_ai_wallet() TO service_role;

-- ====================================================================
-- 6. ROW LEVEL SECURITY (RLS)
-- ====================================================================
ALTER TABLE public.ai_credit_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credit_purchases ENABLE ROW LEVEL SECURITY;

-- Wallets: SELECT-only, owner or admin. No INSERT/UPDATE policy — all writes via the RPCs above.
CREATE POLICY "Users can view their own AI credit wallet"
    ON public.ai_credit_wallets FOR SELECT TO authenticated
    USING ((select auth.uid()) = id OR public.is_admin());

-- Transactions: SELECT-only, owner or admin. Immutable — no write policy at all.
CREATE POLICY "Users can view their own AI credit transactions"
    ON public.ai_credit_transactions FOR SELECT TO authenticated
    USING ((select auth.uid()) = user_id OR public.is_admin());

-- Costs: readable by everyone authenticated (so pricing can be shown), admin-only writes.
CREATE POLICY "Authenticated users can view AI credit costs"
    ON public.ai_credit_costs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins can manage AI credit costs"
    ON public.ai_credit_costs FOR ALL TO authenticated
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Packages: active ones readable by everyone authenticated (admins see inactive too), admin-only writes.
CREATE POLICY "Authenticated users can view active AI credit packages"
    ON public.ai_credit_packages FOR SELECT TO authenticated
    USING (is_active = true OR public.is_admin());
CREATE POLICY "Admins can manage AI credit packages"
    ON public.ai_credit_packages FOR ALL TO authenticated
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Purchases: SELECT-only, owner or admin. No direct INSERT/UPDATE — via RPCs only.
CREATE POLICY "Users can view their own AI credit purchases"
    ON public.ai_credit_purchases FOR SELECT TO authenticated
    USING ((select auth.uid()) = user_id OR public.is_admin());

-- ====================================================================
-- 7. TABLE GRANTS FOR API ACCESS (PostgREST / Supabase client)
-- ====================================================================
GRANT SELECT ON public.ai_credit_wallets TO authenticated;
GRANT SELECT ON public.ai_credit_transactions TO authenticated;
GRANT SELECT ON public.ai_credit_purchases TO authenticated;
-- Config tables: table-level grants include write verbs, but RLS above restricts actual
-- writes to is_admin() — same convention as market_items in the market-system migration.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_credit_costs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_credit_packages TO authenticated;
