-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- LOCKDOWN of the Shorts shared reads: close a leak introduced earlier today.
-- ════════════════════════════════════════════════════════════════════════════════════════════════
--
-- WHAT WENT WRONG, stated plainly. 20261009140000 created `shorts_public_recent` and
-- `shorts_public_cards` as SECURITY DEFINER functions with zero `auth.uid()` and granted EXECUTE to
-- `authenticated`. That was defensible while they returned only `visibility = 'public'` rows.
-- 20261009160000 then made them return followers-only rows too, relying on the Worker to decide per
-- viewer — but it used `create or replace`, which PRESERVES existing grants, so the
-- `grant … to authenticated` stayed in place. Result, confirmed live on 2026-10-09 against a member
-- who is neither a moderator nor a follower: calling `shorts_public_recent(50, null)` straight
-- through PostgREST returned the followers-only Short, while `shorts_get_one` correctly returned
-- nothing for the same person. The Worker's per-viewer filter was real, and it was bypassable by
-- anyone with a session, because the function under it was a public API.
--
-- Found by the adversarial review of the design, not by a user. It is the exact hole the review
-- named: "a function with zero auth.uid() that returns 'followers' rows for arbitrary input is a
-- public API for every member."
--
-- THE FIX. A shared, viewer-independent candidate payload is SERVER-SIDE material. Only the Worker
-- may read it, and the Worker then decides per request what each viewer sees. So:
--   - EXECUTE is revoked from `authenticated` (and public, anon) on all three shared functions;
--   - EXECUTE is granted to `service_role` only — the credential the Worker already holds and
--     already uses for exactly this kind of shared read (worker/feed/leaves.ts, the feed pools);
--   - the Worker code is changed in the same release to call them with the service-role key.
-- A member calling these functions directly now gets `permission denied for function`.
--
-- SECOND LEAK, smaller, in the overlay (20261009120000), also found by the review: its `counts`
-- subquery read `public.shorts` with no status / moderation / visibility predicate inside a
-- SECURITY DEFINER body, and its comment claimed "RLS applies to this read". RLS does NOT apply
-- inside SECURITY DEFINER (it runs as the owner), so any member could read the like/view counters
-- of a draft, a removed or a followers-only Short by id. The counts now carry the SAME visibility
-- rule `shorts_is_visible` enforces, evaluated for THIS viewer — which is correct here precisely
-- because the overlay is per-request and is never cached.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

-- ── 1. The shared reads become server-only ─────────────────────────────────────────────────────
revoke all on function public.shorts_public_recent(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.shorts_public_cards(uuid[]) from public, anon, authenticated;
revoke all on function public.shorts_public_card_json(public.shorts, public.business_profiles) from public, anon, authenticated;

grant execute on function public.shorts_public_recent(integer, timestamptz) to service_role;
grant execute on function public.shorts_public_cards(uuid[]) to service_role;
grant execute on function public.shorts_public_card_json(public.shorts, public.business_profiles) to service_role;

comment on function public.shorts_public_recent(integer, timestamptz) is
  'SERVER-ONLY (service_role). Viewer-independent candidates for the Search grid, public AND '
  'followers-only, each row carrying its visibility. Never grant to authenticated: with zero '
  'auth.uid() it would be a public API for restricted rows — which it was for a few hours on '
  '2026-10-09. The Worker reads it with the service-role key and decides per request, default-deny.';
comment on function public.shorts_public_cards(uuid[]) is
  'SERVER-ONLY (service_role). The same, for up to 50 ids. See shorts_public_recent.';

-- ── 2. The overlay's counters respect visibility for THIS viewer ───────────────────────────────
create or replace function public.shorts_viewer_overlay(
  p_short_ids uuid[],
  p_author_ids uuid[],
  p_page_ids uuid[]
)
returns jsonb
language plpgsql
security definer
stable
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_shorts uuid[] := (coalesce(p_short_ids, '{}'::uuid[]))[1:200];
  v_authors uuid[] := (coalesce(p_author_ids, '{}'::uuid[]))[1:500];
  v_pages uuid[] := (coalesce(p_page_ids, '{}'::uuid[]))[1:200];
  -- Resolved ONCE, as shorts_for_you_feed does: the browse path filters with this set, which
  -- includes MUTES (rec_excluded_user_ids), not only blocks (users_are_blocked). The Worker must
  -- use `excluded`, not `blocked`, for parity with shorts_browse_feed — the review found that
  -- filtering on `blocked` alone made muted authors reappear.
  v_excluded uuid[] := coalesce(public.rec_excluded_user_ids(auth.uid()), '{}'::uuid[]);
begin
  if v_uid is null then
    return null;
  end if;

  return jsonb_build_object(
    'liked', coalesce((
      select jsonb_agg(sl.short_id) from public.short_likes sl
       where sl.user_id = v_uid and sl.short_id = any (v_shorts)
    ), '[]'::jsonb),
    'saved', coalesce((
      select jsonb_agg(si.short_id) from public.saved_items si
       where si.user_id = v_uid and si.short_id = any (v_shorts)
    ), '[]'::jsonb),
    'following', coalesce((
      select jsonb_agg(bf.business_id) from public.business_followers bf
       where bf.user_id = v_uid and bf.business_id = any (v_pages)
    ), '[]'::jsonb),
    -- Blocks only (users_are_blocked), kept for callers that want exactly that.
    'blocked', to_jsonb(public.rec_blocked_among(v_authors)),
    -- Blocks AND mutes, both directions — what shorts_browse_feed and shorts_for_you_feed use.
    'excluded', coalesce((
      select jsonb_agg(a) from unnest(v_authors) a where a = any (v_excluded)
    ), '[]'::jsonb),
    -- Live counters, ONLY for Shorts this viewer may see. This is a SECURITY DEFINER body: RLS does
    -- not apply here, so the visibility rule is spelled out, mirroring shorts_is_visible() for v_uid.
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id,
               'likes_count', coalesce(s.likes_count, 0),
               'comments_count', coalesce(s.comments_count, 0),
               'shares_count', coalesce(s.shares_count, 0),
               'saves_count', coalesce(s.saves_count, 0),
               'views_count', coalesce(s.views_count, 0)))
        from public.shorts s
       where s.id = any (v_shorts)
         and s.status = 'published'
         and s.moderation_status = 'approved'
         and s.deleted_at is null
         and (
           s.visibility = 'public'
           or (s.visibility = 'followers' and exists (
                 select 1 from public.business_followers bf
                  where bf.business_id = s.business_page_id and bf.user_id = v_uid))
         )
    ), '[]'::jsonb)
  );
end;
$function$;

-- The overlay IS per-viewer and is called with the member's own token: authenticated is correct.
revoke all on function public.shorts_viewer_overlay(uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.shorts_viewer_overlay(uuid[], uuid[], uuid[]) to authenticated;

comment on function public.shorts_viewer_overlay(uuid[], uuid[], uuid[]) is
  'The per-viewer half of a Short card for auth.uid(): liked, saved, following, blocked (blocks '
  'only), excluded (blocks AND mutes, for parity with the browse/for-you feeds), and live counters '
  'restricted to Shorts this viewer may see. One call per request. MUST NEVER be cached and no '
  'cache key may derive from it. Lockdown revision 2026-10-09.';

notify pgrst, 'reload schema';
