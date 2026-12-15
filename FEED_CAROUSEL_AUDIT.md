# FEED_CAROUSEL_AUDIT — Shorts carousel flicker + player stuck queue

**Date:** 2026-12-15 (Europe/Lisbon)  
**Tip audited:** `origin/main` @ `1e195c1c` (also live Pages Production tip at audit time)  
**Scope:** Phase 0 only — **no product code changes in this step**. STOP after this file.

## Executive verdict

| Bug (as reported) | Status on this tip |
|---|---|
| **A — carousel appears then disappears while scrolling** | **Partially mitigated** by #690 (`c8fd9f77`). Classic causes (index keys, replace-on-paginate, moving `viral-shorts-row` splice, `empty:hidden`, unfreeze on off-screen unmount) are locked. **Residual paths can still make the strip vanish or re-appear** (see § Residual A). |
| **B — swipe stuck on carousel’s local videos** | **Mitigated in code** by #690: Feed opens `useShortsQueue` → seed → viral → for_you → browse, prefetch ≤3 from end, `recycleWhenEmpty=false`. **Not** `loadPage={fetchViralShorts}` alone. If production still feels stuck, verify the session is on this tip and that chained APIs return fresh ids (see § Residual B). |

**Prior audit in this repo (2026-12-10) described pre-#690 bugs** (`viral-shorts-row`, `loadViralPage`, `empty:hidden`). That text is **obsolete**. This document supersedes it for the current tip.

**Design locked for any later Phase 1–2:** do **not** change carousel card size, spacing, thumbnail, title, font, distances, header, or Shorts player UI — logic only.

---

## 1. Feed list / keys

**Not FlatList / not RN VirtualList.** Home is a web React column: `lappedItems.map(...)` → `ViewportFeedItem`.

| Question | Finding |
|---|---|
| List mechanism | `src/components/Feed.tsx` ~813–971 |
| Outer React key | `lapKey(\`${item.type}:${item.id}\`, lap)` — **stable `type:id`**, not index (`Feed.tsx` ~969) |
| Shorts slot id | `SHORTS_CAROUSEL_ID = 'shorts_carousel:home'` (`compose.ts` ~74–75) → React key `viral_shorts:shorts_carousel:home` |
| Index as key? | **No** on feed rows. Index keys only for loading skeletons inside `ViralShortsRow` (`skeleton-${i}`) |

```969:970:src/components/Feed.tsx
                  return <ViewportFeedItem key={lapKey(`${item.type}:${item.id}`, lap)} initial={priority}
                    retain={item.type === 'ad' || item.type === 'viral_shorts'}
```

```38:41:src/lib/feedLaps.ts
export function lapKey(id: string, lap: number): string {
  return lap === 0 ? id : `${id}~lap${lap}`;
}
```

**Phase 0 answer to “if keyExtractor is index, that’s the bug”:** **Not the bug on this tip.** Keys are already `type:id`.

`ViewportFeedItem` still unmounts far-away children **unless** `retain` — Shorts strip and ads set `retain={true}` so freeze state survives scroll-away (~967–970).

---

## 2. Feed fetching — append vs replace

| Path | Location | Behavior |
|---|---|---|
| Pagination / `loadMore` | `useHomeFeed` → infinite query + `reconcileFeedView` | **APPEND** when `generation === state.generation` (`homeFeed.ts` `appendPage`) |
| Same page rewrite | `homeFeed.ts` ~222–237 | Replace a page copy only when items match; else append |
| Fresh head / pull-to-refresh / “new posts” pill | `useHomeFeed` `adoptFreshHead` | **REPLACE** `pages: [fresh]` — new `generation` → discovery planners + `shortsPin` **reset** |
| Head check while scrolled | `checkHead` → `setPendingHead` | Does **not** replace shown list until reader adopts |
| Scroll-to-top | “New posts” pill path | May `scrollTo({ top: 0 })` — **not** on normal pagination |

**Phase 0 answer:** Scrolling does **not** `setFeed(newData)` replacing the whole list. Replace happens on **explicit refresh / adopted new head**, which also rebuilds `shortsPin` (`useDiscoveryMix` generationKey).

There is **no** dedicated Zustand/Redux feed store; React Query (`FEED_QUERY_KEY`) + `reconcileFeedView` hold pages. That already appends within a generation.

---

## 3. Shorts carousel injection (blend)

| Question | Finding |
|---|---|
| Where | `composeDiscoveryMix` in `src/lib/discovery/compose.ts`; wired from `Feed.tsx` via `useDiscoveryMix` → `shortsPin: mix.shortsPin` |
| Every N posts? | **No hard “every 6”.** Planner `blockAt` may choose `shorts` once; fallback inserts if planner never did |
| Stable id? | **Yes:** `shorts_carousel:home` (singleton) |
| Position lock? | **Yes within a generation:** `createShortsPin()` locks stream index on first place; later recomposes force-insert at pin (`insertShortsAfterStreamIndex`) |
| Generation change? | New `feed.generation` → new `shortsPin` → strip may land at a **new** index (expected on PTR / adopt head) |

