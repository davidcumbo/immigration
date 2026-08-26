-- Shorts (vertical short-video) — core data model.
--
-- Publishing is restricted to APPROVED business pages (public.business_profiles, the
-- table the app calls "Specialists"): the owner, plus any platform worker holding the
-- new 'shorts' permission, plus admins. Normal users only ever watch and engage.
--
-- Reuse decisions (deliberately NOT new parallel systems):
--   * follows            -> public.business_followers, unchanged
--   * comments + threads -> public.comments gains a nullable short_id, exactly like
--                           public.reports/public.saved_items already do for their own
--                           polymorphic targets. This keeps comment_likes, the reply
--                           threading and the whole CommentSection UI working as-is.
--   * saves              -> public.saved_items gains short_id + item_type 'short'
--   * reports            -> public.reports gains short_id
--   * moderation vocab   -> mirrors public.posts (status/moderated_by/moderated_at)
--
-- NOTE on grants: this project has Supabase's ALTER DEFAULT PRIVILEGES granting ALL on
-- new public tables to anon AND authenticated. `GRANT SELECT` therefore restricts
-- nothing on its own — every table below explicitly REVOKEs write privileges. RLS is a
-- second layer, never the only one.
--
-- NOTE on automation: the database is on a free-tier instance where an every-minute
-- pg_cron job previously took the whole site down, so nothing here schedules a job.
-- Aggregation is amortised inside the engagement RPCs (see the _rpcs migration).

