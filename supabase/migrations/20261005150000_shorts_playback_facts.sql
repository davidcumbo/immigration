-- shorts_playback_facts: the viewer-INDEPENDENT half of "may this Short be played".
--
-- Minting playback tokens called shorts_get_one once per Short, per viewer. That function
-- answers for one specific viewer (it applies follower visibility, the author's and
-- moderators' exemptions, and blocking), so its result cannot be shared — and so the same
-- public rows were re-read for every person scrolling the same feed.
--
-- This returns only what is identical for everyone: which of the given ids are published,
-- approved, not deleted and PUBLIC, and who authored each. The Worker caches that for a
-- minute (worker/cache/playback.ts) and applies the per-viewer block check itself, in one
-- call for the whole batch. Anything this does not return — followers-only, a draft, a
-- removed row — makes the Worker fall back to shorts_get_one for that id, unchanged.
--
-- SECURITY DEFINER, because the public RLS predicate on `shorts` reaches into the private
-- business_followers table and cannot be evaluated by a plain select. What it can disclose
-- is deliberately narrow: for a Short that is ALREADY public, its id and its author's id —
-- both of which any signed-in user gets from the feed. It says nothing at all about a row
-- that is not public; such an id is simply absent, indistinguishable from one that does not
-- exist.

create or replace function public.shorts_playback_facts(p_ids uuid[])
returns table (id uuid, author_user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.author_user_id
    from public.shorts s
   -- Bounded: one feed window is a dozen ids. The cap is what stops a caller turning this
   -- into a scan of the table.
   where s.id = any (p_ids[1:50])
     and s.status = 'published'
     and s.moderation_status = 'approved'
     and s.deleted_at is null
     and s.visibility = 'public'
     -- A playable fact must carry an author to block-check against; a row without one is
     -- left to the per-viewer path.
     and s.author_user_id is not null;
$$;

revoke all on function public.shorts_playback_facts(uuid[]) from public, anon;
grant execute on function public.shorts_playback_facts(uuid[]) to authenticated;
