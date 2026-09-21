-- Public profile media must not depend on the host that handled the upload.
-- Preview deployment hostnames are temporary and apex/www domains can change; the R2
-- object itself is permanent. Keep only the application-owned /media path so every
-- current deployment serves the same object through its Worker binding.

update public.profiles
set avatar_url = regexp_replace(
  avatar_url,
  '^https?://[^/]+(/media/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]+)$',
  E'\\1',
  'i'
)
where avatar_url ~* '^https?://[^/]+/media/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]+$';

update public.profiles
set poster_url = regexp_replace(
  poster_url,
  '^https?://[^/]+(/media/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]+)$',
  E'\\1',
  'i'
)
where poster_url ~* '^https?://[^/]+/media/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]+$';