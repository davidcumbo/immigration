-- ============================================================================
-- Reposts, mirroring the existing post-likes pattern exactly: stamps /
-- posts.likes_count / sync_post_likes_count (see
-- 20260808101000_post_engagement_counters.sql), same shape comment_likes just
-- used (20260815100000_comment_likes.sql).
--
-- Scope decision (owner, 2026-08-15): a repost does NOT get re-injected into
-- the global feed (this app's feed is global/chronological, not a following
-- graph, so broadcasting every repost there risked feeling like spam). It's a
-- toggleable button + real count, and shows up on the reposting user's own
-- profile (new "Reposts" tab) — same real-backend bar as comment likes, just
-- scoped differently on the read side.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.reposts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(post_id, author_id) -- one repost per user per post
);

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS reposts_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.reposts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can see reposts" ON public.reposts
  FOR SELECT USING (true);

CREATE POLICY "Authenticated users can repost" ON public.reposts
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can remove their own repost" ON public.reposts
  FOR DELETE USING (auth.uid() = author_id);

-- "Did I repost this?" batched lookups.
CREATE INDEX IF NOT EXISTS idx_reposts_post_id
  ON public.reposts (post_id);

CREATE INDEX IF NOT EXISTS idx_reposts_author_post
  ON public.reposts (author_id, post_id);

-- Profile "Reposts" tab: this user's reposts, newest first.
CREATE INDEX IF NOT EXISTS idx_reposts_author_created
  ON public.reposts (author_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.sync_post_reposts_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET reposts_count = COALESCE(reposts_count, 0) + 1 WHERE id = NEW.post_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.posts SET reposts_count = GREATEST(COALESCE(reposts_count, 0) - 1, 0) WHERE id = OLD.post_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_post_reposts_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reposts_sync_count ON public.reposts;
CREATE TRIGGER trg_reposts_sync_count
  AFTER INSERT OR DELETE ON public.reposts
  FOR EACH ROW EXECUTE FUNCTION public.sync_post_reposts_count();

-- This project's default privileges grant ALL on new public tables to anon AND
-- authenticated (see reference_supabase memory GOTCHA) — RLS above already
-- restricts row access correctly, but explicitly narrowing the grants too is
-- the same belt-and-suspenders posture posts.likes_count/comments.likes_count use.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.reposts FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.reposts TO authenticated;
GRANT SELECT ON public.reposts TO anon;

REVOKE UPDATE (reposts_count) ON public.posts FROM anon, authenticated;