-- ---------------------------------------------------------------------------
-- 0. Central, admin-tunable configuration (single row).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shorts_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Format limits. Mirrored in TypeScript by src/lib/shortsConfig.ts; the database is
  -- the authority for anything that gates a write.
  max_duration_seconds integer NOT NULL DEFAULT 180 CHECK (max_duration_seconds BETWEEN 5 AND 900),
  max_source_bytes bigint NOT NULL DEFAULT 104857600 CHECK (max_source_bytes BETWEEN 1048576 AND 1073741824),
  max_width integer NOT NULL DEFAULT 1080 CHECK (max_width BETWEEN 240 AND 3840),
  max_height integer NOT NULL DEFAULT 1920 CHECK (max_height BETWEEN 240 AND 3840),
  max_frame_rate numeric(5,2) NOT NULL DEFAULT 60 CHECK (max_frame_rate BETWEEN 10 AND 120),
  caption_max_chars integer NOT NULL DEFAULT 2000 CHECK (caption_max_chars BETWEEN 100 AND 2000),
  upload_ttl_seconds integer NOT NULL DEFAULT 600 CHECK (upload_ttl_seconds BETWEEN 60 AND 3600),

  -- Quotas / cost protection, per business page.
  daily_upload_limit integer NOT NULL DEFAULT 20 CHECK (daily_upload_limit >= 0),
  monthly_upload_limit integer NOT NULL DEFAULT 200 CHECK (monthly_upload_limit >= 0),
  monthly_source_bytes_limit bigint NOT NULL DEFAULT 10737418240 CHECK (monthly_source_bytes_limit >= 0),
  total_storage_bytes_limit bigint NOT NULL DEFAULT 53687091200 CHECK (total_storage_bytes_limit >= 0),
  concurrent_upload_limit integer NOT NULL DEFAULT 3 CHECK (concurrent_upload_limit BETWEEN 1 AND 20),

  -- Feature flags (staged rollout).
  shorts_enabled boolean NOT NULL DEFAULT true,
  publishing_enabled boolean NOT NULL DEFAULT true,
  processing_enabled boolean NOT NULL DEFAULT false,
  sponsored_enabled boolean NOT NULL DEFAULT false,
  auto_publish_after_moderation boolean NOT NULL DEFAULT false,

  -- Ranking configuration for the For You feed. Kept as data so the algorithm can be
  -- retuned without a deploy; every consumer clamps what it reads.
  ranking jsonb NOT NULL DEFAULT jsonb_build_object(
    'weight_watch',        3.0,
    'weight_completion',   2.5,
    'weight_like',         1.5,
    'weight_comment',      2.0,
    'weight_share',        3.0,
    'weight_save',         2.5,
    'weight_follow',       4.0,
    'weight_profile_visit',1.0,
    'penalty_skip',        1.0,
    'penalty_not_interested', 6.0,
    'penalty_report',      12.0,
    'confidence_k',        50,
    'prior_quality',       0.15,
    'freshness_half_life_hours', 36,
    'affinity_following',  0.45,
    'affinity_category',   0.18,
    'affinity_country',    0.12,
    'exploration_boost',   0.35,
    'exploration_stages',  '[300, 1500, 8000, 40000, 200000]'::jsonb,
    'exploration_thresholds', '[0.12, 0.18, 0.24, 0.30, 0.36]'::jsonb,
    'max_per_page_in_page', 2
  ),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.shorts_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 1. shorts — the published entity and its processing state machine.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shorts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  business_page_id uuid NOT NULL REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  -- The specialist/member who actually pressed publish. Kept separate from the page so
  -- an audit can always answer "who", not just "which page".
  author_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  caption text,
  category text,
  language text,
  country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,

  -- Lifecycle. Clients never write this column (see RLS below); only SECURITY DEFINER
  -- RPCs and the service role move a short between states.
  status text NOT NULL DEFAULT 'initialized' CHECK (status IN (
    'initialized','uploading','uploaded','quarantined','validating','processing',
    'moderation_pending','ready','published','rejected','failed','deleted'
  )),
  moderation_status text NOT NULL DEFAULT 'pending' CHECK (moderation_status IN (
    'pending','under_review','approved','rejected','removed'
  )),
  moderation_reason text,
  moderated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  moderated_at timestamptz,
  failure_reason text,

  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','followers','private')),

  -- Media facts, all measured SERVER-SIDE from the uploaded bytes. Never client-declared.
  playback_type text NOT NULL DEFAULT 'mp4' CHECK (playback_type IN ('mp4','hls')),
  duration_seconds numeric(7,2) CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  width integer CHECK (width IS NULL OR width > 0),
  height integer CHECK (height IS NULL OR height > 0),
  aspect_ratio numeric(7,4),
  frame_rate numeric(6,2),
  video_codec text,
  audio_codec text,
  source_size_bytes bigint CHECK (source_size_bytes IS NULL OR source_size_bytes >= 0),
  processed_size_bytes bigint CHECK (processed_size_bytes IS NULL OR processed_size_bytes >= 0),

  -- R2 object keys, not URLs. The playback route derives the URL, so storage layout can
  -- change (or move to another provider) without rewriting stored rows.
  video_path text,
  master_manifest_path text,
  poster_path text,
  thumbnail_path text,

  is_sponsored boolean NOT NULL DEFAULT false,

  -- Server-maintained counters. A client that could write these could fake virality,
  -- so no UPDATE grant reaches them (RLS below is SELECT-only for clients).
  views_count bigint NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  unique_viewers_count bigint NOT NULL DEFAULT 0 CHECK (unique_viewers_count >= 0),
  impressions_count bigint NOT NULL DEFAULT 0 CHECK (impressions_count >= 0),
  likes_count integer NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count integer NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  shares_count integer NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  saves_count integer NOT NULL DEFAULT 0 CHECK (saves_count >= 0),
  completions_count bigint NOT NULL DEFAULT 0 CHECK (completions_count >= 0),
  follows_from_short_count integer NOT NULL DEFAULT 0 CHECK (follows_from_short_count >= 0),
  total_watch_ms bigint NOT NULL DEFAULT 0 CHECK (total_watch_ms >= 0),
  negative_signals_count integer NOT NULL DEFAULT 0 CHECK (negative_signals_count >= 0),

  -- Progressive-distribution state. exploration_stage indexes into
  -- shorts_settings.ranking->'exploration_stages'.
  exploration_stage smallint NOT NULL DEFAULT 0 CHECK (exploration_stage >= 0),
  quality_score numeric(9,6) NOT NULL DEFAULT 0,
  ranking_score numeric(12,6) NOT NULL DEFAULT 0,
  scored_at timestamptz,

  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,

  -- A published short must actually be playable and cleared by moderation. This makes
  -- "published but no media" or "published but not approved" unrepresentable rather
  -- than merely discouraged.
  CONSTRAINT shorts_published_requires_media CHECK (
    status <> 'published'
    OR (video_path IS NOT NULL AND moderation_status = 'approved' AND published_at IS NOT NULL)
  )
);