```62:90:src/lib/discovery/compose.ts
export function createShortsPin(): ShortsPin { /* lock once */ }
export const SHORTS_CAROUSEL_ID = 'shorts_carousel:home';
```

```216:279:src/lib/discovery/compose.ts
  const pin = options.shortsPin;
  const pinnedAt = pin?.get();
  // … lock + force insert at pinnedAt; planner shorts → pin.lock(index)
```

```195:217:src/hooks/useDiscoveryMix.ts
  // Keyed on feed GENERATION — appended page never rebuilds planners/pin
  if (!plannersRef.current || plannersRef.current.key !== generationKey) {
    plannersRef.current = { /* … */ shortsPin: createShortsPin() };
  }
```

Automated lock: `src/lib/proofCarouselShorts.test.ts` — page-2 append keeps `shorts_carousel:home` at the same list index.

**Phase 0 answer:** Injection is **ID-stable + pin-locked per generation**, not a moving end-splice each pagination. Remaining risk is **generation reset** and **child returning null** (next section), not “every 6 posts” arithmetic.

---

## 4. Seen / block filter timing

| Filter | Location | When | Removes on-screen strip after paint? |
|---|---|---|---|
| Worker `filterSeenCandidates` / blend | `worker/feed/seenFilter.ts`, assemble | **Before** client paint | N/A (never sent) |
| Session + known story blocks | `ViralShortsRow.tsx` `useMemo` ~137–148 | Client, before draw | Soft-filter posters; **`freezeViralShortsRail`** keeps last non-empty rail if filter empties |
| Opened-id exclude | `openedRef` → next `loadViralShortsRow` | **Next fetch only** | Does not splice already-drawn posters |
| `return null` when empty | `ViralShortsRow.tsx` ~212 | After paint if never froze | **YES** — collapses slot height (Reveal has no `empty:hidden`, but null child → 0 height) |
| Parent `empty:hidden` on Shorts | Removed for `viral_shorts` (`Feed.tsx` ~920–923) | — | Was a BUG A amplifier; **fixed** |
| Player `seenIdsRef` | `ShortsFeed` | Modal only | Appends only; dwell does **not** splice queue (dismiss only) |

```134:148:src/components/shorts/ViralShortsRow.tsx
  // Once this generation has painted posters, never collapse …
  const frozenRailRef = useRef<ShortFeedItem[] | null>(null);
  const shorts = useMemo(() => {
    // filter → order → freezeViralShortsRail
  }, [fetchedShorts, sessionBlocked, knownBlocked]);
```

```210:212:src/components/shorts/ViralShortsRow.tsx
  if (!enabled || (!isLoading && shorts.length === 0)) return null;
```

```69:80:src/lib/shortsFeedOrder.ts
export function freezeViralShortsRail(...) {
  if (ordered.length > 0) return { rail: snapshot, nextFrozen: snapshot }; // updates freeze
  if (previousFrozen?.length) return { rail: previousFrozen, nextFrozen: previousFrozen };
  return { rail: [], nextFrozen: … };
}
```

**Phase 0 answer:** Aggregator/worker seen-filter is **before** render (correct). Client block filter is **before** paint but used to collapse the strip; freeze mitigates **after first non-empty paint**. **Still unsafe:** empty answer **before** freeze latches → `return null` → disappear after skeleton.

---

## 5. Shorts player — where `videos` / queue come from

There is no `ShortsPlayer.tsx` by that name. Home opens `ShortViewerModal` → `ShortsFeed`.

| Question | Finding |
|---|---|
| Open from carousel | `ViralShortsRow` `onSelect(short, token, shorts)` → Feed `selectedShortRail` |
| Queue contract | `useShortsQueue({ selected, rail })` → `initialItems` + `createChainedShortsLoader` |
| Global store? | **Not Zustand.** Shared module + hook; live list lives in `ShortsFeed` `useState` |
| Chain | seed (rail) → `fetchViralShorts` → `fetchForYouFeed` → `fetchBrowseFeed` |
| `GET /api/shorts?cursor=`? | **Does not exist.** Viral uses exclude list; for_you/browse use `before` / RPC |
| Stuck on rail only? | **Code path no longer stops at rail** — continues chain; `recycleWhenEmpty={false}` |

```542:545:src/components/Feed.tsx
  const shortsQueue = useShortsQueue({ selected: selectedShort, rail: selectedShortRail });
```

