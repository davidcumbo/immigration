# FRONTEND AUDIT — Phase 0 (STOP for approval)

**Date:** 2026-12-10 (Europe/Lisbon)  
**Branch:** `cursor/frontend-perf-audit-e6ab`  
**Scope:** Performance, navigation, media loading, animations — **design locked**.  
**Gate:** No Phase 1 code until you reply **`APPROVED`**.

This audit compares HIMMIH TRIP against common high-traffic feed expectations on **speed / loading / motion / UX logic only**. Where your design is equal or better, the verdict is **KEEP MINE**. Where loading or motion logic is worse, the verdict is **FIX** with a proposal that does **not** change fonts, spacing, colors, radii, header, or tab bar.

---

## 0. Capture limits (honest)

| Surface | Capture | Notes |
|---|---|---|
| Marketing home `/` | Screenshot | Logged-out landing (hero collage) |
| Auth `/auth` | Screenshot (filed as shorts capture path during gate) | Sign-in glass card |
| Mobile shell | Screenshot | Same landing, 390-wide |
| Signed-in Feed card | **Code + CSS DOM dump** | Production login not available in this agent |
| Profile page | **Code + CSS DOM dump** | Same |
| Header / Story tray / Comments sheet | **Code + CSS DOM dump** | Same |
| Shorts signed-in player | **Code + config** | Public `/shorts` Lighthouse run was gated behind auth shell |

**Screenshot files**

- [`docs/audit-screens/feed-header-stories.png`](docs/audit-screens/feed-header-stories.png) — logged-out home
- [`docs/audit-screens/mobile-shell.png`](docs/audit-screens/mobile-shell.png) — mobile landing
- [`docs/audit-screens/shorts-page.png`](docs/audit-screens/shorts-page.png) — auth glass (capture named during shorts navigation)

---

## 1. DESIGN TOKENS INVENTORY (DO NOT CHANGE)

Source of truth: `src/lib/typography/tokens.css`, `src/index.css`, `src/components/ui/surface.css`.

### 1.1 Typography

| Token | Value | Role |
|---|---|---|
| `--font-inter` / `--font-sans` | Inter (variable 400–700) + system fallbacks | Sole product face |
| `--type-page-title-size` | 28 / weight 700 / leading 1.2 | Page title |
| `--type-section-title-size` | 24 / 700 / 1.2 | Section |
| `--type-card-title-size` | 20 / 600 / 1.2 | Card title / name emphasis |
| `--type-subsection-size` | 18 / 600 / 1.2 | Subsection |
| `--type-body-size` | 16 / 400 / 1.5 | Body |
| `--type-body-secondary-size` / comment | 14 / 400 / 1.45 | Caption, secondary, comments |
| `--type-nav-size` | 14 / 500 / 1.2 | Nav |
| `--type-button-size` | 14 / 600 / 1.2 | Buttons |
| `--type-meta-size` / label | 12 / 400–500 / 1.4 | Meta / timestamps |
| Letter-spacing (bars) | `-0.2px` (bar title); `0.04em` (section labels) | Sparse; not a global tracking scale |
| A11y | `--a11y-text`, `--a11y-leading` multiply every role | KEEP — one member scale covers every text role |

### 1.2 Spacing / chrome

| Token | Value |
|---|---|
| `--ui-radius` | **14px** (cards / sheets); occasional 18px override for suggestion shorts |
| `--ui-gutter` | 4px mobile shell; 16px `.ui-page` |
| `.ui-card--padded` | **14px** padding |
| Header (`site-navbar`) | `h-[calc(2rem+env(safe-area-inset-top))]` — **32px** content band + safe area |
| `--ui-bar-offset` | `max(10px, env(safe-area-inset-top))` |
| `--ui-bar-sticky-top` (desktop) | `calc(2rem + env(safe-area-inset-top))` |
| Tab / BottomNav | Collapsible pill: **h-11 (44px)**, collapsed **44×44**; left inset `left-3`; spring width morph |
| Card gap (feed) | Driven by feed layout + `ViewportFeedItem` estimate **440px**; not a single fixed 8px gap token |

### 1.3 Color (dark default — Escuro)

