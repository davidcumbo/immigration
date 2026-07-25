-- ============================================================================
-- Security hardening (2026-07-24) — three access-control/economic vulnerabilities
-- found in a review and verified fixed with behavioral tests. Already applied to
-- the live DB via Supabase migrations; this file mirrors them for the repo.
-- ============================================================================

-- (1) CRITICAL — privilege escalation. A user could set their own
--     profiles.role='admin' (or email='<hardcoded admin email>') and pass every
--     RLS policy that checks profiles.role/email. The guard only covered `status`
--     AND its trigger was scoped BEFORE UPDATE OF status, so a role-only update
--     never even fired it. Guard all privileged columns and fire on every update.
CREATE OR REPLACE FUNCTION public.enforce_admin_status_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NEW.role      IS DISTINCT FROM OLD.role
   OR NEW.status    IS DISTINCT FROM OLD.status
   OR NEW.is_banned IS DISTINCT FROM OLD.is_banned
   OR NEW.email     IS DISTINCT FROM OLD.email)
     AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an admin can change privileged profile fields (role/status/is_banned/email).';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS profiles_admin_status_change_guard ON public.profiles;
CREATE TRIGGER profiles_admin_status_change_guard
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_status_changes();

-- (2) CRITICAL — unlimited free coins. claim_free_coins() granted 250 coins on
--     every call with no limit. Make it once per user (row-locked).
ALTER TABLE public.market_wallets ADD COLUMN IF NOT EXISTS free_coins_claimed_at timestamptz;
CREATE OR REPLACE FUNCTION public.claim_free_coins()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public' AS $$
DECLARE v_user_id UUID; v_amount NUMERIC(10,2):=250.00; v_new_balance NUMERIC(12,2); v_already timestamptz;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Não autorizado.' USING ERRCODE='42501'; END IF;
  INSERT INTO public.market_wallets (id, balance) VALUES (v_user_id, 0) ON CONFLICT (id) DO NOTHING;
  SELECT free_coins_claimed_at INTO v_already FROM public.market_wallets WHERE id=v_user_id FOR UPDATE;
  IF v_already IS NOT NULL THEN RAISE EXCEPTION 'Bónus de boas-vindas já foi resgatado.' USING ERRCODE='D0005'; END IF;
  UPDATE public.market_wallets SET balance=balance+v_amount, free_coins_claimed_at=now()
   WHERE id=v_user_id RETURNING balance INTO v_new_balance;
  RETURN jsonb_build_object('success',true,'claimed_amount',v_amount,'new_balance',v_new_balance);
END;
$$;

-- (3) HIGH — business self-approval. Owners could self-set status='active' /
--     is_verified=true (no column guard), bypassing moderation + faking the badge.
CREATE OR REPLACE FUNCTION public.enforce_business_moderation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_verified := false;
      IF NEW.status = 'active' THEN NEW.status := 'pending'; END IF;
    ELSE
      IF NEW.is_verified IS DISTINCT FROM OLD.is_verified AND NEW.is_verified = true THEN
        RAISE EXCEPTION 'Only an admin can verify a business.';
      END IF;
      IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Only an admin can activate a business (moderation review required).';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS business_moderation_guard ON public.business_profiles;
CREATE TRIGGER business_moderation_guard
  BEFORE INSERT OR UPDATE ON public.business_profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_business_moderation();

-- (4) Lock down maintenance functions to cron/service (create_booking_reminders
--     even toggles RLS off on notifications).
REVOKE EXECUTE ON FUNCTION public.create_booking_reminders()   FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_expired_turism_post() FROM PUBLIC, anon, authenticated;
