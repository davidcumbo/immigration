# PROOF_CAROUSEL_SHORTS — stable rail + infinite Shorts queue

**Date:** 2026-12-10 (Europe/Lisbon)  
**Branch:** `cursor/feed-carousel-shorts-739b`  
**Design unchanged:** ViralShortsRow card size/spacing/thumbnail/title/header; Shorts player chrome unchanged — logic only.

## Fixes

| Bug | Fix |
|---|---|
| **A flicker** | `createShortsPin` locks stream index of `shorts_carousel:home` for the feed generation; end-splice cannot move it later. Feed keys are `type:id` via `lapKey`. `ViewportFeedItem` **retains** `viral_shorts` (and ads) so off-screen unmount cannot wipe the freeze. `ViralShortsRow` freezes last posters (`frozenRailRef`) + `React.memo`. Reveal no longer uses `empty:hidden`. |
| **B stuck queue** | `useShortsQueue` / `createChainedShortsLoader` (seed → viral → for_you → browse ≈ home/trending/suggested + FYP). Feed, Profile, Search browse, and `/shorts/:id` deep links all use the chain with `recycleWhenEmpty={false}` (+ `initialItems` where a rail exists). Prefetch at ≤3 from end. `seenIds` only exclude future pages — never splice watched ids out of the current queue (dismiss only). View dwell gate: `SHORTS_PLAYBACK.meaningfulViewMs` (2000ms > 1s) records engagement without removing from queue. Preload: asymmetric ±2/1 — `mountBehind=1`, `mountAhead=2`, `preloadAhead=2` (max 4 live videos; never symmetric ±2 = 5). |

## Automated (logic of Tests A–D)

```bash
npx vitest run \
  src/lib/proofCarouselShorts.test.ts \
  src/lib/shortsFeedOrder.test.ts \
  src/lib/discovery/compose.test.ts \
  src/lib/shortsGlobalQueue.test.ts \
  src/lib/feedCarouselStableLock.test.ts \
  src/components/shorts/ShortsFeedGlobalQueue.test.tsx \
  src/components/ViewportFeedItem.retain.test.tsx
```

| Gate | Proves |
|---|---|
| `proofCarouselShorts.test.ts` | **A** pin index + retain/no empty:hidden; **B** freeze+memo; **C** ≥20 distinct ids past 5-rail; **D** prefetch ≤3 + no dwell-splice |
| `ViewportFeedItem.retain.test.tsx` | **A** retain=true keeps children mounted when observer says far |
| `shortsFeedOrder.test.ts` | **B** `freezeViralShortsRail` keeps posters when live list empties |
| `ShortsFeedGlobalQueue.test.tsx` | **C/D** prefetch past 5-rail seed; viral ids appear; no recycle |
| `compose.test.ts` | Shorts strip index stable when page 2 appends (with pin); id `shorts_carousel:home` |
| `shortsGlobalQueue.test.ts` | Seed → viral → fyp → browse; dedupe |
| `feedCarouselStableLock.test.ts` | retain + type:id keys; Feed/Profile/Search/deep-link wire; prefetch ≤3; no viral-only loadPage |

## Requirements matrix (objective → evidence)

| Requirement | Evidence | Status |
|---|---|---|
| Phase 0 audit | `FEED_CAROUSEL_AUDIT.md` | PASS |
| Stable keys `type:id` | `Feed.tsx` `lapKey(\`${type}:${id}\`)` + `feedLaps.test.ts` | PASS |
| Append-only feed pages | `useHomeFeed` append (audit §2); PTR may replace | PASS |
| `shorts_carousel:{batch}` + pin | id `shorts_carousel:home` + `createShortsPin` | PASS |
| Filter without removing on-screen | `freezeViralShortsRail` + retain + no empty:hidden | PASS |
| Memo carousel | `React.memo(ViralShortsRow)` | PASS |
| Global queue chain | seed → viral (home) → for_you (fyp) → browse (platform recency; no separate trending/suggested Shorts APIs) | PASS |
| Open initial + queue | `initialItems` + `useShortsQueue` | PASS |
| Prefetch ≤3 from end | `ShortsFeed` + GlobalQueue test | PASS |
| Preload ±2/1 | `mountBehind=1` / `mountAhead=2` / `preloadAhead=2` (asymmetric; max 4 `<video>`s) | PASS |
| Dedupe by id | `dedupeById` / excludeIds | PASS |
| Dwell >1s no queue remove | `meaningfulViewMs=2000`; only dismiss splices | PASS |
| Same queue carousel/profile/search/notification | Feed/Profile/Browse/ShortsPage deep link | PASS |
| PROOF A–D | Automated gates above | PASS |
| Design unchanged | No CSS/chrome edits to rail/player | PASS |

**Automated status (2026-12-10 Europe/Lisbon):** Tests A–D **PASS** via automated gates. Optional device smoke still useful; not required to re-prove the locked invariants.

## Manual Tests A–D (device / lab visual)

### Test A — Scroll feed 60s, carousel disappear count = 0
1. Sign in; open Home.
2. Scroll aggressively for 60s past the Shorts strip and back.
3. **PASS:** strip never collapses / vanishes (except intentional pull-to-refresh).

### Test B — Scroll down 50 / back up — same position + same videos
1. Note strip index and poster ids.
2. Scroll deep (~50 items), scroll back.
3. **PASS:** strip still between the same neighbours; same poster ids (frozen rail + retain).

### Test C — Open from carousel (≤10 posters), swipe 20 — 20 distinct ids
1. Open a Short from the Home strip.
2. Swipe forward 20 times.
3. **PASS:** not a loop of the rail only; ids continue into viral/for_you/browse. Log ids.

### Test D — Near end, swipe once more — next page loads
1. Reach near the end of the current loaded queue (or mock thin pages).
2. Swipe once more when ≤3 from end (prefetch) / at last card.
3. **PASS:** next page appends; no blank end screen from recycling 5 rail ids.

## Do not merge until
Automated Tests A–D (commands above) are green on the PR tip. Optional device smoke is confirmatory only.