COMMENT ON TABLE public.shorts IS
  'Short vertical videos published by approved business pages. Status/moderation/counter columns are server-owned; clients have SELECT only.';

-- ---------------------------------------------------------------------------
-- 2. short_uploads — one resumable upload session per short.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.short_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  short_id uuid NOT NULL REFERENCES public.shorts(id) ON DELETE CASCADE,
  business_page_id uuid NOT NULL REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  -- Client-supplied idempotency key: a retried "start upload" after a dropped mobile
  -- connection must resume the same session instead of minting a second short.
  idempotency_key text,

  r2_temp_key text NOT NULL,
  r2_multipart_id text,

  status text NOT NULL DEFAULT 'initialized' CHECK (status IN (
    'initialized','uploading','uploaded','aborted','expired','failed'
  )),

  declared_size_bytes bigint CHECK (declared_size_bytes IS NULL OR declared_size_bytes >= 0),
  source_size_bytes bigint CHECK (source_size_bytes IS NULL OR source_size_bytes >= 0),
  part_size_bytes integer CHECK (part_size_bytes IS NULL OR part_size_bytes > 0),
  parts_total integer CHECK (parts_total IS NULL OR parts_total > 0),
  parts_completed integer NOT NULL DEFAULT 0 CHECK (parts_completed >= 0),
  -- [{ "partNumber": 1, "etag": "..." }] — the R2 multipart receipt, needed to complete.
  parts jsonb NOT NULL DEFAULT '[]'::jsonb,

  upload_expires_at timestamptz NOT NULL,
  completed_at timestamptz,
  failure_reason text,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One live session per (user, idempotency key). Partial so a NULL key never collides.
CREATE UNIQUE INDEX IF NOT EXISTS short_uploads_idempotency_uidx
  ON public.short_uploads (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Engagement.
-- ---------------------------------------------------------------------------
-- Likes get their own table, mirroring the existing comment_likes convention rather
-- than overloading post_reactions (whose post_id is a NOT NULL FK to posts).
CREATE TABLE IF NOT EXISTS public.short_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  short_id uuid NOT NULL REFERENCES public.shorts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (short_id, user_id)
);

-- Per-viewer, per-short state. This is the deduplication key for views, the "already
-- seen" filter for the feed, and the store for negative feedback.
CREATE TABLE IF NOT EXISTS public.short_user_signals (
  short_id uuid NOT NULL REFERENCES public.shorts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  impressions integer NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  -- Best watch across sessions, used for ranking; not a running total.
  max_watch_ms integer NOT NULL DEFAULT 0 CHECK (max_watch_ms >= 0),
  max_percent smallint NOT NULL DEFAULT 0 CHECK (max_percent BETWEEN 0 AND 100),
  replays integer NOT NULL DEFAULT 0 CHECK (replays >= 0),
  counted_view_at timestamptz,
  completed boolean NOT NULL DEFAULT false,
  liked boolean NOT NULL DEFAULT false,
  saved boolean NOT NULL DEFAULT false,
  shared boolean NOT NULL DEFAULT false,
  commented boolean NOT NULL DEFAULT false,
  visited_page boolean NOT NULL DEFAULT false,
  followed_after_view boolean NOT NULL DEFAULT false,
  not_interested boolean NOT NULL DEFAULT false,
  reported boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (short_id, user_id)
);