| Token | Value |
|---|---|
| `--theme-background` | `#000000` |
| `--theme-surface` | `#0a0a0b` |
| `--theme-surface-2` | `#161618` |
| `--theme-input` | `#050506` |
| `--theme-border` | `#2a2a2e` |
| `--theme-foreground` | `#FFFFFF` |
| `--theme-muted-foreground` | `#9A9CA3` |
| `--theme-accent` | `#1D9BF0` |
| `--theme-accent-hover` | `#1A8CD8` |
| `--theme-error` | `#ff5a5f` (messages only) |
| Looks | Escuro / Claro / Pink / Mono — full token blocks | KEEP — four complete looks rather than one theme |

### 1.4 Shadows / glass

| Token | Value |
|---|---|
| `--ui-glass-lift` | `0 6px 22px rgba(0,0,0,0.32)` (dark) |
| `--ui-glass-lift-sm` | `0 2px 8px rgba(0,0,0,0.28)` |
| `--ui-glass-highlight` | inset top/bottom hairlines |
| Feed cards | Flat dark surface + border; **no heavy drop shadow on every post** | KEEP MINE |

### 1.5 Surface DOM dumps (signed-in — from code)

#### Feed card (`PostCard` → `.ui-card.feed-post-face`)
- Structure: avatar + author name (`type-*`) → media → caption → action row → inline comment field flush to bottom radius.
- Radius clipped by `--ui-radius` (14px); comment strip `border-radius: 0 0 var(--ui-radius)`.
- **Verdict:** **KEEP MINE** — tighter black card with less surrounding light-gray chrome; matches platform look.

#### Profile (`ProfilePage` + `ProfilePageSkeleton`)
- Sticky toolbar; sequence / visits / posts tabs; skeleton on cold load.
- Profile queries: **5 min** `staleTime` for core view.
- **Verdict:** Visual **KEEP MINE**; loading path mostly skeleton (**KEEP**); see perf for media.

#### Header (`Navigation` `site-navbar`)
- Fixed top, 32px content + safe-area; logo `h-7`; pure black in dark (`dark:bg-background`, transparent border).
- Shorts: **no header** (full-bleed player) — intentional.
- **Verdict:** **KEEP MINE — BETTER FOR DARK IMMERSION** (this layout keeps denser chrome / more chrome detail).

#### Story tray (`StoriesCoverflow` / home stories band)
- Colored band per look (`--home-stories-band-bg`); coverflow; strip cached with sensitive/gc policy.
- **Verdict:** Visual **KEEP MINE** (branded band); performance of story media still **FIX** (same delivery path as posts).

#### Shorts (`ShortsFeed` / `ShortPlayer`)
- Native scroll-snap; `mountWindow: 1`; `preloadAhead: 1` metadata-only; muted autoplay with unmute path.
- Progressive **MP4** (H.264/AAC ≤720p), not HLS in the primary path.
- **Verdict:** Player chrome **KEEP MINE**; delivery architecture partial **FIX** (see §2).

#### Comments (`CommentSection` via `createPortal` + sheet)
- Bottom sheet: `ui-card--sheet` + spring `damping: 28, stiffness: 320` (not a new route).
- Optimistic insert for new comments; `CommentSkeleton` on first load.
- **Verdict:** Sheet pattern **KEEP MINE** (common bottom-sheet interaction); no redesign.

---

## 2. PERFORMANCE AUDIT

### 2.1 Images

| Question | Current | High-traffic feed baseline | Verdict |
|---|---|---|---|
| Delivery transform (`?width=&quality=&format=`) | **None.** `mediaSrc()` only rewrites origin for native; browser loads stored `/media/…` bytes | CDN variants + srcset by viewport | **FIX** |
| Upload compression | Client WebP (fallback JPEG): standard **1600px / ~900KB / q0.82**; metered 1080 / ~450KB; high 1920 | Multi-rendition at upload + CDN | Partial — good upload courtesy; **still FIX delivery** |
| AVIF / WebP at read time | Stored format as-is; Worker `imageProfile` measures/re-encodes **on upload**, not on each view | Negotiate AVIF→WebP→JPEG per request | **FIX** |
| BlurHash / LQIP | **Zero** BlurHash / ThumbHash usage | Tiny placeholder → crisp | **FIX** |
| Lazy / priority | `loading=lazy|eager`, `fetchPriority`, `decoding=async` on many surfaces | Same | **KEEP** (logic OK; bytes still heavy) |

