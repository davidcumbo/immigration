#!/usr/bin/env node
/**
 * The ratchet on direct browser → Postgres access.
 *
 * WHY. Measured on production on 2026-10-09 over 36 days of pg_stat_statements: the application's
 * own queries are 358 distinct targets and 1 885 262 ms of database time, and the load is extremely
 * concentrated — the top 3 targets are 50.2 % of it, the top 10 are 81.4 %. Everything the Worker
 * caches, aggregates or pools is bypassed by a call the browser makes straight to PostgREST, and
 * `max_connections` on this instance is 60. Moving those reads behind the Worker is the one piece of
 * scaling work that is expensive to retrofit later, so it is being done screen by screen.
 *
 * WHAT THIS GUARDS. Not the migration itself — a ratchet. The count may fall and may never rise.
 * Without it the surface grows while the migration is in flight and the work never converges: every
 * new screen adds its own `supabase.from(...)`, and the number we are driving down drifts up behind
 * us. With it, a new direct call fails the gate and the author has to either use a Worker route or
 * raise the ceiling deliberately, in a diff someone reviews.
 *
 * WHAT IT COUNTS. Only calls that name a table or a function as a string literal — `.from('posts')`
 * and `.rpc('shorts_get_one')`. That is deliberately narrow: `Array.from(...)` is not database
 * access, and counting a bare `.from(` inflated an earlier measurement of this very surface by 173
 * (the honest figure was 749, not 939). A dynamic table name would slip past this, which is
 * acceptable: the point is to stop casual growth, not to be a sandbox.
 *
 * HOW TO CHANGE THE CEILING. Owner, 2026-11-25: the ceiling does not go up. A new direct call is
 * not allowed — put the read or write on a Worker route. Moving an existing call off the browser
 * lowers BASELINE to the number this script prints. The gate refuses to pass if the ceiling is left
 * higher than reality by more than SLACK, so the ratchet cannot quietly stop ratcheting.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * The ceiling. This may only ever be lowered. See the header for how.
 *
 * 2026-10-09: 749 (535 table reads + 214 function calls, 127 files) when this ratchet was written.
 * 2026-10-09, raised to 752 on rebase onto 7347be1: the feed discovery engine landed in production
 * (af2a5d77) with four new direct calls in `src/lib/discovery/client.ts`, net +3 after removals
 * elsewhere in the same release. Named here so the next person does not have to go looking:
 *
 *     line 113  rpc('rec_discovery_profile')                    the normal path
 *     line  77  from('user_follows')         ┐
 *     line  79  from('group_members')        ├ the isMissingRpc fallback
 *     line  81  from('business_followers')   ┘
 *
 * The three `from()` calls exist only to cover the window between the frontend deploy and the
 * migration that creates `rec_discovery_profile`. That migration (20261009100000) is applied, so
 * the window is closed and the fallback is now dead code on every request. Deleting it is the
 * honest way to get this number back to 749 — moving it behind a Worker route would be work spent
 * on a path that never runs. That is a decision for whoever owns the discovery engine, not this gate.
 */
