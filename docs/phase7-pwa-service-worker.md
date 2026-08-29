# Phase 7 — PWA Service Worker, App Shell & Static-Asset Offline

## Tooling choice: no Workbox / vite-plugin-pwa

`vite-plugin-pwa` (v1.3.0, Vite 6-compatible) was installed, evaluated, and
removed. Reasoning:

- Its main value (`generateSW`) is auto-generating precache rules from a
  config — but Phase 7's explicit requirement is the OPPOSITE of a blanket
  precache: only the tiny offline shell should be precached, and hashed
  route chunks must load/cache on first real use, never at install. Getting
  that distinction right through a generated Workbox config is less
  transparent than just writing the seven lines of logic it actually is.
- Its more controllable mode (`injectManifest`) still requires trusting a
  build-time manifest-injection step to correctly separate "shell" from
  "route chunk" — which Vite's own output gives no structural signal for
  (every chunk, entry or lazy, is just `Name-hash.js`). Solving that
  reliably would mean reading Vite's own build manifest in a custom plugin
  hook anyway, at which point the library adds indirection without removing
  work.
- This app already has an elaborate, incident-driven stale-chunk recovery
  system (`boot-recovery.js`, `vite:preloadError`) that a generated Service
  Worker could interact with in ways that are hard to audit from outside its
  generated output.

Instead: `src/sw.ts`, a plain TypeScript Service Worker with zero runtime
dependencies, importing pure decision logic from `src/lib/serviceWorkerPolicy.ts`
(unit-tested directly — 28 tests) and bundled with **esbuild**
(`npm run build:sw`) into `dist/sw.js` — the exact same pattern this repo
already uses for `server.ts`, not a new one invented for this phase. esbuild
was already a dependency; nothing new was added to support the Service
Worker itself.

## Service Worker strategy — exact caching rules

| Request | Rule |
|---|---|
| `/api/*`, `/media/*`, `/private/*`, `/shorts-media/*` | **Bypassed entirely** — `event.respondWith` is never called; request proceeds exactly as if no Service Worker were installed |
| Non-GET (POST/PUT/DELETE/...) | Bypassed — never intercepted |
| Cross-origin (Supabase, R2, fonts, map tiles) | Bypassed — not this Service Worker's responsibility |
| Navigation (`request.mode === 'navigate'`) | **Network-first**: live fetch; on success, opportunistically refreshes the cached shell; on failure, falls back to the last cached shell, then to `/offline.html` |
| `/assets/*.js`, `/assets/*.css` (Vite hashed output) | **Cache-first**: served from the runtime cache if present; otherwise fetched live and cached for next time, bounded to 60 entries (oldest evicted first) |
| Everything else (images, fonts, covers, favicon, manifest) | Untouched — browser HTTP cache + Cloudflare Edge already own this |

## Precache

Installed at `install` time, into cache `immitrip-shell-v1`:

| File | Size |
|---|---|
| `/offline.html` | 3,090 B |
| `/offline.js` | 420 B |
| `/favicon.png` | 33,636 B |
| `/manifest.webmanifest` | 535 B |
| `/` (live-fetched, stored as `/index.html`) | 4,151 B |
| **Total** | **~40.9 KB** |

No hashed JS/CSS is precached. The full production JS output is 7MB+ raw
across ~130 chunks; none of it is downloaded at install time. `favicon.png`
dominates the precache purely because it's the only icon asset that exists
(see Manifest section).

## Runtime cache

`immitrip-runtime-v1` — populated ONLY as hashed `/assets/*.js`/`.css` files
are actually requested during normal use. A route visited once while online
becomes available offline afterward; a route never visited never enters this
cache. Capped at 60 entries with oldest-first eviction
(`keysToEvict`, tested) so a device that stays installed across many deploys
doesn't accumulate one copy of every chunk from every version it ever saw.

## API exclusion — proof

`isBypassedPath()` checks `pathname.startsWith()` against exactly
`['/api/', '/media/', '/private/', '/shorts-media/']` — the same list
`public/_routes.json` routes to the Worker. The `fetch` handler checks this
BEFORE any other branch and returns immediately (no `respondWith` call) —
structurally, not by omission, `/api/*` responses can never enter the Cache
API through this file. Verified two ways: 28 unit tests including 5 directly
against this function, and a deliberate-break check (removed `/api/` from
the list, confirmed 2 tests failed, restored byte-identical). Also confirmed
in the built `dist/sw.js`: the only appearance of the string `api` is this
same bypass array.

## Manifest

`public/manifest.webmanifest`, linked from `index.html`. Real product
identity (name/short_name "HIMMIH", `theme_color`/`background_color`
`#1A1A1B` matching the existing `<meta name="theme-color">`), `display:
standalone`, `start_url`/`scope: "/"`.

