-- Group topics now live a year, not a month (owner's decision, 2026-09-25).
--
-- The lifetime is written by the client when the topic is created, so existing rows
-- still carry the old 30-day date and the pg_cron job `delete-expired-topics` would
-- take their conversations — `messages.topic_id` cascades — a year early. Only rows
-- that have not expired yet are moved: an already-expired topic is due for deletion
-- under the rule it was created with, and quietly resurrecting it is not this
-- migration's decision to make.
--
-- Photos are NOT covered by this. A group photo is expired 30 days after it was posted
-- by the `group-images/` R2 lifecycle rule, independently of its topic, which is why
-- the bubble renders an "expired" placeholder when its media 404s.

update public.group_topics
set expires_at = created_at + interval '1 year'
where expires_at > now()
  and expires_at < created_at + interval '1 year';
