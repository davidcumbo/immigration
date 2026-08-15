-- ============================================================================
-- Per-comment likes, mirroring the existing post-likes pattern exactly:
-- stamps / posts.likes_count / sync_post_likes_count (see
-- 20260808101000_post_engagement_counters.sql). Powers the heart+count on
-- each comment in the new Instagram-style comment sheet.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.comment_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(comment_id, author_id) -- one like per user per comment
);

ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS likes_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.comment_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can see comment likes" ON public.comment_likes
  FOR SELECT USING (true);

CREATE POLICY "Authenticated users can like comments" ON public.comment_likes
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can remove their own comment like" ON public.comment_likes
  FOR DELETE USING (auth.uid() = author_id);

-- "Did I like this comment?" lookups and the count itself.
CREATE INDEX IF NOT EXISTS idx_comment_likes_comment_id
  ON public.comment_likes (comment_id);

CREATE INDEX IF NOT EXISTS idx_comment_likes_author_comment
  ON public.comment_likes (author_id, comment_id);

-- Keep comments.likes_count in step with the real rows, same trigger shape as
-- sync_post_likes_count. SECURITY DEFINER + pinned search_path for the same
-- reason as that function: the counter must reflect the true total regardless
-- of the caller's own RLS-filtered view.
CREATE OR REPLACE FUNCTION public.sync_comment_likes_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.comments SET likes_count = COALESCE(likes_count, 0) + 1 WHERE id = NEW.comment_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.comments SET likes_count = GREATEST(COALESCE(likes_count, 0) - 1, 0) WHERE id = OLD.comment_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_comment_likes_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_comment_likes_sync_count ON public.comment_likes;
CREATE TRIGGER trg_comment_likes_sync_count
  AFTER INSERT OR DELETE ON public.comment_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_comment_likes_count();

-- This project's default privileges grant ALL on new public tables to anon AND
-- authenticated (see reference_supabase memory GOTCHA) — RLS above already
-- restricts row access correctly, but explicitly narrowing the grants too is
-- the same belt-and-suspenders posture posts.likes_count uses.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.comment_likes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.comment_likes TO authenticated;
GRANT SELECT ON public.comment_likes TO anon;

REVOKE UPDATE (likes_count) ON public.comments FROM anon, authenticated;
