/**
 * GET (and HEAD) /api/public/app-version — the oldest native app this platform still serves.
 *
 * The app (src/native/version.ts) asks at launch and after a long time in the background; an
 * app older than APP_MIN_VERSION shows its update screen and nothing else. The answer is the
 * same for everyone, carries nothing personal and may be cached for a few minutes.
 *
 * Variables (wrangler.worker.jsonc `vars`): APP_MIN_VERSION ("1.0.0" when unset: every app is
 * served), APP_STORE_URL_IOS and APP_STORE_URL_ANDROID (the store pages, once they exist).
 * A value that is not a version or not an https link is treated as unset — a typo in a
 * variable must never lock every phone out.
 */
export const APP_VERSION_ROUTE = '/api/public/app-version';

/** GET, and HEAD for `curl -I` and uptime probes: the runtime drops the body of a HEAD answer. */
export function isAppVersionRequest(pathname: string, method: string): boolean {
  return pathname === APP_VERSION_ROUTE && (method === 'GET' || method === 'HEAD');
}
export const DEFAULT_MIN_VERSION = '1.0.0';
const VERSION = /^\d+(?:\.\d+){0,3}$/;
const STORE_LINK = /^https:\/\/[^\s]{1,500}$/;

export interface AppVersionEnv {
  APP_MIN_VERSION?: string;
  APP_STORE_URL_IOS?: string;
  APP_STORE_URL_ANDROID?: string;
}

export interface AppVersionAnswer {
  v: 1;
  minVersion: string;
  store: { ios: string | null; android: string | null };
}

export function appVersionAnswer(env: AppVersionEnv): AppVersionAnswer {
  const min = (env.APP_MIN_VERSION ?? '').trim();
  const link = (value: string | undefined) => {
    const candidate = (value ?? '').trim();
    return STORE_LINK.test(candidate) ? candidate : null;
  };
  return {
    v: 1,
    minVersion: VERSION.test(min) ? min : DEFAULT_MIN_VERSION,
    store: { ios: link(env.APP_STORE_URL_IOS), android: link(env.APP_STORE_URL_ANDROID) },
  };
}

export function handleAppVersion(
  env: AppVersionEnv,
  json: (data: unknown, status?: number, extra?: Record<string, string>) => Response,
): Response {
  // Public and identical for every caller: a short shared cache, unlike the per-user API answers.
  return json(appVersionAnswer(env), 200, { 'Cache-Control': 'public, max-age=300' });
}
