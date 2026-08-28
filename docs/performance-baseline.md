# IMMIH performance baseline

Bundle numbers captured **2026-08-28**; manual functional validation captured
**2026-08-29**. Commits: `324d4ea` (before) → `65808ac` → `7021c7f` →
`b4ddb29` → `03c831d` (current).

Every number below is measured from a real `npm run build:web`, from the test
suite, or from an actual reported checklist result. Values that **cannot** be
measured without a real browser session are marked `NOT YET CAPTURED` — or, if
a checklist round-trip came back without them, called out explicitly as still
missing rather than backfilled with an estimate. See §3 (messaging — done),
§4 and §5 (request counts and Web Vitals — still outstanding) for exactly
what remains.

---

## 1. How to reproduce these numbers

### Bundle

```bash
rm -rf dist/assets
npm run build:web

# Critical path = everything index.html preloads, plus one locale chunk.
cd dist/assets
for f in $(grep -oE '/assets/[^"]+' ../index.html | sed 's|/assets/||'); do
  printf "%-28s raw=%8d gzip=%8d\n" "$f" $(stat -c%s "$f") $(gzip -c "$f" | wc -c)
done
```

A full treemap is available with `ANALYZE=true npm run build:web`
(writes the gitignored `dist/bundle-stats.html`).

### Runtime metrics

Run the dev server and open the console:

```
[perf] /
  networkRequests:   11
  apiRequests:       4
  supabaseRequests:  7
  otherRequests:     0
  reactQueryFetches: 3
  navigationMs:      420
```

That block is printed by `src/lib/performance/requestMetrics.ts` on every route
change. `__immihPerf()` in the console dumps every Web Vital collected so far.

**Production is unaffected**: the request counter is behind `import.meta.env.DEV`
and no fetch wrapper is installed in a production bundle.

### Web Vitals

`src/lib/performance/webVitals.ts` collects LCP, INP, CLS, FCP and TTFB via the
`web-vitals` library, dynamically imported after first paint so the measurement
code is never itself on the critical path.

Metrics are reported through `reportPerformanceMetric()`. **No metric leaves the
browser today** — there is deliberately no ingest endpoint yet (see §6).

---

## 2. Bundle — measured

### Critical path (everything before first paint)

| Chunk | Before (raw) | Before (gzip) | After (raw) | After (gzip) |
|---|---:|---:|---:|---:|
| `index` (entry) | 625,474 | 177,832 | 631,816 | 180,251 |
| `i18n` (all 4 languages + supabase-js) | 647,474 | 199,415 | — | — |
| `supabase` (own chunk) | — | — | 193,814 | 50,829 |
| active locale only (`en`) | — | — | 129,764 | 45,475 |
| `react-vendor` | 50,960 | 18,026 | 50,960 | 18,026 |
| `motion` | 134,378 | 44,280 | 135,075 | 44,634 |
| `index.css` | 224,596 | 30,179 | 224,500 | 30,154 |
| **TOTAL** | **1,682,882** | **469,732** | **1,365,929** | **369,369** |

**Saved: 316,953 raw / 100,363 gzip — a 21.4% reduction in first-paint transfer.**

#### Correcting the audit's estimate

The audit predicted ~148 KB gzip. The actual saving is **100.4 KB**, and the gap
is a factual correction worth recording: the old 199 KB `i18n` chunk was **not**
all dictionary. `LanguageContext.tsx` imports the Supabase client, so Rollup
placed `@supabase/supabase-js` (~50.8 KB gzip) in that chunk too. The dictionary
itself was ~148 KB gzip, and one locale is now 45.5 KB — so the i18n saving
alone is ~103 KB, offset by ~2.4 KB of entry-chunk growth.

`supabase-js` did not get cheaper or more expensive; it moved. It is now named
in `manualChunks` so an app-code deploy no longer re-hashes it, which is what
the old accidental arrangement was providing.

### Per-locale chunks (only one is ever fetched)

| Locale | raw | gzip |
|---|---:|---:|
| en | 129,764 | 45,475 |
| pt | 141,116 | 50,124 |
| fr | 146,453 | 50,332 |
| es | 141,500 | 49,804 |