**Fix proposal (no visual change):** keep on-screen size, crop, radius. Behind the scenes: thumb (~150px), medium (~800px), feed display (~1080–1200) + `srcset`/`sizes`; prefer AVIF then WebP; optional BlurHash under the same crop.

### 2.2 Video

| Question | Current | High-traffic feed baseline | Verdict |
|---|---|---|---|
| Format | Progressive **MP4** (fast-start H.264/AAC); schema allows `hls` but primary player is MP4 | ABR HLS/DASH + codecs ladder | **FIX** (ABR optional later; first step: smaller start segments / stronger prefetch) |
| Preload next | `preloadAhead: 1` metadata only; `mountWindow: 1` | Prefetch next clip bytes lightly | **KEEP** window discipline; **FIX** optional byte peek for next only |
| Autoplay muted | Yes + NotAllowed → muted fallback + tap for sound | Same | **KEEP** |
| Caps | ≤720p, ≤30fps, ~2 Mbps encode target | Similar mobile caps | **KEEP** |

### 2.3 Prefetch

| Path | Current | Verdict |
|---|---|---|
| Route idle prefetch | `prefetchRoute` / home-on-idle from Navigation | **KEEP** |
| Feed catalog warm | Feed warms shards / preview-tier bytes | **KEEP** |
| Avatar hover / long-press → profile | **Not found** | **FIX** — prefetch `/api/profile/view` + first media on hover/press without changing avatar UI |
| Shorts tokens | Token window 5 + fill-ahead 12 | **KEEP** |

### 2.4 Cache (React Query)

| Key | Value | vs “5 min cache” ask |
|---|---|---|
| `frequentlyChangingStaleTime` | **60 s** | Social default — this setting can refetch on back-navigation after 60 seconds |
| `standardStaleTime` | **5 min** | Matches ask for many feed/config keys |
| Profile core | **5 min** | **KEEP** |
| `defaultGcTime` | **30 min** | **KEEP** |
| Feed max pages | **20** in memory; persistence capped separately | **KEEP** |
| Persisted client | localStorage via query client | **KEEP** |

**Verdict:** Profile **KEEP**; feed interactions often **60 s** → **FIX** toward 3–5 min for back-navigation paint without redesign (data policy only).

### 2.5 Optimistic UI

| Action | Current | Verdict |
|---|---|---|
| Like / save / repost | Optimistic toggles (`useToggleStamp` / save / repost) | **KEEP** |
| Follow / accompany | Optimistic | **KEEP** |
| Comments | Optimistic insert | **KEEP** |
| Chat send | Optimistic rows | **KEEP** |

### 2.6 Virtual list

| Current | High-traffic feed baseline | Verdict |
|---|---|---|---|
| Not `@tanstack/virtual` fixed-row list | Windowed list | — |
| `ViewportFeedItem`: IntersectionObserver, `rootMargin: 800px`, unmount off-screen, height placeholder ~440 | Similar intent | **KEEP MINE** — strong; refine estimate accuracy if CLS appears (**FIX** only if measured CLS regresses) |
| Cap 20 feed pages | Infinite scroll with recycling | **KEEP** |

### 2.7 Skeletons vs spinners

| Area | Pattern | Verdict |
|---|---|---|
| Home feed | `FeedListSkeleton` / `PostSkeleton` — **no Loader2 in main column** | **KEEP MINE — BETTER** |
| Profile | `ProfilePageSkeleton` | **KEEP** |
| Notifications / Search / Messages lists | Skeletons | **KEEP** |
| Stories strip | Skeleton cards | **KEEP** |
| Shorts paging / token wait | Spinner in places | **FIX** — poster skeleton / last-frame hold instead of ring where possible |
| Action buttons (join, send, upload) | `Loader2` on **113** `.tsx` files | **KEEP** for micro-actions; **FIX** full-page / list loads that still spin |

### 2.8 Web Vitals (Lighthouse 12.2.1, production, **logged-out**, headless)