// 2026-10-15: 741 after the wave-1 journey-card batch (journey_viewer_state, 20261009271000) removed
// the per-card reads, net of calls added since by other features.
// 2026-10-16: 737 after wave 2's packages A and C: the communities rail's group_members read and the
// two test-only daily counters (user_follows, group_members) are gone (A), and the menu's and
// Settings' two dating_profiles reads became one shared query (C, hooks/useDatingParticipating.ts).
// 2026-10-17: 728 after wave 2's package D (profile page diet): ProfilePage no longer reads your own
// row, the posts count (it rides on the grid's request), attendance (two event_participants reads)
// or groups in two steps, and its never-called activation insert is gone (−7); BusinessPage's
// never-called activation insert (−1); MyGroups' two-step membership read became the one embedded
// request it shares with the profile card, lib/memberGroups.ts (−2 there, +1 in the helper).
// 2026-10-17: 721 after package E (profile cover, countries, cover ads): no screen reads `countries`
// itself any more — ProfilePage's cover, nationalLeaders, communityClient, CreateEventPage and
// AdminLeadershipTab ask lib/referenceGeo.ts (−5); the cover ads of ProfilePage and ChatGroupPage
// are one shared read, useCoverAds in lib/shortsAds.ts (−2, +1), and BusinessPage's, never drawn,
// is gone (−1).
// 2026-10-17: 719 after the legacy cover ads were removed (the owner): useCoverAds' read in
// lib/shortsAds.ts and AdminPage's never-opened CreateCoverAdModal insert into `cover_ads` (−2).
// 2026-10-17: 705 after the whole legacy ad system was removed (the owner: HIMMIH Ads replaces it):
// AdminPage's "Capa & Chat" tab — the `advertisements` list, delete and Geral count, the
// `ad_plans` list, insert and delete, review_advertisement, and the continents/community_groups
// reads only that tab used (−9); AdComposerModal's `ad_plans` read and `advertisements` insert
// (−2); lib/shortsAds.ts' two `advertisements` reads for the old ad page (−2); the professional
// hub's `advertisements` read (−1).
// 2026-10-17: 687 after services and scheduling v2: the browser no longer reads or writes `services`
// and `bookings` itself — the owner's list, the public menu, the booking flow, the agenda and the
// customer's bookings go through the scheduling RPCs (lib/serviceCatalog.ts, lib/availability.ts,
// lib/bookings.ts: +11, booking_taken_slots −1). Gone: the `services` reads and writes of App,
// BusinessPage, ServicesSection and servicesDirectory (−9), the `bookings` reads and writes of
// BookingModal, BusinessPage, ScheduleSection, Dashboard, MessagesPage, MyReservationsPage and
// ProfilePage (−12), their `business_profiles` lookups (−4) and BusinessPage's `notifications`
// inserts (−3), which the database now writes; MyReservationsPage's event read moved to
// lib/eventReservations.ts (±1).
// 2026-10-17: 690 — the console's face-to-face switch (AdminMentoringVideoSwitch → lib/mentoringAdmin.ts):
// admin_mentoring_video_state, admin_set_mentoring_video and admin_set_security_code (+3). Admin-only
// RPCs that read and write one settings row; there is no Worker route for the console's settings.
// 2026-10-23: 663 after the specialist page merged into the profile (one person = one profile):
// BusinessPage.tsx is gone with its `business_profiles` (−3), `posts` (−3), `reviews` (−2),
// `community_groups` (−2), `post_community_groups`, `activation_requests` and save_post_slides
// calls (−3); the page-identity lookups of MessagesPage (−4), Navigation (−2), CreatePostModal (−1),
// PostCard's `business_profiles` and `interactive_menus` (−2), SettingsPage (−1) and App (−1);
// FollowBusinessButton's `business_followers` writes (−2; a specialist is accompanied through
// follow_user like anyone else); the registration's and SpecialistSettingsPage's `business_profiles`
// reads and writes (−4) and the page's old reads test (−1). ProfilePage's `activation_requests` read
// moved to SpecialistNotice (±1), SpecialistReviews carries the reviews tab's read and insert (+2),
// and registering and editing the professional facts go through specialist_register and
// specialist_update (lib/specialistProfile.ts, +2).
// 2026-10-24: 662 — the discovery profile's fallback no longer reads `business_followers`
// (lib/discovery/client.ts, −1): following a specialist is accompanying the person, so the page
// list it fetched had no reader left.
// 2026-10-25: 655 — the staff console's "Geral" tab no longer downloads eight whole tables to count
// them in the browser (AdminPage, −8); one aggregate, admin_dashboard_overview, does it in the
// database (lib/adminDashboard.ts, +1).
// 2026-10-25: 650 — the console's report, activation and business decisions go through
// staff_resolve_report / staff_review_activation / staff_set_business_status (lib/staffActions.ts,
// +3) instead of writing reports, activation_requests, profiles and business_profiles from the
// browser (AdminPage, −8).
// 2026-10-25: 648 — the console's people and business-page lists come a page at a time
// (lib/consoleLists.ts, +2) instead of four whole-table downloads (AdminPage, −4).
// 2026-10-25: 644 — Denúncias a page at a time (+2: the page and the per-person counts) instead of
// every report with each post's body (−1); the Aprovações badges come from
// fin_pending_approval_modules instead of five count queries (AdminPage, −5).
// 2026-10-30: 651 — Modo PANFILO.ai phases 2–3: the specialist's inbox, slots, quote, decline, keep
// and report calls in one module (lib/panfiloHub.ts, +8) and the member's requests in one read
// (lib/panfiloRequests.ts, +1); the member's writes stay behind the Worker's tool route.
// 2026-11-01: 649 — card payments add no direct call (the member's checkout, confirm and cancel and the
// staff panel go through Worker routes); the ceiling is brought down to the real count.
// 2026-11-06: 643 — the stories page opens the one story viewer (StoryLightbox) instead of its own:
// gone are its view and reaction calls, the views read-back and the three reads of a linked story
// (TurismoStories, −5; the linked story is lib/storyById.ts, the DM thumbnail's lookup moved there).
// 2026-11-07: 642 — the member's look, language and accessibility are saved by one own-row update
// (lib/ownPreferences.ts) instead of two copies of it (ThemeContext, AccountPreferencesSync).
// 2026-11-07: 653 — the staff console's "HIMMIH Business" section (lib/adminBusinessRequests.ts, +11, and nothing
// else): the HIMMIH Business and HIMMIH Ads staff functions it reads (business_admin_queue,
// business_admin_verification_detail, business_admin_partner_queue, ads_admin_queue) and decides with
// (business_admin_review_verification / _partner / _offer, ads_admin_review_campaign / _review_verification /
// _resolve_report / _confirm_manual_deposit). Staff-only SECURITY DEFINER functions, each one call per action;
// the transfer queue beside them stays behind the Worker (/api/transfer-evidence/product-*).
// 2026-11-10: 663 — Panfilo case client (src/lib/panfiloCases.ts, +10): personal-case RPC, checklist
// seed/list, case/document/approval reads and document insert under RLS. Additive to existing
// journey/AI tools; not a replacement for Worker-backed paths.
// 2026-11-10: 664 — panfilo_execute_approved_tool RPC after HITL approve (+1).
// 2026-11-10: 665 — panfilo_ensure_business_tenant for Business case desk/org link (+1).
// 2026-11-11: 666 — console_list_people staff RPC (admin Utilizadores; replaces full-table exact count).
// 2026-11-13: 667 — the signed-in member saves Qualidade dos conteúdos with one own-row RPC
// (account_set_content_quality in src/lib/accountContentQuality.ts, +1). Authenticated only;
// the function takes no user id. Same class of write as the look and accessibility save.
// 2026-11-14: 674 — Pins social map client (src/lib/pinMapAvatarsClient.ts, +7): viewport
// 2026-11-14: 680 — Crypto wallets (src/lib/financeClient.ts, +6): list/upsert/activate assets+networks; admin-only writes behind financial_crypto; member SELECT via RLS.
// avatar RPC, own-row ensure/place/style reads+writes, pin comment insert + list RPC.
// Same direct-Supabase class as geoPinsClient (RLS-owned spatial surface, no Worker cache yet).
// 2026-11-15: 682 — Ads money path (+2): ads_promote_post_targets (Promote Post account picker on social)
// and ads_submit_lead (native LeadAdForm). Both are SECURITY DEFINER, viewer-scoped writes/reads;
// no Worker cache for one-shot form submits or the rare promote picker.
// 2026-11-18: 697 — service_booking payments (+12): admin Service Payment table reads +
// hold/manual/admin/presence/completion RPCs (admin console + mentoring session closeout).
// 2026-11-17: 685 — group message reactions (+3): two deletes and one insert on
// message_reactions, the viewer's own row, behind RLS. The read rides the message page query.
// 2026-11-19: 699 — register_comment_mentions after comment create (+1). SECURITY DEFINER,
// author-only, accompany-graph capped at 5; no Worker cache needed for a one-shot write.
// 2026-11-19: 702 — group-chat mentions: register_message_mentions RPC (+1) and
// message_mentions select when painting a page (+1). Sender-only, member-capped at 5.
// 2026-11-20: 706 — blog article mentions: blog_posts search, comment/message_blog_mentions
// reads, register_*_blog_mentions RPCs (same public/PostgREST shape as people mentions).
// 2026-11-20: 707 — +1 blog_posts title hydrate (fetchBlogMentionTitlesBySlug) for DM paint.
// 2026-11-20: 709 — accompany any organization from /organization/:id
// (lib/organizationAccompany.ts follow_organization + unfollow_organization, +2). Feeds
// Advocacia @ search via organization_followers; same client pattern as follow_user.
// 2026-11-25: 711 — group Conteúdo page and the membership notifications switch (+2).
// group_content_page is one bounded read when the tab opens (limit 24, no copy onto the
// group). set_group_notifications writes only the caller's own membership row.
// 2026-12-04: 710 — `rec_recommend` left the browser; suggestions go through
// GET /api/rec/suggest (Worker rate limit + queue) for Home / Shorts / Stories / Search.
// 2026-12-05: 658 — HIMMIH Pins removed (geoPinsClient + pinMapAvatarsClient, −15).
// 2026-12-08: 656 — language preference writes only through ownPreferences (Settings + LanguageContext).
// 2026-12-29: 648 — group message reactions write through /api/social/group-message-react (−3).
const BASELINE = 648;
/**
 * How far below the ceiling the real count may sit before the gate complains that the ceiling is
 * stale. Keeps the ratchet honest without failing a branch that removed a couple of calls.
 */
