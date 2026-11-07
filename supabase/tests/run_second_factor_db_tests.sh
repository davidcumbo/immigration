#!/usr/bin/env bash
# The second factor where the data lives — database test runner (no production credentials needed).
#
#   PLATFORM_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/platform_test supabase/tests/run_second_factor_db_tests.sh
#
# Runs on the DISPOSABLE database run_platform_db_tests.sh built (its name must end in _test), on top of it: the
# account deletion (20261105140000, 20261106110000) and the two-factor reset's table and redeem function
# (20260903160000, verbatim — the platform runner carries only request_mfa_reset), then the two migrations under
# test, each applied twice, then the suite, then the drift check: a function someone changed since is never
# overwritten. Any failure exits non-zero.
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

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# The two-factor reset's table and its anonymous redeem, verbatim from their migration (request_mfa_reset is
# already there, in its production form, from the platform runner).
RESET="$MIG/20260903160000_mfa_self_service_reset.sql"
{
  sed -n '/^create table if not exists public.mfa_reset_tokens/,/^revoke all on table public.mfa_reset_tokens/p' "$RESET"
  sed -n '/^create or replace function public.redeem_mfa_reset/,/^\$\$;/p' "$RESET"
  grep -E '^(revoke all|grant execute) on function public.redeem_mfa_reset' "$RESET"
} > "$WORK/reset_shim.sql"
test -s "$WORK/reset_shim.sql" || { echo "Could not extract the two-factor reset from $RESET." >&2; exit 2; }

apply() {
  echo "applying $1"
  "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -f "$MIG/$1" >/dev/null
}

"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$WORK/reset_shim.sql" >/dev/null
# The member's own account deletion, as production runs it (the exit guard is the live definition).
apply 20261105140000_account_delete_self.sql
apply 20261106110000_account_exit_guard.sql
# The migrations under test must be safe to apply twice.
apply 20261107191000_second_factor_member_functions.sql
apply 20261107191000_second_factor_member_functions.sql
apply 20261107191100_second_factor_member_tables.sql
apply 20261107191100_second_factor_member_tables.sql

echo "running second_factor.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/second_factor.sql" 2>&1 | tee "$WORK/suite.log"
grep -q "ALL SECOND FACTOR TESTS PASSED" "$WORK/suite.log"

# A function someone changed since is never overwritten: with request_mfa_reset drifted (in the same transaction,
# rolled back), the migration refuses to run.
echo "applying 20261107191000_second_factor_member_functions.sql over a drifted request_mfa_reset"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter function public.request_mfa_reset() cost 101" \
     -f "$MIG/20261107191000_second_factor_member_functions.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261107191000 replaced a drifted request_mfa_reset" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
echo "second factor: all checks passed"
