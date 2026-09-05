-- Indexes for the story read/write paths.
--
-- Each one below is here because a specific query in this codebase needs it, and each was
-- checked against the live plan rather than added on principle. An index nobody's predicate
-- matches is not free — it is write amplification on every story posted.
--
-- Already in place before this migration, and deliberately not duplicated:
--   turismo_posts_ready_created_idx      (created_at desc) where status='ready'
--        -> get_paginated_turismo_posts. Verified in use: "Bitmap Index Scan on
--           turismo_posts_ready_created_idx" in the live EXPLAIN ANALYZE.
--   idx_turismo_posts_user_id            -> TurismoJourneyEditor's per-user gallery read.
--   idx_turismo_post_views_post_viewed   (post_id, viewed_at desc)
--        -> get_turismo_post_viewers, and the count in increment_turismo_views.
--   turismo_story_uploads_idempotency_uidx, turismo_story_uploads_user_live_idx.

-- 1. THE IMPORTANT ONE. `turismo_story_uploads.story_id` references turismo_posts ON DELETE
--    CASCADE, and Postgres does not index a foreign key for you. Without this, EVERY delete
--    of a story row has to sequentially scan turismo_story_uploads to enforce the cascade —
--    including the nightly `delete_expired_turism_post()` sweep, which deletes every story
--    that expired that day in one statement. That is O(expired x sessions) seq scans on a
--    free-tier-sized instance, on a table that only grows.
create index if not exists turismo_story_uploads_story_idx
  on public.turismo_story_uploads (story_id);

-- 2. The nightly sweep's own predicate: `expires_at is not null and expires_at <= now()`.
--    Partial, because a row with a null expires_at never expires and has no business
--    sitting in this index. Without it the sweep seq-scans the whole story table daily.
create index if not exists turismo_posts_expires_at_idx
  on public.turismo_posts (expires_at)
  where expires_at is not null;

-- 3. story_video_begin_upload's concurrency check reads
--    `user_id = ? and status in ('initialized','uploading') and upload_expires_at > now()`
--    on every upload attempt. The partial predicate keeps this index to just the handful of
--    sessions actually in flight, so it stays tiny no matter how many uploads have ever run.
create index if not exists turismo_story_uploads_inflight_idx
  on public.turismo_story_uploads (user_id, upload_expires_at)
  where status in ('initialized','uploading');
