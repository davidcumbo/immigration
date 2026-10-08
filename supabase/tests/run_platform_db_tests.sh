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
  20260930090000_saved_collections.sql
  20261005310000_bookings_integrity.sql
  20261005311000_dating_privacy_a_server_side_discovery.sql
  20261005312000_dating_privacy_b_close_direct_reads.sql
  20261006130000_search_directory_text.sql
  20261006140000_specialist_verification.sql
  20261007150000_person_name_normalization.sql
  20261007160000_market_listing_details_and_cart.sql
  20261008183000_offsite_backup_reader.sql
)

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"
sed -n '/^create or replace function public.enforce_write_rate_limit/,/^\$\$;/p' \
  "$MIG/20260903130000_rate_limit_direct_writes.sql" > "$WORK/rate_limit.sql"
test -s "$WORK/rate_limit.sql" || { echo "Could not extract enforce_write_rate_limit()." >&2; exit 2; }

# The real functions the specialist verification migration calls, verbatim from their migrations.
: > "$WORK/real_functions.sql"
extract() { # extract <migration> <first-line pattern> <last-line pattern>
  sed -n "/$2/,/$3/p" "$MIG/$1" > "$WORK/one.sql"
  test -s "$WORK/one.sql" || { echo "Could not extract /$2/ from $1." >&2; exit 2; }
  cat "$WORK/one.sql" >> "$WORK/real_functions.sql"
}
for fn in business_account_blocked business_normalize_tax_id business_tax_id_valid business_mask_tax_id; do
  extract 20261004200000_himmih_business_core.sql "^create or replace function public.$fn(" '^\$\$;'
done
extract 20261005260000_himmih_business_review_policies.sql '^create or replace function public.business_website_valid(' '^\$\$;'
extract 20260813140000_workers_rbac.sql '^create or replace function public.worker_has_permission(' '^\$\$;'
extract 20260813140000_workers_rbac.sql '^create or replace function public.worker_log_action(' '^\$\$;'
# The moderation guard and its trigger, as production runs them next to the new one.
extract 20260724000003_security_hardening.sql '^CREATE OR REPLACE FUNCTION public.enforce_business_moderation' \
  '^  FOR EACH ROW EXECUTE FUNCTION public.enforce_business_moderation();'

"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/platform_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$WORK/rate_limit.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$WORK/real_functions.sql" >/dev/null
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
run_suite specialist_verification.sql "ALL SPECIALIST VERIFICATION TESTS PASSED"
run_suite search_directory_text.sql "ALL SEARCH DIRECTORY TEXT TESTS PASSED"
run_suite person_name_normalization.sql "ALL PERSON NAME TESTS PASSED"
run_suite market_cart.sql "ALL MARKET CART TESTS PASSED"

# The off-site backup role: applying it again changes nothing, and its audit refuses a role
# that can do more than read (each widening is undone before the next one).
OFFSITE="$MIG/20261008183000_offsite_backup_reader.sql"
echo "re-applying 20261008183000_offsite_backup_reader.sql (idempotent)"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$OFFSITE" >/dev/null
run_suite offsite_backup_reader.sql "ALL OFFSITE BACKUP READER TESTS PASSED"
offsite_must_refuse() { # offsite_must_refuse <widening sql> <undo sql> <the audit's message>
  "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c "$1" >/dev/null
  if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$OFFSITE" >"$WORK/offsite.log" 2>&1; then
    echo "the offsite_backup_reader audit accepted a widened role: $1" >&2
    exit 1
  fi
  if ! grep -q "$3" "$WORK/offsite.log"; then
    echo "the offsite_backup_reader migration failed for another reason after: $1" >&2
    cat "$WORK/offsite.log" >&2
    exit 1
  fi
  "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c "$2" >/dev/null
  echo "audit refuses: $1"
}
offsite_must_refuse "grant insert on public.services to backup_reader" \
  "revoke insert on public.services from backup_reader" "holds write privileges on: public.services"
offsite_must_refuse "grant anon to backup_reader" "revoke anon from backup_reader" \
  "memberships must be exactly pg_read_all_data"
offsite_must_refuse "grant backup_reader to authenticated" "revoke backup_reader from authenticated" \
  "are members of backup_reader: authenticated"
offsite_must_refuse "grant create on schema public to backup_reader" \
  "revoke create on schema public from backup_reader" "can CREATE in schema"
# Attributes and settings are re-asserted, not refused: a widened one is narrowed back.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c "alter role backup_reader createdb connection limit 50" \
  -c "alter role backup_reader set default_transaction_read_only = off" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$OFFSITE" >/dev/null
narrowed="$("${PSQL[@]}" -At "$PLATFORM_TEST_DATABASE_URL" -c \
  "select rolcreatedb::text || ':' || rolconnlimit || ':' || ('default_transaction_read_only=on' = any (rolconfig))::text from pg_roles where rolname = 'backup_reader'")"
if [ "$narrowed" != "false:3:true" ]; then
  echo "re-applying did not narrow backup_reader back (got $narrowed)" >&2
  exit 1
fi
echo "re-applying narrows a widened attribute and setting back"
