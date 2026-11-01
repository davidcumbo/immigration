#!/usr/bin/env bash
# Immitrip relocation foundation — database test runner (no production credentials needed).
#
#   RELOCATION_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/relocation_test supabase/tests/run_relocation_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from the Ads shim (roles, auth,
# profiles), relocation_local_shim.sql (the journey tables, notifications, AI plans and
# organizations exactly as production has them), the platform text-safety and
# security-inheritance triggers extracted verbatim from their migrations, and the migrations
# listed below, in order. Then runs the suite. Any failure exits non-zero.
set -euo pipefail

: "${RELOCATION_TEST_DATABASE_URL:?Set RELOCATION_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$RELOCATION_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$RELOCATION_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

# The migrations under test. A new one is added here, with its suite below.
MIGRATIONS=(
  20261022100000_immitrip_relocation_foundation.sql
  20261022120000_ai_subscription_stripe.sql
  20261101090000_payments_core.sql
)

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"
sed -n '/^CREATE OR REPLACE FUNCTION public.enforce_platform_text_safety/,/^\$function\$;/p' \
  "$MIG/20260825103000_platform_text_input_security.sql" > "$WORK/platform.sql"
awk '/^CREATE OR REPLACE FUNCTION public.platform_text_limit_for_column/,/^COMMENT ON EVENT TRIGGER/' \
  "$MIG/20260825120000_security_inheritance_guardrails.sql" \
  | sed '/^-- Refresh existing tables/,/^\$block\$;/d' | sed '$d' >> "$WORK/platform.sql"
test -s "$WORK/platform.sql" || { echo "Could not extract the platform triggers." >&2; exit 2; }

"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/relocation_local_shim.sql" >/dev/null
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$WORK/platform.sql" >/dev/null 2>&1
for migration in "${MIGRATIONS[@]}"; do
  echo "applying $migration"
  "${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$MIG/$migration" >/dev/null
done

echo "running relocation foundation suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/relocation_foundation.sql" 2>&1 | tee "$WORK/foundation.log"
grep -q "ALL RELOCATION FOUNDATION TESTS PASSED" "$WORK/foundation.log"

# The payment suites run BEFORE the Stripe one: that suite ends without a ROLLBACK, which a real psql
# session discards on exit but the in-process runner would carry into whatever runs next.
echo "running manual payment flows characterization suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_manual_characterization.sql" 2>&1 | tee "$WORK/characterization.log"
grep -q "ALL MANUAL CHARACTERIZATION TESTS PASSED" "$WORK/characterization.log"

echo "running payments core suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_core.sql" 2>&1 | tee "$WORK/payments_core.log"
grep -q "ALL PAYMENTS CORE TESTS PASSED" "$WORK/payments_core.log"

echo "running manual and card coexistence suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_manual_coexistence.sql" 2>&1 | tee "$WORK/coexistence.log"
grep -q "ALL MANUAL COEXISTENCE TESTS PASSED" "$WORK/coexistence.log"

echo "running payments ACL suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_acl.sql" 2>&1 | tee "$WORK/payments_acl.log"
grep -q "ALL PAYMENTS ACL TESTS PASSED" "$WORK/payments_acl.log"

echo "running Stripe subscription suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ai_subscription_stripe.sql" 2>&1 | tee "$WORK/stripe.log"
grep -q "ALL STRIPE SUBSCRIPTION TESTS PASSED" "$WORK/stripe.log"

echo "ALL RELOCATION DATABASE TESTS PASSED"
