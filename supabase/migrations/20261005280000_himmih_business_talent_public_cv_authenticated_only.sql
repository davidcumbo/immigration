-- HIMMIH Talent — the "My CV" lookup is for signed-in members only (owner's decision, 2026-10-05:
-- "não é para anónimos, é para utilizadores autenticados").
--
-- 20261005270000 granted EXECUTE on talent_profile_public_cv to anon as well as authenticated.
-- Nothing anonymous needs it: the only caller is the HIMMIH profile page, which App.tsx already
-- reserves for signed-in members (anonymous visitors are sent to /auth), and the platform keeps anon
-- away from the database. Applied live on 2026-10-05; verified: authenticated still gets the CV id,
-- anon gets 42501 (also through PostgREST with the anon key). PUBLIC was already revoked there.

revoke execute on function public.talent_profile_public_cv(uuid) from anon;
