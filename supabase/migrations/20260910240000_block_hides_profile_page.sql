-- A block now also hides the profile PAGE itself, in both directions — like Facebook.
--
-- 20260906090000_user_blocks.sql made a deliberate, explicit call that a block removes
-- DISCOVERY and INTERACTION but not the ability to open an already-reachable profile page,
-- because doing that at the RLS/grant level means revoking SELECT on `profiles` for the
-- blocked pair — and `profiles` is read by the feed, comments, messages, event attendance
-- and admin, so a profile row disappearing mid-join renders a post with no author instead
-- of no post. That reasoning still holds and this migration does not touch it: the
-- `profiles` table keeps its `USING (true)` SELECT policy, and a blocked person's name
-- still renders on their existing posts/comments elsewhere in the app.
--
-- What changed is narrower and product-driven: opening someone's full profile page
-- (ProfilePage.tsx, `/profile/:id`) is a deliberate "look this person up" action, not an
-- incidental join, and the product now wants that specific action refused — mutually —
-- once a block exists, indistinguishable from the profile simply not existing (nobody
-- learns *why* it 404s, matching how Facebook's own blocked-profile page behaves).
--
-- So: a dedicated, SECURITY DEFINER lookup RPC (the same pattern search_profiles() already
-- uses for discovery) rather than a table-level policy change. It returns NULL for a
-- blocked pair, and ProfilePage.tsx's existing "profile not found" empty state handles the
-- rest — no new UI branch needed.

CREATE OR REPLACE FUNCTION public.get_profile_by_id(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Self is always viewable — you cannot block yourself (user_blocks_not_self), so this
  -- is just a fast path, not a security-relevant branch.
  IF v_uid <> p_user_id AND public.users_are_blocked(v_uid, p_user_id) THEN
    RETURN NULL;
  END IF;

  -- Same column set ProfilePage.tsx selected directly before this migration — no new
  -- columns exposed, just routed through a function that can say no.
  RETURN (
    SELECT jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'full_name', p.full_name,
      'created_at', p.created_at,
      'role', p.role,
      'avatar_url', p.avatar_url,
      'continent', p.continent,
      'country', p.country,
      'language', p.language,
      'preferred_language', p.preferred_language,
      'theme', p.theme,
      'gender', p.gender,
      'birth_date', p.birth_date,
      'bio', p.bio,
      'origin_continent', p.origin_continent,
      'origin_country', p.origin_country,
      'origin_city', p.origin_city,
      'current_city', p.current_city,
      'spoken_languages', p.spoken_languages,
      'profession', p.profession,
      'interests', p.interests,
      'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id,
      'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at,
      'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
      'leadership_country', (
        SELECT jsonb_build_object('name', c.name)
          FROM public.countries c
         WHERE c.id = p.leadership_country_id
      )
    )
    FROM public.profiles p
    WHERE p.id = p_user_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_profile_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_profile_by_id(uuid) TO authenticated;

COMMENT ON FUNCTION public.get_profile_by_id(uuid) IS
  'Fetches one profile for the ProfilePage view, exactly like a direct SELECT, except a block in EITHER direction makes it return NULL instead — indistinguishable from a profile that does not exist. Does not affect profiles read through any other path (feed authorship, comments, messages, etc.), which is a deliberate, separate product decision from 20260906090000_user_blocks.sql.';
