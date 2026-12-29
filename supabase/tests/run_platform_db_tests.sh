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
  20261009100000_rec_discovery_profile.sql
  20261009210000_geo_reference.sql
  20261009240000_profile_destination_interests.sql
  20261009245000_community_groups_iso_links.sql
  20261009260000_group_moderation_deletes.sql
  20261015120000_mentoring_video_sessions.sql
)
# 20261015190000_post_moderation_record.sql is applied after the suites below, on legacy rows of its own,
# and 20261017130000_services_scheduling_v2.sql on top of it, as production orders them (its search
# projection reads post_moderation).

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
# The moderation gate the RPCs share, as production defines it: an admin, a financial rank or an
# active 'approvals' worker.
extract 20260813100000_financial_core.sql '^create or replace function public.fin_role_rank(' '^\$\$;'
extract 20260813100000_financial_core.sql '^create or replace function public.fin_my_rank(' '^\$\$;'
extract 20260813150000_workers_approvals_bridge.sql '^create or replace function public.fin_can_moderate(' '^\$\$;'
# The moderation guard and its trigger, as production runs them next to the new one.
extract 20260724000003_security_hardening.sql '^CREATE OR REPLACE FUNCTION public.enforce_business_moderation' \
  '^  FOR EACH ROW EXECUTE FUNCTION public.enforce_business_moderation();'
# The Professional Hub's ownership helpers, which the scheduling RPCs resolve the caller's business
# with, and the community RPCs' per-user throttle they apply (its audit hook is stubbed in the shim).
extract 20260911120000_professional_hub_crm.sql '^create or replace function public.hub_owned_business_id(' '^\$\$;'
extract 20260911120000_professional_hub_crm.sql '^create or replace function public.hub_require_business(' '^\$\$;'
extract 20260821130000_community_management_rpcs.sql '^create or replace function public.community_rate_limit(' '^\$\$;'
# The post moderation guard, its writer, the search trigger's function and the three shared post
# projections, as production ran them before 20261015190000 replaced them (posts_local_shim.sql
# stands in for them until here).
extract 20260731180000_post_moderation_toggle.sql '^create or replace function public.enforce_post_moderation(' '^\$\$;'
extract 20260813150000_workers_approvals_bridge.sql '^create or replace function public.moderate_post(' '^\$function\$;'
extract 20261004220000_himmih_business_talent_retire_legacy_jobs.sql '^CREATE OR REPLACE FUNCTION public.search_sync_row(' '^\$function\$;'
extract 20261007101000_feed_page_help_restored.sql '^create or replace function public.get_cached_feed_page(' '^\$function\$;'
extract 20261007110000_feed_aggregator_leaves.sql '^create or replace function public.feed_hydrate_posts(' '^\$function\$;'
extract 20261009242000_profile_destination_read_paths.sql '^create or replace function public.get_cached_profile_view(' '^\$\$;'
# The production bodies of the functions platform_local_shim.sql declares with their production
# privileges, verbatim from the migration that last defined each one.
extract 20260822100000_event_timezone_and_decision_notifications.sql '^create or replace function public.render_notification_email(' '^\$fn\$;'
extract 20260814200000_rename_platform_to_himmih.sql '^CREATE OR REPLACE FUNCTION public.dispatch_notification_email(' '^\$function\$;'
extract 20260807064500_booking_reminders_drop_rls_toggle.sql '^CREATE OR REPLACE FUNCTION public.create_booking_reminders(' '^\$function\$;'
extract 20260731200000_service_menu_accommodation_moderation.sql '^create or replace function public.enforce_service_moderation(' '^\$\$;'
extract 20260806130000_notification_deep_links.sql '^CREATE OR REPLACE FUNCTION public.notify_owner_pending_booking(' '^\$function\$;'
extract 20260813150000_workers_approvals_bridge.sql '^create or replace function public.moderate_service(' '^\$function\$;'
extract 20260813160000_financial_dashboard_rpcs.sql '^create or replace function public.fin_pending_approval_modules(' '^\$\$;'
for fn in hub_overview hub_clients hub_client_detail hub_finance_summary hub_analytics; do
  extract 20260911120000_professional_hub_crm.sql "^create or replace function public.$fn(" '^\$\$;'
