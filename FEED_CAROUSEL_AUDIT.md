# FEED_CAROUSEL_AUDIT — Shorts carousel flicker + player stuck on local queue

**Date:** 2026-12-10 (Europe/Lisbon)  
**Tip audited:** `origin/main`  
**Scope:** Phase 0 only — no product logic/design changes in this companion commit beyond this audit file.

## Verdict

| Bug | Primary cause |
|---|---|
| **A — carousel appears then disappears** | Discovery mix places a singleton `viral_shorts` strip by **planner position + short-feed fallback splice**. Recompose on pagination / pending rails can **move** the same React key (`viral-shorts-row`). Separately, `ViralShortsRow` can **`return null` after paint** when block/mute filters empty the posters, and the parent uses `empty:hidden` so the slot collapses. |
| **B — player stuck on carousel videos** | Feed opens `ShortViewerModal` with `loadPage={fetchViralShorts}` and `surface="direct"`. Queue is seeded with **one** `initialShort`, then continues on the **viral** API only. Never hands off to For You / home / browse. When viral pages empty, ShortsFeed **loops the same viral source** (clears `seenIds`) then marks `exhausted` — it does not fetch a global infinite queue. |

**Not the cause of A:** index-based `keyExtractor` on the main feed list (keys are ID/`lapKey`). Pagination **appends** pages; it does not `setFeed(newData)` on every scroll.

**Design locked for Phase 1–2:** do not change carousel card size, spacing, thumbnail, title, font, distances, header, or Shorts player UI — logic only.

---

## 1. Feed list / keys

**Not FlatList / not a virtual-list library.** Home maps `lappedItems` to `div`s wrapped in `ViewportFeedItem`.

| Question | Finding |
|---|---|
| List mechanism | `Feed.tsx` ~818–971 — nested `div` + `.map` |
| Outer React key | `lapKey(item.id, lap)` via `ViewportFeedItem` (`Feed.tsx` ~969) — **ID-based**, not index |
| Shorts slot id | `compose.ts` → `id: 'viral-shorts-row'` (singleton stable string) |
| Index keys? | Only skeleton tiles inside `ViralShortsRow` (`skeleton-${i}`) — feed list itself is **not** index-keyed |

```969:970:src/components/Feed.tsx
                  return <ViewportFeedItem key={lapKey(item.id, lap)} initial={priority} retain={item.type === 'ad'}
                    onVisible={() => { if (lap === 0) reportItemVisible(item); }}>{content}</ViewportFeedItem>;
```

`ViewportFeedItem` unmounts children far from the viewport (`mounted ? children : null`). That can look like a disappear when scrolling away, but remounts when near again — **not** the primary BUG A when the slot leaves the list or collapses to height 0.

**Phase 1 note:** `key = type + ':' + id` is still a good hardening if any path ever reuses bare ids across types; today’s outer keys are already stable ids.

---

## 2. Feed fetching — append vs replace

| Path | Location | Behavior |
|---|---|---|
| Pagination | `useHomeFeed.ts` ~848–852 → `fetchNextPage` | **APPEND** via `reconcileFeedView` / `appendPage` |
| Same generation page rewrite | `homeFeed.ts` ~222–237 | Replace a page copy only when items match; else append |
| Fresh head / pull-to-refresh | `useHomeFeed.ts` ~743–749, 863–867 | **REPLACE** generation (`pages: [fresh]`) — allowed flicker surface for explicit refresh |
| Drawn items | `useHomeFeed.ts` ~836–842 | `composeHomeFeed(view.shown)` then merge interactions |
| “New posts” pill | `useHomeFeed.ts` ~854–855 | Calls `window.scrollTo({ top: 0 })` — **only** that path; not scroll pagination |

**Scrolling does not replace the whole list.** Head refresh / generation bump can remount discovery planner (`feed.generation` → `openRailsFrozen` reset) and re-place undecided discovery slots.

---

## 3. Shorts carousel injection (blend)

**Mechanism:** discovery planner `blockAt(index)` (`blocks.ts`), **not** a hard-coded “every 6 posts” arithmetic. Shorts capped to **one** strip per compose.

```182:218:src/lib/discovery/compose.ts
        // ONE strip per feed. ViralShortsRow serves every strip from the same shared query…
        shorts: strips === 0 ? 1 : 0,
…
    } else if (kind === 'shorts') {
      out.push({ id: 'viral-shorts-row', type: 'viral_shorts' });
      strips += 1;
    }
```

**Fallback when the planner never opened a shorts slot** (short first page / late first offset):

```224:236:src/lib/discovery/compose.ts
  if (stream.length > 0 && strips === 0) {
    const strip = { id: 'viral-shorts-row', type: 'viral_shorts' };
    let at = out.length;
    while (at > 0) {
      const type = out[at - 1]?.type;
      if (type === 'post' || type === 'ad') break;
      at -= 1;
    }
    out.splice(at, 0, strip);
  }
```

**Stability test explicitly excludes the strip:**