```1267:1278:src/components/Feed.tsx
        <ShortViewerModal
          loadPage={shortsQueue.loadPage}
          recycleWhenEmpty={shortsQueue.recycleWhenEmpty}
          initialItems={shortsQueue.initialItems}
          …
```

```34:65:src/lib/shortsGlobalQueue.ts
// seed drain → fetchViralShorts → fetchForYouFeed → fetchBrowseFeed
```

Same hook on Profile / Search browse; `/shorts/:id` deep link uses `createChainedShortsLoader()` on ShortsPage.

---

## 6. Pagination near end of player

| Question | Finding |
|---|---|
| Prefetch | `activeShortIndex >= items.length - 3` → `loadMore` (`ShortsFeed.tsx` ~717–718) |
| Append | `setItems((current) => [...current, ...fresh])` — never replace |
| Empty chain | With `recycleWhenEmpty=false`, marks `exhausted` after chain returns nothing — **does not** re-loop the 5–10 rail ids |
| Preload media | `mountBehind=1`, `mountAhead=2`, `preloadAhead=2` (`shortsConfig` / ShortsFeed) |
| Dwell / seen | `meaningfulViewMs=2000`; records engagement; **does not** remove from current queue |
| Dedupe | `dedupeById` + `seenIdsRef` exclude for **future** pages |

---

## Residual A — why flicker can still be reported on this tip

1. **Skeleton → empty → `return null`:** If aggregator seed / viral fill yields `[]` before freeze latches, the strip paints skeletons then collapses (`ViralShortsRow` ~212). Scrolling + `seedHomeStrips` rewrite / refetch can repeat the cycle if the row remounts.
2. **Remount clears `frozenRailRef`:** If `viral_shorts` briefly leaves `visibleItems` (generation change, empty stream edge) then returns, a **new** `ViralShortsRow` instance has no freeze → skeleton/null again. Looks like “appears many times until one sticks.”
3. **Generation adopt / PTR:** New `shortsPin` → strip moves to a new index; old position empty → feels like disappear while scrolling (allowed only on refresh per product rule — still surprising mid-session if `checkHead` adopts at top).
4. **`freezeViralShortsRail` updates on every non-empty ordered set:** A late `seedHomeStrips` with a **different** non-empty id set replaces posters under the same slot (not height collapse, but visible thrash).
5. **Other discovery carousels** (people / communities / places / events) still use `empty:hidden` — easy to confuse with Shorts if not inspecting `type === 'viral_shorts'`.

## Residual B — why swipe can still feel stuck

1. **Chained sources return overlapping / thin catalogues** → after rail, viral/fyp/browse may add few new ids; with `recycleWhenEmpty=false` the stream **stops** rather than looping — can feel like “only carousel videos” if continuation fails silently.
2. **Auth / RPC failure** in `loadMore` does not clear the rail seed; user keeps swiping the same seeded posters until exhausted.
3. **Ctrl/meta open** of the poster `Link` goes to `/shorts/:id` (deep-link chain) — primary click uses modal + queue; mixed gestures can confuse testing.
4. Confirm the device is not on a **cached older Pages build** without #690 (this audit’s Production tip includes #690).

---

## Phase 1–2 mapping (do not implement until approved)

| Required fix | Already on tip? | Residual work if still repro |
|---|---|---|
| Stable keys `type:id` | **Yes** | — |
| Append-only feed pages | **Yes** (RQ) | Optional: never rebuild `shortsPin` except explicit PTR |
| `shorts_carousel:{batch}` + lock | **Yes** (`:home` + pin) | Harden: never drop `viral_shorts` from `visibleItems` mid-generation |
| Filter without removing on-screen | **Mostly** (freeze) | Never `return null` after first mount; keep shell/skeleton |
| `React.memo` + retain | **Yes** | — |
| Global queue chain | **Yes** (`useShortsQueue`) | Telemetry when chain returns empty; fail soft with retry not exhaust |
| Prefetch ≤3 / preload ±2/1 | **Yes** | — |
| Dedupe / dwell no splice | **Yes** | — |
| Same queue all entry points | **Yes** | — |

---

## Evidence already in repo (do not treat as new Phase 3 until re-run after any new fix)

- `PROOF_CAROUSEL_SHORTS.md` (2026-12-10) — automated gates for A–D  
- `src/lib/proofCarouselShorts.test.ts`, `feedCarouselStableLock.test.ts`, `shortsGlobalQueue.test.ts`, `ShortsFeedGlobalQueue.test.tsx`, `ViewportFeedItem.retain.test.tsx`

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

---

## STOP

Phase 0 complete. **No Phase 1 / Phase 2 code in this step.** Await approval before residual hardening (never-null strip shell; pin survives non-PTR head churn; queue empty-chain telemetry / retry).