done
extract 20261004220000_himmih_business_talent_retire_legacy_jobs.sql '^CREATE OR REPLACE FUNCTION public.search_hydrate_v1(' '^\$function\$;'
extract 20260901133000_cached_shared_read_rpcs.sql '^create or replace function public.get_cached_business_suggestions(' '^\$function\$;'
# The follow relation the specialist profile release unifies (20261023101000), the accompany RPCs
# the client follows a specialist with, and the limiter its RPCs count through, verbatim from their
# migrations; specialist_local_shim.sql declares the placeholders with their privileges.
extract 20260726000004_business_followers.sql '^CREATE OR REPLACE FUNCTION public.sync_business_followers_count()' '^\$fn\$;'
extract 20260908090000_accompany_system.sql '^CREATE OR REPLACE FUNCTION public.sync_user_follows_count()' '^\$fn\$;'
for fn in notify_new_follow follow_user unfollow_user block_user; do
  extract 20260908090000_accompany_system.sql "^CREATE OR REPLACE FUNCTION public.$fn(" '^\$function\$;'
done
extract 20260905220000_recommendations_core.sql '^CREATE OR REPLACE FUNCTION public.rec_rate_limit(' '^\$function\$;'
# The platform's text guard, which production attaches to reviews.comment (reviews_local_shim.sql).
extract 20260825103000_platform_text_input_security.sql '^CREATE OR REPLACE FUNCTION public.enforce_platform_text_safety' '^\$function\$;'
# The two-factor recovery e-mail, verbatim, which the notification-languages migration gives Kiswahili.
extract 20260903160000_mfa_self_service_reset.sql '^create or replace function public.request_mfa_reset()' '^\$\$;'

"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/ads_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/platform_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/discovery_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/geo_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/group_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/posts_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/specialist_local_shim.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/reviews_local_shim.sql" >/dev/null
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

run_suite dating_privacy.sql "ALL RELATIONSHIPS PRIVACY TESTS PASSED"
run_suite person_name_normalization.sql "ALL PERSON NAME TESTS PASSED"
run_suite market_cart.sql "ALL MARKET CART TESTS PASSED"
run_suite discovery_profile.sql "ALL DISCOVERY PROFILE TESTS PASSED"
# The city backfill (20261009220000) runs INSIDE this suite, after it loads a city index: on its own
# it refuses an empty index, which is exactly what a fresh test database has.
run_suite geo_reference.sql "ALL GEO REFERENCE TESTS PASSED"
run_suite community_groups_links.sql "ALL COMMUNITY GROUP LINK TESTS PASSED"
# The group moderation policies must be safe to apply twice.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261009260000_group_moderation_deletes.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261229220000_topic_owner_delete_message.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261229280000_topic_close.sql" >/dev/null
run_suite group_moderation.sql "ALL GROUP MODERATION TESTS PASSED"
# The moderation record moves decisions already written on posts, so it runs after the suites above:
# on committed legacy rows (which they must never see) written the way production wrote them.
# It must also be safe to apply twice.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/post_moderation_legacy_rows.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261015190000_post_moderation_record.sql" >/dev/null
run_suite post_moderation_privacy.sql "ALL POST MODERATION PRIVACY TESTS PASSED"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261015190000_post_moderation_record.sql" >/dev/null
run_suite post_moderation_privacy.sql "ALL POST MODERATION PRIVACY TESTS PASSED"
# A function someone changed since is never overwritten: with moderate_post drifted (in the same
# transaction, rolled back), the migration refuses to run.
echo "applying 20261015190000_post_moderation_record.sql over a drifted moderate_post"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter function public.moderate_post(uuid, text, text) cost 101" \
     -f "$MIG/20261015190000_post_moderation_record.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261015190000 replaced a drifted moderate_post" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
