-- Defense in depth for the AI credits money tables.
--
-- Supabase ships with ALTER DEFAULT PRIVILEGES granting ALL on new public tables to anon and
-- authenticated, so the `GRANT SELECT` in 20260726000000_ai_credits_system.sql did not actually
-- restrict anything — every new ai_credit_* table silently had INSERT/UPDATE/DELETE granted to
-- both roles. RLS was (and is) correctly blocking those writes, but that left only ONE layer.
-- Revoke the write privileges so table grants and RLS are two independent barriers: even if an
-- RLS policy were ever misconfigured, the role still has no write privilege on the money tables.
--
-- LESSON: on this project, `GRANT SELECT` alone never restricts a new table — you must REVOKE
-- the defaults explicitly. Verify with information_schema.role_table_grants after any migration
-- that creates a table holding money or other privilege-bearing data.

-- Ledger/wallet/purchase tables: read-only for clients, all mutations via SECURITY DEFINER RPCs.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ai_credit_wallets FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ai_credit_transactions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ai_credit_purchases FROM anon, authenticated;

-- Config tables: admins legitimately write these from the Admin > Credits tab through PostgREST,
-- so `authenticated` keeps write privileges and the is_admin() RLS policies decide who may use
-- them (same convention as market_items). anon has no business here at all.
REVOKE ALL ON public.ai_credit_costs FROM anon;
REVOKE ALL ON public.ai_credit_packages FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.ai_credit_costs FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.ai_credit_packages FROM authenticated;

-- Signed-out visitors never need to read any of this.
REVOKE ALL ON public.ai_credit_wallets FROM anon;
REVOKE ALL ON public.ai_credit_transactions FROM anon;
REVOKE ALL ON public.ai_credit_purchases FROM anon;

-- Re-assert the intended read access.
GRANT SELECT ON public.ai_credit_wallets TO authenticated;
GRANT SELECT ON public.ai_credit_transactions TO authenticated;
GRANT SELECT ON public.ai_credit_purchases TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_credit_costs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_credit_packages TO authenticated;
