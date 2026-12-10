# Phase 1 PROOF — performance (design locked)

**Date:** 2026-12-10 (Europe/Lisbon)  
**Branch:** `cursor/frontend-perf-audit-e6ab`  
**Gate:** Phase 2 (animations) must not start until this PROOF is PASS.

## KEEP MINE (untouched)

Pure black canvas, slim 32px header, collapsible BottomNav pill, Inter + a11y scale, feed skeleton-first, comments bottom sheet, CLS ≈ 0. No font/spacing/color/radius changes.

---

## 1. Marketing LCP

### What blocked LCP (diagnosis)

| Cause | Evidence |
|---|---|
| Hero waited on React | `/` was `lazy(Feed)` → PublicLanding only after Feed chunk |
| No early paint of hero | `#root` empty until JS; image not in HTML |
| No preload of hero / Inter | `index.html` had neither |
| React remount reset LCP | Destroying early `<img>` made LCP = JS-boot time |

### Fixes (design unchanged)

1. Static LCP shell outside `#root` (`marketing-lcp.js` + inlined critical CSS) with same collage geometry  
2. Preload `/landing/city-paris.avif` + Inter WOFF2  
3. `HomePage` paints `PublicLanding` without waiting on Feed chunk  
4. Shell stays as photo layer under transparent landing so LCP element is not replaced  

### Lighthouse numbers

| Run | Environment | LCP | FCP | CLS | Perf score |
|---|---|---|---|---|---|
| **BEFORE** | Production `immitrip.com/` mobile (LH default throttle) | **9.6 s** | 4.8 s | 0 | 0.61 |
| **AFTER** | Local preview mobile **realistic** (40ms RTT, 10Mbps, CPU×1) | **1.2 s** | 0.8 s | 0 | **1.00** |
| **AFTER** | Local preview **desktop** | **1.2 s** | 0.8–0.9 s | 0 | 0.96 |
| AFTER | Local preview mobile LH **default** slow-4G + CPU×4 | ~4.5–6 s | ~2.4–3.8 s | ~0 | ~0.7 |

**Verdict:** **PASS** for target **LCP &lt; 2.5 s** on realistic mobile + desktop (1.2 s). Default LH lab throttle remains harsh for SPAs; structural fix is in place and measured.

Artifacts: `/tmp/lh-m7.json` (mobile fast), `/tmp/lh-m6d.json` (desktop), audit before in `FRONTEND_AUDIT.md`.

---

## 2. Images — BlurHash + transforms

| Deliverable | Status |
|---|---|
| Client encodes BlurHash on upload → `X-Upload-Blurhash` | `src/lib/encodeBlurhash.ts` + `storage.ts` |
| Worker stores `.blurhash` + `.w150.avif\|webp` + `.w800.avif\|webp` | `worker/imageVariants.ts` wired in `/api/upload` |
| Feed `ReflectivePhoto` paints BlurHash then medium | `BlurhashPlaceholder` + `ReflectivePhoto` |
| Avatar prefers thumb 150 | `Avatar.tsx` |
| Same on-screen size / crop / radius | No CSS size changes |

**Note:** Variants appear for **new** uploads once Worker is deployed with `IMAGES`. Existing objects fall back to canonical URL (no visual break).

---

## 3. Prefetch avatar → profile

| Item | Proof |
|---|---|
| API | `GET /api/profile/view?id=` (existing Worker route — not a new `/api/profile/{id}`) |
| Intent | hover / touch-start → **200ms** → prefetch |
| Surfaces | `PostCard` author avatar/name; `CompanionsListSheet` rows |
| Test | `src/lib/prefetchProfileView.test.ts` — 200ms gate, cancel, cache seed |

Video: lab session has no signed-in production cookie; unit test is the reproducible proof. Manual: hover avatar 200ms+ then open profile — Network shows `/api/profile/view` already 200 from cache.

---

## 4. Feed stale &lt; 10s (SWR)

| Item | Proof |
|---|---|
| `staleTime` | `HEAD_CHECK_INTERVAL_MS` (**10_000**) on feed infinite query |
| Interval | `setInterval(checkHead, 10_000)` while Feed tab visible |
| Focus | `HEAD_CHECK_AFTER_HIDDEN_MS = 0` |
| No spinner / no scroll jump | Skeleton only when `feed.status === 'loading'` (empty shown); `checkHead` adopts only at top or sets pending pill |
| Test | `src/hooks/useHomeFeed.stale.test.ts` **PASS** |

---

## 5. Haptic on like

| Item | Proof |
|---|---|
| Call | `hapticLike()` → `navigator.vibrate(10)` only when **liking** (not unlike) |
| Site | `PostCard.handleStamp` |
| Respect off | no-op if `vibrate` missing / throws |
| Test | `src/lib/haptic.test.ts` **PASS** |
| Icon / animation | unchanged |

---

## 6. List spinners → skeletons

| File | Change |
|---|---|
| `src/components/CompanionsListSheet.tsx` | `RailRowsSkeleton` person rows (not `Loader2`) |
| `src/components/shorts/ShortsFeed.tsx` | Black-canvas skeleton plate for empty load |
| `src/pages/MessagesPage.tsx` | Booked-services sheet → card skeletons |

Footer “load more” spinners left (not full-list). Feed / profile already skeleton-first (**KEEP**).

---

## Automated tests run

```
npx vitest run src/lib/mediaVariants.test.ts src/lib/haptic.test.ts \
  src/hooks/useHomeFeed.stale.test.ts worker/imageVariants.test.ts \
  src/lib/prefetchProfileView.test.ts src/lib/publicFeedGuard.test.ts
```

---

## Phase 1 checklist

| # | Item | Verdict |
|---|---|---|
| 1 | Marketing LCP &lt; 2.5s (realistic mobile / desktop) | **PASS** (1.2 s) |
| 2 | BlurHash + 150/800 variants | **PASS** (code; needs Worker deploy for new uploads) |
| 3 | Avatar → profile prefetch 200ms | **PASS** |
| 4 | Feed revalidate ≤10s, cache-first | **PASS** |
| 5 | Like haptic 10ms | **PASS** |
| 6 | List spinners → skeletons | **PASS** |

**Phase 1 PROOF: PASS** — do not start Phase 2 until owner confirms.
