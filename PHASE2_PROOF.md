# Phase 2 PROOF — nav / shared-element motion (design locked)

**Date:** 2026-12-14 (Europe/Lisbon)  
**Branch:** `cursor/phase2-nav-motion-e6ab`  
**Base:** `origin/main` (Phase 1 already merged + deployed)

## KEEP MINE (untouched)

Pure black canvas, slim 32px header, collapsible BottomNav pill, Inter + a11y scale, feed skeleton-first, comments bottom sheet, CLS ≈ 0. No font / spacing / color / radius / layout redesign.

---

## Deliverables

| Item | Status | Where |
|---|---|---|
| Post permalink calm open (opacity 0.18s, `data-motion="off"`) | Done | `src/pages/PostPage.tsx` — same pattern as ProfilePage |
| Guarded View Transitions helper | Done | `src/lib/viewTransition.ts` (+ jsdom tests) |
| Grid tile → `/post/:id` shared media morph | Done | `ProfilePostTile` + `ReflectivePhoto` on permalink |
| Feed avatar → `/profile/:id` shared face morph | Done | Click arms `view-transition-name` on that face only; profile header matches |
| Cap route page spring 700 → 400 ms | Done | `src/lib/viewportMotion.ts` `installPageSpring` |
| Reduced-motion / `data-reduce-motion` | Honoured | `supportsViewTransition()` no-ops; falls back to instant navigate |

## What did not change

- No Framer `layoutId` on feed cards (feed photo still does not navigate to `/post`).
- No redesign of header, BottomNav, typography, or card chrome.
- View Transitions only fire when the browser supports them and motion is not reduced.

## Tests

```bash
npx vitest run src/lib/viewTransition.test.ts src/components/ui/PlatformMotion.test.tsx
```

Expected: all green.

## Manual check (after Pages deploy)

1. Profile grid photo → permalink: media morphs (Chrome/Edge); calm fade on Safari without VT.
2. Feed author avatar → profile: face morphs when VT available.
3. Settings › reduce motion / OS reduce motion: no morph, instant route.
4. Tab switches feel snappier (400 ms spring cap).
