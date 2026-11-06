-- Payment rows as production wrote them before 20261106150300_transfer_references_platform.sql: no
-- reference anywhere. COMMITTED, so the migration — applied right after this file — has rows to give
-- a reference to (what still waits: L1's plan and pack requests, L1's "Pagar" switched on) and rows it
-- must leave alone (what was already decided: L2's approved plan, cancelled pack, "Pagar" switched off).
-- transfer_references.sql proves both.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh, on the tables of payments_local_shim.sql.
-- Fixed ids no other suite uses.

insert into auth.users (id) values
  ('0e1f0000-0000-4000-8000-0000000000a1'),
  ('0e1f0000-0000-4000-8000-0000000000a2');
insert into public.profiles (id, full_name, role) values
  ('0e1f0000-0000-4000-8000-0000000000a1', 'Lia Legado', 'user'),
  ('0e1f0000-0000-4000-8000-0000000000a2', 'Luís Legado', 'user');

insert into public.ai_plans (id, code, name, price_amount, currency, billing_interval) values
  ('0e1f0000-0000-4000-8000-0000000000b1', 'legacy_pro', 'Legacy Pro', 12.5, 'EUR', 'monthly');
insert into public.ai_credit_packages (id, name, credits_amount, price_cents, currency) values
  ('0e1f0000-0000-4000-8000-0000000000c1', 'Legacy 1000', 1000, 900, 'eur');

insert into public.ai_subscription_requests (id, user_id, plan_id, cycles, status, created_at) values
  ('0e1f0000-0000-4000-8000-0000000000d1', '0e1f0000-0000-4000-8000-0000000000a1', '0e1f0000-0000-4000-8000-0000000000b1', 2, 'pending', '2026-11-01 10:00:00+00'),
  ('0e1f0000-0000-4000-8000-0000000000d2', '0e1f0000-0000-4000-8000-0000000000a2', '0e1f0000-0000-4000-8000-0000000000b1', 1, 'approved', '2026-10-01 10:00:00+00');
insert into public.ai_credit_purchase_requests (id, user_id, package_id, credits_amount, status, created_at) values
  ('0e1f0000-0000-4000-8000-0000000000e1', '0e1f0000-0000-4000-8000-0000000000a1', '0e1f0000-0000-4000-8000-0000000000c1', 1000, 'pending', '2026-11-02 10:00:00+00'),
  ('0e1f0000-0000-4000-8000-0000000000e2', '0e1f0000-0000-4000-8000-0000000000a2', '0e1f0000-0000-4000-8000-0000000000c1', 1000, 'cancelled', '2026-10-02 10:00:00+00');
insert into public.payment_assistance_sessions (user_id, active, activated_at, deactivated_at) values
  ('0e1f0000-0000-4000-8000-0000000000a1', true, '2026-11-03 10:00:00+00', null),
  ('0e1f0000-0000-4000-8000-0000000000a2', false, '2026-10-03 10:00:00+00', '2026-10-04 10:00:00+00');
