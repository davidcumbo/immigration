-- =====================================================================================
-- Chat reads that used to be computed in the browser from the whole history
--
-- Two read-only functions. Both are ADDITIVE, and the frontend falls back to its previous
-- table reads until they exist (src/lib/rpcFallback.ts), so this migration and that
-- deploy can go in either order.
--
--   messages_inbox()                 -> the conversation list: one row per contact.
--   group_topic_message_counts(uuid) -> messages per topic of a group: one row per topic.
--
-- WHAT THEY REPLACE
--   To draw the inbox, the browser downloaded EVERY message the viewer had ever sent or
--   received, from both message tables, plus every unread row from both again, and
--   reduced them to "latest message per contact" in JavaScript. To order a group's topics
--   by popularity, it downloaded the topic id of EVERY message in the group and counted
--   them in a loop. Both grew with the age of the account or the group, were repeated on
--   every open, and stopped being correct past the API's row cap: conversations (or
--   counts) beyond it were silently missing.
--
-- WHY SECURITY INVOKER
--   The caller's own row-level security decides which rows are visible, exactly as it did
--   for the table reads these replace. messages_inbox() takes no argument — the viewer is
--   always auth.uid(). group_topic_message_counts() takes a group id and counts only the
--   messages the caller is allowed to read in it, which for a non-member is none.
--
-- NOT THE FINAL SHAPE
--   messages_inbox() still reads every message row the viewer has, once per call; it just
--   no longer ships them to the browser. An inbox that stays cheap for an account with a
--   very long history needs a conversations table maintained as messages are written.
--   That is a write-path change with a backfill, and belongs with the chat delivery work
--   (phase 4 of the architecture plan), not here.
-- =====================================================================================

create or replace function public.messages_inbox()
returns table (
  other_id uuid,
  last_message text,
  last_message_at timestamptz,
  business_id uuid,
  unread_count integer
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  with viewer as (
    select auth.uid() as id
  ),
  -- One narrow row per message the viewer took part in. The message TEXT is deliberately
  -- left out here and fetched afterwards for the one winning row per contact, so the sort
  -- below carries keys, not bodies.
  mine as materialized (
    select 'direct'::text as source,
           m.id,
           case when m.sender_id = v.id then m.receiver_id else m.sender_id end as other_id,
           m.created_at,
           m.business_id,
           (m.receiver_id = v.id and m.is_read = false) as unread
      from public.direct_messages m
      cross join viewer v
     where m.sender_id = v.id or m.receiver_id = v.id
    union all
    select 'admin'::text,
           m.id,
           case when m.sender_id = v.id then m.receiver_id else m.sender_id end,
           m.created_at,
           null::uuid,
           (m.receiver_id = v.id and m.is_read = false)
      from public.admin_user_messages m
      cross join viewer v
     where m.sender_id = v.id or m.receiver_id = v.id
  ),
  -- A message with no timestamp sorts as the oldest, never as the latest.
  latest as (
    select distinct on (mine.other_id)
           mine.other_id, mine.source, mine.id, mine.created_at
      from mine
     order by mine.other_id, mine.created_at desc nulls last
  ),
  -- The business page a conversation is about is the one named by its OLDEST message that
  -- names any: what first set the context of the thread. (The browser's version reached
  -- the same answer by walking newest-first and letting each older row overwrite.)
  first_business as (
    select distinct on (mine.other_id)
           mine.other_id, mine.business_id
      from mine
     where mine.business_id is not null
     order by mine.other_id, mine.created_at asc nulls last
  ),
  unread as (
    select mine.other_id, count(*)::integer as unread_count
      from mine
     where mine.unread
     group by mine.other_id
  )
  select l.other_id,
         case l.source
           when 'direct' then (select d.content from public.direct_messages d where d.id = l.id)
           else (select a.message from public.admin_user_messages a where a.id = l.id)
         end as last_message,
         l.created_at as last_message_at,
         b.business_id,
         coalesce(u.unread_count, 0) as unread_count
    from latest l
    left join first_business b on b.other_id = l.other_id
    left join unread u on u.other_id = l.other_id
   where l.other_id is not null
   order by l.created_at desc nulls last;
$function$;

comment on function public.messages_inbox() is
  'The caller''s conversation list, one row per contact (latest message, business page, unread count). Replaces four whole-history reads; see src/lib/inboxSummary.ts.';

create or replace function public.group_topic_message_counts(p_group_id uuid)
returns table (
  topic_id uuid,
  message_count bigint
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  -- topic_id is null for messages in the group's general channel; that row is returned
  -- too, and the page files it under 'general'.
  select m.topic_id, count(*) as message_count
    from public.messages m
   where m.group_id = p_group_id
   group by m.topic_id;
$function$;

comment on function public.group_topic_message_counts(uuid) is
  'Messages per topic of one group, counted where the rows are. Replaces downloading every message''s topic id; see src/lib/groupTopicCounts.ts.';

-- Postgres grants EXECUTE on every new function to PUBLIC, and anon reaches it through
-- that — so both are named explicitly. Signed-in accounts only.
revoke all on function public.messages_inbox() from public, anon;
revoke all on function public.group_topic_message_counts(uuid) from public, anon;
grant execute on function public.messages_inbox() to authenticated;
grant execute on function public.group_topic_message_counts(uuid) to authenticated;