```262:263:src/lib/discovery/compose.test.ts
    const before = drawn.filter((item) => item.type !== 'viral_shorts').map((item) => item.id);
    const after = withSecondPage.filter((item) => item.type !== 'viral_shorts').map((item) => item.id);
```

So other items must not move on page 2; **`viral_shorts` is allowed to shift**. Fallback places the strip after the last post on a short stream; when more posts arrive, the planner can commit `shorts` at an earlier undecided index → **same React key moves in the list** → appear/disappear while scrolling (**BUG A**).

Injection is **not** by a durable `shorts_carousel:{batch_id}` with a locked absolute index — it is a singleton id whose **list index is recomputed**.

---

## 4. Seen / block filter timing (after render)

| Filter | Location | When | Removes after paint? |
|---|---|---|---|
| Session blocks + known story blocks | `ViralShortsRow.tsx` ~128–140 | `useMemo` on held query data | **YES** — `useKnownStoryBlocks` updates live |
| Empty → unmount row | `ViralShortsRow.tsx` ~203 | `if (!enabled \|\| (!isLoading && shorts.length === 0)) return null` | **YES** — collapses rail |
| Parent hides empty | `Feed.tsx` ~926 `empty:hidden` | After child returns null | **YES** — slot height → 0 |
| Opened-id exclude on refetch | `ViralShortsRow.tsx` ~71–74, 87–89 | Next `loadViralShortsRow(..., openedRef)` | Shrinks/rotates posters; rarely empties whole rail |
| Player `seenIdsRef` | `ShortsFeed.tsx` ~151, 216–228 | Inside modal only | Does **not** remove Home rail |

Home `composeHomeFeed` `seen` dedupe (`homeFeed.ts`) applies to posts/help across pages — **not** the Shorts rail.

**Correct rule (Phase 1):** never remove an on-screen feed row because a later client filter emptied it; soft-hide blocked tiles; keep strip shell; filter as early as possible (aggregator / first answer).

---

## 5. Shorts player queue (BUG B)

**Open path (Home rail):**

```544:549:src/components/Feed.tsx
  const loadViralPage = useCallback(
    ({ excludeIds }: { excludeIds: string[]; before: string | null }) =>
      fetchViralShorts(SHORTS_PLAYBACK.feedPageSize, excludeIds),
    []
  );
```

```1266:1277:src/components/Feed.tsx
        <ShortViewerModal
          shortId={selectedShort.id}
          surface="direct"
          loadPage={loadViralPage}
          resetKey={`feed-viral-${selectedShort.id}`}
          initialShort={selectedShort}
          initialToken={selectedShortToken}
          …
```

| Question | Finding |
|---|---|
| Queue source | `ShortsFeed` local `useState` seeded with **`initialShort` only** (`ShortsFeed.tsx` ~88), then `loadMore` → caller’s `loadPage` |
| Global FYP / home store? | **No** |
| Continuation API | `fetchViralShorts` → `GET /api/shorts/viral?exclude=` or RPC `shorts_viral_feed` |
| `fetchForYouFeed`? | Used on `/shorts` page (`ShortsPage.tsx`) with `surface="for_you"` — **not** from feed rail |
| `GET /api/shorts?cursor=`? | **Does not exist** as that path. Viral uses exclude list; browse/for_you uses `before` timestamp |
| End of list | `ShortsFeed.tsx` ~202–242: two attempts; attempt 2 clears `seenIds` and **re-loops same viral source**; then `setExhausted(true)`. Never switches to for_you/home |

Comments at `Feed.tsx` ~1268–1270 explicitly refuse `for_you` analytics bucketing for the viral strip (`surface="direct"`). Phase 2 can keep analytics surface semantics while still **chaining** loaders so the swipe queue is infinite.

---

## 6. Pagination / infinite queue

| Surface | Pagination | Infinite? |
|---|---|---|
| `/shorts` For You | `fetchForYouFeed` + `before` / exclude | Yes, until exhausted |
| Home carousel modal | `fetchViralShorts` only | **No global handoff** — viral loop then stop |
| Profile / search / notification deep links | Separate open paths | Must be audited in Phase 2 to share one queue helper |

There is **no** `GET /api/shorts?cursor=` today. Phase 2 should either introduce a Worker route with that contract **or** chain existing `viral` → `for_you` / browse clients behind one `useShortsQueue` / `loadPage` without redesigning the player UI.

---

## 7. `openRailsFrozen` / open-stable (partial)

```387:400:src/components/Feed.tsx
  const [openRailsFrozen, setOpenRailsFrozen] = useState(false);
  // freeze after ready + rails settled or 600ms; reset on feed.generation
  const railsPendingForCompose = railsPending && !openRailsFrozen;
```

| Mechanism | Effect on Shorts rail |
|---|---|
| `railsPendingForCompose` | Planner `pending` so people/community misses aren’t locked early |
| Shorts availability | Independent of rail fetch counts — can place/fallback while other rails pending |
| Freeze after 600ms | Stops late people/etc. inserts above the fold; **does not pin shorts strip index** |
| Generation reset | Clears freeze → another pending window → possible re-placement |

