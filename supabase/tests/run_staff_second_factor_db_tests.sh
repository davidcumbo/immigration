#!/usr/bin/env bash
# The staff's second factor in the database — test runner (no production credentials needed).
#
#   PLATFORM_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/platform_test supabase/tests/run_staff_second_factor_db_tests.sh
#
# Runs on the DISPOSABLE database run_platform_db_tests.sh built (its name must end in _test). Nothing is committed: the suite
# runs in one transaction that it rolls back. Inside it, in production's order:
#   1. the two-factor reset's table and anonymous redeem (20260903160000, verbatim), the account exit migrations and the member
#      second-factor functions (20261107191000), so request_mfa_reset / redeem_mfa_reset are the ones production will run;
#   2. staff_second_factor_local_shim.sql: the production objects the platform database lacks, with the production definitions
#      of the functions 20261107194000 replaces (its drift check compares their md5 with production's);
#   3. the helpers, staff predicates and profiles_private of 20261107193000, extracted verbatim (20261107194000 requires them);
#   4. supabase/tests/staff_second_factor.sql, which applies 20261107194000 twice and asks its questions.
# Then two refusals, each in a transaction that is rolled back: the migration refuses to replace a drifted is_admin(), and it
# refuses to run before 20261107193000. Any failure exits non-zero.
set -euo pipefail

: "${PLATFORM_TEST_DATABASE_URL:?Set PLATFORM_TEST_DATABASE_URL to the disposable database run_platform_db_tests.sh built (its name ends in _test)}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$PLATFORM_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
MIG="$ROOT/supabase/migrations"
TESTS="$ROOT/supabase/tests"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

extract() {
  sed -n "/$2/,/$3/p" "$MIG/$1" >> "$4"
}

# 1. The reset as production holds it, then the member functions as 20261107191000 writes them.
RESET="$MIG/20260903160000_mfa_self_service_reset.sql"
{
  sed -n '/^create table if not exists public.mfa_reset_tokens/,/^revoke all on table public.mfa_reset_tokens/p' "$RESET"
  sed -n '/^create or replace function public.redeem_mfa_reset/,/^\$\$;/p' "$RESET"
  grep -E '^(revoke all|grant execute) on function public.redeem_mfa_reset' "$RESET"
} > "$WORK/reset_shim.sql"
test -s "$WORK/reset_shim.sql" || { echo "Could not extract the two-factor reset from $RESET." >&2; exit 2; }

# 3. What 20261107194000 builds on in 20261107193000, verbatim.
POWERS=20261107193000_staff_powers.sql
: > "$WORK/staff_powers.sql"
for fn in account_in_good_standing session_in_good_standing staff_account worker_is_active is_active_worker worker_has_permission fin_my_rank; do
  before=$(wc -c < "$WORK/staff_powers.sql")
  extract "$POWERS" "^create or replace function public.$fn(" '^\$\$;' "$WORK/staff_powers.sql"
  test "$(wc -c < "$WORK/staff_powers.sql")" -gt "$before" || { echo "Could not extract $fn from $POWERS." >&2; exit 2; }
done
grep -E '^(revoke all|grant execute) on function public\.(account_in_good_standing|session_in_good_standing|staff_account)\(' "$MIG/$POWERS" >> "$WORK/staff_powers.sql"
before=$(wc -c < "$WORK/staff_powers.sql")
extract "$POWERS" '^create or replace view public.profiles_private' '^where .*;$' "$WORK/staff_powers.sql"
test "$(wc -c < "$WORK/staff_powers.sql")" -gt "$before" || { echo "Could not extract profiles_private from $POWERS." >&2; exit 2; }
grep -E '^(revoke all|grant select) on public.profiles_private' "$MIG/$POWERS" >> "$WORK/staff_powers.sql"

cat "$WORK/reset_shim.sql" \
    "$MIG/20261105140000_account_delete_self.sql" \
    "$MIG/20261106110000_account_exit_guard.sql" \
    "$MIG/20261107191000_second_factor_member_functions.sql" \
    "$TESTS/staff_second_factor_local_shim.sql" > "$WORK/prelude_base.sql"
cat "$WORK/prelude_base.sql" "$WORK/staff_powers.sql" > "$WORK/prelude.sql"

# 4. The suite.
echo "running staff_second_factor.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -v prelude="$WORK/prelude.sql" -o /dev/null \
  -f "$TESTS/staff_second_factor.sql" 2>&1 | tee "$WORK/suite.log"
grep -q "ALL STAFF SECOND FACTOR TESTS PASSED" "$WORK/suite.log"

# A function someone changed since is never overwritten.
echo "applying 20261107194000_staff_second_factor.sql over a drifted is_admin()"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c 'begin' -f "$WORK/prelude.sql" \
     -c 'alter function public.is_admin() cost 101' \
     -f "$MIG/20261107194000_staff_second_factor.sql" -c 'rollback' >"$WORK/drift.log" 2>&1; then
  echo "20261107194000 replaced a drifted is_admin()" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"

# The staff powers file comes first.
echo "applying 20261107194000_staff_second_factor.sql without 20261107193000"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c 'begin' -f "$WORK/prelude_base.sql" \
     -f "$MIG/20261107194000_staff_second_factor.sql" -c 'rollback' >"$WORK/order.log" 2>&1; then
  echo "20261107194000 ran without 20261107193000" >&2
  exit 1
fi
grep -q "apply 20261107193000_staff_powers.sql first" "$WORK/order.log"
echo "staff second factor: all checks passed"
