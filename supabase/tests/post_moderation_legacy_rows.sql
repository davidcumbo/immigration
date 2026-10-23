-- Posts as production wrote them before 20261015190000_post_moderation_record.sql: the decision
-- on the post's own row. COMMITTED, so the migration — applied right after this file — has
-- legacy rows to move, and the suite (post_moderation_privacy.sql) proves it moved them rather
-- than rows it wrote itself.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh / the PGlite runner, after every other
-- suite has run (discovery_profile.sql gives every auth.users row a profile of its own), on the
-- tables of posts_local_shim.sql.
--
-- A (author), M (member), AD (admin), D (a member A blocked). P1: A's approved post, with a note.
-- P2: A's rejected business post, with a note. P3: M's approved post, moderated without a note. P4:
-- M's post, never moderated. M reposted P1. D followed A's page before A blocked her: the page
-- follow 20261023101000_specialist_follow_unification.sql must not promote (specialist_profile_identity.sql).
-- Fixed ids no other suite uses.

insert into auth.users (id) values
  ('0d000000-0000-4000-8000-0000000000a1'),
  ('0d000000-0000-4000-8000-0000000000b1'),
  ('0d000000-0000-4000-8000-0000000000ad'),
  ('0d000000-0000-4000-8000-0000000000b9');
insert into public.profiles (id, full_name, role) values
  ('0d000000-0000-4000-8000-0000000000a1', 'Ana Autora', 'user'),
  ('0d000000-0000-4000-8000-0000000000b1', 'Bruno Membro', 'user'),
  ('0d000000-0000-4000-8000-0000000000ad', 'Admin Equipa', 'admin'),
  ('0d000000-0000-4000-8000-0000000000b9', 'Dalila Bloqueada', 'user');
insert into public.business_profiles (id, owner_id, business_name, status) values
  ('0d000000-0000-4000-8000-0000000000bb', '0d000000-0000-4000-8000-0000000000a1', 'Loja da Ana', 'active');
insert into public.business_followers (business_id, user_id, created_at) values
  ('0d000000-0000-4000-8000-0000000000bb', '0d000000-0000-4000-8000-0000000000b9', '2026-09-01 09:00:00+00');
insert into public.user_blocks (blocker_id, blocked_id, kind, created_at) values
  ('0d000000-0000-4000-8000-0000000000a1', '0d000000-0000-4000-8000-0000000000b9', 'block', '2026-09-02 09:00:00+00');

-- The guard is bypassed the way these rows reached production: written by moderate_post as an
-- admin, whose decision the guard let through as it stood.
alter table public.posts disable trigger enforce_post_moderation_trg;
insert into public.posts (id, author_id, business_id, title, content, status, moderation_note, moderated_by, moderated_at, created_at) values
  ('0d000000-0000-4000-8000-0000000000f1', '0d000000-0000-4000-8000-0000000000a1', null, 'Primeiro', 'p1', 'approved',
   'nota-p1-privada', '0d000000-0000-4000-8000-0000000000ad', '2026-10-01 10:00:00+00', '2026-10-01 09:00:00+00'),
  ('0d000000-0000-4000-8000-0000000000f2', '0d000000-0000-4000-8000-0000000000a1', '0d000000-0000-4000-8000-0000000000bb', 'Segundo', 'p2', 'rejected',
   'nota-p2-privada', '0d000000-0000-4000-8000-0000000000ad', '2026-10-02 10:00:00+00', '2026-10-02 09:00:00+00'),
  ('0d000000-0000-4000-8000-0000000000f3', '0d000000-0000-4000-8000-0000000000b1', null, 'Terceiro', 'p3', 'approved',
   null, '0d000000-0000-4000-8000-0000000000ad', '2026-10-03 10:00:00+00', '2026-10-03 09:00:00+00'),
  ('0d000000-0000-4000-8000-0000000000f4', '0d000000-0000-4000-8000-0000000000b1', null, 'Quarto', 'p4', 'pending',
   null, null, null, '2026-10-04 09:00:00+00');
alter table public.posts enable trigger enforce_post_moderation_trg;

insert into public.post_slides (id, post_id, position, title) values
  ('0d000000-0000-4000-8000-0000000000c1', '0d000000-0000-4000-8000-0000000000f1', 0, 'capa');
insert into public.reposts (id, author_id, post_id, created_at) values
  ('0d000000-0000-4000-8000-0000000000e1', '0d000000-0000-4000-8000-0000000000b1', '0d000000-0000-4000-8000-0000000000f1', '2026-10-05 09:00:00+00');
