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

# The migrations under test, in order.
MIGRATIONS=(
  20261007100000_engagement_pipeline.sql
  20261007100500_engagement_first_time_once.sql
  20261007122000_engagement_pipeline_hardening.sql
)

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

"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/engagement_local_shim.sql" >/dev/null
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$WORK/real_functions.sql" >/dev/null
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$WORK/previous.sql" >/dev/null
for migration in "${MIGRATIONS[@]}"; do
  echo "applying $migration"
  "${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -f "$MIG/$migration" >/dev/null
done

echo "running engagement pipeline suite"
"${PSQL[@]}" "$ENGAGEMENT_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/engagement_pipeline.sql" 2>&1 | tee "$WORK/suite.log"
grep -q "ALL ENGAGEMENT PIPELINE TESTS PASSED" "$WORK/suite.log"