# The scheduling release, on top of the moderation record as production has it, then the suites of what
# it changes: bookings, services and their search projection, the specialist's verification, the video
# sessions, the scheduling rules and their notifications.
echo "applying 20261017130000_services_scheduling_v2.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261017130000_services_scheduling_v2.sql" >/dev/null
echo "applying 20261229230000_legal_service_terms.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261229230000_legal_service_terms.sql" >/dev/null
echo "applying 20261229270000_legal_service_excludes.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261229270000_legal_service_excludes.sql" >/dev/null
echo "applying 20261017140000_mentoring_video_switch.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261017140000_mentoring_video_switch.sql" >/dev/null
echo "applying 20261017150000_services_listing_requires_schedule.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261017150000_services_listing_requires_schedule.sql" >/dev/null
echo "applying 20261017160000_mentoring_never_stranded.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261017160000_mentoring_never_stranded.sql" >/dev/null
# session_pulse() reads three tables this database has no other shim for (session_chat_local_shim.sql is the chat suite's).
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/session_pulse_local_shim.sql" >/dev/null
echo "applying 20261022150000_session_pulse_next_session.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261022150000_session_pulse_next_session.sql" >/dev/null
# The specialist profile release (one person = one profile), in production's order, before the suites
# that create pages: from here a page is created by specialist_register, its identity is its owner's
# profile, and a follow is a companion relation mirrored into business_followers.
echo "applying 20261023100000_specialist_profile_identity.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261023100000_specialist_profile_identity.sql" >/dev/null
echo "applying 20261023101000_specialist_follow_unification.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261023101000_specialist_follow_unification.sql" >/dev/null
echo "applying 20261023102000_specialist_public_profile.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261023102000_specialist_public_profile.sql" >/dev/null
# Private identity documents are required before a verification request is stored.
echo "applying 20261222160000_specialist_private_docs.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261222160000_specialist_private_docs.sql" >/dev/null
run_suite bookings_integrity.sql "ALL BOOKINGS INTEGRITY TESTS PASSED"
run_suite specialist_verification.sql "ALL SPECIALIST VERIFICATION TESTS PASSED"
run_suite search_directory_text.sql "ALL SEARCH DIRECTORY TEXT TESTS PASSED"
run_suite mentoring_sessions.sql "ALL MENTORING SESSIONS TESTS PASSED"
run_suite scheduling_v2.sql "ALL SCHEDULING V2 TESTS PASSED"
run_suite scheduling_v2_notifications.sql "ALL SCHEDULING V2 NOTIFICATION TESTS PASSED"
run_suite session_pulse_next_session.sql "ALL SESSION PULSE NEXT SESSION TESTS PASSED"
run_suite specialist_profile_identity.sql "ALL SPECIALIST PROFILE IDENTITY TESTS PASSED"
# Verified reviews, after every suite that still writes a review the old way: on committed legacy
# reviews of its own, written the way production wrote them. It must also be safe to apply twice.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/reviews_legacy_rows.sql" >/dev/null
echo "applying 20261024140000_verified_specialist_reviews.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261024140000_verified_specialist_reviews.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261024140000_verified_specialist_reviews.sql" >/dev/null
run_suite specialist_reviews.sql "ALL SPECIALIST REVIEWS TESTS PASSED"
# Modo Panfilo.ai (phase 1): the specialist's switch and the platform's, after the scheduling release
# whose refusals and page state it reads. It must also be safe to apply twice.
echo "applying 20261029100000_panfilo_mode.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261029100000_panfilo_mode.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261029100000_panfilo_mode.sql" >/dev/null
echo "applying 20261029101000_panfilo_mode_intro.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261029101000_panfilo_mode_intro.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261029101000_panfilo_mode_intro.sql" >/dev/null
run_suite panfilo_mode.sql "ALL PANFILO MODE TESTS PASSED"
# A platform settings policy someone changed since is never overwritten: with the policy drifted (in
# the same transaction, rolled back), the migration refuses to run.
echo "applying 20261029100000_panfilo_mode.sql over a drifted platform_settings policy"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter policy platform_settings_select on public.platform_settings using (true)" \
     -f "$MIG/20261029100000_panfilo_mode.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261029100000 replaced a drifted platform_settings policy" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
