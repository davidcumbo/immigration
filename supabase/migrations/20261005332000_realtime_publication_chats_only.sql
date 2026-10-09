-- =====================================================================================
-- The Realtime publication carries chat tables only
--
-- APPLY ORDER: after the frontend from the same change set is live. That frontend no
-- longer subscribes to these two tables; a browser still running the previous bundle
-- does, and for it this turns a live badge into one that updates on the next page load.
-- Nothing errors either way — a subscription to an unpublished table is accepted and
-- simply never fires — but there is no reason to take even that from anyone early.
--
-- WHY
--   Realtime decodes every change to every published table off the write-ahead log and
--   processes them on a single thread, whether or not anyone is subscribed. `notifications`
--   is written by nearly everything a member does (a like, a comment, a follow, a booking),
--   so it is the busiest table on that thread — and after this change set nothing listens
--   to it: the unread badges ride the session pulse instead
--   (20261005330000_session_bootstrap_and_pulse.sql). `journey_documents` was published
--   and never had a subscriber at all.
--
--   What stays is exactly the set a conversation needs: the two one-to-one message
--   tables, group messages, and the group's topics.
--
-- Idempotent: each table is dropped only if it is currently published.
-- To undo: alter publication supabase_realtime add table public.<name>;
-- =====================================================================================

do $migration$
declare
  v_table text;
begin
  foreach v_table in array array['notifications', 'journey_documents'] loop
    if exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', v_table);
    end if;
  end loop;
end
$migration$;