A second locale is fetched only when the user actually switches language, and is
then cached in module memory for the session.

### Route chunks (gzip, unchanged by this phase unless noted)

| Route | raw | gzip |
|---|---:|---:|
| ShortsPage | 3,318 | 1,583 |
| BlogPage | 24,764 | 6,767 |
| Dashboard | 41,217 | 8,764 |
| MessagesPage | 36,175 | 10,739 |
| ProfilePage | 59,892 | 13,955 |
| ChatGroupPage | 76,180 | 17,138 |
| AdminPage | 383,147 | 70,958 |

Totals: **146 chunks, 7,600,590 bytes** of JS emitted (all routes combined).

`OptimizedDemo` (54,740 raw / 21,090 gzip) is **no longer built** — the route and
its dead dependencies were removed.

---

## 3. Messaging — measured

### Before

`MessagesPage.fetchMessages()` and `ChatGroupPage.fetchMessages()` both issued
`select('*')` with `.order('created_at')` and **no limit**, so:

- rows transferred on opening a conversation = **the entire conversation**
- `MessagesPage` did this against **both** message tables, for every conversation
- `ChatGroupPage` re-ran the whole unbounded query **on every incoming realtime
  message**

Cost was O(total history), re-paid on every open and every conversation switch.

### After

| Conversation size | Rows transferred on open (before) | After |
|---:|---:|---:|
| 30 | 30 | 30 |
| 300 | 300 | 30 |
| 3,000 | 3,000 | 30 |
| 5,000 | 5,000 | 30 |

Verified by `src/lib/messageVolume.test.ts`, which simulates the exact filter,
ordering and limit the real query issues. Opening a 5,000-message conversation
now costs the same as opening a 30-message one.

Realtime cost in a group also changed shape: an incoming message used to refetch
the entire topic; it now reads **one row by id**.

Column selection is explicit. For the two direct-message tables this is
payload-neutral (both are eight columns and the UI uses all of them) and was done
for grant safety. For `messages` it is a real reduction: `select('*')` was
transferring `text_search`, a tsvector the UI never reads.

### Retention

- Initial load: 30 messages.
- Older history: 30 per explicit "Load earlier messages" click.
- Live conversations are capped at `MAX_RETAINED_MESSAGES = 500`, trimmed from
  the oldest end (`appendRealtimeMessage`).

Pages the user explicitly scrolls back through are **not** capped in this phase.
That growth is bounded by their own scrolling, and silently dropping history they
just navigated to would be a worse regression than the memory it saves. A hard
`maxPages` policy belongs with the React Query migration of these pages (Phase 6
of the audit roadmap) — recorded here so it is not lost.

### Manual validation — captured 2026-08-29

Executed against [phase1-validation-checklist.md](phase1-validation-checklist.md)
§3. Functional results, as reported:

| Check | Result |
|---|---|
| Initial history loads ~30 rows, bounded | **PASS** |
| Loading older messages (scroll position holds, no jump) | **PASS** |
| Outgoing + incoming realtime message | **PASS** |
| No duplicate realtime messages | **PASS** |
| Reply in the support conversation | **PASS** |
| Reply button hidden in an ordinary direct conversation | **PASS** |
| Audio messages | **PASS** |
| Images | **PASS** |

All eight functional behaviours from `messagePagination.ts` and the
`7021c7f` reply fix are confirmed working end-to-end in a real conversation.

**Not yet confirmed — numeric**: the checklist's realtime-channel-hygiene step
(§3e: `__immihChannels()` before vs. after 50 conversation switches) came back
without the two counts filled in, so whether channel objects are actually
staying flat across repeated switching is still open. The functional checks
above (no duplicates, correct realtime delivery) do not substitute for this —
a leaking channel doesn't break functionality, it just means the client
accumulates dead subscriptions over a long session, which is exactly what
`__immihChannels()` exists to catch. **Needs**: run
`__immihChannels()` → switch conversations 50× → `__immihChannels()` again,
and report both counts.

