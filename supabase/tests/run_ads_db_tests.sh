#!/usr/bin/env bash
# HIMMIH Ads — database test runner (no production credentials needed).
#
#   ADS_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/ads_test supabase/tests/run_ads_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from:
#   1. supabase/tests/ads_local_shim.sql  — auth schema, roles, profiles/business_profiles/user_roles,
#      is_admin(), fin_block_mutation(): the small platform surface the Ads migrations depend on;
#   2. the platform text-safety trigger and security-inheritance event trigger, extracted verbatim
#      from their real migrations;
#   3. the platform-wide payment reference registry (20261106150000_payment_references.sql), which
#      the Ads bank-transfer deposits draw their HA- references from;
#   4. every supabase/migrations/*_himmih_ads_*.sql migration, in order;
# then runs the authorization suite (ads_authorization.sql), the bank-transfer deposit suite
# (ads_transfer_deposits.sql) and the concurrency suite (ads_ledger_concurrency.mjs). Any failure
# exits non-zero.
set -euo pipefail

: "${ADS_TEST_DATABASE_URL:?Set ADS_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$ADS_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$ADS_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"
sed -n '/^CREATE OR REPLACE FUNCTION public.enforce_platform_text_safety/,/^\$function\$;/p' \
  "$MIG/20260825103000_platform_text_input_security.sql" > "$WORK/platform.sql"
awk '/^CREATE OR REPLACE FUNCTION public.platform_text_limit_for_column/,/^COMMENT ON EVENT TRIGGER/' \
  "$MIG/20260825120000_security_inheritance_guardrails.sql" \
  | sed '/^-- Refresh existing tables/,/^\$block\$;/d' | sed '$d' >> "$WORK/platform.sql"

"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$WORK/platform.sql" >/dev/null 2>&1
echo "applying 20261106150000_payment_references.sql"
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106150000_payment_references.sql" >/dev/null
for migration in "$MIG"/*_himmih_ads_*.sql; do
  echo "applying $(basename "$migration")"
  "${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$migration" >/dev/null
done

echo "running authorization suite"
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/ads_authorization.sql" 2>&1 | tee "$WORK/auth.log"
grep -q "ALL ADS AUTHORIZATION TESTS PASSED" "$WORK/auth.log"

# The bank-transfer deposits must be safe to apply twice (the second run passes its own drift guard).
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106150100_himmih_ads_transfer_deposits.sql" >/dev/null
echo "running bank-transfer deposit suite"
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/ads_transfer_deposits.sql" 2>&1 | tee "$WORK/transfer.log"
grep -q "ALL ADS TRANSFER DEPOSIT TESTS PASSED" "$WORK/transfer.log"
# An Ads billing read someone changed since is never overwritten: with ads_billing_overview drifted (in
# the same transaction, rolled back), the migration refuses to run.
echo "applying 20261106150100_himmih_ads_transfer_deposits.sql over a drifted ads_billing_overview"
if "${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -1 -c "alter function public.ads_billing_overview(uuid) cost 101" \
     -f "$MIG/20261106150100_himmih_ads_transfer_deposits.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261106150100 replaced a drifted ads_billing_overview" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"

echo "running concurrency suite"
node "$ROOT/supabase/tests/ads_ledger_concurrency.mjs"