**Icon gap, disclosed rather than silently patched**: the only brand-mark
asset in the repo is `public/favicon.png` — inspected directly, it is
actually a 638×568 **JPEG** (magic bytes `FFD8FF...`) saved under a `.png`
filename, not a proper square 192×192/512×512 PNG set, and has no maskable
variant. The manifest's one icon entry declares this honestly
(`type: "image/jpeg"`, `sizes: "638x568"`) rather than lying about its
format or dimensions. No image-processing tool (ImageMagick, sharp, etc.) is
available in this environment to safely derive correctly-sized square PNGs
without either distorting or silently cropping the existing logo — doing
that blind would be exactly the "low-quality placeholder" this phase says
not to generate. **Follow-up needed**: a designer-provided (or explicitly
approved, tool-added) 192×192 and 512×512 square PNG, plus a maskable
variant with real safe-zone padding. The app is installable today with the
one existing icon; it just won't look as crisp in every install surface
until that follow-up lands.

## Offline navigation

Deep-link routes (`/messages`, `/profile/:id`, `/blog/:slug`, ...) work
offline once the shell has been cached once: `index.html`'s asset
references are all origin-absolute (`/assets/...`), so serving its cached
content at any path resolves correctly, and React Router then reads
`window.location` itself — client-side navigation between already-loaded
routes never touches the Service Worker at all (no network request is
generated), so this was already true before this phase for any navigation
that stays inside one loaded session. What Phase 7 adds is a full-page
load/refresh of a deep URL, or a first offline visit, working the same way.
If this exact device has never completed one online navigation since the
Service Worker was installed, the seeded-at-install shell (from `install`'s
live fetch of `/`) covers it instead; if even that failed, `/offline.html`
does.

## Update lifecycle — how old/new builds coexist

- A new `sw.js` installs in the background and precaches the shell, but
  **never calls `self.skipWaiting()` automatically** — it sits in `waiting`.
- `src/lib/serviceWorker.ts` detects this (`updatefound`/`statechange`, or
  an already-waiting worker at registration time) and flips a shared
  `isUpdateAvailable()` flag — but ONLY when there is already an active
  controller (i.e. this is a genuine update, not the very first install for
  this browser).
- `UpdateAvailableBanner.tsx` shows "Nova versão disponível — Atualizar"
  (only while online — a page can't fetch an update offline anyway, and
  `OfflineIndicator` takes the same banner slot when the device isn't
  cleanly online).
- Only the user's own tap calls `applyUpdate()`, which posts `SKIP_WAITING`
  to the waiting worker and reloads **once `controllerchange` actually
  fires** — not immediately after posting, which would risk the reload
  landing before the new worker is really in control.
- `activate` calls `clients.claim()` — safe in both cases that can reach it:
  first-ever install (nothing to disturb) or a user-consented update (a
  reload follows immediately regardless).

An open tab on the OLD version is never forcibly swapped mid-session.

## Existing recovery — compatibility, verified not reintroduced

`boot-recovery.js` and `main.tsx`'s `vite:preloadError` handler already
solve "a stale index.html requests a hashed chunk that no longer exists."
This Service Worker cannot reintroduce that because:
1. Navigation is network-first — an online visitor's index.html is always
   the CURRENT deploy's, which only ever references that same deploy's
   asset hashes.
2. Hashed-asset cache-first ALWAYS falls through to network on a miss (a
   chunk the runtime cache has never seen is fetched live, not treated as
   unavailable).
3. No automatic `skipWaiting()` — an old tab's in-flight module graph is
   never yanked out from under it by a surprise activation.

Both existing mechanisms are completely untouched by this phase.

## Security

Never enters the Cache API through this Service Worker, by construction:
auth, profile-private responses, messages, notifications, bookings,
payments, admin, permissions, playback tokens, signed URLs — all live under
`/api/*`/`/media/*`/`/private/*`/`/shorts-media/*`, all bypassed before any
caching logic runs. The `fetch` handler never inspects or clones a request
body, and never logs headers, cookies, or tokens — decisions are made from
`request.method`, `url.origin`, and `url.pathname` only.

## CSP / headers