---

## 4. Request behaviour

**Partially captured.** The Phase 1 checklist round-trip came back with
`Home initial: …` and `Home repeated: …` — the literal placeholder characters
from the checklist template, not measured values. Nothing here can be recorded
yet without inventing numbers, which this document deliberately does not do
(see the note at the top of this file).

The instrumentation to capture it exists and is unchanged since the last
report. Procedure:

1. `npm run dev`, sign in.
2. Open the console (Verbose level on — see the checklist §0), navigate to `/`.
3. Hard-reload (`Ctrl+Shift+R`), then run `__immihRoute()`. Record that block
   under "First load".
4. Navigate away via the in-app nav (e.g. to `/blog`) and back to `/` — **not**
   a reload — then run `__immihRoute()` again. Record under "Repeat navigation".

Routes to capture, in this order (the repeat pass is what shows caching working):

| Route | First load | Repeat navigation |
|---|---|---|
| `/` (Home/feed) | *pending* | *pending* |
| `/shorts` | *pending* | *pending* |
| `/messages` | *pending* | *pending* |
| `/profile/:id` | *pending* | *pending* |
| `/admin` | *pending* | *pending* |

The audit's static count for a cold Home load — roughly 12 network operations
(1 feed query fanning out to 7 Supabase round trips, 1 sidebar fetch, 1 Shorts
grid, 1 ads query, plus profile and worker lookups) — is the number to check
this against.

---

## 5. Web Vitals

**Not yet captured.** The Phase 1 checklist came back with `Web Vitals: …` —
no LCP/CLS/INP values were recorded. These are real-device measurements and
cannot be derived from a build or guessed from the bundle size.

Collection is live in dev and production. Procedure: load a route, interact
briefly (scroll, one click), switch to another browser tab and back — LCP and
CLS do not finalise until the page is hidden — then run `__immihPerf()` and
record the table it prints. Capture Home, Shorts and Messages, ideally on a
mid-range Android device on a throttled connection, before Phase 2 changes any
caching policy.

Context for interpretation: first-paint transfer is now 369 KB gzip, which
decompresses to ~1.37 MB of JS that a mid-range device must parse on the main
thread. That is still above a comfortable budget; the next largest single lever
is the 631 KB entry chunk (which still contains `Feed` via a static import).

---

## 5.5 Language validation — captured 2026-08-29

Executed against [phase1-validation-checklist.md](phase1-validation-checklist.md)
§4, all four supported locales:

| Locale | Result |
|---|---|
| pt | **PASS** |
| en | **PASS** |
| fr | **PASS** |
| es | **PASS** |

