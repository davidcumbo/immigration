-- ============================================================================
-- Make posts.likes_count / posts.comments_count real.
--
-- CORRECTED FROM THE ORIGINAL DRAFT OF THIS FILE: the repo's
-- 20240328_business_posts_and_bookings.sql shows these columns as existing
-- since day one with DEFAULT 0, and the original version of this migration
-- assumed that and only added the missing trigger. Applying it against the
-- live database failed immediately — `column p.likes_count does not exist`.
-- Checked information_schema.columns directly: live `public.posts` has NEVER
-- had these columns at all (repo drift again, same class of issue as
-- is_admin() elsewhere). Section 0 below adds them; everything after is the
-- originally-planned trigger + backfill + lockdown.
--
-- Also checked before writing the trigger logic: a second table,
-- `public.post_reactions` (post_id, user_id, reaction), exists live with real
-- rows and its own compliance-gate RLS policies, but is referenced NOWHERE in
-- the actual application code — grep across src/ turns up nothing outside the
-- generated database.types.ts. `public.stamps` is what Feed.tsx/PostCard.tsx/
-- BusinessPage.tsx actually query for likes, so that's the correct source for
-- these counters. `post_reactions` looks like a half-finished migration toward
-- a richer reaction system that never got wired to the frontend — worth the
-- app owner's attention separately, not something to guess at and merge into
-- this fix.
--
-- Two consequences of the missing columns, one of them a live bug:
--   * BusinessPage already renders `post.likes_count`/`post.comments_count`
--     (BusinessPage.tsx:1918-1919) — always undefined, always shows 0/0.
--   * Feed.tsx worked around the missing columns by embedding
--     `stamps:stamps(author_id)` and `comments:comments(id)` — pulling EVERY
--     like and EVERY comment row for all 20 posts on a page purely to call
--     .length on them. Response size grew with total engagement rather than
--     page size; one popular post was enough to make the feed unloadable for
--     everyone.
--
-- This migration is a HARD PREREQUISITE for the Feed.tsx change that reads
-- these columns. Apply it (and let the backfill finish) BEFORE deploying that
-- frontend build, or every post renders 0 likes / 0 comments.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 0. The columns themselves.
-- --------------------------------------------------------------------------
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS likes_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS comments_count integer NOT NULL DEFAULT 0;

-- --------------------------------------------------------------------------
-- 1. Keep the counters in step with the source tables.
--
-- SECURITY DEFINER because the counter must reflect the true total, not the
-- caller's RLS-filtered view of `stamps`/`comments`. search_path is pinned —
-- see 20260808102000_search_path_hardening.sql for why that is not optional on
-- a SECURITY DEFINER function.
--
-- `UPDATE ... SET c = c + 1` is atomic under concurrent transactions (the row
-- lock is taken by the UPDATE itself), so simultaneous likes cannot lose a count.
-- GREATEST(...,0) keeps a counter from going negative if rows are ever removed
-- out-of-band (e.g. a manual DELETE, or a cascade that fires twice).
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_post_likes_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET likes_count = COALESCE(likes_count, 0) + 1 WHERE id = NEW.post_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.posts SET likes_count = GREATEST(COALESCE(likes_count, 0) - 1, 0) WHERE id = OLD.post_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_post_comments_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET comments_count = COALESCE(comments_count, 0) + 1 WHERE id = NEW.post_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.posts SET comments_count = GREATEST(COALESCE(comments_count, 0) - 1, 0) WHERE id = OLD.post_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

-- Trigger functions must never be reachable as RPCs.
REVOKE ALL ON FUNCTION public.sync_post_likes_count()    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_post_comments_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_stamps_sync_post_count ON public.stamps;
CREATE TRIGGER trg_stamps_sync_post_count
  AFTER INSERT OR DELETE ON public.stamps
  FOR EACH ROW EXECUTE FUNCTION public.sync_post_likes_count();

DROP TRIGGER IF EXISTS trg_comments_sync_post_count ON public.comments;
CREATE TRIGGER trg_comments_sync_post_count
  AFTER INSERT OR DELETE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.sync_post_comments_count();

-- --------------------------------------------------------------------------
-- 2. Backfill from the real rows.
--
-- Single pass with a LEFT JOIN against grouped counts rather than two correlated
-- subqueries per row. The WHERE clause makes this re-runnable at any time (it is
-- also the drift-repair query if a counter is ever suspected wrong) and avoids
-- rewriting rows that are already correct.
-- --------------------------------------------------------------------------
WITH counts AS (
  SELECT p.id,
         COALESCE(s.n, 0) AS likes,
         COALESCE(c.n, 0) AS comments
  FROM public.posts p
  LEFT JOIN (SELECT post_id, count(*) AS n FROM public.stamps   GROUP BY post_id) s ON s.post_id = p.id
  LEFT JOIN (SELECT post_id, count(*) AS n FROM public.comments GROUP BY post_id) c ON c.post_id = p.id
)
UPDATE public.posts p
   SET likes_count    = counts.likes,
       comments_count = counts.comments
  FROM counts
 WHERE p.id = counts.id
   AND (COALESCE(p.likes_count, 0)    IS DISTINCT FROM counts.likes
     OR COALESCE(p.comments_count, 0) IS DISTINCT FROM counts.comments);

-- --------------------------------------------------------------------------
-- 3. Counters are derived state — a client must never write them directly.
--    (Default privileges on this project grant ALL to anon/authenticated, so
--    column-level revokes are the only thing standing between a user and a
--    self-declared "10,000 likes" post. See the GOTCHA in 20260808103000.)
-- --------------------------------------------------------------------------
REVOKE UPDATE (likes_count, comments_count) ON public.posts FROM anon, authenticated;