Related locks (`feedOpenStable.test.ts`, `platformOpenStableLock.test.ts`) stabilize open thrash for suggestion rails, not a frozen shorts index.

---

## Audit table

| File | Line(s) | Causes flicker/stuck? | Fix proposal (Phase 1–2 — pending approval) |
|---|---|---|---|
| `src/lib/discovery/compose.ts` | 182–218, 224–236 | **YES (A)** — position + fallback splice; strip can move | Pin first committed index for `viral_shorts` / stable `shorts_carousel:{batch}`; disable end-splice once any page-1 decision exists; assert position stable in tests |
| `src/lib/discovery/compose.test.ts` | 262–263 | **YES (A)** — documents instability | Stop excluding `viral_shorts` from position-stability assertion |
| `src/lib/discovery/blocks.ts` | planner `pending` / `shorts` | **Partial (A)** | Treat `shorts` as commit-once at first eligible index |
| `src/components/Feed.tsx` | 818, 969–970 | **NO** (keys OK) | Keep ID/`lapKey`; optional `type:id` hardening |
| `src/components/Feed.tsx` | 924–935 (`empty:hidden`) | **YES (A)** | Prefer reserved shell / skeleton until settled; don’t hide singleton strip on transient empty |
| `src/components/shorts/ViralShortsRow.tsx` | 128–140, 203 | **YES (A)** — post-render filter → `null` | Soft-hide blocked tiles; never unmount strip if it was shown this generation |
| `src/components/ViewportFeedItem.tsx` | unmount offscreen | **Partial (A)** | Expected; same key must remount with strip still in list |
| `src/hooks/useHomeFeed.ts` | 848–852 | **NO** for append | Pagination appends correctly; keep append-only; PTR may swap generation |
| `src/lib/homeFeed.ts` | append / rank within page | **NO** for shorts slot | — |
| `src/components/Feed.tsx` | 544–549, 1266–1277 | **YES (B)** — viral-only `loadPage` | Seed queue with rail ids + `initialVideoId`; hand off to for_you/browse when viral thin; shared global queue helper |
| `src/components/shorts/ShortsFeed.tsx` | 88, 202–242, 271–288 | **YES (B)** — local state + viral loop/exhaust | Prefetch when ≤3 from end; dedupe by id; do not remove seen from current session queue; preload ± neighbors |
| `src/lib/shortsClient.ts` | viral / for_you APIs | **YES (B)** context | Wire continuation chain; optional Worker `cursor` route if product wants that contract |
| `src/pages/ShortsPage.tsx` | for_you `loadPage` | **NO** (correct FYP) | Reuse pattern from Feed modal / deep links |
| `src/components/Feed.tsx` | 387–400 | **Partial (A)** | Freeze shorts index with open-stable; don’t re-run fallback after freeze |
| `src/hooks/useKnownStoryBlocks.ts` | live updates | **YES (A)** timing | Filter without collapsing parent strip |

---

## Mapping to requested Phase 1 (for approval)

1. **Stable keys** — Already mostly ID-based; harden to `type:id` if any collision risk remains.  
2. **Stable feed list** — Pagination already appends in `useHomeFeed`; keep; never client-remove on-screen discovery rows.  
3. **Stable carousel injection** — Commit-once index / `shorts_carousel:{batch}`; `useMemo` blend; no end-splice after first commit.  
4. **Filter before render** — Soft-hide tiles; never `return null` for a strip already committed this generation.  
5. **Prevent remount / preserve scroll** — Memo row; no `scrollTo(0)` on append (only “new posts” pill today).

## Mapping to requested Phase 2 (for approval)

1. **Global Shorts queue** — Shared store/helper fed by viral rail + for_you + browse (+ profile/search/notification entry).  
2. **Open with `initialVideoId` + queue** — Seed with full rail when opening from carousel, not a single short only.  
3. **Infinite scroll** — Prefetch when ≤3 from end; chain APIs (or new cursor Worker).  
4. **Preload / dedupe / seen** — Keep current token windowing; dedupe by id; dwell → seen without removing from current queue.  
5. **Deep links** — Same queue logic for carousel, profile, search, notification.

**Out of scope / locked:** carousel design, fonts, sizes, spacing, header, player chrome.

---

## Phase 3 proof plan (after fix)

Evidence file `PROOF_CAROUSEL_SHORTS.md`:

- **Test A:** Scroll feed fast 60s — carousel disappear count = 0.  
- **Test B:** Scroll down 50 / back up — same position + same video ids.  
- **Test C:** Open from carousel (5 posters), swipe 20 — 20 distinct ids, not a 5-loop.  
- **Test D:** Near queue end, swipe once more — next page loads; no blank end screen.

---

## STOP

Phase 0 complete. **No carousel/player design or product logic changed** in this audit commit. Awaiting approval before Phase 1 (flicker) and Phase 2 (infinite queue).