-- Append-only raw event log. Deliberately narrow: no device fingerprinting, no IP, no
-- free text. Retention is enforced by shorts_prune_events() rather than a cron job.
CREATE TABLE IF NOT EXISTS public.short_view_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  short_id uuid NOT NULL REFERENCES public.shorts(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  business_page_id uuid REFERENCES public.business_profiles(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'impression','view','watch','completed','replayed','skipped',
    'liked','unliked','shared','saved','unsaved','commented',
    'profile_visit','followed','not_interested','reported'
  )),
  watch_ms integer CHECK (watch_ms IS NULL OR watch_ms >= 0),
  percent_watched smallint CHECK (percent_watched IS NULL OR percent_watched BETWEEN 0 AND 100),
  surface text CHECK (surface IS NULL OR surface IN ('for_you','following','page','direct')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 4. Creator analytics and cost tracking.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.short_daily_metrics (
  short_id uuid NOT NULL REFERENCES public.shorts(id) ON DELETE CASCADE,
  day date NOT NULL,
  business_page_id uuid NOT NULL REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  impressions bigint NOT NULL DEFAULT 0,
  views bigint NOT NULL DEFAULT 0,
  unique_viewers bigint NOT NULL DEFAULT 0,
  watch_ms bigint NOT NULL DEFAULT 0,
  completions bigint NOT NULL DEFAULT 0,
  likes integer NOT NULL DEFAULT 0,
  comments integer NOT NULL DEFAULT 0,
  shares integer NOT NULL DEFAULT 0,
  saves integer NOT NULL DEFAULT 0,
  follows integer NOT NULL DEFAULT 0,
  profile_visits integer NOT NULL DEFAULT 0,
  negatives integer NOT NULL DEFAULT 0,
  PRIMARY KEY (short_id, day)
);

-- Storage/upload footprint per page per month. This is what stops one compromised page
-- from creating an uncontrolled R2 bill.
CREATE TABLE IF NOT EXISTS public.short_page_usage (
  business_page_id uuid NOT NULL REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  period_month date NOT NULL, -- always the first day of the month
  uploads_started integer NOT NULL DEFAULT 0,
  uploads_completed integer NOT NULL DEFAULT 0,
  source_bytes bigint NOT NULL DEFAULT 0,
  processed_bytes bigint NOT NULL DEFAULT 0,
  processing_failures integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_page_id, period_month)
);

-- Per-page publishing suspension, independent of the page's own account status.
CREATE TABLE IF NOT EXISTS public.short_page_settings (
  business_page_id uuid PRIMARY KEY REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  publishing_suspended boolean NOT NULL DEFAULT false,
  suspension_reason text,
  daily_upload_limit integer CHECK (daily_upload_limit IS NULL OR daily_upload_limit >= 0),
  monthly_upload_limit integer CHECK (monthly_upload_limit IS NULL OR monthly_upload_limit >= 0),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 5. Audit log. Append-only from a client's point of view (no UPDATE/DELETE grant).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.short_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  short_id uuid REFERENCES public.shorts(id) ON DELETE SET NULL,
  business_page_id uuid REFERENCES public.business_profiles(id) ON DELETE SET NULL,
  previous_state text,
  new_state text,
  correlation_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 6. Polymorphic extensions of the EXISTING social tables.
-- ---------------------------------------------------------------------------

-- comments: add short_id alongside post_id, following the same shape reports and
-- saved_items already use. post_id becomes nullable so a short comment can exist
-- without a fake posts row; a CHECK keeps exactly one target set, so nothing can be
-- attached to both (or to neither).
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS short_id uuid;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'comments_short_id_fkey'
  ) THEN
    ALTER TABLE public.comments
      ADD CONSTRAINT comments_short_id_fkey
      FOREIGN KEY (short_id) REFERENCES public.shorts(id) ON DELETE CASCADE;
  END IF;
END;
$block$;

ALTER TABLE public.comments ALTER COLUMN post_id DROP NOT NULL;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'comments_single_target_check'
  ) THEN
    ALTER TABLE public.comments
      ADD CONSTRAINT comments_single_target_check
      CHECK (num_nonnulls(post_id, short_id) = 1);
  END IF;
END;
$block$;

-- sync_post_comments_count() already no-ops on a NULL post_id (UPDATE ... WHERE id =
-- NULL matches no row), so post comment counts are unaffected. Short comment counts get
-- their own trigger below.

-- saved_items: new target column + widened item_type vocabulary.
ALTER TABLE public.saved_items ADD COLUMN IF NOT EXISTS short_id uuid;

