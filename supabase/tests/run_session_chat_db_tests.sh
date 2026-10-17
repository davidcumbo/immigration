#!/usr/bin/env bash
# Session bootstrap/pulse, chat reads and the feed overlay — database test runner (no production credentials needed).
#
#   SESSION_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/session_test supabase/tests/run_session_chat_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from the Ads shim (roles,
# auth.uid(), profiles) plus session_chat_local_shim.sql (the message, notification,
# compliance and group tables with production's own policies and grants), applies the
# migrations listed below in order, then runs the suite. Any failure exits non-zero.
#
# The migrations are listed explicitly rather than globbed: a pattern loose enough to match
# these would also match unrelated older migrations that happen to share a word.
set -euo pipefail

: "${SESSION_TEST_DATABASE_URL:?Set SESSION_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$SESSION_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$SESSION_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
MIG="$ROOT/supabase/migrations"
MIGRATIONS=(
  20261005330000_session_bootstrap_and_pulse.sql
  20261005331000_chat_read_rpcs.sql
  20261005332000_realtime_publication_chats_only.sql
  20261005333000_feed_viewer_overlay.sql
  20261005334000_notifications_list_index.sql
  20261005335000_specialist_review_summaries.sql
  20261007200000_chat_sequences.sql
  20261015140000_notifications_member_writes_own_only.sql
)

"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/session_chat_local_shim.sql" >/dev/null
for migration in "${MIGRATIONS[@]}"; do
  echo "applying $migration"
  "${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -f "$MIG/$migration" >/dev/null
done
# The publication, chat sequences and notification-policy migrations must be safe to run twice.
"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -f "$MIG/20261005332000_realtime_publication_chats_only.sql" >/dev/null
"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -f "$MIG/20261007200000_chat_sequences.sql" >/dev/null
"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -f "$MIG/20261015140000_notifications_member_writes_own_only.sql" >/dev/null

echo "running session and chat read suite"
"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/session_chat_reads.sql" 2>&1 | tee "$WORK/session.log"
grep -q "ALL SESSION AND CHAT READ TESTS PASSED" "$WORK/session.log"

echo "running chat sequences suite"
"${PSQL[@]}" "$SESSION_TEST_DATABASE_URL" -o /dev/null -f "$ROOT/supabase/tests/chat_sequences.sql" 2>&1 | tee "$WORK/chat.log"
grep -q "ALL CHAT SEQUENCE TESTS PASSED" "$WORK/chat.log"
