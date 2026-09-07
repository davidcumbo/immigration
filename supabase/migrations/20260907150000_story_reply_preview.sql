-- Instagram-style story reply preview: lets the chat UI show a small thumbnail of the
-- story a message was sent in reply to. Both columns are optional context on an ordinary
-- direct message, not a new message type.
--
-- story_id is `on delete set null` rather than cascade: turismo_posts rows are hard-deleted
-- by delete_expired_turism_post() once a story expires (normally within days), and the
-- reply's own text/history must survive that even though the FK target is gone.
--
-- story_preview_url is a plain copy of the story's media_url taken at send time (not a
-- join through story_id), so the rendered thumbnail keeps working after the story itself
-- is deleted — matching Instagram, where a story reply thread still shows the story image
-- long after the story has expired. It can still 404 once the R2 object's own lifecycle
-- rule removes the underlying file, same ceiling the story's live view already has.
--
-- direct_messages has a genuine table-level SELECT/INSERT grant for `authenticated`
-- (verified live, not a per-column grant), so these new nullable columns are covered by
-- that existing grant automatically — no matching GRANT statement needed here.
alter table public.direct_messages
  add column story_id uuid references public.turismo_posts(id) on delete set null,
  add column story_preview_url text;

comment on column public.direct_messages.story_id is 'Story this message replied to, if any. Set null automatically once the story is hard-deleted at expiry.';
comment on column public.direct_messages.story_preview_url is 'Snapshot of the story''s media_url at send time, so the reply thumbnail survives the story''s own row being deleted.';