DO $block$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saved_items_short_id_fkey') THEN
    ALTER TABLE public.saved_items
      ADD CONSTRAINT saved_items_short_id_fkey
      FOREIGN KEY (short_id) REFERENCES public.shorts(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unique_user_short') THEN
    ALTER TABLE public.saved_items ADD CONSTRAINT unique_user_short UNIQUE (user_id, short_id);
  END IF;
END;
$block$;

ALTER TABLE public.saved_items DROP CONSTRAINT IF EXISTS saved_items_item_type_check;
ALTER TABLE public.saved_items
  ADD CONSTRAINT saved_items_item_type_check
  CHECK (item_type = ANY (ARRAY['post','job','accommodation','message','direct_message','short']));

-- reports: new nullable target, matching post_id/pin_id/message_id.
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS short_id uuid;

DO $block$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_short_id_fkey') THEN
    ALTER TABLE public.reports
      ADD CONSTRAINT reports_short_id_fkey
      FOREIGN KEY (short_id) REFERENCES public.shorts(id) ON DELETE SET NULL;
  END IF;
END;
$block$;

-- One report per user per short: stops report-spam brigading from inflating the queue.
CREATE UNIQUE INDEX IF NOT EXISTS reports_reporter_short_uidx
  ON public.reports (reporter_id, short_id)
  WHERE short_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. Indexes. Each one backs a query that actually exists.
-- ---------------------------------------------------------------------------

-- The For You / Following candidate scan: only live, approved, public rows are ever
-- considered, so the partial index is both small and exactly the working set.
CREATE INDEX IF NOT EXISTS shorts_live_ranking_idx
  ON public.shorts (ranking_score DESC, published_at DESC)
  WHERE status = 'published' AND moderation_status = 'approved' AND deleted_at IS NULL;

-- Following feed and page tabs: newest first for one page.
CREATE INDEX IF NOT EXISTS shorts_page_published_idx
  ON public.shorts (business_page_id, published_at DESC)
  WHERE status = 'published' AND moderation_status = 'approved' AND deleted_at IS NULL;

-- Exploration sweep: cheap "which candidates are still in early distribution".
CREATE INDEX IF NOT EXISTS shorts_exploration_idx
  ON public.shorts (exploration_stage, impressions_count)
  WHERE status = 'published' AND moderation_status = 'approved' AND deleted_at IS NULL;

-- Admin/moderation queue.
CREATE INDEX IF NOT EXISTS shorts_moderation_idx ON public.shorts (moderation_status, created_at DESC);
-- Creator studio: "my page's shorts, any state".
CREATE INDEX IF NOT EXISTS shorts_page_state_idx ON public.shorts (business_page_id, status, created_at DESC);
-- Author-scoped listing and the RLS author check.
CREATE INDEX IF NOT EXISTS shorts_author_idx ON public.shorts (author_user_id, created_at DESC);
-- Cleanup sweep for stuck pipeline states.
CREATE INDEX IF NOT EXISTS shorts_stuck_pipeline_idx ON public.shorts (status, updated_at)
  WHERE status IN ('initialized','uploading','uploaded','quarantined','validating','processing');
CREATE INDEX IF NOT EXISTS shorts_country_idx ON public.shorts (country_id) WHERE country_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS short_uploads_short_idx ON public.short_uploads (short_id);
CREATE INDEX IF NOT EXISTS short_uploads_user_idx ON public.short_uploads (user_id, created_at DESC);
-- Concurrency check + abandoned-session sweep.
CREATE INDEX IF NOT EXISTS short_uploads_open_idx ON public.short_uploads (business_page_id, upload_expires_at)
  WHERE status IN ('initialized','uploading');

CREATE INDEX IF NOT EXISTS short_likes_user_idx ON public.short_likes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS short_likes_short_idx ON public.short_likes (short_id);

-- The feed's "exclude what this viewer already saw / hid" anti-join.
CREATE INDEX IF NOT EXISTS short_user_signals_user_idx
  ON public.short_user_signals (user_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS short_user_signals_suppressed_idx
  ON public.short_user_signals (user_id, short_id)
  WHERE not_interested OR reported;

CREATE INDEX IF NOT EXISTS short_view_events_short_idx ON public.short_view_events (short_id, created_at DESC);
-- Retention pruning scans by age alone.
CREATE INDEX IF NOT EXISTS short_view_events_created_idx ON public.short_view_events (created_at);

CREATE INDEX IF NOT EXISTS short_daily_metrics_page_idx ON public.short_daily_metrics (business_page_id, day DESC);
CREATE INDEX IF NOT EXISTS short_audit_short_idx ON public.short_audit_log (short_id, created_at DESC);
CREATE INDEX IF NOT EXISTS short_audit_page_idx ON public.short_audit_log (business_page_id, created_at DESC);

-- Backing indexes for the new foreign keys on the pre-existing tables (this project
-- treats unindexed FKs as a performance advisor failure).
CREATE INDEX IF NOT EXISTS comments_short_idx ON public.comments (short_id, created_at) WHERE short_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS saved_items_short_idx ON public.saved_items (short_id) WHERE short_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS reports_short_idx ON public.reports (short_id) WHERE short_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 8. Counter triggers for the reused tables.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_short_comments_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.short_id IS NOT NULL THEN
    UPDATE public.shorts SET comments_count = comments_count + 1 WHERE id = NEW.short_id;
  ELSIF TG_OP = 'DELETE' AND OLD.short_id IS NOT NULL THEN
    UPDATE public.shorts SET comments_count = GREATEST(comments_count - 1, 0) WHERE id = OLD.short_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

DROP TRIGGER IF EXISTS trg_comments_sync_short_count ON public.comments;
CREATE TRIGGER trg_comments_sync_short_count
AFTER INSERT OR DELETE ON public.comments
FOR EACH ROW EXECUTE FUNCTION public.sync_short_comments_count();

CREATE OR REPLACE FUNCTION public.sync_short_likes_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.shorts SET likes_count = likes_count + 1 WHERE id = NEW.short_id;
  ELSE
    UPDATE public.shorts SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = OLD.short_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

DROP TRIGGER IF EXISTS trg_short_likes_sync_count ON public.short_likes;
CREATE TRIGGER trg_short_likes_sync_count
AFTER INSERT OR DELETE ON public.short_likes
FOR EACH ROW EXECUTE FUNCTION public.sync_short_likes_count();

CREATE OR REPLACE FUNCTION public.sync_short_saves_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.short_id IS NOT NULL THEN
    UPDATE public.shorts SET saves_count = saves_count + 1 WHERE id = NEW.short_id;
  ELSIF TG_OP = 'DELETE' AND OLD.short_id IS NOT NULL THEN
    UPDATE public.shorts SET saves_count = GREATEST(saves_count - 1, 0) WHERE id = OLD.short_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

DROP TRIGGER IF EXISTS trg_saved_items_sync_short_count ON public.saved_items;
CREATE TRIGGER trg_saved_items_sync_short_count
AFTER INSERT OR DELETE ON public.saved_items
FOR EACH ROW EXECUTE FUNCTION public.sync_short_saves_count();

CREATE OR REPLACE FUNCTION public.touch_shorts_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_shorts_touch ON public.shorts;
CREATE TRIGGER trg_shorts_touch BEFORE UPDATE ON public.shorts
FOR EACH ROW EXECUTE FUNCTION public.touch_shorts_updated_at();

DROP TRIGGER IF EXISTS trg_short_uploads_touch ON public.short_uploads;
CREATE TRIGGER trg_short_uploads_touch BEFORE UPDATE ON public.short_uploads
FOR EACH ROW EXECUTE FUNCTION public.touch_shorts_updated_at();

-- ---------------------------------------------------------------------------
-- 9. Privileges. See the header: GRANT SELECT alone restricts nothing here.
-- ---------------------------------------------------------------------------
DO $block$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'shorts','short_uploads','short_likes','short_user_signals','short_view_events',
    'short_daily_metrics','short_page_usage','short_page_settings','short_audit_log',
    'shorts_settings'
  ] LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM anon, authenticated',
      t
    );
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
  END LOOP;
