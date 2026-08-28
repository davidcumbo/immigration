-- Real social engagement for interactive journeys. The feed card previously
-- displayed a deterministic fake like count and only the share action worked.
-- These tables mirror the existing post engagement model while keeping the
-- foreign keys tied to turismo_journeys instead of weakening the post schema.
--
-- 2026-08-28 — CORRECTED AND APPLIED. This file was authored on 08-21 but never
-- reached production; the 2026-08-27 outage investigation found it missing (three
-- absent tables producing 404s on /rest/v1/turismo_journey_stamps and ~317
-- failed queries/day for the absent saved_items.journey_id). Applying the
-- original text verbatim would have caused two regressions, both fixed here:
--
--   1. It carried `GRANT SELECT ... TO anon`, written before the 2026-08-27
--      lockdown that removed all anonymous DB access. Re-granting would have
--      silently reopened anon reads on four tables. Anon is now granted nothing.
--
--   2. Its saved_items constraints listed 'journey' but predated Shorts saves,
--      so they omitted 'short' and short_id entirely. With two live
--      item_type='short' rows the ADD CONSTRAINT would have failed outright —
--      and had it passed, every Shorts save would have broken. The rewritten
--      constraint below covers all seven types and is structured so a new type
--      costs one line instead of a combinatorial rewrite.
--
-- Every statement is idempotent so the file is safe to re-run.

ALTER TABLE public.turismo_journeys
  ADD COLUMN IF NOT EXISTS likes_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS comments_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reposts_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.turismo_journey_stamps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES public.turismo_journeys(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (journey_id, author_id)
);

CREATE TABLE IF NOT EXISTS public.turismo_journey_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES public.turismo_journeys(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.turismo_journey_comments(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (length(btrim(content)) > 0),
  likes_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.turismo_journey_comment_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES public.turismo_journey_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comment_id, author_id)
);

CREATE TABLE IF NOT EXISTS public.turismo_journey_reposts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES public.turismo_journeys(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (journey_id, author_id)
);

CREATE INDEX IF NOT EXISTS idx_turismo_journey_stamps_journey
  ON public.turismo_journey_stamps (journey_id);
CREATE INDEX IF NOT EXISTS idx_turismo_journey_stamps_author_journey
  ON public.turismo_journey_stamps (author_id, journey_id);
CREATE INDEX IF NOT EXISTS idx_turismo_journey_comments_journey_created
  ON public.turismo_journey_comments (journey_id, created_at);
