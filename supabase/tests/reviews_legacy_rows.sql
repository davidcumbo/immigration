-- Reviews as production wrote them before 20261024140000_verified_specialist_reviews.sql: straight
-- into the table, whatever the author's bookings. COMMITTED, so the migration — applied right after
-- this file — has legacy rows to sort, and the suite (specialist_reviews.sql) proves it kept the ones
-- a confirmed session backs and moved the rest aside, rather than rows it wrote itself.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh / the PGlite runner, after every other suite.
--
-- LS owns the page LP. Each customer reviewed LP before any session, as production's three rows did:
--   LA  a confirmed ('approved') session that has passed            → kept, linked to it
--   LB  a confirmed session still ahead                              → moved aside
--   LC  no booking at all                                            → moved aside
--   LD  a completed session, then a cancelled one                    → kept, linked to the completed one
-- Fixed ids no other suite uses.

insert into auth.users (id) values
  ('0e000000-0000-4000-8000-0000000000a1'),
  ('0e000000-0000-4000-8000-0000000000c1'),
  ('0e000000-0000-4000-8000-0000000000c2'),
  ('0e000000-0000-4000-8000-0000000000c3'),
  ('0e000000-0000-4000-8000-0000000000c4');
insert into public.profiles (id, full_name, role) values
  ('0e000000-0000-4000-8000-0000000000a1', 'Lena Sousa', 'user'),
  ('0e000000-0000-4000-8000-0000000000c1', 'Lia Antunes', 'user'),
  ('0e000000-0000-4000-8000-0000000000c2', 'Luis Brito', 'user'),
  ('0e000000-0000-4000-8000-0000000000c3', 'Lara Costa', 'user'),
  ('0e000000-0000-4000-8000-0000000000c4', 'Leandro Dias', 'user');
insert into public.business_profiles (id, owner_id, business_name, name, status) values
  ('0e000000-0000-4000-8000-0000000000bb', '0e000000-0000-4000-8000-0000000000a1', 'Lena Sousa', 'Lena Sousa', 'active');

insert into public.bookings (id, user_id, business_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, cancelled_by, cancelled_at) values
  ('0e000000-0000-4000-8000-0000000000e1', '0e000000-0000-4000-8000-0000000000c1', '0e000000-0000-4000-8000-0000000000bb', 'approved',
   '2026-09-10 09:00:00+00', '2026-09-10 10:00:00+00', '2026-09-10 10:00:00+00', 'Europe/Lisbon', 60, null, null),
  ('0e000000-0000-4000-8000-0000000000e2', '0e000000-0000-4000-8000-0000000000c2', '0e000000-0000-4000-8000-0000000000bb', 'approved',
   date_trunc('hour', now()) + interval '30 days', date_trunc('hour', now()) + interval '30 days 1 hour',
   date_trunc('hour', now()) + interval '30 days 1 hour', 'Europe/Lisbon', 60, null, null),
  ('0e000000-0000-4000-8000-0000000000e4', '0e000000-0000-4000-8000-0000000000c4', '0e000000-0000-4000-8000-0000000000bb', 'completed',
   '2026-07-31 23:30:00+00', '2026-08-01 00:30:00+00', '2026-08-01 00:30:00+00', 'Europe/Lisbon', 60, null, null),
  ('0e000000-0000-4000-8000-0000000000e5', '0e000000-0000-4000-8000-0000000000c4', '0e000000-0000-4000-8000-0000000000bb', 'cancelled',
   '2026-09-20 09:00:00+00', '2026-09-20 10:00:00+00', '2026-09-20 10:00:00+00', 'Europe/Lisbon', 60, 'customer', '2026-09-19 09:00:00+00');

insert into public.reviews (id, business_id, user_id, rating, comment, created_at) values
  ('0e000000-0000-4000-8000-0000000000f1', '0e000000-0000-4000-8000-0000000000bb', '0e000000-0000-4000-8000-0000000000c1', 5,
   'Acompanhamento claro do principio ao fim.', '2026-03-29 12:40:28+00'),
  ('0e000000-0000-4000-8000-0000000000f2', '0e000000-0000-4000-8000-0000000000bb', '0e000000-0000-4000-8000-0000000000c2', 3,
   'Ainda nao tive a sessao.', '2026-04-12 23:56:49+00'),
  ('0e000000-0000-4000-8000-0000000000f3', '0e000000-0000-4000-8000-0000000000bb', '0e000000-0000-4000-8000-0000000000c3', 1,
   'Nunca reservei nada.', '2026-08-05 11:15:24+00'),
  ('0e000000-0000-4000-8000-0000000000f4', '0e000000-0000-4000-8000-0000000000bb', '0e000000-0000-4000-8000-0000000000c4', 4,
   'Boa sessao, recomendo.', '2026-05-02 09:11:20+00');
