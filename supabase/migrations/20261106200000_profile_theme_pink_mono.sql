-- ============================================================================
-- Migration: two more looks for the account's theme — Pink and Preto e branco
-- Created At: 2026-11-06
--
-- immitrip.com now offers four looks in Settings › Aparência (the owner, 2026-11-06): Escuro,
-- Claro, Pink and Preto e branco (src/lib/themeModes.ts). The look follows the account like it
-- always did (profiles.theme), so the column has to accept the two new values: 'pink' and
-- 'mono'. Nothing else changes:
--  - every row keeps its value ('dark' or 'light'); the default stays 'dark';
--  - the existing "users update own profile" policy is what lets a member save it, as before;
--  - HIMMIH Business only knows dark and light: business_bootstrap already returns NULL for any
--    other value (its `case when p.theme in ('dark', 'light')`), so Business keeps its own look,
--    and business_set_preferences still accepts only 'dark' / 'light'.
--
-- Widening a CHECK is safe to run while the old site is live: the old site only ever writes
-- 'dark' or 'light'. Idempotent: it replaces the constraint by name, whatever it held.
--
-- Rollback (only while no row holds 'pink' or 'mono'):
--   alter table public.profiles drop constraint profiles_theme_check;
--   alter table public.profiles add constraint profiles_theme_check check (theme in ('dark', 'light'));
-- ============================================================================

alter table public.profiles drop constraint if exists profiles_theme_check;
alter table public.profiles
  add constraint profiles_theme_check check (theme in ('dark', 'light', 'pink', 'mono'));

notify pgrst, 'reload schema';
