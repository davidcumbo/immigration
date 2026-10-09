/**
 * Client of GET /api/config/bundle (worker/configBundle.ts): the app's four configuration reads —
 * rec_get_config, paths_get_config, shorts_get_config, support_contact_id — in ONE request.
 *
 * The four fetchers (fetchRecConfig, fetchPathsConfig, fetchShortsConfig, fetchSupportContactId)
 * ask this module first and keep their own direct RPC as the fallback, so the app never depends on
 * the route:
 *
 *   200 + a positively valid body   used, and shared by every fetcher for CONFIG_BUNDLE_FRESH_MS
 *   404 / 405 (switch off, migration not applied)   null now, and not asked again for ten minutes
 *   429 / 5xx / network / not JSON / wrong shape    null for this window: each fetcher goes direct
 *   no session (a logged-out visitor)               null, without a request
 *
 * The answer is PER VIEWER (rollout buckets, preferences, owned pages, moderation role), so it is
 * held only in module memory, keyed by the signed-in account, never in storage and never across
 * accounts. A fresh window is one minute — the shortest stale time any of the four queries already
 * had (paths config: QUERY_TIMING.frequentlyChangingStaleTime) — so no screen sees configuration
 * older than it did before. Saving preferences forgets the answer at once (invalidateConfigBundle).
 */

import { supabase } from './supabase';
import type { RecConfig } from './recommendations/types';
import type { PathsConfig } from './paths/types';
import type { ShortsConfig } from './shortsConfig';

export const CONFIG_BUNDLE_ROUTE = '/api/config/bundle';
export const CONFIG_BUNDLE_FRESH_MS = 60_000;
export const CONFIG_BUNDLE_OFF_RECHECK_MS = 10 * 60_000;

export interface ConfigBundle {
  rec: RecConfig;
  paths: PathsConfig;
  shorts: ShortsConfig;
  supportContactId: string | null;
}

export interface ConfigBundleTransport {
  fetch: typeof fetch;
  now: () => number;
  /** The signed-in account and its access token, or null for a visitor. */
  session: () => Promise<{ userId: string; token: string } | null>;
}

const defaultTransport: ConfigBundleTransport = {
  fetch: (input, init) => globalThis.fetch(input, init),
  now: () => Date.now(),
  session: async () => {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    return session?.access_token && session.user?.id ? { userId: session.user.id, token: session.access_token } : null;
  },
};

let entry: { userId: string; at: number; promise: Promise<ConfigBundle | null> } | null = null;
let offUntil = 0;

/** Forget the held answer (after a preference save, or an account change). */
export function invalidateConfigBundle(): void {
  entry = null;
}

/** Test-only. */
export function resetConfigBundle(): void {
  entry = null;
  offUntil = 0;
}

// ── Validation: the same shape the four RPCs return, checked positively ────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isTextOrNull = (value: unknown) => value === null || typeof value === 'string';

function isRecConfig(value: unknown): value is RecConfig {
  return isRecord(value) && isBool(value.enabled) && isBool(value.learning) && isBool(value.homeFeedSessions)
    && (value.personalizationAllowed === undefined || isBool(value.personalizationAllowed))
    && (value.onboarded === undefined || isBool(value.onboarded))
    && isRecord(value.surfaces) && Object.values(value.surfaces).every(isBool);
}

function isPathsConfig(value: unknown): value is PathsConfig {
  return isRecord(value) && isBool(value.paths_enabled) && isBool(value.related_videos_enabled)
    && isBool(value.path_suggestions_enabled) && isBool(value.contextual_paths_enabled)
    && isCount(value.max_events_per_batch);
}

const LIMIT_KEYS = [
  'max_duration_seconds', 'max_source_bytes', 'max_width', 'max_height',
  'max_frame_rate', 'caption_max_chars', 'upload_ttl_seconds',
] as const;

function isShortsConfig(value: unknown): value is ShortsConfig {
  if (!isRecord(value)) return false;
  const limits = value.limits;
  return isBool(value.enabled) && isBool(value.publishing_enabled) && isBool(value.processing_enabled)
    && isBool(value.sponsored_enabled) && isBool(value.can_moderate)
    && isRecord(limits) && LIMIT_KEYS.every((key) => isCount(limits[key]))
    && Array.isArray(value.publishable_pages)
    && value.publishable_pages.every((page) => isRecord(page) && typeof page.id === 'string' && UUID_RE.test(page.id)
      && isTextOrNull(page.name) && isTextOrNull(page.logo_url) && isTextOrNull(page.category) && isBool(page.suspended));
}

function parseBundle(body: unknown): ConfigBundle | null {
  if (!isRecord(body) || body.v !== 1) return null;
  const raw = body.support_contact_id;
  let support: string | null;
  if (raw === null) support = null;
  else if (typeof raw === 'string' && UUID_RE.test(raw)) support = raw;
  else return null;
  if (!isRecConfig(body.rec) || !isPathsConfig(body.paths) || !isShortsConfig(body.shorts)) return null;
  return { rec: body.rec, paths: body.paths, shorts: body.shorts, supportContactId: support };
}

async function request(token: string, transport: ConfigBundleTransport): Promise<ConfigBundle | null> {
  let response: Response;
  try {
    response = await transport.fetch(CONFIG_BUNDLE_ROUTE, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
  } catch {
    return null;
  }
  if (response.status === 404 || response.status === 405) {
    offUntil = transport.now() + CONFIG_BUNDLE_OFF_RECHECK_MS;
    return null;
  }
  if (!response.ok) return null;
  try {
    // A 200 that is not JSON is the SPA shell answering the route instead of the Worker.
    return parseBundle(await response.json());
  } catch {
    return null;
  }
}

/**
 * The bundle for the signed-in account, or null — meaning "use your direct RPC". Never throws.
 * Concurrent callers within one window share one request.
 */
export async function loadConfigBundle(transport: ConfigBundleTransport = defaultTransport): Promise<ConfigBundle | null> {
  try {
    const now = transport.now();
    if (now < offUntil) return null;
    const session = await transport.session();
    if (!session) return null;
    if (entry && entry.userId === session.userId && now - entry.at < CONFIG_BUNDLE_FRESH_MS) return entry.promise;
    const promise = request(session.token, transport);
    entry = { userId: session.userId, at: now, promise };
    return await promise;
  } catch {
    return null;
  }
}
