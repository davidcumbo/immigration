-- Fast lookups beside the Guardados list indexes (20261209121000) and the
-- audio-listen indexes (20261209123000).

-- Voice posts (profile/grid filters that look for audio_url).
create index if not exists idx_posts_author_audio
  on public.posts (author_id, created_at desc)
  where audio_url is not null and audio_url <> '' and status = 'approved';

-- Permalink / hydrate by id stays on PK; approved feed slice already has
-- posts_status_created_at_idx. Cover saved→post joins when filtering posts only.
create index if not exists idx_saved_items_user_post_created
  on public.saved_items (user_id, created_at desc, id desc)
  where item_type = 'post' and post_id is not null;
