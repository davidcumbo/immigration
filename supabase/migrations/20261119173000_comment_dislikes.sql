-- ============================================================================
-- Per-comment dislikes (broken-heart), mirroring comment_likes.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.comment_dislikes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(comment_id, author_id)
);

ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS dislikes_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.comment_dislikes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can see comment dislikes" ON public.comment_dislikes
  FOR SELECT USING (true);

CREATE POLICY "Authenticated users can dislike comments" ON public.comment_dislikes
  FOR INSERT WITH CHECK (auth.uid() = author_id);

CREATE POLICY "Users can remove their own comment dislike" ON public.comment_dislikes
  FOR DELETE USING (auth.uid() = author_id);

CREATE INDEX IF NOT EXISTS idx_comment_dislikes_comment_id
  ON public.comment_dislikes (comment_id);

CREATE INDEX IF NOT EXISTS idx_comment_dislikes_author_comment
  ON public.comment_dislikes (author_id, comment_id);

CREATE OR REPLACE FUNCTION public.sync_comment_dislikes_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.comments SET dislikes_count = COALESCE(dislikes_count, 0) + 1 WHERE id = NEW.comment_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.comments SET dislikes_count = GREATEST(COALESCE(dislikes_count, 0) - 1, 0) WHERE id = OLD.comment_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_comment_dislikes_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_comment_dislikes_sync_count ON public.comment_dislikes;
CREATE TRIGGER trg_comment_dislikes_sync_count
  AFTER INSERT OR DELETE ON public.comment_dislikes
  FOR EACH ROW EXECUTE FUNCTION public.sync_comment_dislikes_count();

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.comment_dislikes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.comment_dislikes TO authenticated;
GRANT SELECT ON public.comment_dislikes TO anon;

REVOKE UPDATE (dislikes_count) ON public.comments FROM anon, authenticated;

-- Journey comments (same shape)
CREATE TABLE IF NOT EXISTS public.turismo_journey_comment_dislikes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES public.turismo_journey_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comment_id, author_id)
);

ALTER TABLE public.turismo_journey_comments
  ADD COLUMN IF NOT EXISTS dislikes_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.turismo_journey_comment_dislikes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Dislikes on readable journey comments are visible" ON public.turismo_journey_comment_dislikes;
CREATE POLICY "Dislikes on readable journey comments are visible" ON public.turismo_journey_comment_dislikes
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.turismo_journey_comments c
      JOIN public.turismo_journeys j ON j.id = c.journey_id
      WHERE c.id = turismo_journey_comment_dislikes.comment_id
        AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );

DROP POLICY IF EXISTS "Authenticated users can dislike journey comments" ON public.turismo_journey_comment_dislikes;
CREATE POLICY "Authenticated users can dislike journey comments" ON public.turismo_journey_comment_dislikes
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND EXISTS (
      SELECT 1
      FROM public.turismo_journey_comments c
      JOIN public.turismo_journeys j ON j.id = c.journey_id
      WHERE c.id = comment_id AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
  );

DROP POLICY IF EXISTS "Users can remove their journey comment dislikes" ON public.turismo_journey_comment_dislikes;
CREATE POLICY "Users can remove their journey comment dislikes" ON public.turismo_journey_comment_dislikes
  FOR DELETE USING (auth.uid() = author_id);

CREATE INDEX IF NOT EXISTS idx_turismo_journey_comment_dislikes_author_comment
  ON public.turismo_journey_comment_dislikes (author_id, comment_id);

CREATE OR REPLACE FUNCTION public.sync_turismo_journey_comment_dislikes_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.turismo_journey_comments
      SET dislikes_count = COALESCE(dislikes_count, 0) + 1 WHERE id = NEW.comment_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.turismo_journey_comments
      SET dislikes_count = GREATEST(COALESCE(dislikes_count, 0) - 1, 0) WHERE id = OLD.comment_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_turismo_journey_comment_dislikes_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_turismo_journey_comment_dislikes_sync_count ON public.turismo_journey_comment_dislikes;
CREATE TRIGGER trg_turismo_journey_comment_dislikes_sync_count
  AFTER INSERT OR DELETE ON public.turismo_journey_comment_dislikes
  FOR EACH ROW EXECUTE FUNCTION public.sync_turismo_journey_comment_dislikes_count();

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.turismo_journey_comment_dislikes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.turismo_journey_comment_dislikes TO authenticated;
GRANT SELECT ON public.turismo_journey_comment_dislikes TO anon;

REVOKE UPDATE (dislikes_count) ON public.turismo_journey_comments FROM anon, authenticated;
