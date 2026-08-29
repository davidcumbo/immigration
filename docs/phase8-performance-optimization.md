# Phase 8 — Final Frontend Performance, Mobile, Bundle & Rendering Optimization

## 1. Bundle — before/after

Measured from two real `npm run build:web` runs (before this phase's changes, and after), both with `ANALYZE=true` for the visualizer.

| | Before | After | Delta |
|---|---|---|---|
| Entry chunk (`index-*.js`) | 645.62 KB raw / 185.52 KB gzip | 467.76 KB raw / 138.69 KB gzip | **-177.9 KB raw / -46.8 KB gzip** |
| `motion` vendor chunk | 135.08 KB raw / 44.77 KB gzip | 102.43 KB raw / 34.14 KB gzip | **-32.7 KB raw / -10.6 KB gzip** |
| Critical-path JS total (gzip) | ~379 KB* | 235.6 KB | **-143 KB** |
| CSS (critical) | 30.2 KB gzip | 28.9 KB gzip | -1.3 KB (font `@import` line removed) |
| Total JS emitted | ~7.1 MB raw across ~178 chunks | 7.46 MB raw across 181 chunks | +2 chunks (Feed + PostCard split out) |

\* "Before" total is a computed estimate (entry+react-vendor+motion+supabase+one locale+CSS from the Phase 7 baseline), not a separately re-run build — the entry/motion deltas above are both real, directly measured numbers.

**What produced the entry-chunk drop**: Feed moved from a static `import` to `lazy()` (§2 below) — it was previously bundled into the entry chunk and downloaded by every visitor, including ones who never see Home (a shared blog link, a business page). PostCard split out as its own chunk as a natural side effect (a shared dependency of Feed and other consumers, no longer force-inlined into the entry).

**What produced the motion-chunk drop**: `framer-motion` (8 files) and `motion` (72 files) were two copies of the same library — the former package was superseded by the latter. All 8 holdout imports were migrated to `motion/react`, and `framer-motion` was removed as a dependency entirely.

`npm run bundle:budget` (new this phase — see §9) reports the exact current numbers on demand.

## 2. Critical path — what was removed/deferred

| Was eager | Now | 
|---|---|
| `Feed` (Home) | `lazy(importFeed)`, warmed on browser idle for signed-in visitors only (`prefetchHomeOnIdle`) — never for an anonymous visitor, who has no strong reason to open it |
| Google Fonts stylesheet | Was a CSS `@import` (discovered only after the app's own CSS downloads); now a `<link rel="stylesheet">` + `<link rel="preconnect">` in `index.html`, found by the browser's preload scanner immediately |

**Already correctly deferred before this phase** (re-verified, not re-implemented): `framer-motion`'s replacement is the only vendor library on the critical path besides React/Supabase — recharts (5 consumers: AdminPage, InPersonCommunityPage, CommunityOverviewTab, AdminFinancialDashboard, CreditsPage), jsPDF (action-lazy `await import('jspdf')` inside export handlers in MyJourneyPage/EventDetailPage), the QR scanner (`React.lazy` in EventManagePage), and MapLibre (isolated inside the already-lazy `PinMapView` chunk) were all already off the critical path. `EducationPage`'s ~3,500-line mock dataset is bundled into its own already-lazy route chunk, not the entry — large (99 KB gzip) but never downloaded by a visitor who doesn't open Education (see Backlog).

**Icon imports**: audited, already correct — 167 files import named icons directly from `lucide-react` (tree-shakeable ESM), zero `import * as` barrel imports, no second icon library.

## 3. Rendering — confirmed rerender reduction

Root cause found and fixed, not just papered over: `Feed.tsx`'s `feedItemsWithInteractions` used a plain `.map()` that allocated a new object for every post on every interaction-state change, anywhere in the feed — liking post A produced new object references for posts B through Z too. A prop that "changed" on every render meant `React.memo` on `PostCard` could never actually skip a re-render, no matter what.

Fixed with `mergeFeedInteractions` (`feedInteractionMutations.ts`, extracted for direct unit testing): returns the **same** item reference when a post's own `isStamped`/`isReposted`/`isSaved` values are unchanged, a new object only for the one post that actually changed. Verified with a deliberate-break check — removing the identity-check branch failed 2 tests (`resultB toBe postB`, `resultA toBe postA` for the no-op case).

`PostCard` is now `React.memo`-wrapped (default shallow comparison, no custom comparator — reasoning documented in `PostCard.tsx`: `session`/`className`/`onDeleted`/`priority` are already stable or primitive at every real call site; a custom comparator would only buy back the rare hourly session-identity refresh, not worth the added maintenance surface).

**Providers** (§10): `AuthContext`/`LanguageContext` were audited; no blanket memoization was added. Their consumers (Navigation, Feed) already read stable primitives/callbacks from them — the actual unstable-reference problem this phase found was in `Feed.tsx`'s own derived state, not in the providers.

## 4. Lists — virtualization: rejected, with reasoning

No virtualization was added anywhere. Per-surface reasoning:

- **Feed**: already page-bounded (`maxPages`, Phase 2/6) — DOM growth is capped by how many pages are loaded, not unbounded scroll history. No profiling evidence of a real DOM-size problem.
- **Messages**: bounded pagination (`MESSAGE_PAGE_SIZE = 30`, Phase 1) plus a hard retention cap in memory (`MAX_RETAINED_MESSAGES = 500`, `messagePagination.ts`) already exists. 500 rendered message bubbles is a real DOM cost in a very long-lived single conversation, but adding `@tanstack/virtual` here means solving scroll-anchoring, realtime append, prepend-on-scroll-up, reply navigation, and variable-height media messages simultaneously — exactly the "high-risk, only if profiling justifies it" case the brief calls out. No such profiling exists yet; deferred rather than rushed (see Backlog).
- **Notifications/Admin tables/Search**: not virtualized. None showed evidence of unbounded growth in this codebase (Notifications has its own periods/filter grouping, not an infinite list; admin tables are typically paginated queries, not client-side infinite lists).

## 5. Images/media — changes

- **Real bug found and fixed**: `PostCoverView` (the "picked template" cover renderer) never received PostCard's `priority` prop, so the FIRST feed card's image loaded `lazy` even when it used a template cover — directly hurting LCP for a meaningful fraction of first loads (template covers are a core, common feature). `priority` is now threaded through `PostCard` → `PostCoverView` → `TiledCoverImage`, matching the OTHER cover path (uploaded photos), which already did this correctly.
- **Already correct, re-verified**: `TiledCoverImage` already sets `loading={priority ? 'eager' : 'lazy'}` and `decoding="async"` for both its own image paths.
- **Object URL leaks found and fixed** (§17, three real bugs):
  1. `ChatGroupPage.tsx`'s image-attachment preview called `URL.createObjectURL(selectedImage)` directly inside JSX — a NEW blob URL on every single render while an image stayed attached, none ever revoked. Now derived once per file via `useEffect`, revoked on change/unmount.
  2. `ChatGroupPage.tsx`'s voice-message recording (`audioUrl`) was created once per recording but never revoked on cancel or successful send. Fixed in the shared `deleteRecording()` cleanup (called by both paths).
  3. `AccommodationsPage.tsx`'s multi-file (up to 5) image preview had the identical per-render leak as (1) — fixed the same way.
  4. `AuthPage.tsx`'s avatar picker leaked the previous preview if the user picked a second file — lower severity (bounded to ~1-2 per session) but fixed for consistency.
- **Not fixed, documented instead**: `MyJourneyPage.tsx` and `JourneyPrepTab.tsx` each create one object URL inside a one-shot image→canvas thumbnail helper (not a render path, not repeated) — real but much lower-severity; left as a minor backlog item rather than spending further budget on a bounded, one-shot leak.

## 6. Memory — bounded behavior (§25)

Reconfirmed, not re-implemented:
- `INFINITE_QUERY_MAX_PAGES` (feed: 5, shorts: 5, stories: 5) — unchanged, still enforced.
- Service Worker runtime cache cap: 60 entries, oldest-first eviction (Phase 7, `keysToEvict`) — unchanged.
- `MAX_RETAINED_MESSAGES = 500` in-memory message cap — unchanged.
- Realtime channel cleanup (`removeChannel`, not bare `unsubscribe()`) — unchanged, still consistent everywhere (Phase 5 audit).
- New this phase: 4 object-URL leaks that WOULD have grown across a long session (repeated image/audio attachment in chat, repeated multi-image selection on a listing form) are now bounded to "one live URL per current attachment," not one per interaction ever made.

## 7. PWA overhead (§26)

Service Worker registration (`src/lib/serviceWorker.ts`, Phase 7) already deferred to `window.addEventListener('load', ...)` and fails open — unchanged this phase, re-confirmed it does not appear anywhere in the entry chunk's critical synchronous path (it's a small, independent module, registered after load, never awaited by anything render-blocking). `UpdateAvailableBanner`/`OfflineIndicator` are both trivial, no-op-when-inactive components (`if (!available) return null;` / `if (state === 'online') return null;`) — no measurable runtime cost while inactive, which is the common case.

## 8. Offline banner — layout shift (§27)

Both `OfflineIndicator` and `UpdateAvailableBanner` use `fixed inset-x-0 top-0`, not static/relative positioning — an overlay, not a reserved layout slot, so neither can push page content down or up when it appears/disappears (no CLS contribution by construction). Not modified this phase; confirmed correct by inspection of the existing Phase 6/7 implementation.

## 9. Bundle regression script (§29-30)

`scripts/bundle-budget.mjs` (new), run via `npm run bundle:budget` after a build. Reports: exact critical-path assets (from `index.html`'s own eager references, not a glob over `dist/assets`), critical JS/CSS gzip totals against the suggested 300 KB / 200 KB-per-route budgets, total JS emitted, and the single largest chunk. **Warning-based, not a hard gate** — never exits non-zero for being over budget (only for a missing/invalid `dist/`), per the brief's explicit "avoid brittle hard failure at first" instruction. Not wired into `security:check`/`prebuild` — a standalone report, run manually or as an optional CI step.

Current numbers (see §1 for the full before/after): critical JS 235.6 KB gzip (budget 300 KB, **under**), one route chunk over the 200 KB suggestion (`PinMapView`, 249.2 KB gzip — a full map engine, expected to be the single heaviest lazy chunk in the app).

**Caveat, stated plainly**: the 235.6 KB figure is exactly what `index.html` references eagerly. It does NOT include the active-language dictionary chunk (~50 KB gzip), which `main.tsx` fetches via a dynamic `import()` before first render (by design, since Phase 1 — see `loadLocale.ts`) and therefore isn't a static reference the script can see. The true "nothing rendered yet" weight is closer to **~285 KB gzip**, still under budget but the script's number alone understates it slightly; noted here rather than silently overstating the win.

## 10. Direct data reads — inventory (§23)

Recounted via static analysis (`.from('table')` call-site grep across `src/`), not live production telemetry — stated explicitly since the ranking below is a reasoned estimate, not measured request volume.

**By raw call-site count** (top 5): `business_profiles` (39), `profiles` (34), `saved_items` (28), `posts` (20), `bookings`/`admin_user_messages` (16 each).

**By estimated request FREQUENCY** (accounting for which surfaces mount on every session, not just call-site count) — this is the more useful ranking for prioritizing an API-first migration:

1. **`useUnreadCounts.ts`'s count queries** (`admin_user_messages`, `notifications`) — mounted app-wide via `UnreadCountsProvider` (Navbar/BottomNav/Sidebar), fires on every authenticated page load regardless of route. Already the most-optimized surface in the app (one shared Realtime channel, not per-component) — the remaining cost is the two initial COUNT queries themselves.
2. **Feed's `stamps`/`reposts`/`saved_items` interaction query** (`Feed.tsx`) — three parallel reads, once per distinct page-count, for every authenticated Home visit.
3. **`profiles`** — read from author/avatar lookups across nearly every social surface (Feed, comments, messages, notifications).
4. **`business_profiles`** — read across BusinessPage, Messages (conversation headers), Admin, ads.
5. **`posts`** — Feed's own content plus ProfilePage's post grid.
6. **`bookings`** — MyReservationsPage, ProfilePage, business dashboards.
7. **`admin_user_messages` / `direct_messages`** — MessagesPage, ChatGroupPage, Dashboard's support widget.
8. **`notifications`** — NotificationsPage's own list read (separate from the unread-count query above).
9. **`profiles_private`** — the admin-gated view (Phase 4) — lower frequency, but every read is inherently sensitive.
10. **`journey_*` tables** (documents, AI outputs, expenses, tasks, ...) — high call-site count concentrated in one file (`MyJourneyPage.tsx`, 13+7+5+5+5+4 across sub-tables), but gated to users actively using the Journey feature, not every session.

This list is the backlog for the (not-this-phase) API-first migration — see final Backlog section. No migration was performed; `select('*')` narrowing (§22) was also NOT done this phase, for the same reason: it's real, valuable, backend-facing work orthogonal to bundle/render/memory optimization, and the brief scopes this phase to frontend/render/bundle.

## 11. PWA icon follow-up (§31) — carried forward, not resolved

Unchanged since Phase 7: `public/favicon.png` is a 638×568 JPEG saved under a `.png` filename, not a real 192×192/512×512 PNG icon set, and has no maskable variant. Still no image-processing tool available in this environment to safely generate correctly-sized derivatives without distorting or cropping the source. **Tracked requirement, not a performance blocker**: a designer-provided (or explicitly tool-generated, once approved) 192×192 PNG, 512×512 PNG, and maskable icon.

## 12. Redis / Edge / Cache Reserve / R2 (§32)

Zero changes. Nothing in this phase touches `worker/`, `wrangler.worker.jsonc`, `_headers`' CSP block, or any server/edge-tier configuration — confirmed via `git status` at the end of this phase (only `public/_headers`... actually not even that; the only public/ changes this phase are unrelated to caching config). Verified: `worker/` directory untouched.

## 13. No new offline architecture (§33)

No new IndexedDB store, no new Service Worker `caches` usage, no offline write queue, no new state-management library. This phase's only new "storage" is `scripts/bundle-budget.mjs`'s stdout report — not persisted anywhere.

## 14. Rate-limit backlog (§34) — carried forward

Unchanged from Phase 5/6: no server-side rate limit exists on comments, messages, or toggle actions (stamp/repost/save/follow). Named, tracked follow-up: **`API-FIRST WRITE PROTECTION / RATE LIMITING`** — recommended before major production scale, explicitly not addressed in this rendering-optimization phase.

## 15. Testing this phase

New/updated test coverage, all passing:
- `bundleSplitting.test.ts` — updated for Feed's move to `lazy()`, the `motion`-only manual chunk, and a new check that `framer-motion` is neither a dependency nor imported anywhere (deliberately verified: removing the import-migration reintroduces a source-text match, confirming the check is live).
- `routePrefetch.test.ts` — 5 new tests for `prefetchHomeOnIdle` (anonymous visitors get nothing warmed, signed-in visitors get exactly one warm, repeated calls don't re-warm, a rejected prefetch is swallowed, the real default importer doesn't throw). Uses a dependency-injection seam (`importer` parameter) rather than spying on the module's own export, because an internal call to a same-module top-level binding can't be intercepted that way under ESM — documented in the test file after empirically hitting exactly that failure.
- `feedInteractionMutations.test.ts` — 5 new tests for `mergeFeedInteractions`'s identity-preservation behavior, deliberate-break verified.

Full suite: 843/843 passing (up from 830 at the end of Phase 7).

## Backlog — high-value remaining technical work

Ranked by expected value, not effort:

1. **API-FIRST WRITE PROTECTION / RATE LIMITING** (carried forward, §14) — no server-side rate limit on comments/messages/toggles. Highest-priority pre-production-scale item across the whole project, not specific to this phase.
2. **Message list virtualization** — real DOM cost in a long-lived single conversation (up to 500 retained bubbles), explicitly deferred pending actual profiling evidence rather than a speculative rewrite of a working, carefully-bounded pagination system.
3. **PWA icon set** (§31, carried forward) — 192/512 PNG + maskable, needs design input or an approved image-processing dependency.
4. **API-first migration candidates** (§23) — the ranked list above is the starting backlog; `useUnreadCounts`' two count queries and Feed's three-way interaction read are the highest-frequency remaining direct-to-Supabase reads in the app.
5. **`select('*')` narrowing** (§22) — not attempted this phase; feed/profiles/listings/comments/notifications are the named priority tables once a backend-facing phase takes this on.
6. **EducationPage mock data** (§9) — 3,542-line dataset, already correctly excluded from the critical path (its own lazy chunk), but the chunk itself is large (99 KB gzip) purely from the mock data; converting it to a JSON asset or backend-fetched resource would shrink that one route without being a critical-path win.
7. **One-shot object-URL leaks** (§17, minor) — `MyJourneyPage.tsx`/`JourneyPrepTab.tsx`'s thumbnail-generation helpers create a transient blob URL never explicitly revoked; bounded (one per file processed, not per-render), low priority relative to the four fixed this phase.

## Final gate

TypeScript ✓ · full suite 843/843 ✓ · security gate + route audit + query audit ✓ · production build ✓ · `npm run bundle:budget` ✓ (critical path under budget, one expected-large route chunk flagged as a warning, not a failure).
