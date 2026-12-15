# PROOF_CAROUSEL_SHORTS — stable rail + infinite Shorts queue

**Date:** 2026-12-15 (Europe/Lisbon)  
**Branch:** `cursor/feed-carousel-fix-e6ab`  
**Design unchanged:** ViralShortsRow card size/spacing/thumbnail/title/header; Shorts player chrome unchanged — logic only.

## Fixes (this tip = #690 locks + residual hardening)

| Bug | Fix |
|---|---|
| **A flicker** | `createShortsPin` + `shorts_carousel:home`; Feed keys `type:id`; `ViewportFeedItem` retain; no `empty:hidden` on strip. **Residual:** freeze never shrinks/empties after paint (near-full page seed still updates); session freeze (`homeShortsRailFreeze`) survives remount within a generation; never `return null` after paint; reset freeze only on `adoptFreshHead` / PTR. |
| **B stuck queue** | `useShortsQueue` / `createChainedShortsLoader` (seed → viral → for_you → browse). Prefetch ≤3 from end; `recycleWhenEmpty={false}`. **Residual:** soft-retry chain once when all sources empty before ending the swipe. |

## Automated (logic of Tests A–D)

```bash
npx vitest run \
  src/lib/proofCarouselShorts.test.ts \
  src/lib/shortsFeedOrder.test.ts \
  src/lib/homeShortsRailFreeze.test.ts \
  src/lib/discovery/compose.test.ts \
  src/lib/shortsGlobalQueue.test.ts \
  src/lib/feedCarouselStableLock.test.ts \
  src/components/shorts/ShortsFeedGlobalQueue.test.tsx \
  src/components/ViewportFeedItem.retain.test.tsx
```

| Gate | Proves |
|---|---|
| `proofCarouselShorts.test.ts` | **A** pin index; **B** freeze+memo; **C** ≥20 ids past rail; **D** prefetch ≤3 |
| `shortsFeedOrder.test.ts` | Solid paint locks same videos; thin may grow once; empty keeps freeze |
| `homeShortsRailFreeze.test.ts` | Remount within generation keeps posters; reset on new generation |
| `shortsGlobalQueue.test.ts` | Chain + soft retry once |
| `feedCarouselStableLock.test.ts` | Wire: retain, session freeze, Feed generation prop |

## Manual Tests A–D (device)

### Test A — Scroll feed 60s, carousel disappear count = 0
### Test B — Scroll down 50 / back up — same position + same videos
### Test C — Open from carousel, swipe 20 — 20 distinct ids
### Test D — Near end, swipe once more — next page loads (soft retry if first chain empty)

**Automated status:** run the vitest command above on this tip — must be green before merge.
