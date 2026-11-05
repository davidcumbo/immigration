/**
 * The version the Worker still serves (worker/appVersion.ts).
 *
 * A phone keeps an app for years. When a release of the platform can no longer answer an old
 * app — an API shape retired, a security fix that needs new code — the Worker names the oldest
 * version it serves and the app shows one screen: update. Checked at launch and when the app
 * returns to the foreground after a while; never on a failed check (offline is not "old").
 */
import { platformUrl } from '../lib/platform';
import { emitUpdateRequired, type NativePlatform } from '../lib/nativeBridge';

export const APP_VERSION_ROUTE = '/api/public/app-version';
/** A foreground return more than this long after the last check asks again. */
export const RECHECK_AFTER_MS = 60 * 60 * 1000;

interface AppVersionAnswer {
  v: 1;
  minVersion: string;
  store: { ios: string | null; android: string | null };
}

const VERSION = /^\d+(?:\.\d+){0,3}$/;

/** "1.2.0" against "1.10": numeric, segment by segment; a missing segment is 0. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

export function isAppVersionAnswer(value: unknown): value is AppVersionAnswer {
  if (!value || typeof value !== 'object') return false;
  const body = value as Record<string, unknown>;
  if (body.v !== 1 || typeof body.minVersion !== 'string' || !VERSION.test(body.minVersion)) return false;
  const store = body.store;
  if (!store || typeof store !== 'object') return false;
  const isLink = (link: unknown) => link === null || (typeof link === 'string' && /^https:\/\//.test(link) && link.length < 512);
  const { ios, android } = store as Record<string, unknown>;
  return isLink(ios) && isLink(android);
}

/** Pure: what to do with an answer, for this app. */
export function updateRequiredFor(appVersion: string, answer: unknown, platform: NativePlatform): { minVersion: string; storeUrl: string | null } | null {
  if (!isAppVersionAnswer(answer) || !VERSION.test(appVersion)) return null;
  if (compareVersions(appVersion, answer.minVersion) >= 0) return null;
  return { minVersion: answer.minVersion, storeUrl: answer.store[platform] };
}

let lastCheckedAt = 0;

export async function enforceMinimumVersion(appVersion: string, platform: NativePlatform, fetcher: typeof fetch = fetch): Promise<void> {
  lastCheckedAt = Date.now();
  try {
    const response = await fetcher(platformUrl(APP_VERSION_ROUTE), { cache: 'no-store' });
    if (!response.ok) return;
    const required = updateRequiredFor(appVersion, await response.json(), platform);
    if (required) emitUpdateRequired(required);
  } catch {
    // Offline, or the route is not there: an old app is never locked out by a failed check.
  }
}

export function isRecheckDue(now: number = Date.now()): boolean {
  return now - lastCheckedAt >= RECHECK_AFTER_MS;
}