Reported as one aggregate result per locale rather than the checklist's five
sub-checks (first load, in-app switch, hard refresh, no untranslated flash, no
blank screen). Recorded as given — if any of the five was not actually
exercised for a locale, especially the hard-refresh case (the one most likely
to expose a locale-loading race, since it's the only one that re-runs
`main.tsx`'s pre-render `loadLocale()` from a cold module cache), say so and
I'll narrow the result rather than assume all five passed silently.

The Network-tab confirmation that exactly one locale chunk loads initially
(checklist §4, "Confirm only one locale chunk loads") was not reported either
way and remains open.

## 5.6 Regression sweep — not reported

Checklist §5 (login/logout/refresh/account switch, notifications, group chat,
admin) was not included in the results provided. Since none of this phase's
changes touch auth, admin, or notifications, and group chat changes were
exercised by the general messaging PASS results above (`ChatGroupPage` shares
the same pagination and `removeChannel` changes as `MessagesPage`), this is
lower-risk than the outstanding items above — but it is still unconfirmed, not
passing.

---

## 6. Telemetry transport — a deliberate omission

`reportPerformanceMetric()` sends nothing unless `VITE_PERF_ENDPOINT` is set at
build time, and no such endpoint exists in the Worker.

This is a decision, not an oversight. An unauthenticated ingest route is a spam
surface that needs its own rate limiting and capacity plan, and this database has
already been taken down once by an under-considered scheduled write. Until that
endpoint is designed, metrics surface in the dev console and via `__immihPerf()`,
which is sufficient to capture a baseline.

### Privacy rules enforced in code

- Routes are normalised before recording: `/profile/8f2c-…` → `/profile/:id`.
  Query strings and hashes are dropped entirely.
- The payload shape is closed — `{ name, value, rating, route, navigationType,
  timestamp }` and nothing else.
- No user id, session id, cookie or fingerprint. No message content, names,
  emails, or financial state.
- The dev request counter reads only a request's URL. It never touches headers,
  bodies or responses, never clones a response, and issues no requests of its own.

---

## 7. Cache layers — unchanged by this phase

No change was made to Cloudflare edge caching, Cache Reserve, R2, or the Worker's
Redis tier. Nothing in this phase adds a caching layer or moves a read between
tiers.

The division of responsibility this work assumes, and preserves:

| Layer | Owns |
|---|---|
| Cloudflare edge / Cache Reserve / R2 | Media **bytes**, static assets |
| Worker + Redis | Server-side response caching for `/api/*` |
| Browser HTTP cache | Whatever `Cache-Control` allows; `no-store` for authed JSON |
| React Query (memory) | Client server-**state** |
| React Query (persisted) | Only the allowlisted public roots |

Locale chunks are hashed build assets and are served by the existing
`/assets/* → max-age=31536000, immutable` rule. They are static assets, not
server state, and are held in module memory — never in the React Query cache.

**Never persisted, asserted by test** (`sessionIsolation.test.ts`): playback
tokens, signed media URLs, and every sensitive query root.

---

## 8. Test coverage added in this phase

| File | Tests | Protects |
|---|---:|---|
| `src/lib/messagePagination.test.ts` | 24 | Cursor ordering, merge correctness, dedupe, retention |
| `src/lib/messageVolume.test.ts` | 13 | Bounded transfer at 30 / 300 / 3,000 / 5,000 messages |
| `src/lib/sessionIsolation.test.ts` | 16 | Logout purge, account switch, persistence policy |
| `src/lib/i18n/locales.test.ts` | 9 | Locale key parity across all four languages |
| `src/lib/messagePayload.test.ts` | 25 | Reply/image columns never sent to a table that lacks them |
| `src/lib/bundleSplitting.test.ts` | updated | Locales stay split; dictionary stays out of the shell |

Suite total: **643 passing across 40 files** (was 593 across 37 before this phase).
Re-verified 2026-08-29: `tsc --noEmit` clean, `security:check` passes
(279 files, 60 routes, 64 query hooks), production build succeeds.

---

## 9. Phase 1 gate status — 2026-08-29

| Gate item | Status |
|---|---|
| Message reply bug fixed | ✅ Done (`7021c7f`) |
| TypeScript passes | ✅ Confirmed |
| Tests pass | ✅ 643/643 |
| Security checks pass | ✅ Confirmed |
| Production build passes | ✅ Confirmed |
| Bounded message pagination — manual | ✅ PASS |
| Older-message scroll behaviour — manual | ✅ PASS |
| Realtime send/receive — manual | ✅ PASS |
| No duplicate realtime messages — manual | ✅ PASS |
| Support-conversation reply — manual | ✅ PASS |
| Direct-conversation reply button hidden — manual | ✅ PASS |
| Audio — manual | ✅ PASS |
| Images — manual | ✅ PASS |
| Language switching (4 locales) — manual | ✅ PASS (aggregate; see §5.5) |
| Repeated conversation switching does not accumulate channels | ❌ **Not measured** — `__immihChannels()` before/after not reported |
| Browser request baseline (Home + others) | ❌ **Not measured** — placeholder values only |
| Web Vitals baseline | ❌ **Not measured** — placeholder values only |

Everything that could be answered with a PASS/FAIL came back passing. What's
missing is exclusively the three items that need actual numbers written down:
channel count before/after 50 switches, the per-route request counts, and
LCP/CLS/INP. None of these can be inferred from the functional results —
a channel leak, a request-count regression, or a poor Web Vital would all be
invisible to "does it look right when I use it."
