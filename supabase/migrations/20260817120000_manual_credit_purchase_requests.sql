-- Manual credit-pack purchases, mirroring the existing manual AI-plan subscription
-- flow (ai_subscription_requests / ai_request_subscription / ai_admin_activate_subscription):
-- a user "requests" a package, gets handed to the support chat, staff confirm the bank
-- transfer, then an admin/permissioned worker fulfills the request and the ledger is
-- credited. No Stripe involved.

-- 1. ai_credit_packages no longer requires a Stripe price — a manually-fulfilled
--    package doesn't have (or need) one. Packages that DO set stripe_price_id can still
--    be checked out online later; this just unblocks admin-created manual-only packages.
ALTER TABLE public.ai_credit_packages ALTER COLUMN stripe_price_id DROP NOT NULL;

-- 2. Request table (same shape as ai_subscription_requests: select-only RLS, every
--    write goes through a SECURITY DEFINER RPC, one pending request per user).
CREATE TABLE IF NOT EXISTS public.ai_credit_purchase_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    package_id UUID NOT NULL REFERENCES public.ai_credit_packages(id) ON DELETE CASCADE,
    credits_amount INT NOT NULL CHECK (credits_amount > 0), -- snapshot at request time
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    note TEXT,
    handled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    handled_at TIMESTAMPTZ,
    handled_note TEXT,
    transaction_id UUID REFERENCES public.ai_credit_transactions(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_credit_purchase_requests_one_pending_idx
    ON public.ai_credit_purchase_requests (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ai_credit_purchase_requests_status_idx
    ON public.ai_credit_purchase_requests (status, created_at DESC);

CREATE TRIGGER set_updated_at_ai_credit_purchase_requests
    BEFORE UPDATE ON public.ai_credit_purchase_requests
    FOR EACH ROW EXECUTE FUNCTION set_current_timestamp_updated_at();

ALTER TABLE public.ai_credit_purchase_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY ai_credit_purchase_requests_select ON public.ai_credit_purchase_requests
    FOR SELECT
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.ai_can_manage()) OR (SELECT public.fin_can_view()));

REVOKE ALL ON public.ai_credit_purchase_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_credit_purchase_requests TO authenticated;

-- 3. User-side "I want this pack" RPC — mirrors ai_request_subscription.
CREATE OR REPLACE FUNCTION public.ai_request_credit_purchase(
    p_package_id UUID,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_pkg public.ai_credit_packages%ROWTYPE;
    v_request_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pkg FROM public.ai_credit_packages WHERE id = p_package_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_purchase_requests (user_id, package_id, credits_amount, note)
    VALUES (v_uid, p_package_id, v_pkg.credits_amount, nullif(btrim(coalesce(p_note, '')), ''))
    ON CONFLICT (user_id) WHERE status = 'pending'
    DO UPDATE SET package_id = EXCLUDED.package_id, credits_amount = EXCLUDED.credits_amount,
        note = EXCLUDED.note, updated_at = now()
    RETURNING id INTO v_request_id;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request_id,
        'package_name', v_pkg.name,
        'credits_amount', v_pkg.credits_amount,
        'price_cents', v_pkg.price_cents,
        'currency', v_pkg.currency
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_request_credit_purchase(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_request_credit_purchase(UUID, TEXT) TO authenticated;

-- 4. User-side cancel — mirrors ai_cancel_my_request.
CREATE OR REPLACE FUNCTION public.ai_cancel_my_credit_request()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_count INT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.ai_credit_purchase_requests
    SET status = 'cancelled', updated_at = now()
    WHERE user_id = v_uid AND status = 'pending';

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('success', true, 'cancelled', v_count > 0);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_cancel_my_credit_request() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_cancel_my_credit_request() TO authenticated;

-- 5. Admin/permissioned-worker fulfillment RPC — mirrors ai_admin_activate_subscription:
--    ai_can_manage()-gated (admin OR worker with the ai_credits permission), so it does
--    its own inline wallet/ledger writes rather than calling admin_grant_credits (which
--    is is_admin()-only, matching why the subscription-activation RPC does the same).
CREATE OR REPLACE FUNCTION public.ai_admin_fulfill_credit_purchase(
    p_user_id UUID,
    p_package_id UUID,
    p_request_id UUID DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_pkg public.ai_credit_packages%ROWTYPE;
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pkg FROM public.ai_credit_packages WHERE id = p_package_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    UPDATE public.ai_credit_wallets
    SET balance = balance + v_pkg.credits_amount,
        lifetime_purchased = lifetime_purchased + v_pkg.credits_amount
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, 'purchase', v_pkg.credits_amount, v_new_balance,
            'Compra manual: ' || v_pkg.name, v_uid)
    RETURNING id INTO v_transaction_id;

    IF p_request_id IS NOT NULL THEN
        UPDATE public.ai_credit_purchase_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(),
            transaction_id = v_transaction_id, handled_note = p_note
        WHERE id = p_request_id AND status = 'pending';
    ELSE
        UPDATE public.ai_credit_purchase_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(),
            transaction_id = v_transaction_id, handled_note = p_note
        WHERE user_id = p_user_id AND package_id = p_package_id AND status = 'pending';
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id);
    PERFORM public.fin_audit('ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id,
        jsonb_build_object('user_id', p_user_id, 'package_id', p_package_id, 'credits_amount', v_pkg.credits_amount));

    RETURN jsonb_build_object('success', true, 'transaction_id', v_transaction_id, 'new_balance', v_new_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_fulfill_credit_purchase(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_fulfill_credit_purchase(UUID, UUID, UUID, TEXT) TO authenticated;

-- 6. Admin/permissioned-worker reject — mirrors ai_admin_reject_request.
CREATE OR REPLACE FUNCTION public.ai_admin_reject_credit_request(
    p_request_id UUID,
    p_note TEXT DEFAULT NULL
)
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

    UPDATE public.ai_credit_purchase_requests
    SET status = 'rejected', handled_by = v_uid, handled_at = now(), handled_note = p_note
    WHERE id = p_request_id AND status = 'pending';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pedido não encontrado ou já processado.' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_credit_purchase_rejected', 'ai_credit_purchase_request', p_request_id);
    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_admin_reject_credit_request(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_admin_reject_credit_request(UUID, TEXT) TO authenticated;
