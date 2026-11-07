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
#   3. every supabase/migrations/*_himmih_ads_*.sql migration, in order;
# then runs the authorization suite (ads_authorization.sql) and the concurrency suite
# (ads_ledger_concurrency.mjs). Any failure exits non-zero.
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
for migration in "$MIG"/*_himmih_ads_*.sql; do
  echo "applying $(basename "$migration")"
  "${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$migration" >/dev/null
done
# Bank-transfer references (HA-) come from the platform-wide registry, with the requester's name; twice: idempotent.
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106160300_payment_references.sql" >/dev/null
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106170000_transfer_references_named.sql" >/dev/null
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106170000_transfer_references_named.sql" >/dev/null
# The evidence in the reference (date, time, location) and the selfie (20261106170400); twice: idempotent.
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106170400_transfer_evidence.sql" >/dev/null
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261106170400_transfer_evidence.sql" >/dev/null
# The advertiser is told of every staff decision on a bank-transfer deposit (20261107100000), in the platform's
# notifications (notifications_local_shim.sql: Ads has no inbox of its own); twice: idempotent. The authorization
# suite runs with its trigger in place.
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/notifications_local_shim.sql" >/dev/null
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261107100000_payment_decision_notices.sql" >/dev/null
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -f "$MIG/20261107100000_payment_decision_notices.sql" >/dev/null

echo "running authorization suite"
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/ads_authorization.sql" 2>&1 | tee "$WORK/auth.log"
grep -q "ALL ADS AUTHORIZATION TESTS PASSED" "$WORK/auth.log"

echo "running decision notices suite"
"${PSQL[@]}" "$ADS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/payment_decision_notices_ads.sql" 2>&1 | tee "$WORK/notices.log"
grep -q "ALL ADS DECISION NOTICE TESTS PASSED" "$WORK/notices.log"

echo "running concurrency suite"
node "$ROOT/supabase/tests/ads_ledger_concurrency.mjs"
