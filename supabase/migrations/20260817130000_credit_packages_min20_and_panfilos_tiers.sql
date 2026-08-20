-- 1. Packages must grant at least 20 credits ("Panfilos") — owner's explicit minimum for a
--    manually-fulfilled pack, so support staff never have to process a trivial request.
DO $$
DECLARE
    v_conname text;
BEGIN
    SELECT con.conname INTO v_conname
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
    WHERE con.conrelid = 'public.ai_credit_packages'::regclass
      AND con.contype = 'c'
      AND att.attname = 'credits_amount';

    IF v_conname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.ai_credit_packages DROP CONSTRAINT %I', v_conname);
    END IF;

    ALTER TABLE public.ai_credit_packages
        ADD CONSTRAINT ai_credit_packages_credits_amount_check CHECK (credits_amount >= 20);
END $$;

-- 2. Seed 25 linear tiers "Panfilos 1".."Panfilos 25": tier N = N x 20 credits, at a flat
--    EUR 0.15/credit (i.e. EUR 3 per 20-credit step). Priced deliberately ABOVE the effective
--    per-call cost under the cheapest AI plan (owner's explicit ask), so pay-as-you-go buyers
--    are nudged toward subscribing to a plan instead — while still comfortably covering the
--    real Gemini/Workers-AI spend per credit. No stripe_price_id: purely manual fulfillment,
--    same flow as AI plan subscriptions. All admin-editable/deletable afterward.
INSERT INTO public.ai_credit_packages (name, credits_amount, price_cents, currency, stripe_price_id, is_active, sort_order)
SELECT
    'Panfilos ' || n,
    20 * n,
    300 * n,
    'eur',
    NULL,
    true,
    n
FROM generate_series(1, 25) AS n
WHERE NOT EXISTS (SELECT 1 FROM public.ai_credit_packages);
