-- Paths — remove the SELECT grants Supabase's default privileges handed out.
--
-- The core migration revoked INSERT/UPDATE/DELETE from authenticated and then granted
-- SELECT back on the three tables that need it. That was NOT enough: this project has
-- Supabase's ALTER DEFAULT PRIVILEGES granting ALL on every new public table to anon and
-- authenticated, so the five tables that were never meant to be client-readable had
-- SELECT anyway — it arrived by default rather than by the grant statement.
--
-- Verified after the core migration ran: all eight Path tables showed SELECT for
-- authenticated, including the ones holding the classifier vocabulary, the tunable
-- scoring weights, and every user's raw behavioural history.
--
-- RLS was already blocking the personal tables (own-rows-only policies) and the config
-- tables (RLS on, no policy = deny all), so this was defence-in-depth rather than a live
-- leak. Removing the grant means a future policy mistake cannot become one either.
--
-- SAFE TO APPLY BEFORE THE FRONTEND DEPLOY: these tables are new in this same batch and
-- no deployed code reads them. Narrowing a grant is normally order-sensitive on this
-- project — it breaks any currently-deployed `select('*')` the instant it lands — but
-- there is no such call site here, and the client reaches all of this through RPCs.

REVOKE SELECT ON public.paths_settings FROM authenticated;
REVOKE SELECT ON public.path_keywords FROM authenticated;
REVOKE SELECT ON public.path_signal_events FROM authenticated;
REVOKE SELECT ON public.user_intent_scores FROM authenticated;
REVOKE SELECT ON public.user_path_state FROM authenticated;

-- Belt and braces: strip anon from everything Paths owns. Anon DB access was revoked
-- platform-wide by 20260827104755, and Paths is authenticated-only by design.
DO $block$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'paths_settings', 'path_keywords', 'path_content_tags', 'paths', 'path_stages',
    'path_signal_events', 'user_intent_scores', 'user_path_state'
  ] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  END LOOP;
END;
$block$;

-- What remains readable directly, and why:
--   paths, path_stages        -- the shared objective taxonomy. Not personal.
--   path_content_tags         -- what a video is about. Describes content, not people.
-- Everything else is reachable only through the SECURITY DEFINER RPCs, which return
-- aggregates and the caller's own state rather than raw rows.
