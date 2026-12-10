# SPLASH_BUG_AUDIT — mid-session splash re-appear

**Date:** 2026-12-10 (Europe/Lisbon)  
**Tip audited:** `origin/main` (`a70b625f`, platform 1.0.425)  
**Scope:** Phase 0 only — no logic/design changes in this document’s companion commit beyond this audit file.

## Verdict (root cause)

There is **no React `<Splash />` gate**. The pink airplane splash is the **static** `#boot-splash` node in `index.html`, shown only when `html[data-standalone-boot]` is set (installed PWA / iOS standalone / Capacitor).

Once dismissed, `bootSplash.ts` marks `released = true` and **removes** the node from the DOM. It **cannot remount in the same JS lifetime**.

The only way the member sees that exact splash again mid-browse is a **full document reload** (new parse of `index.html` → `#boot-splash` paints again → Feed re-arms hold → feed “re-opens”).

**Primary production trigger matching “random while navigating Feed ↔ Profile ↔ Shorts”:**

| Mechanism | What happens |
|---|---|
| `DeployFreshness` + `completeNavigationOnNewVersion()` | While the tab is open, `watchForNewerVersion` polls `/index.html`. After a Pages deploy, `staleKnown = true`. The **next in-app route change** calls `page.reload()` → cold HTML splash → Home/Feed again. |
| `chunkRecovery` / `vite:preloadError` | Stale hashed chunk after deploy → one (or budgeted) `location.reload()` → same splash. |

Today’s multiple `immi7` deploys make this especially easy to hit on any long-lived standalone tab.

Auth token refresh / AppState resume / tab focus are **not** what remounts `#boot-splash`.

---

## 1. Root navigator / splash condition

| Question | Finding |
|---|---|
| `if (loading) return <Splash />`? | **Does not exist.** |
| What gates first paint? | `App.tsx` `AppContent`: `if (sessionLoading)` → `<RouteShell />` skeleton (not the airplane splash). |
| Where is the airplane splash? | Static markup `index.html` `#boot-splash` (img + 4 dots + “HIMMIH TRIP”). Visible only under `html[data-standalone-boot]` (`public/boot-splash.js`). |
| Pink background (current) | `#FDE7F0` (not `#FDEAF2`) when `data-mode="pink"`. Dots `#D6337F`. Design must stay as-is. |
| Who arms / releases? | `socialMain.tsx` arms after first paint; `Feed.tsx` releases after rails freeze + ≥2 posts (or error/empty/no session); `App.tsx` releases on non-`/` routes. |

Exact lines:

```499:504:src/App.tsx
  if (sessionLoading) {
    return (
      <Layout chrome={false}>
        <RouteShell signedIn={hasStoredSession()} />
      </Layout>
    );
  }
```

```205:213:index.html
    <div id="boot-splash" aria-hidden="true">
      <div class="boot-splash-mark">
        <img src="/src/assets/images/himmih-icon-hd.png" alt="" width="493" height="146" />
        <div class="boot-splash-dots" aria-hidden="true">
          <span></span><span></span><span></span><span></span>
        </div>
      </div>
      <p>HIMMIH TRIP</p>
    </div>
```

```20:26:src/components/DeployFreshness.tsx
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    completeNavigationOnNewVersion();
  }, [pathname]);
```

```212:217:src/lib/deployFreshness.ts
export function completeNavigationOnNewVersion(): boolean {
  if (!staleKnown) return false;
  if (hasAnyActiveAiRequest()) return false;
  if (!mayAutoReload()) return false;
  page.reload();
  return true;
}
```

---

## 2. Supabase auth listener

