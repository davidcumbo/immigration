#!/usr/bin/env bash
# Platform integrity and privacy — database test runner (no production credentials needed).
#
#   PLATFORM_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/platform_test supabase/tests/run_platform_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from the Ads shim (roles, auth,
# profiles, business_profiles) plus platform_local_shim.sql (bookings and the relationships
# tables exactly as production had them before these migrations), the real
# enforce_write_rate_limit() extracted verbatim from its migration, and the migrations listed
# below, in order. Then runs each suite. Any failure exits non-zero.
set -euo pipefail

: "${PLATFORM_TEST_DATABASE_URL:?Set PLATFORM_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$PLATFORM_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$PLATFORM_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

# The migrations under test. A new one is added here, with its suite below.
MIGRATIONS=(
  20261005310000_bookings_integrity.sql
  20261005311000_dating_privacy_a_server_side_discovery.sql
  20261005312000_dating_privacy_b_close_direct_reads.sql
)

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"
sed -n '/^create or replace function public.enforce_write_rate_limit/,/^\$\$;/p' \
  "$MIG/20260903130000_rate_limit_direct_writes.sql" > "$WORK/rate_limit.sql"
test -s "$WORK/rate_limit.sql" || { echo "Could not extract enforce_write_rate_limit()." >&2; exit 2; }

"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/platform_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$WORK/rate_limit.sql" >/dev/null
for migration in "${MIGRATIONS[@]}"; do
  echo "applying $migration"
  "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/$migration" >/dev/null
done

run_suite() {
  echo "running $1"
  "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/$1" 2>&1 | tee "$WORK/suite.log"
  grep -q "$2" "$WORK/suite.log"
}

run_suite bookings_integrity.sql "ALL BOOKINGS INTEGRITY TESTS PASSED"
run_suite dating_privacy.sql "ALL RELATIONSHIPS PRIVACY TESTS PASSED"
