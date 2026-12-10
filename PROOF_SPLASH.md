# PROOF_SPLASH — airplane splash only on cold start

**Date:** 2026-12-10 (Europe/Lisbon)  
**Branch:** `cursor/splash-once-cold-739b`  
**Design unchanged:** airplane `himmih-icon-hd.png`, pink `#FDE7F0`, four dots, “HIMMIH TRIP” markup/CSS positions.

## Root cause (from Phase 0)

`#boot-splash` is static HTML. Mid-browse reappear = **full document reload** (primarily `DeployFreshness` → `completeNavigationOnNewVersion` → `page.reload()` after a Pages deploy), not auth / AppState / tab focus.

## Fix summary

| Mechanism | Behaviour |
|---|---|
| `sessionStorage` `himmih:boot-splash:shown` | Set when splash is released or intentionally skipped. Survives reload; cleared on kill → cold start shows splash once. |
| `himmih:boot-splash:suppress-once` | Set immediately before intentional reload; `boot-splash.js` consumes it and **does not** set `data-standalone-boot`. |
| `hasShownSplashRef` / `armBootSplashUntilHomeReady` | Never re-arms after consume; no second mount in one JS lifetime. |
| Auth | Unchanged: `setSessionLoading` only ever clears to `false` after boot. |

## Automated evidence (CI)

```bash
npx vitest run src/lib/bootSplash.test.ts src/lib/splashOnceColdLock.test.ts src/lib/deployFreshness.test.ts
```

| Gate | What it proves |
|---|---|
| `bootSplash.test.ts` — suppress-once / shown skip | Mid-session reload flags → no `data-standalone-boot` |
| `bootSplash.test.ts` — never re-arms | `armBootSplashUntilHomeReady` no-op when shown |
| `splashOnceColdLock.test.ts` | Deploy/chunk/SW/ErrorBoundary call suppress; splash art unchanged; Auth never `setSessionLoading(true)` again |
| `deployFreshness.test.ts` | Deploy navigation still upgrades via `page.reload` (now suppress-wrapped) |

## Manual Tests 1–4

### Test 1 — Navigation thrash (splash count after first = 0)

1. Install / open standalone PWA (or Capacitor). Confirm **one** airplane splash on cold open.
2. Navigate Feed → Profile → Shorts → Feed ×10 (and Turismo / Messages).
3. **Pass:** airplane splash never appears again. No pink full-screen interrupt.

*Lab substitute when standalone unavailable:* with DevTools Application → Session Storage, after first hide `himmih:boot-splash:shown=1`. Call `location.reload()` — `#boot-splash` stays `display:none` (no `data-standalone-boot`).

### Test 2 — ≥70 min / token refresh (splash = 0)

1. Stay signed in ≥70 minutes (or force Supabase `TOKEN_REFRESHED` via clock skew / refresh).
2. Watch network: refresh_token / session update may run.
3. **Pass:** no splash; UI stays on the same route. Auth never remounts RouteShell as airplane splash (`sessionLoading` stays false after first clear — locked in `splashOnceColdLock.test.ts`).

### Test 3 — Minimize / restore (same screen)

1. Open Feed (or Profile). Background the tab/app ≥30s. Foreground.
2. **Pass:** same route; DeployFreshness may re-check version but **must not** paint splash unless a later navigation triggers reload — and that reload must use suppress (no airplane).

### Test 4 — Kill + reopen (exactly once, ≤1.5s to feed)

1. Force-quit the PWA / kill WebView process (clears sessionStorage).
2. Reopen.
3. **Pass:** splash **exactly once**; hold releases when ≥2 feed items (or empty/error path); first interaction ≤ ~1.5s on a warm device/network.

## Non-goals verified

- No change to splash CSS colours, image path, four-dot keyframes, or “HIMMIH TRIP” copy.
- No `navigation.reset` on token refresh.
- Root `sessionLoading` gate remains `RouteShell`, not `#boot-splash`.
