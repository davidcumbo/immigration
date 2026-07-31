-- ============================================================================
-- Migration: profile theme preference
-- Created At: 2026-07-27
--
-- Theme (dark/light) was localStorage-only, so the same account showed a
-- different theme on every new browser/device. Persisted on the profile,
-- mirroring preferred_language, so it follows the account instead of the
-- browser. No new RLS needed — the existing "users update own profile" policy
-- already covers this column; verified an ordinary user can set their own
-- theme via a behavioral RLS test on the live database.
-- ============================================================================

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light'));

NOTIFY pgrst, 'reload schema';