| Route | Perf score | LCP | CLS | FCP | TTFB (doc) | TBT | INP |
|---|---|---|---|---|---|---|---|
| `/` (home marketing) | **0.61** | **9.6 s** | **0** | 4.8 s | ~210 ms | 130 ms | n/a |
| `/auth` | **0.63** | **6.8 s** | 0.013 | 5.5 s | ~210 ms | 0 ms | n/a |
| `/shorts` (auth-gated shell in this run) | **0.63** | **6.9 s** | 0.001 | 5.5 s | ~90 ms | 40 ms | n/a |

**Interpretation**

- TTFB is fine; **LCP is the problem** (hero collage / JS weight / fonts on cold logged-out).
- CLS is already within the intended stability range (**KEEP**).
- **Signed-in feed / profile / shorts player were not Lighthouse-measurable without session** — treat LCP on authenticated surfaces as **unknown / assume media-bound**; Phase 1 must re-measure after login.

**Verdict:** Marketing LCP **FIX**; CLS **KEEP**; authenticated media path **FIX** by design of delivery (not by redesign).

---

## 3. NAVIGATION & ANIMATION AUDIT

| Transition | Current | Duration / easing | Common baseline | Verdict |
|---|---|---|---|---|
| Shared motion kit | `src/lib/motion.ts` | fast **180ms**, normal **300ms**, slow **520ms**; ease `cubic-bezier(0.16, 1, 0.3, 1)`; springs page/card/panel/control | ~200–300ms ease-out / spring | **KEEP** (≤400ms; not linear) |
| Feed → Profile | Opacity fade `0.18s` ease `[0.25,0.1,0.25,1]`; `data-motion="off"` (no route spring) | Calm | Instant feel + optional shared avatar | Visual calm **KEEP**; optional shared element **FIX** (perf/UX logic only) |
| Feed → Post detail | Route / lightbox patterns; options sheet spring **28/320** | Sheet ~instant settle | Sheet or push | **KEEP** sheets |
| Feed → Comments | **Bottom sheet** portal (`CommentSection`), not a new page | Spring 28/320 | Bottom sheet | **KEEP MINE** |
| Tab switching | BottomNav persistent pill; width spring; page swap | Spring + `duration-300` on header hide | Persistent tab bar | **KEEP MINE — BETTER** (collapsible glass pill vs always-full-width tab bar) |
| Shared element photo→detail | **Absent** (only `layoutId` on auth switch pill) | — | Common on photo feeds | **FIX** optional, same crop/radius |
| Haptic on like | **No** — vibrate only on BottomNav arm/tap (`8ms` / `15ms`) | — | Light haptic on like | **FIX** — `navigator.vibrate(10)` on like success only; no visual change |
| Tab bar persistence | Present on main app; **hidden on Shorts full-bleed** | — | Often hidden in Reels | **KEEP MINE** |

---

## 4. AESTHETIC AUDIT (COMPARE, DON’T REPLACE)

