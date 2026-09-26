-- A few older profile uploads predate the current user-id/UUID key layout.
-- They are still application-owned R2 objects under /media/avatars/, so normalize
-- their deployment-specific host while preserving the complete object key.

update public.profiles
set avatar_url = regexp_replace(
  avatar_url,
  '^https?://[^/]+(/media/avatars/[^?#]+)$',
  E'\\1',
  'i'
)
where avatar_url ~* '^https?://[^/]+/media/avatars/[^?#]+$';

update public.profiles
set poster_url = regexp_replace(
  poster_url,
  '^https?://[^/]+(/media/avatars/[^?#]+)$',
  E'\\1',
  'i'
)
where poster_url ~* '^https?://[^/]+/media/avatars/[^?#]+$';