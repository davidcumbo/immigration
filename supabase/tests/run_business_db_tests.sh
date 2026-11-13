#!/usr/bin/env bash
# HIMMIH Business — database test runner (no production credentials needed).
#
#   BUSINESS_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/business_test supabase/tests/run_business_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from the Ads shim plus
# business_local_shim.sql, the platform text-safety and security-inheritance triggers (extracted
# verbatim from their real migrations), the platform-wide payment reference registry, every
# *_himmih_ads_*.sql and *_himmih_business_*.sql migration in order, then runs the business, talent,
# talent-profile, ads/partners, review, market, org page, relocation, plans, Panfilo.ai for business and
# audience suites (the plans and Panfilo.ai suites also check the HB-/HC- references reach the registry).
# Any failure exits non-zero.
set -euo pipefail

: "${BUSINESS_TEST_DATABASE_URL:?Set BUSINESS_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$BUSINESS_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$BUSINESS_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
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

"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/business_local_shim.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$WORK/platform.sql" >/dev/null 2>&1
# The platform-wide payment reference registry, which Ads (HA-) and Business (HB-, HC-) draw from.
echo "applying 20261106160300_payment_references.sql"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106160300_payment_references.sql" >/dev/null
for migration in $(ls "$MIG"/*_himmih_ads_*.sql "$MIG"/*_himmih_business_*.sql | sort); do
  echo "applying $(basename "$migration")"
  case "$migration" in
    # Rewrites production search/recommendation functions whose OTHER branches read platform
    # tables this disposable database does not have: bodies are checked when they run, not here.
    *_retire_legacy_jobs.sql) PGOPTIONS="-c check_function_bodies=off" "${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$migration" >/dev/null ;;
    *) "${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$migration" >/dev/null ;;
  esac
done
# The transfer-reference migrations must be safe to apply twice; the named references (20261106170000) come after, then
# the evidence in the reference and the selfie (20261106170400).
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106160400_himmih_business_payment_references.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106170000_transfer_references_named.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106170000_transfer_references_named.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106170400_transfer_evidence.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106170400_transfer_evidence.sql" >/dev/null
# So must the Kiswahili account language (it edits two functions in place).
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106190000_himmih_business_swahili_language.sql" >/dev/null
# The account's look reaches Business and Ads (20261107140000): the Business functions edited in place, twice,
# then the Ads preference functions; checked after every suite that pins those functions (end of this file).
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261107140000_looks_business_ads.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261107140000_looks_business_ads.sql" >/dev/null
# Acessibilidade on the account (20261107200000): business_bootstrap edited in place after the look, twice.
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261107200000_account_accessibility.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261107200000_account_accessibility.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261113120000_account_content_quality.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261113120000_account_content_quality.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261113143000_content_quality_auto_manage.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261113170000_playback_prefs.sql" >/dev/null

echo "running business authorization suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_authorization.sql" 2>&1 | tee "$WORK/auth.log"
grep -q "ALL BUSINESS AUTHORIZATION TESTS PASSED" "$WORK/auth.log"

echo "running talent authorization suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_talent_authorization.sql" 2>&1 | tee "$WORK/talent.log"
grep -q "ALL TALENT AUTHORIZATION TESTS PASSED" "$WORK/talent.log"

echo "running talent profile suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_talent_profile_authorization.sql" 2>&1 | tee "$WORK/profile.log"
grep -q "ALL TALENT PROFILE TESTS PASSED" "$WORK/profile.log"

echo "running ads integration and partners suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_ads_partners_authorization.sql" 2>&1 | tee "$WORK/adspartners.log"
grep -q "ALL ADS AND PARTNERS TESTS PASSED" "$WORK/adspartners.log"

echo "running talents (profile discovery) suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_talents_authorization.sql" 2>&1 | tee "$WORK/talents.log"
grep -q "ALL TALENTS TESTS PASSED" "$WORK/talents.log"

echo "running verification review, policies and preferences suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_review_policies_authorization.sql" 2>&1 | tee "$WORK/review.log"
grep -q "ALL REVIEW AND POLICY TESTS PASSED" "$WORK/review.log"

echo "running HIMMIH BUY suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_market_authorization.sql" 2>&1 | tee "$WORK/market.log"
grep -q "ALL MARKET TESTS PASSED" "$WORK/market.log"

echo "running organization page suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_org_page_authorization.sql" 2>&1 | tee "$WORK/orgpage.log"
grep -q "ALL ORG PAGE TESTS PASSED" "$WORK/orgpage.log"

echo "running HIMMIH Business relocation suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_relocation_authorization.sql" 2>&1 | tee "$WORK/relocation.log"
grep -q "ALL RELOCATION TESTS PASSED" "$WORK/relocation.log"

echo "running HIMMIH Business plans suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_plans_authorization.sql" 2>&1 | tee "$WORK/plans.log"
grep -q "ALL BUSINESS PLANS TESTS PASSED" "$WORK/plans.log"

echo "running Panfilo.ai for business suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_panfilo_authorization.sql" 2>&1 | tee "$WORK/panfilo.log"
grep -q "ALL BUSINESS PANFILO TESTS PASSED" "$WORK/panfilo.log"

echo "running audience insights suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_audience_authorization.sql" 2>&1 | tee "$WORK/audience.log"
grep -q "ALL BUSINESS AUDIENCE TESTS PASSED" "$WORK/audience.log"

# Card payments for plans and Panfilo.ai credits (20261106170300_business_card_payments.sql): the card-payments core
# joins this database (payments_business_local_shim.sql is the slice of the platform it alters), then the Business
# purposes, twice (the file is guarded and accepts its own definitions). After every suite above, which pin the
# Business functions as their own migrations leave them.
echo "applying the card-payments core and the Business card purposes"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/payments_business_local_shim.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106120000_payments_core.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106170300_business_card_payments.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261106170300_business_card_payments.sql" >/dev/null

echo "running Business card payments suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/business_card_payments.sql" 2>&1 | tee "$WORK/card.log"
grep -q "ALL BUSINESS CARD PAYMENTS TESTS PASSED" "$WORK/card.log"

echo "running looks suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/looks_business_ads.sql" 2>&1 | tee "$WORK/looks.log"
grep -q "ALL LOOKS BUSINESS ADS TESTS PASSED" "$WORK/looks.log"

echo "running account accessibility suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/account_accessibility.sql" 2>&1 | tee "$WORK/access.log"
grep -q "ALL ACCOUNT ACCESSIBILITY TESTS PASSED" "$WORK/access.log"

echo "running account content quality suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/account_content_quality.sql" 2>&1 | tee "$WORK/quality.log"
grep -q "ALL ACCOUNT CONTENT QUALITY TESTS PASSED" "$WORK/quality.log"

# The staff console's HIMMIH Business section (20261107210000_console_business_requests.sql): the console's workers join
# this database (console_business_local_shim.sql, then the production predicates verbatim from their migrations), the
# migration is applied twice (it edits the Business and Ads functions in place and leaves an edited one alone), then its
# suite. Last, because it edits functions the suites above pin as their own migrations leave them.
echo "applying the console workers and 20261107210000_console_business_requests.sql"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/console_business_local_shim.sql" >/dev/null
: > "$WORK/workers.sql"
for spec in "20261107193000_staff_powers.sql|account_in_good_standing" "20261107194000_staff_second_factor.sql|worker_has_permission" \
            "20260813140000_workers_rbac.sql|worker_log_action"; do
  before=$(wc -c < "$WORK/workers.sql")
  sed -n "/^create or replace function public.${spec#*|}(/,/^\\\$\\\$;/p" "$MIG/${spec%|*}" >> "$WORK/workers.sql"
  test "$(wc -c < "$WORK/workers.sql")" -gt "$before" || { echo "Could not extract ${spec#*|} from ${spec%|*}." >&2; exit 2; }
done
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$WORK/workers.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -c "revoke all on function public.account_in_good_standing(uuid), public.worker_log_action(text, text, text, uuid) from public, anon, authenticated" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261107210000_console_business_requests.sql" >/dev/null
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -f "$MIG/20261107210000_console_business_requests.sql" >/dev/null

echo "running console HIMMIH Business section suite"
"${PSQL[@]}" "$BUSINESS_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/console_business_requests.sql" 2>&1 | tee "$WORK/console_business.log"
grep -q "ALL CONSOLE BUSINESS REQUESTS TESTS PASSED" "$WORK/console_business.log"
