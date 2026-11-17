-- Pinning writes pinned_topic_id. Profiles are updated by column, and this column
-- had no update grant, so the phone's save was refused.

set local lock_timeout = '5s';

grant update (pinned_topic_id) on table public.profiles to authenticated;