CREATE INDEX IF NOT EXISTS idx_turismo_journey_comments_parent
  ON public.turismo_journey_comments (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_turismo_journey_comment_likes_author_comment
  ON public.turismo_journey_comment_likes (author_id, comment_id);
CREATE INDEX IF NOT EXISTS idx_turismo_journey_reposts_journey
  ON public.turismo_journey_reposts (journey_id);
CREATE INDEX IF NOT EXISTS idx_turismo_journey_reposts_author_created
  ON public.turismo_journey_reposts (author_id, created_at DESC);

ALTER TABLE public.turismo_journey_stamps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turismo_journey_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turismo_journey_comment_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turismo_journey_reposts ENABLE ROW LEVEL SECURITY;

-- Engagement is visible only when its parent journey is readable. Draft-journey
-- activity stays private to its owner; published-journey activity is visible to
-- any signed-in viewer. (Pre-lockdown this clause also served anonymous
-- visitors; anon now holds no table grant at all, so RLS never runs for them.)
DROP POLICY IF EXISTS "Readable journey stamps are visible" ON public.turismo_journey_stamps;
CREATE POLICY "Readable journey stamps are visible" ON public.turismo_journey_stamps
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.turismo_journeys j
      WHERE j.id = journey_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Authenticated users can stamp readable journeys" ON public.turismo_journey_stamps;
CREATE POLICY "Authenticated users can stamp readable journeys" ON public.turismo_journey_stamps
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND EXISTS (
      SELECT 1 FROM public.turismo_journeys j
      WHERE j.id = journey_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Users can remove their journey stamps" ON public.turismo_journey_stamps;
CREATE POLICY "Users can remove their journey stamps" ON public.turismo_journey_stamps
  FOR DELETE USING (auth.uid() = author_id);

DROP POLICY IF EXISTS "Comments on readable journeys are visible" ON public.turismo_journey_comments;
CREATE POLICY "Comments on readable journeys are visible" ON public.turismo_journey_comments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.turismo_journeys j
      WHERE j.id = journey_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Authenticated users can comment on readable journeys" ON public.turismo_journey_comments;
CREATE POLICY "Authenticated users can comment on readable journeys" ON public.turismo_journey_comments
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND EXISTS (
      SELECT 1 FROM public.turismo_journeys j
      WHERE j.id = journey_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Users can delete their journey comments" ON public.turismo_journey_comments;
CREATE POLICY "Users can delete their journey comments" ON public.turismo_journey_comments
  FOR DELETE USING (auth.uid() = author_id);

DROP POLICY IF EXISTS "Likes on readable journey comments are visible" ON public.turismo_journey_comment_likes;
CREATE POLICY "Likes on readable journey comments are visible" ON public.turismo_journey_comment_likes
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.turismo_journey_comments c
      JOIN public.turismo_journeys j ON j.id = c.journey_id
      WHERE c.id = comment_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Authenticated users can like journey comments" ON public.turismo_journey_comment_likes;
CREATE POLICY "Authenticated users can like journey comments" ON public.turismo_journey_comment_likes
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND EXISTS (
      SELECT 1
      FROM public.turismo_journey_comments c
      JOIN public.turismo_journeys j ON j.id = c.journey_id
      WHERE c.id = comment_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Users can remove their journey comment likes" ON public.turismo_journey_comment_likes;
CREATE POLICY "Users can remove their journey comment likes" ON public.turismo_journey_comment_likes
  FOR DELETE USING (auth.uid() = author_id);

DROP POLICY IF EXISTS "Readable journey reposts are visible" ON public.turismo_journey_reposts;
CREATE POLICY "Readable journey reposts are visible" ON public.turismo_journey_reposts
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.turismo_journeys j
      WHERE j.id = journey_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Authenticated users can repost readable journeys" ON public.turismo_journey_reposts;
CREATE POLICY "Authenticated users can repost readable journeys" ON public.turismo_journey_reposts
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND EXISTS (
      SELECT 1 FROM public.turismo_journeys j
      WHERE j.id = journey_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );
DROP POLICY IF EXISTS "Users can remove their journey reposts" ON public.turismo_journey_reposts;
CREATE POLICY "Users can remove their journey reposts" ON public.turismo_journey_reposts
  FOR DELETE USING (auth.uid() = author_id);

CREATE OR REPLACE FUNCTION public.sync_turismo_journey_likes_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.turismo_journeys SET likes_count = likes_count + 1 WHERE id = NEW.journey_id;
    RETURN NEW;
  END IF;
  UPDATE public.turismo_journeys SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = OLD.journey_id;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_turismo_journey_comments_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.turismo_journeys SET comments_count = comments_count + 1 WHERE id = NEW.journey_id;
    RETURN NEW;
  END IF;
  UPDATE public.turismo_journeys SET comments_count = GREATEST(comments_count - 1, 0) WHERE id = OLD.journey_id;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_turismo_journey_reposts_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.turismo_journeys SET reposts_count = reposts_count + 1 WHERE id = NEW.journey_id;
    RETURN NEW;
  END IF;
  UPDATE public.turismo_journeys SET reposts_count = GREATEST(reposts_count - 1, 0) WHERE id = OLD.journey_id;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_turismo_journey_comment_likes_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.turismo_journey_comments SET likes_count = likes_count + 1 WHERE id = NEW.comment_id;
    RETURN NEW;
  END IF;
  UPDATE public.turismo_journey_comments SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = OLD.comment_id;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_turismo_journey_likes_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_turismo_journey_comments_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_turismo_journey_reposts_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_turismo_journey_comment_likes_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_turismo_journey_stamps_count ON public.turismo_journey_stamps;
CREATE TRIGGER trg_turismo_journey_stamps_count
  AFTER INSERT OR DELETE ON public.turismo_journey_stamps
  FOR EACH ROW EXECUTE FUNCTION public.sync_turismo_journey_likes_count();

DROP TRIGGER IF EXISTS trg_turismo_journey_comments_count ON public.turismo_journey_comments;
CREATE TRIGGER trg_turismo_journey_comments_count
  AFTER INSERT OR DELETE ON public.turismo_journey_comments
  FOR EACH ROW EXECUTE FUNCTION public.sync_turismo_journey_comments_count();

DROP TRIGGER IF EXISTS trg_turismo_journey_reposts_count ON public.turismo_journey_reposts;
CREATE TRIGGER trg_turismo_journey_reposts_count
  AFTER INSERT OR DELETE ON public.turismo_journey_reposts
  FOR EACH ROW EXECUTE FUNCTION public.sync_turismo_journey_reposts_count();

DROP TRIGGER IF EXISTS trg_turismo_journey_comment_likes_count ON public.turismo_journey_comment_likes;
CREATE TRIGGER trg_turismo_journey_comment_likes_count
  AFTER INSERT OR DELETE ON public.turismo_journey_comment_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_turismo_journey_comment_likes_count();

-- Re-runnable drift repair for all three top-level counters.
WITH engagement AS (
  SELECT j.id,
         COALESCE(s.total, 0) AS likes,
         COALESCE(c.total, 0) AS comments,
         COALESCE(r.total, 0) AS reposts
  FROM public.turismo_journeys j
  LEFT JOIN (SELECT journey_id, count(*) AS total FROM public.turismo_journey_stamps GROUP BY journey_id) s ON s.journey_id = j.id
  LEFT JOIN (SELECT journey_id, count(*) AS total FROM public.turismo_journey_comments GROUP BY journey_id) c ON c.journey_id = j.id
  LEFT JOIN (SELECT journey_id, count(*) AS total FROM public.turismo_journey_reposts GROUP BY journey_id) r ON r.journey_id = j.id
)
UPDATE public.turismo_journeys j
SET likes_count = engagement.likes,
    comments_count = engagement.comments,
    reposts_count = engagement.reposts
FROM engagement
WHERE j.id = engagement.id;

-- Grants: authenticated only. anon deliberately receives nothing — see the
-- 20260827104755 lockdown. Engagement rides the /api/public/ RPC surface for
-- signed-out visitors, never a direct table read.
REVOKE UPDATE (likes_count, comments_count, reposts_count) ON public.turismo_journeys FROM anon, authenticated;
REVOKE ALL ON public.turismo_journey_stamps, public.turismo_journey_comments,
  public.turismo_journey_comment_likes, public.turismo_journey_reposts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.turismo_journey_stamps FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.turismo_journey_comments FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.turismo_journey_comment_likes FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.turismo_journey_reposts FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.turismo_journey_stamps, public.turismo_journey_comments,
  public.turismo_journey_comment_likes, public.turismo_journey_reposts TO authenticated;

-- saved_items is intentionally polymorphic. Extend it for journeys without
-- disturbing the Shorts saves that were added after this file was first written.
ALTER TABLE public.saved_items
  ADD COLUMN IF NOT EXISTS journey_id uuid REFERENCES public.turismo_journeys(id) ON DELETE CASCADE;

ALTER TABLE public.saved_items DROP CONSTRAINT IF EXISTS saved_items_item_type_check;
ALTER TABLE public.saved_items DROP CONSTRAINT IF EXISTS single_item_check;

-- Stated as "exactly one target, and it is the one item_type names" rather than
-- as one OR-branch per type. The original spelled out every branch by hand,
-- which is precisely how 'short' came to be silently dropped from the list.
ALTER TABLE public.saved_items
  ADD CONSTRAINT saved_items_item_type_check
    CHECK (item_type IN ('post', 'job', 'accommodation', 'message', 'direct_message', 'short', 'journey')),
  ADD CONSTRAINT single_item_check CHECK (
    (post_id IS NOT NULL)::int
    + (job_id IS NOT NULL)::int
    + (accommodation_id IS NOT NULL)::int
    + (message_id IS NOT NULL)::int
    + (direct_message_id IS NOT NULL)::int
    + (short_id IS NOT NULL)::int
    + (journey_id IS NOT NULL)::int = 1
    AND CASE item_type
      WHEN 'post' THEN post_id IS NOT NULL
      WHEN 'job' THEN job_id IS NOT NULL
      WHEN 'accommodation' THEN accommodation_id IS NOT NULL
      WHEN 'message' THEN message_id IS NOT NULL
      WHEN 'direct_message' THEN direct_message_id IS NOT NULL
      WHEN 'short' THEN short_id IS NOT NULL
      WHEN 'journey' THEN journey_id IS NOT NULL
      ELSE false
    END
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_journey
  ON public.saved_items (user_id, journey_id) WHERE journey_id IS NOT NULL;