END;
$block$;

-- Logged-out visitors may browse published shorts (the platform already allows anonymous
-- content browsing), but nothing else: no upload records, no per-user signals, no raw
-- events, no audit trail, no usage/cost data.
GRANT SELECT ON public.shorts TO anon;
GRANT SELECT ON public.shorts_settings TO anon;

-- short_likes is the ONE engagement table clients write directly (a row IS the like, and
-- RLS below pins user_id to auth.uid()). Everything else goes through an RPC.
GRANT INSERT, DELETE ON public.short_likes TO authenticated;

-- ---------------------------------------------------------------------------
-- 10. Row Level Security.
-- ---------------------------------------------------------------------------
ALTER TABLE public.shorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_user_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_view_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_daily_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_page_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_page_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shorts_settings ENABLE ROW LEVEL SECURITY;

-- Authorization helpers -------------------------------------------------------
-- Central answer to "may this user act for this business page?". Every publishing path
-- funnels through it so there is exactly one place to audit, and no code path can decide
-- ownership from client-supplied state.
CREATE OR REPLACE FUNCTION public.shorts_can_manage_page(p_business_page_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_profiles bp
    WHERE bp.id = p_business_page_id
      AND bp.status = 'active'
      AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now())
      AND (
        bp.owner_id = (SELECT auth.uid())
        -- Legacy shape: some business pages use the owner's own id as the page id.
        OR bp.id = (SELECT auth.uid())
      )
  );
