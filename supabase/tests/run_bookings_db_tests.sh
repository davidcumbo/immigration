#!/usr/bin/env bash
# Bookings integrity — database test runner (no production credentials needed).
#
#   BOOKINGS_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/bookings_test supabase/tests/run_bookings_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from the Ads shim (roles, auth,
# profiles, business_profiles) plus bookings_local_shim.sql (bookings exactly as production had
# it before the integrity migration), the real enforce_write_rate_limit() extracted verbatim
# from its migration, and every *_bookings_integrity*.sql migration in order. Then runs the suite.
# Any failure exits non-zero.
set -euo pipefail

: "${BOOKINGS_TEST_DATABASE_URL:?Set BOOKINGS_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$BOOKINGS_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$BOOKINGS_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"
sed -n '/^create or replace function public.enforce_write_rate_limit/,/^\$\$;/p' \
  "$MIG/20260903130000_rate_limit_direct_writes.sql" > "$WORK/rate_limit.sql"
test -s "$WORK/rate_limit.sql" || { echo "Could not extract enforce_write_rate_limit()." >&2; exit 2; }

"${PSQL[@]}" "$BOOKINGS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$BOOKINGS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/bookings_local_shim.sql" >/dev/null
"${PSQL[@]}" "$BOOKINGS_TEST_DATABASE_URL" -f "$WORK/rate_limit.sql" >/dev/null
for migration in $(ls "$MIG"/*_bookings_integrity*.sql | sort); do
  echo "applying $(basename "$migration")"
  "${PSQL[@]}" "$BOOKINGS_TEST_DATABASE_URL" -f "$migration" >/dev/null
done

echo "running bookings integrity suite"
"${PSQL[@]}" "$BOOKINGS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/bookings_integrity.sql" 2>&1 | tee "$WORK/bookings.log"
grep -q "ALL BOOKINGS INTEGRITY TESTS PASSED" "$WORK/bookings.log"
