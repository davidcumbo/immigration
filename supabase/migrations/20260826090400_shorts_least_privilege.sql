-- Shorts — least-privilege pass on the new functions.
--
-- The three counter triggers and the touch trigger were created with the default
-- PUBLIC EXECUTE grant, which PostgREST turns into callable /rest/v1/rpc/ endpoints.
-- PostgreSQL does not check EXECUTE when a trigger fires, so revoking this costs the
-- triggers nothing while removing four needless RPC endpoints from the attack surface.
-- This mirrors the same revoke applied to the platform's other trigger functions in the
-- 2026-07-24 security hardening pass.

REVOKE ALL ON FUNCTION public.sync_short_comments_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_short_likes_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_short_saves_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_shorts_updated_at() FROM PUBLIC, anon, authenticated;

-- shorts_can_manage_page/shorts_can_moderate stay callable: both are self-scoped
-- ("may *I* do this?") and disclose nothing about anyone else, and the RESTRICTIVE
-- comment-visibility policy needs anon to hold EXECUTE on shorts_can_moderate.
-- public.is_admin() is exposed the same way and for the same reason.

COMMENT ON TABLE public.shorts_rate_limits IS
  'RPC-only abuse counters. Intentionally has RLS enabled with no policy AND no role grants: nothing outside a SECURITY DEFINER function may read or write it, so it fails closed twice over.';

NOTIFY pgrst, 'reload schema';