| API | Location | Sets `sessionLoading` / remounts splash? |
|---|---|---|
| `getSession()` once on mount | `AuthContext.tsx` ~252 | Clears `sessionLoading` when done. **Does not** re-arm splash. |
| `onAuthStateChange` | `AuthContext.tsx` ~284 | Updates session via `reuseSession` / `reuseUser`; may `loadAccount` per `decideAccountLoad`. **Does not** set `sessionLoading=true` again. **No** `navigation.reset`. |
| `TOKEN_REFRESHED` / tab `SIGNED_IN` | Documented in `authIdentity.ts` | Intentionally skipped/joined when account fresh; token change updates session object without wiping UI. |
| `autoRefreshToken: true` | `supabase.ts` ~125 | Silent library refresh. |

```284:327:src/lib/AuthContext.tsx
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (isMounted) {
        // ... purge only on real account switch / sign-out ...
        adoptSession(session);
        if (session?.user) {
          void loadAccount(session, event).finally(finishLoading);
        } else {
          // ... clear account; finishLoading();
        }
      }
    });
```

**Conclusion:** token refresh alone does **not** show `#boot-splash`. It can cause extra account revalidation after 10 minutes (`ACCOUNT_REVALIDATE_AFTER_MS`), which is silent UI-wise if `reuseEqual` holds.

---

## 3. Session storage

| Layer | Mechanism |
|---|---|
| Supabase auth | `persistSession: true`, key `edx-immigration-auth-token`, adapter → **`localStorage`** (migrate from legacy `sessionStorage`); native uses bridge storage when present (`supabase.ts`). |
| React | `session` / `user` in `AuthContext` state, stabilized by `reuseSession` / `reuseUser`. |
| Pre-auth shell hint | `hasStoredSession()` reads the same key from `localStorage` (`RouteShell.tsx`). |

Session is **persistent** across reloads; splash re-appear is not “lost React session”, it is **HTML cold boot** after reload.

---

## 4. AppState / background → foreground

| Surface | Behavior | Re-shows splash? |
|---|---|---|
| Web `DeployFreshness` / `visibilitychange` | Re-checks deploy; may set `staleKnown` (reload deferred until **next navigation**). | Indirect YES after next route change |
| Native `watchResume` (`native/links.ts` ~46) | Calls min-version recheck only (`native/index.ts` ~61). | NO for splash |
| Capacitor `SplashScreen.hide` | Via `firstPaint` when boot splash releases (`native/ui.ts`). | Only after a new WebView load |

---

## 5. Feed focus / `setLoading(true)`

`Feed.tsx` has **no** focus effect that sets a boot `loading` flag or re-arms `#boot-splash`.  
Splash latch (`bootSplashLatched` ref, ~408–433) runs once per Feed mount; a **full reload** remounts Feed and can arm splash again via `socialMain` → `armBootSplashUntilHomeReady()`.

---

## 6. Navigation stack unmount on tab change?

| Question | Answer |
|---|---|
| Unmount whole stack on tab change? | **NO** — single `BrowserRouter` + persistent `App` / `AuthProvider`. |
| What remounts everything? | **Document reload** (deploy freshness / chunk recovery / SW `applyUpdate` / error-boundary reload). |

---

## Audit table