# Modo Panfilo.ai (phases 2 and 3): the requests, the proposals and the acceptance that books, on top
# of phase 1. reports, which only the live database has, comes from its shim first. Both migrations
# must be safe to apply twice.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$ROOT/supabase/tests/panfilo_local_shim.sql" >/dev/null
echo "applying 20261030100000_panfilo_negotiation.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030100000_panfilo_negotiation.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030100000_panfilo_negotiation.sql" >/dev/null
echo "applying 20261030101000_panfilo_accept.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030101000_panfilo_accept.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030101000_panfilo_accept.sql" >/dev/null
echo "applying 20261030104000_panfilo_review3_fixes.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030104000_panfilo_review3_fixes.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030104000_panfilo_review3_fixes.sql" >/dev/null
echo "applying 20261030105000_panfilo_agenda_fit.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030105000_panfilo_agenda_fit.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261030105000_panfilo_agenda_fit.sql" >/dev/null
echo "applying 20261031100000_panfilo_request_texts.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261031100000_panfilo_request_texts.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261031100000_panfilo_request_texts.sql" >/dev/null
# Kiswahili accepted wherever the four languages are (owner, 2026-11-06); safe to apply twice.
echo "applying 20261106190100_swahili_platform_languages.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106190100_swahili_platform_languages.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106190100_swahili_platform_languages.sql" >/dev/null
run_suite panfilo_negotiation.sql "ALL PANFILO NEGOTIATION TESTS PASSED"
run_suite panfilo_accept.sql "ALL PANFILO ACCEPT TESTS PASSED"
run_suite panfilo_texts.sql "ALL PANFILO TEXTS TESTS PASSED"
# A function someone changed since is never overwritten: with booking_items or hub_overview drifted
# (in the same transaction, rolled back), the acceptance migration refuses to run.
echo "applying 20261030101000_panfilo_accept.sql over a drifted booking_items"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter function public.booking_items(uuid[], uuid, text) cost 101" \
     -f "$MIG/20261030101000_panfilo_accept.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261030101000 replaced a drifted booking_items" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
echo "applying 20261030101000_panfilo_accept.sql over a drifted hub_overview"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter function public.hub_overview() cost 101" \
     -f "$MIG/20261030101000_panfilo_accept.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261030101000 replaced a drifted hub_overview" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
echo "applying 20261030105000_panfilo_agenda_fit.sql over a drifted panfilo_quote_terms"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter function public.panfilo_quote_terms(uuid, timestamptz) cost 101" \
     -f "$MIG/20261030105000_panfilo_agenda_fit.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261030105000 replaced a drifted panfilo_quote_terms" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
echo "applying 20261031100000_panfilo_request_texts.sql over a drifted panfilo_inbox_item"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 -c "alter function public.panfilo_inbox_item(uuid, boolean) cost 101" \
     -f "$MIG/20261031100000_panfilo_request_texts.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261031100000 replaced a drifted panfilo_inbox_item" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
