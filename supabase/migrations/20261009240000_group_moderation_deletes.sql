-- Group moderation that the group page already offered — and the database silently refused.
--
-- The page let a topic's author delete the topic, and the platform admin delete a topic,
-- remove a member and delete any message in a group. None of the three tables carried a
-- DELETE policy for it: group_topics had none at all, group_members only "leave the group
-- yourself", messages only "delete your own". RLS turned each delete into a no-op that
-- reported success, so the page said "eliminado" and nothing changed.
--
-- Three permissive DELETE policies, nothing wider:
--   group_topics   the topic's own author, or an admin. The topic's messages go with it
--                  (messages.topic_id ON DELETE CASCADE), as the page tells the author.
--   group_members  an admin. Leaving the group yourself stays the existing policy.
--   messages       a group message, by an admin. Your own message stays the existing policy.
--
-- "Admin" is public.is_admin() — the platform's one admin predicate (user_roles), the same one
-- the other moderation policies use. Every group today is a platform group (created_by is
-- null), so a group creator has nothing to moderate yet and no policy names one.
--
-- Idempotent: each policy is dropped first, so the file can run again.

drop policy if exists group_topics_delete_author_or_admin on public.group_topics;
create policy group_topics_delete_author_or_admin on public.group_topics
  for delete to authenticated
  using (created_by = (select auth.uid()) or (select public.is_admin()));

drop policy if exists group_members_delete_by_admin on public.group_members;
create policy group_members_delete_by_admin on public.group_members
  for delete to authenticated
  using ((select public.is_admin()));

drop policy if exists messages_delete_group_message_by_admin on public.messages;
create policy messages_delete_group_message_by_admin on public.messages
  for delete to authenticated
  using (group_id is not null and (select public.is_admin()));