| File | Line(s) | Causes Splash Re-appear? | Fix Proposal (Phase 1 — pending approval) |
|---|---|---|---|
| `index.html` | 20–36, 205–213 | **YES** on every full load in standalone (by design for cold start) | Keep markup/CSS/image/dots **unchanged**. Optionally add a same-session suppress flag read by `boot-splash.js` before showing (see below). |
| `public/boot-splash.js` | 33–46 | **YES** sets `data-standalone-boot` each load | Before showing: if `sessionStorage`/`localStorage` says splash already shown this install session **and** this is not a true cold start, skip `data-standalone-boot` (or hide immediately). Prefer distinguishing “reload after deploy” vs “kill → reopen”. |
| `src/socialMain.tsx` | 113–114 | **YES** after reload (arms hold) | Gate `armBootSplashUntilHomeReady` with cold-start / `hasShownSplash` so mid-session reload never waits on Feed under splash. |
| `src/lib/bootSplash.ts` | 34–102 | **NO** mid-session without DOM node; **YES** path after reload | Keep design. Add durable `hasShownSplash` / `isColdStart` so hide is instant if already shown this OS process; never re-queue rAF hide. |
| `src/components/Feed.tsx` | 408–433 | **NO** unless remounted after reload | Keep latch. Do not re-arm splash from Feed. |
| `src/App.tsx` | 442–444, 499–504 | **NO** (RouteShell ≠ airplane splash) | Keep `sessionLoading` → skeleton. Never point this gate at `#boot-splash`. |
| `src/components/DeployFreshness.tsx` | 20–27 | **YES** (primary) | On new version: prefer soft upgrade (banner / SW `applyUpdate` user tap) **or** reload **without** standalone splash (set suppress flag before `location.reload`). Do **not** change splash art. |
| `src/lib/deployFreshness.ts` | 135–139, 212–217 | **YES** | Same: `page.reload()` must set “skip boot splash once” token first; or navigate via SW controllerchange after user consent. |
| `src/lib/chunkRecovery.ts` | 13–19 | **YES** | Before `reload()`, set same suppress token so recovery reload does not paint airplane splash. |
| `src/lib/AuthContext.tsx` | 226–340 | **NO** for splash | Keep silent refresh. Do not set `sessionLoading=true` on `TOKEN_REFRESHED`. Toast only if refresh hard-fails (Phase 1). |
| `src/lib/authIdentity.ts` | 9–21, 103–121 | **NO** | Keep skip/join rules. |
| `src/lib/supabase.ts` | 119–128 | **NO** | Keep `persistSession` + localStorage. |
| `src/components/ui/RouteShell.tsx` | 43–48 | **NO** | Skeleton only. |
| `src/native/links.ts` | 46–49 | **NO** | Keep resume = version check only. |
| `src/native/ui.ts` | 24 | **NO** mid-nav | Capacitor splash hides with firstPaint; ensure WebView reload also respects suppress. |
| `src/lib/serviceWorker.ts` | 112–117 | **YES** if user taps update | Before reload from `applyUpdate`, set suppress token (user-initiated upgrade still should not flash marketing splash). |
| `src/components/ErrorBoundary.tsx` | 65, 104 | **YES** on reload | Same suppress token. |

---

## Mapping to requested Phase 1 (for approval)

1. **`isColdStart` / `hasShownSplash`** — Implement as: splash HTML shows only when cold start **or** suppress token absent; after first successful release, persist “shown this process”; set **one-shot suppress** immediately before any intentional `location.reload()` so deploy/chunk recovery does not look like cold start.  
2. **Silent auth refresh** — Already largely true; verify no future `setSessionLoading(true)` on refresh; optional toast on hard failure.  
3. **Persistent session** — Already localStorage; keep. Instant shell already uses `hasStoredSession` + `RouteShell`.  
4. **No `navigation.reset` on auth** — Already absent except sign-out flows.  
5. **AppState** — Already no splash re-init; do not add one.  
6. **`hasShownSplashRef` / never mount twice** — Module flag in `bootSplash.ts` + pre-reload suppress in `boot-splash.js`.

**Out of scope / locked:** do not change airplane asset, `#FDE7F0` pink canvas, four-dot animation, HIMMIH TRIP footer type, or layout positions.

---

## Phase 2 proof plan (after fix)

Evidence file `PROOF_SPLASH.md` will record:

1. Navigate Feed → Profile → Shorts → Feed ×10 — splash count after first = 0 (console / screen recording).  
2. ≥70 min open (or forced `TOKEN_REFRESHED`) — splash = 0; auth log shows refresh without `sessionLoading` flip.  
3. Background 30s → foreground — same route; AppState/resume log; no splash.  
4. Kill + reopen — splash exactly once, ≤1.5s to feed.

---

## STOP

Phase 0 complete. **No splash logic or design code changed.** Awaiting approval before Phase 1.
