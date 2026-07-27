-- ============================================================================
-- Migration: business followers
-- Created At: 2026-07-26
--
-- Any signed-in user can follow a business page. A row IS the follow: there is no
-- UPDATE path and no UPDATE grant, so a follow can only be created by its own owner
-- and removed by that owner (or an admin). business_profiles carries a denormalised
-- followers_count kept in sync by trigger, so listing pages never run a COUNT per row.
--
-- Verified behaviourally on the live database: follow works, the counter tracks
-- both directions, duplicates are rejected by the unique index, following on behalf
-- of another user is rejected by RLS, another user cannot delete your follow, and a
-- user under a pending compliance demand cannot follow at all.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.business_followers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.business_profiles(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (business_id, user_id)
);

CREATE INDEX IF NOT EXISTS business_followers_business_idx ON public.business_followers (business_id);
CREATE INDEX IF NOT EXISTS business_followers_user_idx     ON public.business_followers (user_id, created_at DESC);

ALTER TABLE public.business_profiles
    ADD COLUMN IF NOT EXISTS followers_count INT NOT NULL DEFAULT 0;

-- SECURITY DEFINER so a follower can move the counter on a business row they do not
-- own. The business moderation trigger still guards status/is_verified; this only
-- ever touches followers_count.
CREATE OR REPLACE FUNCTION public.sync_business_followers_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.business_profiles
           SET followers_count = followers_count + 1
         WHERE id = NEW.business_id;
        RETURN NEW;
    ELSE
        UPDATE public.business_profiles
           SET followers_count = GREATEST(followers_count - 1, 0)
         WHERE id = OLD.business_id;
        RETURN OLD;
    END IF;
END;
$fn$;

DROP TRIGGER IF EXISTS business_followers_count_sync ON public.business_followers;
CREATE TRIGGER business_followers_count_sync
    AFTER INSERT OR DELETE ON public.business_followers
    FOR EACH ROW EXECUTE FUNCTION public.sync_business_followers_count();

-- Default privileges in this project grant ALL on new tables to anon+authenticated,
-- so strip back to exactly what the feature needs. No UPDATE for anyone.
REVOKE ALL ON public.business_followers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.business_followers TO authenticated;

ALTER TABLE public.business_followers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Followers are visible to signed-in users" ON public.business_followers;
CREATE POLICY "Followers are visible to signed-in users"
    ON public.business_followers FOR SELECT TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Users follow as themselves" ON public.business_followers;
CREATE POLICY "Users follow as themselves"
    ON public.business_followers FOR INSERT TO authenticated
    WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users unfollow their own follow" ON public.business_followers;
CREATE POLICY "Users unfollow their own follow"
    ON public.business_followers FOR DELETE TO authenticated
    USING ((select auth.uid()) = user_id OR (select public.is_admin()));

-- Same lock as every other content write (see 20260726000002): a user who owes a
-- photo/GPS verification cannot follow either.
DROP POLICY IF EXISTS compliance_gate_insert_business_followers ON public.business_followers;
CREATE POLICY compliance_gate_insert_business_followers
    ON public.business_followers AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (NOT (select public.has_pending_compliance()));

NOTIFY pgrst, 'reload schema';
