/**
 * A deadline for one request: the token refresh auth-js sends on its own.
 *
 * auth-js refreshes the token — when the member comes back to the app, at boot and on its own timer —
 * INSIDE the lock that every Supabase call and every Worker call waits on (src/lib/authLockDeadlock.test.ts),
 * and the request has no deadline. On an iPhone the first request after a resume can leave on a connection
 * that died while the app was suspended and get neither an answer nor an error for minutes: the whole app
 * "fica colada" until it is reopened (2026-10-24). Bounded here, a dead refresh is a retryable fetch error
 * to auth-js, which tries once more on a new request within its own 30 s budget and keeps the session. A
 * dead connection then costs each refresh cycle about 30 s instead of minutes; a call queued behind a failed
 * cycle runs one of its own, so the first answer can take up to about a minute — bounded, not endless.
 *
 * Only the refresh. GET /user is also the last step of every sign-in (setSession, the link and Google
 * callbacks) and auth-js never retries it there: bounding it would turn a slow sign-in into a failed one.
 * Everything the member does on purpose is waited for as before.
 *
 * The deadline covers the answer's headers AND its body: a body that stalls is the same dead connection,
 * and read inside this wrapper its failure is a fetch failure to auth-js — retryable, never a sign-out.
 */

/**
 * Long enough that a slow but alive Supabase Auth (seconds under load) still answers the FIRST attempt —
 * one request, as before — and short enough that a dead one leaves room for exactly one more attempt in
 * auth-js's 30 s budget (attempts at 0 and 15.2 s; a third would start past 30 s). A shorter deadline cut
 * slow-but-alive refreshes into five failed requests per cycle (review, 2026-10-24).
 */
export const REFRESH_TIMEOUT_MS = 15_000;

/** The URL auth-js uses for its requests, built exactly as supabase-js builds it (`new URL('auth/v1', base)`). */
export function authUrlPrefix(supabaseUrl: string): string {
  const trimmed = supabaseUrl.trim();
  return `${new URL('auth/v1', trimmed.endsWith('/') ? trimmed : `${trimmed}/`).href}/`;
}

function isRefresh(url: string, prefix: string): boolean {
  if (!url.startsWith(`${prefix}token?`)) return false;
  return new URLSearchParams(url.slice(prefix.length + 'token?'.length)).get('grant_type') === 'refresh_token';
}

export function boundTokenRefresh(base: typeof fetch, prefix: string, timeoutMs: number = REFRESH_TIMEOUT_MS): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // Not the refresh, or the caller set its own deadline: untouched.
    if (!isRefresh(url, prefix) || init?.signal) return base(input, init);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await base(input, { ...init, signal: controller.signal });
      const body = await response.arrayBuffer();
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } finally {
      clearTimeout(timer);
    }
  };
}