No CSP directive changes. `worker-src 'self' blob:` (already present, added
in an earlier phase for MapLibre's tile workers) already covers a
same-origin `/sw.js` registration in every current browser's interpretation
of the Service Worker spec. `default-src 'self'` already covers the
manifest fetch (no dedicated `manifest-src` in this policy). Added to
`_headers`: explicit `Cache-Control: public, max-age=0, must-revalidate` for
`/sw.js`, `/manifest.webmanifest`, `/offline.html`, `/offline.js` — the same
treatment `/boot-recovery.js` already had, for the same reason (an
intermediate cache serving any of these stale would defeat the mechanism
itself), plus an explicit `Content-Type: application/manifest+json` for the
manifest since Cloudflare Pages' default MIME table may not know the
`.webmanifest` extension. No existing header, including the full CSP
string, was modified.

## Cloudflare — explicitly confirmed unchanged

- **Redis**: untouched — the Service Worker never touches `/api/*`, the only
  path that reaches the Worker's Redis layer.
- **Cloudflare Edge Cache**: untouched — no cache rule, TTL, or Tiered Cache
  setting was modified; nothing suggested a real incompatibility.
- **Cache Reserve**: untouched — it protects server/edge-cacheable
  responses; this phase's cache lives entirely on one user's device.
- **R2**: untouched — no media byte is precached, runtime-cached, or copied
  anywhere by this Service Worker (see Media below).
- **`_routes.json`**: unchanged — every new static file (`sw.js`,
  `manifest.webmanifest`, `offline.html`, `offline.js`) is served as a plain
  static asset by Pages, the same tier `index.html` and `/assets/*` already
  use.

## Media

No Shorts video, user-uploaded audio, or bulk image precaching was added.
The only image this Service Worker's Cache API ever stores is `favicon.png`
(33.6 KB, precached once) — everything else (`/covers/*`, `/blog-covers/*`,
avatars, Shorts posters) is left to the browser's own HTTP cache and
Cloudflare's edge, exactly as before this phase.

## i18n

Locale dictionaries (`en`/`pt`/`fr`/`es`, one hashed chunk each) are NOT
precached — they fall under the same `/assets/*.js` runtime-cache-on-use
rule as every other chunk, so only the languages a visitor actually uses
get cached, preserving the per-language code-split from earlier phases.

## Offline mutation queue

None exists. None was built. Every write in this app still requires a live
network round-trip, exactly as after Phase 6 — this phase adds nothing that
queues, defers, or replays a like/comment/message/post/upload.

## Testing

- `serviceWorkerPolicy.test.ts` (28 tests): every pure decision function —
  bypass classification, hashed-asset classification, cache naming, obsolete-
  cache detection (including that it never flags a cache it doesn't own),
  bounded-cache eviction order. Deliberate-break-verified: removing `/api/`
  from the bypass list failed 2 tests, confirming the check is load-bearing.
- `serviceWorker.test.ts` (9 tests): registration fail-open (unsupported
  browser, rejected registration promise), update-available detection
  (already-waiting worker, `updatefound`→`installed` with vs. without an
  existing controller), subscriber dedup, and the full `applyUpdate()`
  message→`controllerchange`→reload sequence — against real `EventTarget`
  instances standing in for `ServiceWorkerRegistration`/`ServiceWorker`
  (jsdom has no real Service Worker implementation), not a mock of this
  module's own reactions to them.
- `src/sw.ts` itself cannot be executed in this test environment (no
  `ServiceWorkerGlobalScope` in Node/jsdom) — this is why its actual
  decisions were pulled into the tested policy module rather than left
  entirely unverified. Real Service Worker lifecycle behavior (install →
  activate → fetch interception, actually observed in a browser) is
  necessarily deferred validation (see below).

## Measurements

| Metric | Value |
|---|---|
| `dist/sw.js` | 4,242 B raw / 1,382 B gzip |
| Total precache | ~40.9 KB across 5 files (see Precache table) |
| Runtime cache cap | 60 entries |
| New production dependencies | none (esbuild already existed) |
| New dev dependencies | none (`vite-plugin-pwa` was evaluated and removed) |
| New tests | 37 (28 + 9), all passing |
| Full suite | 830/830 passing (53→55 files) |
| Real Service Worker install/activate/fetch behavior in a browser | **DEFERRED VALIDATION** |
| Real Chrome installability check | **DEFERRED VALIDATION** |
| Cache API size after realistic multi-route navigation | **DEFERRED VALIDATION** |

## Deferred validation (cumulative)

Carried forward from Phases 1-6 (Home baseline, LCP/CLS/INP, 50-switch
channel count, Phase 2 staleTime delta, profile draft owner-view, feed
interaction visual check, story expiry visual check, Phase 5 mutation/
realtime browser checks, IndexedDB hydration timing, offline Home/Feed
behavior, reconnect reconciliation, quota/fallback browser behavior).

Added this phase:
- Real Chrome/Edge installability (manifest + Service Worker criteria)
- Offline hard refresh (reload while offline, previously-visited route)
- Offline deep-link route (cold load of an unvisited-this-session URL while
  offline)
- Update flow after a real new deployment (banner appears, "Atualizar"
  actually swaps versions cleanly)
- Stale-chunk recovery interaction with an active Service Worker (confirm
  `boot-recovery.js`/`vite:preloadError` still recover correctly with a
  Service Worker installed)
- Active language persisting through an offline hard refresh
- Offline Feed restore (visual)
- Shorts offline fallback (visual — confirm no false "available offline"
  claim for video)
- Cache API total size after a realistic multi-session navigation history
