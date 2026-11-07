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
# 20261106120200_payments_contract_drop_stripe.sql is NOT in the list on purpose: it drops the Stripe columns that the
# manual-flow characterization suite still reads, and a contract migration is applied last. payments_concurrency.mjs
# (CI job payments-db) proves its precondition against Stripe rows and then applies it, after these suites have run.
# The native app's three (20261105130000 push tokens, 140000 account_delete_self, 150000 the trigger's privileges) are
# production's already and come BEFORE the card migration, as they do there: payments_account_deletion.sql runs the real
# account_delete_self against the card tables. 20261106110000 (the specialist exit guard) redefines account_delete_self, so that suite
# runs the FINAL function; account_exit_guard.sql proves the rule itself (it needs the bookings stub of relocation_local_shim.sql).
# 20261106160300 + 170000 give every HIMMIH TRIP bank-transfer request its HP-/HK-/HT- reference with the member's name
# (payments_transfer_references.sql); the card suites run on top of them, so HandyPay is proven unaffected.
# 20261106170300 (the HIMMIH Business card purposes) restates five payment functions with a branch per purpose: every
# payments suite below runs on those definitions, so the HIMMIH and Ads purposes are proven unchanged. This database has
# no Business product (its guard skips the Business functions); the Business purposes themselves are proven by
# business_card_payments.sql in run_business_db_tests.sh.
# 20261106170400 (bank-transfer evidence: the stamp, the location and the selfie in every reference; "Pagar" claims its
# reference when the member opens it) comes last and twice: it must be safe to apply again (payments_transfer_references.sql).
# 20261107100000 (the member is told of every staff decision on a plan, a credit pack or a "Já paguei" claim) comes after
# it, twice: every suite below runs with its triggers in place, and payment_decision_notices.sql proves the notices.
MIGRATIONS=(
  20261022100000_immitrip_relocation_foundation.sql
  20261022120000_ai_subscription_stripe.sql
  20261105130000_device_push_tokens.sql
  20261105140000_account_delete_self.sql
  20261105150000_push_announce_notification_privileges.sql
  20261106110000_account_exit_guard.sql
  20261106120000_payments_core.sql
  20261106160300_payment_references.sql
  20261106170000_transfer_references_named.sql
  20261106170300_business_card_payments.sql
  20261106170400_transfer_evidence.sql
  20261106170400_transfer_evidence.sql
  20261107100000_payment_decision_notices.sql
  20261107100000_payment_decision_notices.sql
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

echo "running bank-transfer references suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_transfer_references.sql" 2>&1 | tee "$WORK/transfer_references.log"
grep -q "ALL TRANSFER REFERENCE TESTS PASSED" "$WORK/transfer_references.log"

echo "running payments account deletion suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_account_deletion.sql" 2>&1 | tee "$WORK/payments_account_deletion.log"
grep -q "ALL PAYMENTS ACCOUNT DELETION TESTS PASSED" "$WORK/payments_account_deletion.log"

echo "running specialist exit guard suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/account_exit_guard.sql" 2>&1 | tee "$WORK/account_exit_guard.log"
grep -q "ALL ACCOUNT EXIT GUARD TESTS PASSED" "$WORK/account_exit_guard.log"

echo "running payment decision notices suite"
"${PSQL[@]}" "$RELOCATION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payment_decision_notices.sql" 2>&1 | tee "$WORK/payment_decision_notices.log"
grep -q "ALL PAYMENT DECISION NOTICE TESTS PASSED" "$WORK/payment_decision_notices.log"

echo "ALL RELOCATION DATABASE TESTS PASSED"
