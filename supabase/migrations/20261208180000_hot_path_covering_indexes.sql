-- Hot-path covering indexes (2026-12-08).
--
-- Audit at ~700k+ DAU: comments (~millions), poll_votes, path_signal_events and
-- ad_delivery_events still seq-scanned on ordered reads or FK cascades and could
-- hit authenticated's 8s statement_timeout. Pulse unread paths were already
-- index-backed. session_bootstrap staff timeout was fixed separately
-- (20261208170000) — a security_barrier view problem, not a missing btree.
--
-- Why each index exists
-- ---------------------
-- comments_created_at_idx / comments_post_created_idx:
--   Feed and post-thread reads order comments by created_at DESC. Without a
--   matching btree the planner fell back to seq scans under load.
--   idx_comments_post_id only covers post_id (no DESC order), so it does not
--   replace comments_post_created_idx.
--
-- poll_votes_option_id_idx / poll_votes_voter_id_idx:
--   option_id and voter_id are ON DELETE CASCADE FKs. Only
--   poll_votes_poll_voter_idx (poll_id, voter_id) existed, so deleting an
--   option or a profile scanned the whole votes table.
--
-- path_signal_events_country_id_idx:
--   country_id FK with no leading index (same class as path_signal_events_post_idx
--   in 20261107192000).
--
-- ad_delivery_events_campaign_id_idx / ad_set_id / ad_account_id:
--   ON DELETE CASCADE FKs; existing indexes are partial/composite for rollup/cap
--   and do not satisfy a plain leading-column FK check (same reason
--   ad_delivery_events_ad_unit_idx was added in 20261107192000).
--
-- All statements are IF NOT EXISTS so re-applying is a no-op.

CREATE INDEX IF NOT EXISTS comments_created_at_idx
  ON public.comments (created_at DESC);

CREATE INDEX IF NOT EXISTS comments_post_created_idx
  ON public.comments (post_id, created_at DESC);

CREATE INDEX IF NOT EXISTS poll_votes_option_id_idx
  ON public.poll_votes (option_id);

CREATE INDEX IF NOT EXISTS poll_votes_voter_id_idx
  ON public.poll_votes (voter_id);

CREATE INDEX IF NOT EXISTS path_signal_events_country_id_idx
  ON public.path_signal_events (country_id);

CREATE INDEX IF NOT EXISTS ad_delivery_events_campaign_id_idx
  ON public.ad_delivery_events (campaign_id);

CREATE INDEX IF NOT EXISTS ad_delivery_events_ad_set_id_idx
  ON public.ad_delivery_events (ad_set_id);

CREATE INDEX IF NOT EXISTS ad_delivery_events_ad_account_id_idx
  ON public.ad_delivery_events (ad_account_id);
