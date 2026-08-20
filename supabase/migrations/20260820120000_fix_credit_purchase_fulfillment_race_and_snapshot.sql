-- Fixes two bugs found in code review of ai_admin_fulfill_credit_purchase:
--
-- 1. Double-credit race: the old version credited the wallet unconditionally, then updated
--    the request row with no FOUND check. A duplicate call (double-click, two admin tabs, a
--    stale modal resubmit) for the same request_id credited the wallet twice while only one
--    request row flipped to 'approved' - invisible in the audit trail.
--
-- 2. Ignored snapshot: ai_credit_purchase_requests.credits_amount is explicitly commented
--    "snapshot at request time," but the old function re-read the package's CURRENT
--    credits_amount instead - if an admin edited the package between request and
--    fulfillment, the user was credited a different amount than they were quoted.
--
-- Fix: when a request_id is given, SELECT ... FOR UPDATE locks that specific row first. A
-- concurrent/duplicate call blocks on the lock, then correctly finds nothing once the first
-- call commits (status is no longer 'pending') and raises instead of silently double-crediting.
-- The locked row's own credits_amount is what gets credited, not the package's live price.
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
    v_req_id UUID;
    v_credits INT;
    v_pkg_name TEXT;
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    SELECT name INTO v_pkg_name FROM public.ai_credit_packages WHERE id = p_package_id;
    IF v_pkg_name IS NULL THEN
        RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF p_request_id IS NOT NULL THEN
        -- A specific request was cited (the normal admin-UI path): it must still be pending,
        -- and locking it here is what makes a concurrent duplicate call safe (see header comment).
        SELECT id, credits_amount INTO v_req_id, v_credits
        FROM public.ai_credit_purchase_requests
        WHERE id = p_request_id AND status = 'pending'
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pedido não encontrado, já processado ou cancelado.' USING ERRCODE = 'P0002';
        END IF;
    ELSE
        -- No specific request cited (a direct manual grant) - best-effort match+lock a pending
        -- request for this user/package so its snapshotted amount is still honoured if one exists.
        SELECT id, credits_amount INTO v_req_id, v_credits
        FROM public.ai_credit_purchase_requests
        WHERE user_id = p_user_id AND package_id = p_package_id AND status = 'pending'
        FOR UPDATE;

        IF NOT FOUND THEN
            SELECT credits_amount INTO v_credits FROM public.ai_credit_packages WHERE id = p_package_id;
        END IF;
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    UPDATE public.ai_credit_wallets
    SET balance = balance + v_credits,
        lifetime_purchased = lifetime_purchased + v_credits
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, 'purchase', v_credits, v_new_balance, 'Compra manual: ' || v_pkg_name, v_uid)
    RETURNING id INTO v_transaction_id;

    IF v_req_id IS NOT NULL THEN
        UPDATE public.ai_credit_purchase_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(),
            transaction_id = v_transaction_id, handled_note = p_note
        WHERE id = v_req_id;
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id);
    PERFORM public.fin_audit('ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id,
        jsonb_build_object('user_id', p_user_id, 'package_id', p_package_id, 'credits_amount', v_credits));

    RETURN jsonb_build_object('success', true, 'transaction_id', v_transaction_id, 'new_balance', v_new_balance);
END;
$$;
