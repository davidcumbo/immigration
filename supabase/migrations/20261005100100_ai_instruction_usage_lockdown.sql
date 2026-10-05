-- Migration: withdraw direct inserts into journey_ai_instruction_usage (plan F10, second half)
-- Created At: 2026-10-05
--
-- Apply only after the code that logs through log_ai_instruction_usage() is live (Worker and
-- Pages). From here on that function is the only way to record brain usage; admins and the
-- panfiloai worker permission keep reading the table exactly as before.

DROP POLICY IF EXISTS "Authenticated users can log instruction usage" ON public.journey_ai_instruction_usage;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.journey_ai_instruction_usage FROM anon, authenticated;