$function$;

COMMENT ON FUNCTION public.shorts_can_manage_page(uuid) IS
  'True when the caller may publish for this business page: active, not deactivated, and owned by them.';

-- Staff answer, kept separate so a moderator's reach never widens a creator's.
CREATE OR REPLACE FUNCTION public.shorts_can_moderate()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT public.is_admin() OR public.worker_has_permission('shorts');
$function$;

CREATE OR REPLACE FUNCTION public.shorts_is_visible(p_short public.shorts)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $function$
  SELECT p_short.status = 'published'
     AND p_short.moderation_status = 'approved'
     AND p_short.deleted_at IS NULL
     AND (
       p_short.visibility = 'public'
       OR (
         p_short.visibility = 'followers'
         AND EXISTS (
           SELECT 1 FROM public.business_followers bf
           WHERE bf.business_id = p_short.business_page_id
             AND bf.user_id = (SELECT auth.uid())
         )
       )
     );
$function$;

REVOKE ALL ON FUNCTION public.shorts_is_visible(public.shorts) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shorts_can_manage_page(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shorts_is_visible(public.shorts) TO anon, authenticated;
-- anon needs EXECUTE too: the RESTRICTIVE comment-visibility policy below applies to
-- logged-out readers and calls this. Without the grant, an anonymous visitor reading ANY
-- comment gets "permission denied for function" instead of a filtered result. (A missing
-- anon EXECUTE on worker_has_permission has bitten this project before.) It returns false
-- for anon — auth.uid() is null — so nothing is disclosed.
GRANT EXECUTE ON FUNCTION public.shorts_can_moderate() TO anon, authenticated;

-- shorts ----------------------------------------------------------------------
-- Readers see published+approved content; creators see their own page's drafts and
-- pipeline states; moderators see everything. There is deliberately NO insert/update/
-- delete policy: every mutation goes through a SECURITY DEFINER RPC that re-checks
-- authorization in its own body, so a forged business_page_id has nowhere to land.
DROP POLICY IF EXISTS shorts_select_public ON public.shorts;
CREATE POLICY shorts_select_public ON public.shorts
  FOR SELECT TO anon, authenticated
  USING (public.shorts_is_visible(shorts));

DROP POLICY IF EXISTS shorts_select_owner ON public.shorts;
CREATE POLICY shorts_select_owner ON public.shorts
  FOR SELECT TO authenticated
  USING (
    author_user_id = (SELECT auth.uid())
    OR (SELECT public.shorts_can_manage_page(business_page_id))
  );

DROP POLICY IF EXISTS shorts_select_staff ON public.shorts;
CREATE POLICY shorts_select_staff ON public.shorts
  FOR SELECT TO authenticated
  USING ((SELECT public.shorts_can_moderate()));

-- short_uploads ---------------------------------------------------------------
-- Read-only, and only your own sessions. Cross-page upload snooping is the classic
-- IDOR here, so the page check is applied as well as the user check.
DROP POLICY IF EXISTS short_uploads_select_own ON public.short_uploads;
CREATE POLICY short_uploads_select_own ON public.short_uploads
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT public.shorts_can_manage_page(business_page_id))
    OR (SELECT public.shorts_can_moderate())
  );

