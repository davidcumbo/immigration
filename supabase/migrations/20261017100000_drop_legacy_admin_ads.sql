-- ════════════════════════════════════════════════════════════════════════════════════════
-- The legacy admin ad system is gone: drop its tables and the two functions that only served them
-- ════════════════════════════════════════════════════════════════════════════════════════
--
-- WHY. The owner, 2026-10-17: "se já existe o HIMMIH Ads, não vejo o sentido de manter anúncios de
-- admin" and "vais apagar as tabelas antigas depois da publicação". Release 7e1ac95c (Pages 182d0016)
-- removed every read and write of these tables from the app and the Worker (src/lib/legacyAdsRemoved
-- .test.ts keeps it that way). The rows were deleted the same day (2 cover ads, 1 Shorts ad, all
-- expired; cover_ads and ad_plans already empty).
--
-- WHAT. public.advertisements (the admin-composed ads), public.cover_ads (an older cover-ad table the
-- admin modal wrote to), public.ad_plans (their price plans), plus:
--   review_advertisement(uuid, boolean, text)  — returns public.advertisements, so it goes first
--   enforce_ad_submission_review() and its trigger enforce_ad_submission_review_trg
-- Dropping a table drops its own policies, triggers (incl. the shared text-safety trigger instance —
-- the function enforce_platform_text_safety itself stays), indexes, constraints and grants.
--
-- NOT TOUCHED. HIMMIH Ads: every ad_* table (ad_units, ad_campaigns, ad_ledger_*, ad_placements, …),
-- ads_* functions, public_feed_ads() (it reads ad_units since 20260927090000).
--
-- SAFETY. No CASCADE: if anything still depends on these objects the drop fails instead of taking it
-- along. The tables must be empty, checked first. Census of live dependents 2026-10-17 (read-only):
-- no views, publications, cron jobs or foreign keys from other tables; one FK between the dropped
-- tables (advertisements.plan_id -> ad_plans), so advertisements goes before ad_plans.
--
-- ROLLBACK. Not restorable by a statement (the objects are dropped); the definitions live in the
-- earlier migrations (20260828120000, 20260828170000, 20260829100000) and the tables were empty.

do $check$
begin
  if exists (select 1 from public.advertisements)
     or exists (select 1 from public.cover_ads)
     or exists (select 1 from public.ad_plans) then
    raise exception 'the legacy ad tables are not empty: refusing to drop them';
  end if;
end
$check$;

drop function if exists public.review_advertisement(uuid, boolean, text);
drop trigger if exists enforce_ad_submission_review_trg on public.advertisements;
drop function if exists public.enforce_ad_submission_review();

drop table if exists public.advertisements;
drop table if exists public.cover_ads;
drop table if exists public.ad_plans;

do $verify$
begin
  if to_regclass('public.advertisements') is not null
     or to_regclass('public.cover_ads') is not null
     or to_regclass('public.ad_plans') is not null then
    raise exception 'a legacy ad table is still there';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('review_advertisement', 'enforce_ad_submission_review')) then
    raise exception 'a legacy ad function is still there';
  end if;
end
$verify$;
