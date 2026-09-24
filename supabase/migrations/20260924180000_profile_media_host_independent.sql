-- Profile media stored with a hostname is why avatars and cartazes "disappear".
--
-- /api/upload used to answer with `${origin}/media/<key>`, so whichever host the
-- uploader happened to be on was baked into the row forever: immitrip.com,
-- www.immitrip.com or immi7.pages.dev. The object itself is fine and still answers
-- 200 — but a visitor on a different host gets the image refused by the page's own
-- CSP img-src allowlist, and the only symptom is a blank where the photo was. The
-- same row renders on one device and not on another, and stops rendering entirely
-- once a host leaves the allowlist.
--
-- 20260921090000/20260921100000 normalized the rows that existed then; these two are
-- newer, written by the deployment still running the old Worker. The Worker now
-- answers with the path alone, so this is the last of them.
--
-- Only this application's own hosts are stripped: /media/ is served exclusively by
-- our Worker, but matching any host would silently repoint a foreign URL at our
-- bucket instead of leaving it alone.

update public.profiles
set avatar_url = regexp_replace(
  avatar_url,
  '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)(/media/.+)$',
  E'\\2',
  'i'
)
where avatar_url ~* '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)/media/.';

update public.profiles
set poster_url = regexp_replace(
  poster_url,
  '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)(/media/.+)$',
  E'\\2',
  'i'
)
where poster_url ~* '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)/media/.';
