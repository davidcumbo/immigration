#!/usr/bin/env bash
# Shorts engagement pipeline — database test runner (no production credentials needed).
#
#   ENGAGEMENT_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/engagement_test supabase/tests/run_engagement_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from the Ads shim (roles,
# auth.uid(), profiles, business_profiles) plus engagement_local_shim.sql (the Shorts tables as
# production has them), the REAL helper functions extracted verbatim from their migrations, the
# PREVIOUS shorts_record_engagement (as shorts_record_engagement_v0, so the suite can compare the
# old and new direct paths on identical fixtures), and the migrations below, in order.
set -euo pipefail

: "${ENGAGEMENT_TEST_DATABASE_URL:?Set ENGAGEMENT_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$ENGAGEMENT_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$ENGAGEMENT_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

# The migrations under test, in order. The last one (the Worker's edge database role) is
# applied twice: it must be idempotent, and the suite runs against the second application.
MIGRATIONS=(
  20261007100000_engagement_pipeline.sql
  20261007100500_engagement_first_time_once.sql
  20261007122000_engagement_pipeline_hardening.sql
  20261008160000_edge_db_role.sql
)
EDGE_MIGRATION=20261008160000_edge_db_role.sql

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"

extract() { # extract <migration> <first-line pattern> <last-line pattern>
  sed -n "/$2/,/$3/p" "$MIG/$1" > "$WORK/one.sql"
  test -s "$WORK/one.sql" || { echo "Could not extract /$2/ from $1." >&2; exit 2; }
  # Some bodies end with `$function$` and put the `;` on the next line.
  printf '\n;\n' >> "$WORK/one.sql"
  cat "$WORK/one.sql" >> "$WORK/real_functions.sql"
}
: > "$WORK/real_functions.sql"
extract 20260826090100_shorts_rpcs.sql '^CREATE OR REPLACE FUNCTION public.shorts_check_rate_limit(' '^\$function\$;'
extract 20260826090000_shorts_core.sql '^CREATE OR REPLACE FUNCTION public.shorts_is_visible(' '^\$function\$;'
extract 20260826090200_shorts_feed_and_engagement.sql '^CREATE OR REPLACE FUNCTION public.shorts_recompute_score(' '^\$function\$;'
# The previous direct path, renamed so both can live side by side.
sed -n '/^CREATE OR REPLACE FUNCTION public.shorts_record_engagement(/,/^\$function\$/p' \
  "$MIG/20260906090200_shorts_unified_bridge.sql" \
  | sed 's/public\.shorts_record_engagement(/public.shorts_record_engagement_v0(/' > "$WORK/previous.sql"
test -s "$WORK/previous.sql" || { echo "Could not extract the previous shorts_record_engagement." >&2; exit 2; }
printf '\n;\n' >> "$WORK/previous.sql"

# ── The edge-role prelude: production catalog facts the shims lack (read live 2026-10-08) ──
# Applied right before 20261008160000_edge_db_role.sql so that migration — and above all its
# fail-closed audit — meets the same catalog here as in production. Stubbed functions keep
# production's identity signatures, kinds, volatility and ACLs; their bodies are placeholders
# the suites never call (the real ones read tables this database does not have). The
# scratchpad PGlite runner reads this very block out of this file, so there is one copy.
cat > "$WORK/edge_prelude.sql" <<'EDGE_PRELUDE'
-- 1. The follow table the fan-out pages (business_followers is in engagement_local_shim.sql),
--    with the indexes the follower functions rely on.
--    Both columns reference profiles, as in production (found by the live rehearsal of
--    2026-10-08: a fixture of invented follower ids passed here and failed there).
create table public.user_follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followed_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamp with time zone default now() not null,
  primary key (follower_id, followed_id)
);
create index user_follows_followed_follower_idx on public.user_follows (followed_id, follower_id);
create unique index business_followers_business_user_idx on public.business_followers (business_id, user_id);

-- 2. Every migration of this project revokes PUBLIC EXECUTE by hand, so in production the only
--    non-extension functions still carrying it are the five in section 4 below; the shim never
--    revoked anything. Mirror that before the migration audits it (a fixture, not a change to
--    any migration). Production has no GLOBAL default ACL for postgres either — a new function
--    gets Postgres' hard-wired PUBLIC EXECUTE plus the per-schema grants — and nor does this
--    database, so the migration's own default-privilege statement is exercised for real here.
revoke execute on all functions in schema public from public;

-- 3. The feed leaves (20261007110000) and the per-viewer feed functions, signature-only.
--    Live ACL on all seven: {postgres=X, authenticated=X, service_role=X}; the pools and the
--    viewer vector are SECURITY DEFINER, the overlay and hydrate are not.
create function public.feed_ranker_settings() returns jsonb
  language sql stable security definer set search_path = pg_catalog, public as $$ select '{}'::jsonb $$;