const SLACK = 25;

const ROOT = process.cwd();
const SCAN_ROOT = 'src';
const EXTENSIONS = new Set(['.ts', '.tsx']);
/** Generated or vendored files that are not hand-written call sites. */
const EXEMPT = new Set([
  path.join('src', 'lib', 'database.types.ts'),
]);

/** `.from('table')` / `.rpc('fn')`, single or double quoted, with optional whitespace. */
const CALL = /\.(from|rpc)\(\s*['"]([a-z0-9_]+)['"]/g;

/** @returns {string[]} every scanned file, repo-relative */
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walk(relative, out);
    } else if (EXTENSIONS.has(path.extname(entry.name)) && !EXEMPT.has(relative)) {
      out.push(relative);
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(path.join(ROOT, SCAN_ROOT))) {
    console.error(`direct-db-audit: no ${SCAN_ROOT}/ directory — run from the repository root`);
    return 1;
  }

  /** @type {Map<string, {from: number, rpc: number}>} */
  const perFile = new Map();
  /** @type {Map<string, number>} */
  const perTarget = new Map();
  let tableReads = 0;
  let functionCalls = 0;

  for (const file of walk(SCAN_ROOT)) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    let match;
    CALL.lastIndex = 0;
    while ((match = CALL.exec(source)) !== null) {
      const kind = match[1];
      const target = match[2];
      const entry = perFile.get(file) ?? { from: 0, rpc: 0 };
      if (kind === 'from') { entry.from += 1; tableReads += 1; } else { entry.rpc += 1; functionCalls += 1; }
      perFile.set(file, entry);
      perTarget.set(target, (perTarget.get(target) ?? 0) + 1);
    }
  }

  const total = tableReads + functionCalls;
  const files = perFile.size;

  if (total > BASELINE) {
    const worst = [...perFile.entries()]
      .sort((a, b) => (b[1].from + b[1].rpc) - (a[1].from + a[1].rpc))
      .slice(0, 10)
      .map(([file, c]) => `    ${String(c.from + c.rpc).padStart(4)}  ${file}`);
    console.error([
      '',
      `direct-db-audit FAILED: ${total} direct Postgres calls, ceiling is ${BASELINE} (+${total - BASELINE}).`,
      '',
      'A new `supabase.from(\'table\')` or `supabase.rpc(\'fn\')` was added. The browser talking',
      'straight to PostgREST bypasses every Worker cache, pool and aggregator, and this instance',
      'has 60 connections in total. Use a Worker route instead.',
      '',
      'Do not raise BASELINE. Owner rule 2026-11-25: nothing new talks to Postgres from the browser.',
      'Move the call onto a Worker route. BASELINE only goes down, when a direct call is removed.',
      '',
      '  Files with the most direct calls:',
      ...worst,
      '',
    ].join('\n'));
    return 1;
  }

  if (total < BASELINE - SLACK) {
    console.error([
      '',
      `direct-db-audit: the ceiling is stale. Real count is ${total}, BASELINE says ${BASELINE}.`,
      `Lower BASELINE to ${total} in scripts/direct-db-audit.mjs so the ratchet keeps holding.`,
      '',
    ].join('\n'));
    return 1;
  }

  const topTargets = [...perTarget.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([t, n]) => `${t} x${n}`).join(', ');
  console.log(
    `direct-db-audit passed: ${total} direct Postgres calls (${tableReads} table reads, `
    + `${functionCalls} function calls) across ${files} files; ceiling ${BASELINE}. `
    + `Most called: ${topTargets}.`,
  );
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`direct-db-audit: error: ${error?.message ?? error}`);
  process.exitCode = 1;
}
