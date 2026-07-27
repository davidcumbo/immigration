-- ============================================================================
-- Migration: admin post moderation
-- Created At: 2026-07-26
--
-- posts only had posts_delete_own (author_id = auth.uid()), so an admin could not
-- take down another account's content from the admin panel. Every table referencing
-- posts (comments, post_reactions, stamps, saved_items, post_community_groups) is
-- ON DELETE CASCADE, so a removal leaves nothing orphaned.
--
-- Verified on the live database: an ordinary user still cannot delete someone
-- else's business post, an admin can, and the post's comments cascade away with it.
-- ============================================================================

DROP POLICY IF EXISTS "Admins can delete any post" ON public.posts;
CREATE POLICY "Admins can delete any post"
    ON public.posts FOR DELETE TO authenticated
    USING ((select public.is_admin()));

NOTIFY pgrst, 'reload schema';
