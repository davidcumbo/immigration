#!/usr/bin/env bash
# Trust, moderation, and safety — disposable database suites.
#
#   TRUST_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/trust_test supabase/tests/run_trust_db_tests.sh
#
# Rebuilds a DISPOSABLE database (its name must end in _test) from trust_local_shim.sql
# and the trust migrations, then runs each suite. Any failure exits non-zero.
set -euo pipefail

: "${TRUST_TEST_DATABASE_URL:?Set TRUST_TEST_DATABASE_URL to a disposable database whose name ends in _test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="$(printf '%s' "$TRUST_TEST_DATABASE_URL" | sed -E 's#^postgres(ql)?://[^/]*/([^?]+).*#\2#')"
case "$DB_NAME" in
  *_test) ;;
  *) echo "Refusing to run: database '$DB_NAME' does not end in _test." >&2; exit 2 ;;
esac
ADMIN_URL="$(printf '%s' "$TRUST_TEST_DATABASE_URL" | sed -E "s#/${DB_NAME}#/postgres#")"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
MIG="$ROOT/supabase/migrations"

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME}" -c "create database ${DB_NAME}"
"${PSQL[@]}" "$TRUST_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/trust_local_shim.sql" >/dev/null

apply() {
  echo "applying $1"
  "${PSQL[@]}" "$TRUST_TEST_DATABASE_URL" -f "$MIG/$1" >/dev/null
}

run_suite() {
  echo "running $1"
  "${PSQL[@]}" "$TRUST_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/$1"
}

apply 20261215190000_trust_levels_and_dm_caps.sql
run_suite trust_levels_dm_caps.sql
apply 20261215200000_trust_jobs_tick.sql
run_suite trust_jobs_tick.sql
apply 20261222140000_service_create_requires_badge.sql
apply 20261222180000_l0_trust_gates.sql
run_suite l0_trust_gates.sql
apply 20261222190000_badge_strike_loss.sql
run_suite badge_strike_loss.sql
apply 20261222200000_trust_appeal.sql
run_suite trust_appeal.sql
apply 20261222120000_comment_ai_enforce.sql
apply 20261222230000_comment_shadowban.sql
run_suite comment_ai_enforce.sql
apply 20261222130000_dating_match_dm.sql
run_suite dating_match_dm.sql
apply 20261222220000_dm_second_link.sql
run_suite dm_second_link.sql
apply 20261222150000_external_video_post_guard.sql
apply 20261222170000_topic_report_freeze.sql
apply 20261222260000_post_shadowban.sql
apply 20261222231000_story_comments_ready.sql
apply 20261222270000_story_shadowban_visibility.sql
apply 20261222280000_trust_staff_queue.sql
run_suite post_story_shadowban.sql
run_suite topic_freeze.sql
apply 20261222240000_trust_reach_snapshot.sql
apply 20261222250000_trust_staff_board.sql
apply 20261222290000_external_video_checked.sql
run_suite external_video_guard.sql
run_suite trust_staff_board.sql
apply 20261222210000_trust_business_gates.sql
run_suite trust_business_gates.sql
apply 20261222160000_specialist_private_docs.sql
run_suite specialist_private_docs.sql
apply 20261229150000_l0_publish.sql
run_suite l0_publish.sql
apply 20261229160000_l2_create.sql
run_suite l2_create.sql
apply 20261229170000_dm_chat_link_queue.sql
run_suite dm_chat_link_queue.sql
apply 20261229180000_topic_owner_score.sql
run_suite topic_owner_score.sql
apply 20261229190000_consult_rating.sql
run_suite consult_rating.sql
apply 20261229200000_pay_redirect_queue.sql
run_suite pay_redirect_queue.sql
apply 20261229210000_l0_dm_link.sql
run_suite l0_dm_link.sql
apply 20261229230000_legal_service_terms.sql
run_suite legal_service_terms.sql
apply 20261229240000_topic_kick.sql
apply 20261229241000_topic_kick_history.sql
run_suite topic_kick.sql
apply 20261229250000_topic_mute.sql
run_suite topic_mute.sql
apply 20261229260000_post_link_review.sql
run_suite post_link_review.sql
apply 20261229270000_legal_service_excludes.sql
run_suite legal_service_excludes.sql
apply 20261229280000_topic_close.sql
run_suite topic_close.sql
apply 20261229290000_legal_service_queue.sql
run_suite legal_service_queue.sql
apply 20261229300000_article_review.sql
run_suite article_review.sql
apply 20261229310000_publicity_screen_gate.sql
run_suite publicity_screen_gate.sql
apply 20261229320000_group_reaction_gate.sql
run_suite group_reaction_gate.sql
apply 20261229330000_dm_reaction_gate.sql
run_suite dm_reaction_gate.sql
apply 20261229340000_comment_standing_gate.sql
run_suite comment_standing_gate.sql
apply 20261229350000_group_message_standing_gate.sql
run_suite group_message_standing_gate.sql
apply 20261229360000_dating_standing_gate.sql
run_suite dating_standing_gate.sql
apply 20261229370000_service_standing_gate.sql
run_suite service_standing_gate.sql
apply 20261229380000_menu_service_standing_gate.sql
run_suite menu_service_standing_gate.sql
apply 20261229390000_event_standing_gate.sql
run_suite event_standing_gate.sql

echo "ALL TRUST DATABASE TESTS PASSED"
