# Phase 6 — IndexedDB persistence, offline reads & reconnect

## 1. Persistence architecture: old vs new

| | Before | After |
|---|---|---|
| Backend | `createSyncStoragePersister` → `window.localStorage`, key `EDX_PLATFORM_CACHE` | `createAsyncStoragePersister` → IndexedDB (`indexedDbStorage.ts`), key `immih-query-cache-v1` |
| Read/write | Synchronous, main-thread, `JSON.stringify`/`parse` on every persist | Asynchronous, throttled to 1 write/second (the persister library's own `asyncThrottle`), never blocks the main thread |
| Quota | Shared ~5MB origin-wide localStorage budget, split with every other localStorage consumer on immitrip.com | IndexedDB's much larger, independent-of-localStorage quota |
| Buster | `__BUILD_ID__` alone (`Date.now()` at build time) | `PERSISTENCE_BUSTER = "${CACHE_SCHEMA_VERSION}:${APP_BUILD_VERSION}"` — same build-coupled behavior preserved, `CACHE_SCHEMA_VERSION` added as its own independently-bumpable value (`queryPolicy.ts`) |
| Supabase auth session | localStorage, `persistentStorageAdapter` | **Unchanged.** Explicitly out of scope — small, boot-critical, already correct |
| Allowlist / `shouldDehydrateQuery` | `isPersistablePublicQueryKey` (`queryPolicy.ts`) | **Unchanged.** Same function, same 6 roots (re-verified against current call sites this phase, not assumed) |
| Logout / account-switch purge | `queryClient.clear()` + direct `localStorage.removeItem('EDX_PLATFORM_CACHE')` | `queryClient.clear()` + `indexedDbPersister.removeClient()` (awaited in `signOut`, fire-and-forget in the synchronous `onAuthStateChange` handler) + the same legacy localStorage key still removed defensively for browsers with a pre-Phase-6 leftover |

## 2. IndexedDB implementation & failure strategy

`src/lib/indexedDbStorage.ts` — one native `indexedDB` database (`immih-query-cache`, one object store `kv`), no library. `@tanstack/query-async-storage-persister` (official, first-party) supplies the `Persister` interface (`persistClient`/`restoreClient`/`removeClient`) on top of three plain functions: `idbGetItem`/`idbSetItem`/`idbRemoveItem`.

**Fails open, verified, not assumed** — every one of these resolves rather than rejects on:
- IndexedDB missing entirely (private-browsing restrictions, locked-down environments) — `isIndexedDbSupported()` gate.
- A blocked or failed `open()` (including a synchronous throw, which some browsers do).
- A quota-exceeded write (tested by making the underlying store throw synchronously, exactly how a real `QuotaExceededError` surfaces).
- A broken/aborted transaction.
- A request that never fires an event at all — bounded by a 3-second timeout (`withTimeout`), because `PersistQueryClientProvider`'s `isRestoring` state depends on this promise actually settling, not hanging.

Two independent safety nets, not one relying on the other: `indexedDbStorage.ts` itself never rejects outward, and separately, `@tanstack/react-query-persist-client`'s own `PersistQueryClientProvider` swallows a restore rejection and flips `isRestoring` to `false` regardless (verified by reading its source, not assumed) — so even a hypothetical bug in the first layer would not block the app.

Deliberately **not** a general storage abstraction and **not** a new library (`idb` etc. considered and rejected — the interface needed is three functions moving one string).

17 tests (`indexedDbStorage.test.ts`) against `fake-indexeddb` (a real IndexedDB re-implementation, not a mock of this module's own functions) cover the round trip, unavailable-IndexedDB fail-open, and broken-transaction fail-open — the fail-open guarantee was verified by deliberately removing the try/catch and confirming two tests fail, then restoring byte-identical.

## 3. Persisted roots — reclassified against current code, not old audit notes

| Root | Classification | Verified via |
|---|---|---|
| `feed` | PUBLIC, EXPIRY-AWARE (turismo items inside it) | `Feed.tsx` — viewer interaction flags are NEVER embedded (Phase 4/5 split); this query is public post/journey/event data only |
| `blog-posts` | PUBLIC SAFE | `BlogPage.tsx` — `is_published = true` only, no viewer scoping |
| `turismo-posts` | PUBLIC, EXPIRY-AWARE | `get_paginated_turismo_posts` RPC — no per-viewer fields; DB-level expiry predicate added this Phase 5→6 boundary (`20260829090000_turismo_posts_expiry_filter.sql`), client-side `storyExpiry.ts` filter still applied on top |
| ~~`turismo-stories-strip`~~ | Removed 2026-10-16 | The Home aggregator seeds it with one viewer's block-filtered list — persisted, its gaps would tell who is blocked (`queryPolicy.ts`) |
| `community` | PUBLIC SAFE | `useCommunityData()` — aggregate group/leader/event data, a profile COUNT, nothing per-viewer |
| `profile-market-items-preview` | PUBLIC SAFE | `ProfilePage.tsx` — global active-listings preview, not scoped to the viewed OR viewing profile despite the name |

**PRIVATE — never persisted** (`PRIVATE_QUERY_ROOTS`, `queryKeys.ts`): `messages`, `notifications`, `bookings`, `credits`, `admin`, `feed-interactions`. Enforced by the SAME allowlist mechanism (`isPersistablePublicQueryKey` checks `queryKey[0]` only, and none of these roots are in `PERSISTED_PUBLIC_QUERY_ROOTS`) — re-verified this phase, not re-implemented.

**MEDIA AUTH — never persisted**, and structurally can't be by design: Shorts playback tokens and signed URLs live in a module-scope `Map` in `shortsClient.ts`, never in React Query at all. `MEDIA_AUTH_QUERY_ROOTS` (`queryPolicy.ts`) exists as a second, redundant guard should that ever change; `scripts/query-audit.mjs` and `sessionIsolation.test.ts` both still enforce it.

**FINANCIAL / ADMIN — never persisted, always revalidated**: `financialQueryOptions()` sets `staleTime: 0` — every mount and every reconnect re-checks the server, and the cache is documented as never the authorization source (the server re-checks permission on every request regardless of what the client believes).

No root was added to the allowlist this phase. IndexedDB's larger quota was explicitly NOT treated as a reason to persist more.

## 4. Offline read matrix

| Feature | Offline read | Why |
|---|---|---|
| Feed | ✅ Bounded pages (`maxPages: 5`) render from the IndexedDB-restored snapshot; viewer interaction flags (stamped/saved/reposted) fall back to `false` — safe defaults, never a stale or cross-account value, since `feed-interactions` is never persisted and simply resolves `undefined` offline (`Feed.tsx`'s `feedItemsWithInteractions` already handled this in Phase 4/5) |
| Stories | ✅ Restored from `turismo-posts`; `expires_at` is still enforced at render via `storyExpiry.ts` regardless of where the data came from — an offline device cannot show a story that expired while it was disconnected. (The Home strip is not restored since 2026-10-16, and never draws a story without a block answer.) |
| Blog | ✅ Restored list; individual article content depends on what was already fetched |
| Community | ✅ Restored aggregate view |
| Profiles | Partial — only the market-items sidebar preview persists; the profile itself is not on the allowlist (was not before this phase either) |
| Shorts | ❌ (by design) — `shorts` is not a persisted root; metadata refetches on reconnect, no offline video claim, nothing proactively downloaded |
| Messages | ❌ (by design) — private, local `useState`, never on Query, never persisted |
| Comments | ❌ (by design) — same as messages; local component state |
| Reactions/Reposts/Saves | Reflect whatever the feed/turismo snapshot already had; the ACT of reacting requires being online (mutations are online-only) |
| Bookings | ❌ — sensitive, `sensitiveGcTime`, never persisted |
| Payments/Credits | ❌ — `financialQueryOptions()`, `staleTime: 0`, never persisted, never trusted as an authorization source |
| Admin | ❌ — never persisted |

## 5. Reconnect strategy — already correctly classified (Phase 2), re-verified against current code

`src/lib/queryOptions.ts`'s six domain factories already implement exactly the classification this phase asked for, unchanged:

- **Reference/static** (`referenceQueryOptions`) — `refetchOnReconnect: false`. Reconnecting doesn't make a country list newer.
- **Public content** (`publicContentQueryOptions`) — `refetchOnReconnect: true`, 15-minute staleTime gates actual frequency.
- **Social/feed** (`socialQueryOptions`) — `refetchOnReconnect: true`, 60s staleTime.
- **Realtime-backed** (`realtimeQueryOptions`) — `refetchOnReconnect: true`, `staleTime: 0`; documented as the one moment a Realtime-backed cache MUST reconcile, since the channel was down and any event during the gap was missed.
- **Sensitive** (`sensitiveQueryOptions`) — `refetchOnReconnect: true`.
- **Financial/admin** (`financialQueryOptions`) — `staleTime: 0`, always revalidates.

No changes were needed here — this phase's job was to verify it against the CURRENT code (done) rather than assume it still matched old documentation.

### Realtime reconnect (§19) — new this phase

Supabase's Realtime client auto-reconnects its own WebSocket after a drop; that was already true and unchanged. What it does NOT do is retroactively deliver an event that happened during the gap. Three surfaces — Messages, Notifications, Group chat — are realtime-fed but are NOT on TanStack Query (local `useState`, by design, since they hold private data), so `refetchOnReconnect` cannot reach them. All three now call `useReconnectEffect()` (`src/lib/networkStatus.ts`) to re-run the exact same fetch function they already call once on mount, this time triggered by "connectivity just returned" — reusing existing fetch logic, not adding a second one, and each fetch function already self-guards on having nothing to fetch. `Dashboard.tsx`/`DeactivatedPage.tsx`/`AdminPage.tsx`'s smaller support-chat widgets were deliberately left out of this pass — lower-traffic, admin/support-only surfaces, a reasonable scope boundary rather than an oversight.

Duplicate-event prevention on reconnect was already correct everywhere (`AdminPage.tsx`, `ChatGroupPage.tsx`'s `appendGroupMessage`, and `MessagesPage.tsx`/`NotificationsPage.tsx`/`Dashboard.tsx` fixed in Phase 5) — id-based dedup, never timestamp/text.

## 6. Centralized connectivity state

`src/lib/networkStatus.ts` — the one place that listens to `onlineManager` (the same signal driving `refetchOnReconnect`, not a second independent `navigator.onLine` listener). Exposes `useNetworkStatus()` → `'online' | 'offline' | 'reconnecting'`, and `useReconnectEffect()` built on top. `'reconnecting'` reflects genuine `queryClient.isFetching()` activity following an offline→online transition, bounded by a 5-second fallback for the case where reconnecting triggers no refetches at all. `OfflineIndicator.tsx` is the one global banner (Phase 6 §12) — no per-component listeners, no per-query error toasts for connectivity; `ToastContext.tsx` also gained short-window exact-duplicate suppression (`toastDedupe.ts`) for the "many queries fail at once during a drop" case specifically, without suppressing any non-duplicate error.

Two real bugs were found and fixed while writing `networkStatus.ts`'s tests (both confirmed via a failing test before the fix): the grace-window timer never called `notify()`, so `getNetworkState()` could return a stale cached value after the timer fired; and the very first cache event a freshly-started fetch produces (added-but-not-yet-fetching) could be mistaken for "the reconnect refetch finished" and clear `'reconnecting'` before the refetch had even started.

## 7. Offline writes — none added, by design

Per Phase 6 §20's default-off instruction: no offline mutation queue exists, and none was built. Assessed against the explicit preconditions:

- Stamp/save toggles DO have idempotent, uniquely-identifiable semantics (23505-tolerant, Phase 5) — the mutation half of the precondition is met.
- What's missing for a real queue: persistence of a pending mutation across a reload, replay-on-reconnect wiring, and purge-on-logout for the queue itself. None of that exists, and building it is out of scope this phase.
- Comments: no queued publishing; a client-generated id already exists for the HYBRID optimistic model (Phase 5) but publishing still requires the request to actually reach the server in the same session.
- Messages: unchanged from Phase 5 — optimistic send with pending/failed/retry state, but the retry itself still requires connectivity; nothing is queued while offline.

## 8. Security & isolation

- Nothing new persisted beyond the pre-existing 6 public roots (re-verified, not expanded).
- IndexedDB is exactly as inspectable as localStorage was (devtools, any same-origin script) — moving backend changed nothing about this threat model; `OfflineIndicator`'s comment and this doc both say so explicitly.
- Logout/account-switch purge now also clears the IndexedDB store directly and immediately (`indexedDbPersister.removeClient()`), not only via `queryClient.clear()`'s eventual write-through — verified by a test that plants real data, purges, and confirms it's gone (and confirmed to fail without the fix).
- Multi-tab: Supabase's own `GoTrueClient` (in use here via `persistSession: true` + a localStorage adapter) already syncs auth state across tabs via the `storage` event — a sign-out in one tab fires `onAuthStateChange('SIGNED_OUT')` in every other open tab, which runs the SAME purge this phase extended. Not new; verified as still applicable. IndexedDB itself needs no additional cross-tab handling — each operation here opens its own connection and closes it immediately after one transaction, so two tabs writing concurrently are just serialized by the browser's own IndexedDB engine (last-write-wins), the same guarantee localStorage gave.
- Nothing changed about what is NEVER persisted: access/refresh tokens (Supabase's own storage, untouched), message history, admin data, financial data, permission decisions, GPS/location data, playback credentials, signed media URLs.

## 9. Legacy localStorage cache modules — audited, classified in place

| Module | Classification | Action |
|---|---|---|
| `feedCache.ts` | Dead code — zero references anywhere in the codebase, superseded by `reelsCache.ts` | **Deleted** |
| `reelsCache.ts` | Keep — synchronous `initialData` seed for the very first render, genuinely complementary to the now-ASYNC IndexedDB restore, not redundant with it | Kept, documented in place |
| `adsCache.ts` | Keep, legacy but live — same synchronous-seed rationale, used by the admin Stories/publicity panel | Kept, documented in place |
| `businessCache.ts` | Keep, out of scope entirely — an in-memory `Map`, never localStorage/IndexedDB, no persistence or privacy surface | Kept, documented in place |
| `userCache.ts` | Keep — security-load-bearing, namespaced-by-user, the purge mechanism this whole phase extends | Kept, extended (IndexedDB purge added) |

## 10. Cache layers — explicitly untouched

Redis (Worker), Cloudflare Edge Cache, Cache Reserve, and R2: zero changes. IndexedDB is a CLIENT metadata cache sitting entirely in front of the browser; nothing in this phase reads from, writes to, or purges any server-side or edge tier. `worker/`, `wrangler.worker.jsonc`, and every Redis-touching file are untouched (verified via `git status` at the end of this phase).

## 11. Measurements

| Metric | Value | Note |
|---|---|---|
| New dependencies | `@tanstack/query-async-storage-persister` (prod, ~1KB, official TanStack package matching the installed `@tanstack/react-query` version), `fake-indexeddb` (dev-only, test tooling) | |
| Main bundle delta | `index-*.js`: 639.18 kB → 644.24 kB raw (+5.06 kB), 183.42 kB → 185.07 kB gzip (+1.65 kB) | Measured from two real `npm run build:web` runs, before/after this phase's changes |
| Persisted roots | 6 (unchanged from before this phase) | `PERSISTED_PUBLIC_QUERY_ROOTS` |
| New/changed test files | 6 new (`indexedDbStorage.test.ts` 17, `networkStatus.test.ts` 12, `userCache.test.ts` 2, `toastDedupe.test.ts` 9) + updates to `queryClient.test.ts`, `sessionIsolation.test.ts` (unchanged assertions, now exercising the new code path) | |
| Full suite | 793 passed / 793 (53 files) | Up from 752 at the end of Phase 5 |
| IndexedDB hydration time in production | **DEFERRED VALIDATION** — requires a real browser session | |
| Approximate persisted cache byte size (real user data) | **DEFERRED VALIDATION** — requires a real browser session with real data | |
| Main-thread impact of hydration | **DEFERRED VALIDATION** | |
| Number of queries restored on a representative session | **DEFERRED VALIDATION** | |

`QueryProvider.tsx` now measures and reports its own hydration duration via the existing `reportPerformanceMetric` sink (`performance/reportMetric.ts`) — `query-cache-hydration`, visible in dev console / `__immihPerf()` immediately, and warns in console past 200ms. This makes the DEFERRED items above collectible the moment a real browser session runs, without needing new instrumentation added later.

## 12. Deferred validation (cumulative)

Carried forward from earlier phases:
- Home initial/repeated request baseline
- LCP / CLS / INP
- 50-switch channel count
- Phase 2 staleTime request delta
- Profile draft owner-view
- Feed interaction visual check
- Story expiry visual check
- Phase 5 mutation/realtime browser checks

Added this phase:
- IndexedDB hydration timing in a real browser (instrumentation is in place; the number itself needs a real session)
- Offline Home behavior (visual)
- Offline Feed behavior (visual)
- Reconnect reconciliation (visual — confirm the "reconnecting" banner and the three reconnect-fetch surfaces actually catch up after a real network drop)
- Quota/fallback browser behavior (a real private-browsing session, a real quota-exceeded scenario)