create function public.feed_pool_posts(p_limit integer default 400) returns jsonb
  language sql stable security definer set search_path = pg_catalog, public as $$ select '[]'::jsonb $$;
create function public.feed_pool_stories(p_limit integer default 100) returns jsonb
  language sql stable security definer set search_path = pg_catalog, public as $$ select '[]'::jsonb $$;
create function public.feed_pool_shorts_viral(p_limit integer default 60) returns jsonb
  language sql stable security definer set search_path = pg_catalog, public as $$ select '[]'::jsonb $$;
create function public.feed_hydrate_posts(p_ids uuid[]) returns jsonb
  language sql stable set search_path = pg_catalog, public as $$ select '[]'::jsonb $$;
create function public.feed_page_overlay(p_post_ids uuid[], p_author_ids uuid[]) returns jsonb
  language sql stable set search_path = pg_catalog, public as $$ select '{}'::jsonb $$;
create function public.feed_viewer_vector() returns jsonb
  language sql stable security definer set search_path = pg_catalog, public as $$ select '{}'::jsonb $$;
revoke all on function public.feed_ranker_settings(), public.feed_pool_posts(integer), public.feed_pool_stories(integer),
  public.feed_pool_shorts_viral(integer), public.feed_hydrate_posts(uuid[]), public.feed_page_overlay(uuid[], uuid[]),
  public.feed_viewer_vector() from public, anon;
grant execute on function public.feed_ranker_settings(), public.feed_pool_posts(integer), public.feed_pool_stories(integer),
  public.feed_pool_shorts_viral(integer), public.feed_hydrate_posts(uuid[]), public.feed_page_overlay(uuid[], uuid[]),
  public.feed_viewer_vector() to authenticated, service_role;

-- 4. The five functions that carry PUBLIC EXECUTE in production today, with the ACL they have
--    there ({=X, postgres=X, authenticated=X, service_role=X}): the sweep's targets. Two CHECK
--    validators of the Ads ledger and three trigger functions there; placeholders here.
create function public.ads_campaign_total_cents(p_budget_type text, p_budget_cents bigint, p_start timestamp with time zone, p_end timestamp with time zone)
  returns bigint language sql immutable as $$ select p_budget_cents $$;
create function public.ads_objective_allowed(p_tier text, p_objective text)
  returns boolean language sql immutable as $$ select true $$;
create function public.enforce_post_referenced_article() returns trigger language plpgsql as $$ begin return new; end $$;
create function public.sync_poll_option_votes_count() returns trigger language plpgsql as $$ begin return null; end $$;
create function public.sync_story_comments_count() returns trigger language plpgsql as $$ begin return null; end $$;
revoke execute on function public.ads_campaign_total_cents(text, bigint, timestamp with time zone, timestamp with time zone),
  public.ads_objective_allowed(text, text), public.enforce_post_referenced_article(),
  public.sync_poll_option_votes_count(), public.sync_story_comments_count() from anon;
grant execute on function public.ads_campaign_total_cents(text, bigint, timestamp with time zone, timestamp with time zone),
  public.ads_objective_allowed(text, text), public.enforce_post_referenced_article(),
  public.sync_poll_option_votes_count(), public.sync_story_comments_count() to public;

-- 5. The extensions schema as production has it (owned by postgres — the session user here —
--    USAGE for the PostgREST roles, nothing for PUBLIC): the migration pairs its global default
--    function ACL with a per-schema row for this schema, and the suite proves the pairing with a
--    probe function created in it.
create schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
EDGE_PRELUDE

"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/engagement_local_shim.sql" >/dev/null
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$WORK/real_functions.sql" >/dev/null
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$WORK/previous.sql" >/dev/null
for migration in "${MIGRATIONS[@]}"; do
  if [[ "$migration" == "$EDGE_MIGRATION" ]]; then
    echo "applying the edge-role prelude"
    "${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$WORK/edge_prelude.sql" >/dev/null
  fi
  echo "applying $migration"
  "${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$MIG/$migration" >/dev/null
done
# Idempotency: the edge-role migration must apply cleanly a second time, and the suites below
# run against that second application.
echo "re-applying $EDGE_MIGRATION (idempotency)"
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$MIG/$EDGE_MIGRATION" >/dev/null

echo "running engagement pipeline suite"
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/engagement_pipeline.sql" 2>&1 | tee "$WORK/suite.log"
grep -q "ALL ENGAGEMENT PIPELINE TESTS PASSED" "$WORK/suite.log"

echo "running edge db role suite"
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/edge_db_role.sql" 2>&1 | tee "$WORK/edge_suite.log"
grep -q "ALL EDGE DB ROLE TESTS PASSED" "$WORK/edge_suite.log"