-- short_likes -----------------------------------------------------------------
DROP POLICY IF EXISTS short_likes_select ON public.short_likes;
CREATE POLICY short_likes_select ON public.short_likes
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS short_likes_insert_own ON public.short_likes;
CREATE POLICY short_likes_insert_own ON public.short_likes
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND NOT (SELECT public.has_pending_compliance())
    -- You can only like something you are allowed to see.
    AND EXISTS (SELECT 1 FROM public.shorts s WHERE s.id = short_likes.short_id AND public.shorts_is_visible(s))
  );

DROP POLICY IF EXISTS short_likes_delete_own ON public.short_likes;
CREATE POLICY short_likes_delete_own ON public.short_likes
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- short_user_signals ----------------------------------------------------------
-- Readable by their owner only. Writes happen exclusively inside the engagement RPC:
-- these rows drive ranking, so a client that could write them could self-promote.
DROP POLICY IF EXISTS short_user_signals_select_own ON public.short_user_signals;
CREATE POLICY short_user_signals_select_own ON public.short_user_signals
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- short_view_events -----------------------------------------------------------
-- Not readable by the viewer at all: it is raw telemetry, exposed only as aggregates.
DROP POLICY IF EXISTS short_view_events_select_staff ON public.short_view_events;
CREATE POLICY short_view_events_select_staff ON public.short_view_events
  FOR SELECT TO authenticated
  USING ((SELECT public.shorts_can_moderate()));

-- short_daily_metrics / short_page_usage --------------------------------------
-- A page sees its own analytics; staff see everything. No individual viewer identity is
-- present in these rows by construction.
DROP POLICY IF EXISTS short_daily_metrics_select ON public.short_daily_metrics;
CREATE POLICY short_daily_metrics_select ON public.short_daily_metrics
  FOR SELECT TO authenticated
  USING (
    (SELECT public.shorts_can_manage_page(business_page_id))
    OR (SELECT public.shorts_can_moderate())
  );

DROP POLICY IF EXISTS short_page_usage_select ON public.short_page_usage;
CREATE POLICY short_page_usage_select ON public.short_page_usage
  FOR SELECT TO authenticated
  USING (
    (SELECT public.shorts_can_manage_page(business_page_id))
    OR (SELECT public.shorts_can_moderate())
  );

DROP POLICY IF EXISTS short_page_settings_select ON public.short_page_settings;
CREATE POLICY short_page_settings_select ON public.short_page_settings
  FOR SELECT TO authenticated
  USING (
    (SELECT public.shorts_can_manage_page(business_page_id))
    OR (SELECT public.shorts_can_moderate())
  );

-- short_audit_log -------------------------------------------------------------
DROP POLICY IF EXISTS short_audit_select_staff ON public.short_audit_log;
CREATE POLICY short_audit_select_staff ON public.short_audit_log
  FOR SELECT TO authenticated
  USING ((SELECT public.shorts_can_moderate()));

-- shorts_settings -------------------------------------------------------------
-- The limits are not secret — the publish UI needs them to validate before uploading.
-- Only the admin RPC may change them.
DROP POLICY IF EXISTS shorts_settings_select ON public.shorts_settings;
CREATE POLICY shorts_settings_select ON public.shorts_settings
  FOR SELECT TO anon, authenticated USING (true);

-- comments: the existing "anyone can read / authors can write" policies already cover
-- short comments, but a comment on a short the viewer cannot see must not be readable,
-- and a comment must not be attachable to an invisible short. Both are added as
-- RESTRICTIVE policies so they AND with (rather than widen) what is already there.
DROP POLICY IF EXISTS comments_short_visibility ON public.comments;
CREATE POLICY comments_short_visibility ON public.comments
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (
    short_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.shorts s
      WHERE s.id = comments.short_id
        AND (
          public.shorts_is_visible(s)
          OR s.author_user_id = (SELECT auth.uid())
          OR (SELECT public.shorts_can_moderate())
        )
    )
  );

DROP POLICY IF EXISTS comments_short_insert_visibility ON public.comments;
CREATE POLICY comments_short_insert_visibility ON public.comments
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (
    short_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.shorts s
      WHERE s.id = comments.short_id AND public.shorts_is_visible(s)
    )
  );

NOTIFY pgrst, 'reload schema';