| Area | Current | Common baseline | Verdict | Fix proposal without changing design |
|---|---|---|---|---|
| Pure black canvas + flat cards | Ultra-dark `#000` / `#0a0a0b`, light border | Lighter gray surfaces, heavier chrome | **KEEP MINE — BETTER FOR DARK IMMERSION** — deeper immersion, less visual noise | None |
| Inter role scale + a11y multipliers | Explicit 12–28 roles | System / product fonts, limited user scale | **KEEP MINE — BETTER** | None |
| Card radius 14px | Soft, consistent | ~8–12px mixed | **KEEP MINE** (equal / preferred brand) | None |
| Header 32px content band | Slim logo bar | Taller, busier | **KEEP MINE — BETTER** — more content above the fold | None |
| Collapsible BottomNav pill | Glass pill, haptic, spring | Full-width tab bar always | **KEEP MINE — BETTER** | None |
| Stories colored band | Look-specific solid band | Neutral tray | **KEEP MINE** | None |
| Four looks (incl. Pink / Mono) | First-class | Limited | **KEEP MINE — BETTER** | None |
| Error red only for errors | Locked token rule | Mixed red accents | **KEEP MINE — BETTER** | None |
| Feed skeleton-first | Post skeletons | Mix of shimmer / spin | **KEEP MINE — BETTER** | None |
| Image delivery (full stored bytes) | Up to ~0.9–1.6MB WebP after upload; no view-time resize | Multi-CDN sizes | **FIX** | CDN/R2 variants + srcset; **same on-screen size** |
| No BlurHash | Empty → pop-in | Soft placeholder | **FIX** | Blur under identical crop/radius |
| Shorts progressive MP4 only | Good caps; no ABR | ABR ladder | **FIX** (backend/player) | Optional HLS later; keep UI |
| Avatar→profile prefetch | Missing | Common | **FIX** | Prefetch on hover/press |
| Feed stale often 60s | May refetch on back | Longer warm cache | **FIX** | Raise social feed stale toward 5 min |
| Like haptic | Missing | Present | **FIX** | Vibrate only |
| Shared element open | Missing | Present on photos | **FIX** (optional) | Motion only; same pixels |
| Some list/action spinners | 113 files with Loader2 | Prefer shimmer for lists | **FIX** where a list still spins | Swap list spins → existing Skeleton components |
| Marketing LCP 9.6s | Heavy hero collage | Faster LCP | **FIX** | Compress/ defer hero layers; preload LCP image — **do not redesign collage** |
| CLS ~0 | Stable | Stable | **KEEP** | None |

---

## 5. MASTER TABLE

| Area | Current | Common baseline | Verdict | Fix proposal without changing design |
|---|---|---|---|---|
| Font family / sizes / weights / leading | Inter tokens 12–28 | System/product | **KEEP MINE** | — |
| Card padding / gap / radius | 14px pad, 14px radius, 4–16 gutter | Similar / busier | **KEEP MINE** | — |
| Header / Tab Bar / colors / logo | Slim black bar; pill nav; `#1D9BF0` | Denser chrome | **KEEP MINE — BETTER** | — |
| Image CDN transforms | None at read time | Yes | **FIX** | `width` / `quality` / `format` + 3 upload renditions |
| BlurHash | None | Yes | **FIX** | Generate on upload; paint under same crop |
| Video streaming | Progressive MP4 + smart window | ABR | **FIX** | Keep UI; add ABR or stronger next-byte prefetch |
| Prefetch profile | No avatar hover | Yes | **FIX** | Hover/long-press prefetch |
| RQ cache | 60s–5min mix | Warm back-stack | **FIX** / **KEEP** | Align feed back-nav to ~5 min |
| Optimistic like/follow | Yes | Yes | **KEEP** | — |
| Virtual / viewport window | `ViewportFeedItem` | Virtual list | **KEEP MINE** | Tune estimates if needed |
| Skeletons | Feed/profile strong | Strong | **KEEP** (+ **FIX** residual spinners) | Skeleton over Loader2 for lists |
| LCP (logged-out home) | 9.6s | ≪2.5s target | **FIX** | Media/weight only |
| CLS | ~0 | ~0 | **KEEP** | — |
| Comments UX | Bottom sheet spring | Sheet | **KEEP MINE** | — |
| Tab bar | Persistent pill / hide on Shorts | Persistent / hide on Reels | **KEEP MINE** | — |
| Shared element | No | Yes | **FIX** | Optional motion |
| Haptic like | No | Yes | **FIX** | vibrate on like |

---

## 6. PHASE 1 PREVIEW (DO NOT START UNTIL `APPROVED`)

Order after approval — **loading only**, design untouched:

1. **Images:** delivery variants (thumb 150 / medium 800 / display) + AVIF→WebP→JPEG; BlurHash under existing crops.
2. **Cache:** feed back-navigation stale ≈ 5 min; profile already 5 min.
3. **Prefetch:** avatar hover/press → profile bundle.
4. **Shorts:** keep mount window; improve next-clip readiness without UI change.
5. **Motion micro:** like haptic; optional shared-element open.
6. **Re-measure:** Lighthouse signed-in `/`, `/profile/:id`, `/shorts` with session.

---

## 7. STOP

**Phase 0 complete.**  
Reply **`APPROVED`** to authorize Phase 1 performance work.  
Until then: **no code changes to loading, media, or animation.**
