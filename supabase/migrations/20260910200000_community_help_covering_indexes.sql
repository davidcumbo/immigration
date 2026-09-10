-- Covering indexes for foreign keys the performance advisor flagged after the
-- Community Help migrations landed. community_help_settings.updated_by is
-- deliberately skipped: that table is a singleton (exactly one row), so an
-- index on it can never help a query plan.

create index if not exists idx_help_requests_chapter_community
  on public.community_help_requests (local_chapter_id, community_id);

create index if not exists idx_help_requests_currency
  on public.community_help_requests (currency);

create index if not exists idx_help_requests_reviewed_by
  on public.community_help_requests (reviewed_by) where reviewed_by is not null;