# The native app's push registrations and the member's notification preferences (push and e-mail),
# on top of the notifications the releases above write. pgcrypto lives in `extensions` as production
# has it (the announcement signs its post with extensions.hmac). Both must be safe to apply twice.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c "create extension if not exists pgcrypto with schema extensions" >/dev/null
echo "applying 20261105130000_device_push_tokens.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261105130000_device_push_tokens.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261105130000_device_push_tokens.sql" >/dev/null
echo "applying 20261106100000_notification_preferences.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106100000_notification_preferences.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106100000_notification_preferences.sql" >/dev/null
run_suite notification_preferences.sql "ALL NOTIFICATION PREFERENCES TESTS PASSED"
echo "applying 20261107180000_first_visit_guide.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261107180000_first_visit_guide.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261107180000_first_visit_guide.sql" >/dev/null
echo "applying 20261107190000_first_visit_guide_products.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261107190000_first_visit_guide_products.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261107190000_first_visit_guide_products.sql" >/dev/null
run_suite first_visit_guide.sql "ALL FIRST VISIT GUIDE TESTS PASSED"
# Every notification and e-mail the database writes, in the reader's language (owner, 2026-11-06).
# Safe to apply twice; refuses to edit a function whose text changed since.
echo "applying 20261106190200_notifications_five_languages.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106190200_notifications_five_languages.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106190200_notifications_five_languages.sql" >/dev/null
run_suite notifications_languages.sql "ALL NOTIFICATION LANGUAGE TESTS PASSED"
echo "applying 20261106190200_notifications_five_languages.sql over a drifted booking_notifications_write"
if "${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -1 \
     -c "select set_config('test.def', replace(pg_get_functiondef('public.booking_notifications_write(uuid[], text[])'::regprocedure), '''es'', ''sw'')', '''es'', ''xx'')'), false)" \
     -c "do \$\$ begin execute current_setting('test.def'); end \$\$" \
     -f "$MIG/20261106190200_notifications_five_languages.sql" >"$WORK/drift.log" 2>&1; then
  echo "20261106190200 replaced a drifted booking_notifications_write" >&2
  exit 1
fi
grep -q "refusing to replace it" "$WORK/drift.log"
# The member is told of every staff decision on a payment request (20261107100000): its texts in the reader's
# language, through the catalogue above. Safe to apply twice; the catalogue-wide rules hold with its rows in.
echo "applying 20261107100000_payment_decision_notices.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261107100000_payment_decision_notices.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261107100000_payment_decision_notices.sql" >/dev/null
run_suite notifications_languages.sql "ALL NOTIFICATION LANGUAGE TESTS PASSED"
run_suite payment_decision_notices_languages.sql "ALL PAYMENT DECISION NOTICE LANGUAGE TESTS PASSED"
# African (and Arabic) UI locales map onto the en/pt/fr/es/sw notification and e-mail catalogue
# (owner, 2026-12-08). Safe to apply twice; patches that already landed no-op.
echo "applying 20261208140000_african_locale_delivery_language.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261208140000_african_locale_delivery_language.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261208140000_african_locale_delivery_language.sql" >/dev/null
run_suite african_locale_delivery_language.sql "ALL AFRICAN LOCALE DELIVERY LANGUAGE TESTS PASSED"
# Staff own-profile: session_bootstrap must not seq-scan security_barrier profiles_private (57014).
echo "applying 20261208170000_session_bootstrap_own_profile_pk.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261208170000_session_bootstrap_own_profile_pk.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261208170000_session_bootstrap_own_profile_pk.sql" >/dev/null
run_suite session_bootstrap_own_profile_pk.sql "ALL SESSION BOOTSTRAP OWN PROFILE PK TESTS PASSED"
# The account's look: Pink and Preto e branco next to dark and light (owner, 2026-11-06). The column as
# production has it first, one row written before, then the migration twice.
echo "applying 20261106200000_profile_theme_pink_mono.sql"
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20260727000000_profile_theme_preference.sql" >/dev/null
# An earlier shim may have added a bare `theme text` already (the migration's ADD COLUMN IF NOT EXISTS then
# skips it): give it what production has — default dark, not null, the original two-value check.
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" \
  -c "update public.profiles set theme = 'dark' where theme is null" \
  -c "alter table public.profiles alter column theme set default 'dark', alter column theme set not null" \
  -c "alter table public.profiles drop constraint if exists profiles_theme_check" \
  -c "alter table public.profiles add constraint profiles_theme_check check (theme in ('dark', 'light'))" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -c "insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000ee')" -c "insert into public.profiles (id, theme) values ('00000000-0000-4000-8000-0000000000ee', 'light')" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106200000_profile_theme_pink_mono.sql" >/dev/null
"${PSQL[@]}" "$PLATFORM_TEST_DATABASE_URL" -f "$MIG/20261106200000_profile_theme_pink_mono.sql" >/dev/null
run_suite profile_theme_looks.sql "ALL PROFILE THEME TESTS PASSED"
