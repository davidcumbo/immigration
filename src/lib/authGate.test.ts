import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Home (and every other route) used to sit behind ONE `loading` flag in App.tsx's
 * `AppContent` that only cleared once THREE things resolved: the initial session check,
 * the user's `profile` row, and their `worker` row — two round trips Home itself never reads
 * (Feed.tsx only destructures `session` from useAuth()). That serialized an auth waterfall in
 * front of every route's first paint.
 *
 * The fix splits the gate: `sessionLoading` (AuthContext.tsx) clears as soon as the session
 * itself is known, and AppContent blocks routes on that instead of the full `loading`. The
 * `/auth` route's old post-login '/'-vs-'/admin' redirect, the last thing that waited on
 * `worker`, is gone with the admin route itself: staff panels live in the staff console now.
 *
 * Asserted against source rather than rendered, matching this suite's existing pattern for
 * App.tsx/Feed.tsx (see publicRouteNarrowing.test.ts, publicFeedGuard.test.ts) — there is no
 * React rendering harness in this project, and the property that matters here (which flag
 * gates which render) is exactly what a source check can verify directly.
 */

const AUTH_CONTEXT_SOURCE = readSource('src/lib/AuthContext.tsx');
const APP_SOURCE = readSource('src/App.tsx');

describe('AuthContext exposes a fast session-only loading flag', () => {
  it('declares sessionLoading on the context type, alongside the slower profile/worker loading', () => {
    expect(AUTH_CONTEXT_SOURCE).toMatch(/sessionLoading:\s*boolean/);
    expect(AUTH_CONTEXT_SOURCE).toMatch(/loading:\s*boolean/);
  });

  it('clears sessionLoading immediately after getSession() resolves, before awaiting the account', () => {
    // The profile and worker rows (and the first pulse) now arrive together through
    // loadAccount — one request, see lib/sessionAccount.ts — but the order of events is the
    // same: first paint is unblocked before that request is even started.
    const getSessionCall = AUTH_CONTEXT_SOURCE.indexOf('supabase.auth.getSession().then');
    const setSessionLoadingFalse = AUTH_CONTEXT_SOURCE.indexOf('setSessionLoading(false)', getSessionCall);
    const accountLoad = AUTH_CONTEXT_SOURCE.indexOf("loadAccount(session, 'BOOT')", getSessionCall);
    expect(getSessionCall).toBeGreaterThan(-1);
    expect(setSessionLoadingFalse).toBeGreaterThan(getSessionCall);
    expect(accountLoad).toBeGreaterThan(setSessionLoadingFalse);
  });

  it('exposes sessionLoading through the Provider value', () => {
    expect(AUTH_CONTEXT_SOURCE).toMatch(/AuthContext\.Provider value=\{\{[^}]*sessionLoading/);
  });

  it('the 8-second bootstrap failsafe also clears sessionLoading, not just loading', () => {
    const failsafeStart = AUTH_CONTEXT_SOURCE.indexOf('const failsafe = setTimeout(');
    const failsafeEnd = AUTH_CONTEXT_SOURCE.indexOf('}, ACCOUNT_LOAD_TIMEOUT_MS);');
    expect(failsafeStart).toBeGreaterThan(-1);
    const failsafeBody = AUTH_CONTEXT_SOURCE.slice(failsafeStart, failsafeEnd);
    expect(failsafeBody).toContain('setSessionLoading(false)');
  });

  it('times out a hung account load so MISSING retries are not glued to a dead promise', () => {
    expect(AUTH_CONTEXT_SOURCE).toMatch(/export const ACCOUNT_LOAD_TIMEOUT_MS = 8_000/);
    expect(AUTH_CONTEXT_SOURCE).toMatch(/Promise\.race\(\[\s*loadSessionAccount\(id\),/);
    expect(AUTH_CONTEXT_SOURCE).toMatch(/rejectAfter\(ACCOUNT_LOAD_TIMEOUT_MS/);
  });
});

describe('App.tsx gates routes on sessionLoading, not the slower loading', () => {
  it('AppContent blocks its top-level skeleton on sessionLoading', () => {
    const destructure = APP_SOURCE.indexOf('const { session, profile, sessionLoading');
    expect(destructure, 'AppContent must destructure sessionLoading from useAuth()').toBeGreaterThan(-1);
    const gate = APP_SOURCE.indexOf('if (sessionLoading) {', destructure);
    expect(gate, 'the top-level gate must check sessionLoading').toBeGreaterThan(destructure);
  });

  it('does not gate the top-level render on the slower loading flag any more', () => {
    // The old `if (loading) {` gate must be gone from AppContent — only the narrower,
    // route-local use inside the /auth element (checked below) should remain.
    const appContentStart = APP_SOURCE.indexOf('function AppContent()');
    const routesBlock = APP_SOURCE.indexOf('<Route path="/auth"', appContentStart);
    const topOfAppContent = APP_SOURCE.slice(appContentStart, routesBlock);
    expect(topOfAppContent).not.toMatch(/if \(loading\) \{/);
  });

  it('sends an already signed-in visitor on /auth back to where they came from (or Home) — never to a staff panel', () => {
    const authRoute = APP_SOURCE.indexOf('<Route path="/auth"');
    expect(authRoute).toBeGreaterThan(-1);
    const authRouteBlock = APP_SOURCE.slice(authRoute, APP_SOURCE.indexOf('/>}', authRoute) + 3);
    // AuthSignedInRedirect honours nested `from` (e.g. Destinos → Panfilo) and falls back to Home.
    expect(authRouteBlock).toContain('session ? <AuthSignedInRedirect /> : <AuthPage />');
    expect(APP_SOURCE).toContain('function AuthSignedInRedirect');
    expect(APP_SOURCE).toContain("return <Navigate to=\"/\" replace />;");
    expect(authRouteBlock).not.toMatch(/admin|worker|loading/);
  });

  it('the Home route is declared with no profile/worker-dependent guard in front of it', () => {
    // HomePage renders unconditionally once past the sessionLoading gate — no
    // `session && profile && ...` wrapper the way the deactivation/incomplete-profile
    // branches have, and no dependency on `worker` at all.
    expect(APP_SOURCE).toMatch(/<Route path="\/" element=\{<HomePage \/>\} \/>/);
  });
});
