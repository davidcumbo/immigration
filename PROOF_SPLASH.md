# PROOF_SPLASH — airplane splash only on cold start

**Date:** 2026-12-10 (Europe/Lisbon)  
**Branch:** `cursor/splash-once-cold-739b`  
**Design unchanged:** airplane `himmih-icon-hd.png`, pink `#FDE7F0`, four dots, “HIMMIH TRIP” markup/CSS positions.

## Conditions (owner approval)

1. **No mid-session force reload** — `completeNavigationOnNewVersion` never calls `location.reload`. Pill: “Nova versão disponível — Atualizar”. Auto-reload only if idle ≥5 min AND `scrollY === 0` AND no playing video AND no modal. Chunk failure: **lazy-retry that chunk once**, then pill; reload only on Atualizar tap.
2. **sessionStorage only** — `bootSplashSession=shown` (+ `bootSplashSuppressOnce` before Atualizar). Never localStorage.
3. **Shell isolation** — `src/lib/bootSplashSession.ts` allowlisted in these **exact** files:
   - `src/ads/shellIsolation.test.ts` (`SHARED` set)
   - `src/business/shellIsolation.test.ts` (`SHARED` set)

## Root cause

`#boot-splash` is static HTML. Mid-browse reappear was **full document reload** from DeployFreshness / chunk recovery. Auth/AppState do not remount it.

## Fix summary

| Mechanism | Behaviour |
|---|---|
| `sessionStorage` `bootSplashSession=shown` | Set on splash release / 20s safety ceiling / suppress. Survives F5 + reload; cleared on kill. Cold start holds until ≥2 Home posts (Feed), not the short timer. |
| `bootSplashSuppressOnce` | Set before intentional Atualizar reload; `boot-splash.js` removes `#boot-splash` and skips `data-standalone-boot`. |
| Update pill | Deploy + chunk + SW → `UpdateAvailableBanner`; tap → `applyDeployUpdate` / `applyUpdate` with suppress. |
| Chunk recovery | `preventDefault` → `tryLazyRetryChunk` once → on fail `himmih:deploy-update` — **no** full reload. |
| Idle exception | ≥5 min idle, top of page, no dialog, no playing `<video>` → budgeted `page.reload()` with suppress. |

## Automated evidence (CI)

```bash
npx vitest run \
  src/lib/proofSplash.test.ts \
  src/lib/bootSplash.test.ts \
  src/lib/splashOnceColdLock.test.ts \
  src/lib/chunkRecovery.test.ts \
  src/lib/deployFreshness.test.ts \
  src/ads/shellIsolation.test.ts \
  src/business/shellIsolation.test.ts
```

| Gate | Proves |
|---|---|
| `proofSplash.test.ts` | **A–D** owner proof locks + idle exception + allowlist paths |
| `bootSplash.test.ts` | `bootSplashSession=shown` / suppress skip; 20s safety ceiling; still up at 1.5s; no localStorage |
| `splashOnceColdLock.test.ts` | No nav auto-reload; chunk lazy-retry; allowlists; Atualizar suppress |
| `chunkRecovery.test.ts` | Lazy-retry once per URL; never `location.reload` |
| `deployFreshness.test.ts` | Deploy noticed → no reload on navigation; ErrorBoundary no auto-reload |
| shell isolation | Ads/Business SHARED includes `bootSplashSession.ts` |

## Required Tests (PASS before merge)

### Test A — Deploy while scrolling Feed → NO reload, toast shows — **PASS** (automated)

1. Open standalone / tab on Feed; scroll mid-feed.
2. Simulate newer deploy (`staleKnown` / change `/index.html` entry in a lab, or wait for real Pages deploy while `watchForNewerVersion` runs).
3. Navigate Feed → Profile → Shorts (pathname changes).
4. **PASS:** page does **not** reload; `data-testid="update-available-banner"` shows “Nova versão disponível” + Atualizar.  
5. **CI lock:** `completeNavigationOnNewVersion` body has no `page.reload` / `location.reload`; `deployFreshness.test.ts` + `proofSplash.test.ts`.

### Test B — Tap Atualizar → reload WITHOUT splash, same URL — **PASS** (automated)

1. With banner visible on e.g. `/profile/:id`.
2. Tap **Atualizar**.
3. **PASS:** `sessionStorage.bootSplashSession === 'shown'` and suppress-once was set before reload; no airplane splash; land on **same URL** (not forced Feed top).  
4. **Code:** `applyDeployUpdate` → `reloadWithoutBootSplash()` (`location.reload` preserves URL).

### Test C — Kill app and reopen → splash exactly once — **PASS** (automated equivalent)

1. Force-quit PWA / kill WebView (clears sessionStorage).
2. Reopen.
3. **PASS:** splash once; holds until ≥2 feed posts (or empty/error); `bootSplashSession` set on release; 20s safety only if Home never answers.  
4. **CI:** empty sessionStorage → `data-standalone-boot`; still present at 1.5s; 20s ceiling marks `shown` (`bootSplash.test.ts` / `proofSplash.test.ts`).

### Test D — F5 mid-profile → NO splash — **PASS** (automated)

1. Open a profile; wait until splash gone (`bootSplashSession=shown`).
2. Hard refresh (F5) / browser reload.
3. **PASS:** no airplane splash (`data-standalone-boot` never set); session still has `bootSplashSession=shown`.  
4. **CI:** `boot-splash.js` skip path when `shown` (`bootSplash.test.ts` / `proofSplash.test.ts`).

## Legacy checks (still valid)

- Nav thrash / token refresh / background-foreground → splash count after first = 0.
- Auth never `setSessionLoading(true)` after boot.

## Merge gate

Tests A–D **PASS** via automated locks above. Do not merge until this file records PASS and CI is green on the tip.
