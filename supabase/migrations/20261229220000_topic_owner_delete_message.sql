-- The topic owner may delete a message in that topic. Group membership stays with staff.
-- Never edit 20261009260000.

drop policy if exists messages_delete_by_topic_owner on public.messages;
create policy messages_delete_by_topic_owner on public.messages
  for delete to authenticated
  using (
    topic_id is not null
    and exists (
      select 1
        from public.group_topics t
       where t.id = messages.topic_id
         and t.created_by = (select auth.uid())
    )
  );
