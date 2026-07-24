-- Fixes for features that referenced DB objects that never existed (found via typed client).

-- 1) get_user_stats(p_user_id): Dashboard stat tiles. Secure — callers only get their own
--    counts (admins may pass any id).
CREATE OR REPLACE FUNCTION public.get_user_stats(p_user_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE uid uuid := p_user_id;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id AND NOT public.is_admin() THEN
    uid := auth.uid();
  END IF;
  RETURN json_build_object(
    'bookings', (SELECT count(*) FROM public.bookings      WHERE user_id   = uid),
    'messages', (SELECT count(*) FROM public.messages      WHERE sender_id = uid),
    'groups',   (SELECT count(*) FROM public.group_members WHERE user_id   = uid)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_user_stats(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_user_stats(uuid) TO authenticated;

-- 2) posts.is_turismo — read by PostPage; used for the admin "tourism incidence" metric.
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS is_turismo boolean DEFAULT false;

-- 3) community_groups.created_by — group creator, read by ChatGroupPage (nullable for old rows).
ALTER TABLE public.community_groups ADD COLUMN IF NOT EXISTS created_by uuid;
