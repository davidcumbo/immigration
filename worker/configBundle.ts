/**
 * GET /api/config/bundle — every piece of configuration the app reads on load, in ONE request.
 *
 * WHY. The browser used to ask PostgREST for its configuration four times: rec_get_config (Home),
 * paths_get_config (Paths), shorts_get_config (Shorts) and support_contact_id (Messages). Measured in
 * pg_stat_statements over the 37 days to 2026-10-09: 2 308 + 405 + 166 + 210 = 3 089 calls, each one
 * a browser → PostgREST → Postgres round trip for an answer that is mostly the same for everyone.
 *
 * WHAT IS SHARED AND WHAT IS NOT — read from the LIVE function definitions, not assumed:
 *
 *   shared, identical for every member      config_shared_bundle()   service-role key, colo → KV
 *     shorts.enabled / publishing_enabled / processing_enabled / sponsored_enabled / limits
 *     support_contact_id
 *   per viewer, never in a shared cache     config_viewer_bundle()   the caller's own JWT, every time
 *     rec            all of rec_get_config: rollout bucket + is_admin + the viewer's preferences
 *     paths          all of paths_get_config: rollout bucket + is_admin
 *     publishable_pages, can_moderate   the per-user half of shorts_get_config
 *
 * `shorts_get_config` was deliberately never cached (memory: project_redis_cache_layer) because it
 * mixes the settings with per-user authorization state — the pages this account may publish for and
 * whether it may moderate. That reason still applies and is respected: those two fields are read per
 * request as the caller and only the settings half sits under the shared key. The memory's second
 * point — the shareable half is cheap — also still holds; the gain here is not the cache, it is that
 * four requests become one.
 *
 * The shared answer is accepted only if its keys are EXACTLY the reviewed allow-list below. A future
 * edit that slipped a per-viewer field into config_shared_bundle() would make the route answer 503
 * (and the client fall back) instead of caching that field for everyone.
 *
 * FAILURE IS NEVER VISIBLE. 404 CONFIG_BUNDLE_OFF while the switch excludes the caller, while the
 * migration (20261009272000) is not applied, or while the service-role key is absent; 503 for any
 * answer that is not positively valid. Either way the client keeps its four direct RPCs.
 */
import { cacheGetOrSet } from './cache/cache';
import { cacheKeys } from './cache/keys';
import type { RedisEnv } from './cache/redis';
import { TTL } from './cache/ttl';
import { coloGet, coloPut } from './feed/edgeCache';
import { recordDbCall } from './platform/dbMetrics';
import { inRollout, parseRolloutPercent } from './platform/rollout';
import { callUserRpc, RPC_TIMEOUT_MS, type SupabaseRpcEnv } from './supabaseRpc';

export const CONFIG_BUNDLE_ROUTE = '/api/config/bundle';
const ROLLOUT_FEATURE = 'config-bundle';
/** The colo copy in front of KV. Short, because the Cache API cannot be purged per key from here. */
const COLO_TTL_SECONDS = 30;

export interface ConfigBundleEnv extends RedisEnv, SupabaseRpcEnv {
  /** "off" (default) | "on". */
  CONFIG_BUNDLE?: string;
  /** 0–100, share of accounts served while "on" (default 100). */
  CONFIG_BUNDLE_PERCENT?: string;
  /** Coarse per-account flood cap (wrangler `ratelimits`). Optional: absent, the route still works. */
  CONFIG_RATE_LIMIT?: RateLimit;
  /** Reads config_shared_bundle(), which is granted to service_role only. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  DB_METRICS?: AnalyticsEngineDataset;
}

export interface ConfigBundleDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  json: (body: unknown, status?: number, extra?: Record<string, string>) => Response;
}

/** True only for the exact string "on", and only for accounts inside the rollout share. */
export function configBundleServes(env: ConfigBundleEnv, userId: string): boolean {
  if ((env.CONFIG_BUNDLE ?? 'off').trim().toLowerCase() !== 'on') return false;
  return inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.CONFIG_BUNDLE_PERCENT, 100));
}

export class ConfigUnavailable extends Error {
  constructor(readonly reason: 'missing' | 'failed', readonly part: 'shared' | 'viewer') {
    super(`config_${part}_${reason}`);
    this.name = 'ConfigUnavailable';
  }
}

// ── The allow-lists ─────────────────────────────────────────────────────────────────────────────

/** Every key the SHARED cache entry may hold. Nothing here may depend on who is asking. */
export const SHARED_KEYS = Object.freeze(['shorts', 'support_contact_id'] as const);
export const SHARED_SHORTS_KEYS = Object.freeze(
  ['enabled', 'publishing_enabled', 'processing_enabled', 'sponsored_enabled', 'limits'] as const,
);
export const SHORTS_LIMIT_KEYS = Object.freeze([
  'max_duration_seconds', 'max_source_bytes', 'max_width', 'max_height',
  'max_frame_rate', 'caption_max_chars', 'upload_ttl_seconds',
] as const);

/** The per-viewer answer, also checked key by key: it is passed through to the client. */
const VIEWER_KEYS = Object.freeze(['user_id', 'rec', 'paths', 'shorts_viewer'] as const);
/** rec_get_config answers the first four even when its settings row is missing; the rest otherwise. */
const REC_REQUIRED_KEYS = Object.freeze(['enabled', 'learning', 'surfaces', 'homeFeedSessions'] as const);
const REC_OPTIONAL_KEYS = Object.freeze(['personalizationAllowed', 'onboarded'] as const);
const PATHS_FLAG_KEYS = Object.freeze(
  ['paths_enabled', 'related_videos_enabled', 'path_suggestions_enabled', 'contextual_paths_enabled'] as const,
);
const SHORTS_VIEWER_KEYS = Object.freeze(['publishable_pages', 'can_moderate'] as const);
const PAGE_KEYS = Object.freeze(['id', 'name', 'logo_url', 'category', 'suspended'] as const);

// ── Validators: positive, exact ─────────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The object's keys are exactly `keys` — no more, no fewer. */
function hasExactKeys(value: Json, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isTextOrNull = (value: unknown): boolean => value === null || typeof value === 'string';

export interface SharedShortsConfig {
  enabled: boolean;
  publishing_enabled: boolean;
  processing_enabled: boolean;
  sponsored_enabled: boolean;
  limits: Record<(typeof SHORTS_LIMIT_KEYS)[number], number>;
}
export interface SharedConfig {
  shorts: SharedShortsConfig;
  support_contact_id: string | null;
}

export function isSharedConfig(value: unknown): value is SharedConfig {
  if (!isRecord(value) || !hasExactKeys(value, SHARED_KEYS)) return false;
  const support = value.support_contact_id;
  if (!(support === null || (typeof support === 'string' && UUID_RE.test(support)))) return false;
  const shorts = value.shorts;
  if (!isRecord(shorts) || !hasExactKeys(shorts, SHARED_SHORTS_KEYS)) return false;
  if (!isBool(shorts.enabled) || !isBool(shorts.publishing_enabled)
    || !isBool(shorts.processing_enabled) || !isBool(shorts.sponsored_enabled)) return false;
  const limits = shorts.limits;
  return isRecord(limits) && hasExactKeys(limits, SHORTS_LIMIT_KEYS)
    && SHORTS_LIMIT_KEYS.every((key) => isCount(limits[key]));
}

export interface ViewerConfig {
  user_id: string;
  rec: Json;
  paths: Json;
  shorts_viewer: { publishable_pages: Json[]; can_moderate: boolean };
}

function isRecConfig(value: unknown): value is Json {
  if (!isRecord(value)) return false;
  const allowed = new Set<string>([...REC_REQUIRED_KEYS, ...REC_OPTIONAL_KEYS]);
  if (!Object.keys(value).every((key) => allowed.has(key))) return false;
  if (!REC_REQUIRED_KEYS.every((key) => key in value)) return false;
  if (!isBool(value.enabled) || !isBool(value.learning) || !isBool(value.homeFeedSessions)) return false;
  if (!REC_OPTIONAL_KEYS.every((key) => !(key in value) || isBool(value[key]))) return false;
  const surfaces = value.surfaces;
  return isRecord(surfaces) && Object.values(surfaces).every(isBool);
}

function isPathsConfig(value: unknown): value is Json {
  return isRecord(value) && hasExactKeys(value, [...PATHS_FLAG_KEYS, 'max_events_per_batch'])
    && PATHS_FLAG_KEYS.every((key) => isBool(value[key])) && isCount(value.max_events_per_batch);
}

function isPublishablePage(value: unknown): value is Json {
  return isRecord(value) && hasExactKeys(value, PAGE_KEYS)
    && typeof value.id === 'string' && UUID_RE.test(value.id)
    && isTextOrNull(value.name) && isTextOrNull(value.logo_url) && isTextOrNull(value.category)
    && isBool(value.suspended);
}

export function isViewerConfig(value: unknown, userId: string): value is ViewerConfig {
  if (!isRecord(value) || !hasExactKeys(value, VIEWER_KEYS)) return false;
  // Defence in depth against a routing bug: an answer about another account is never served.
  if (value.user_id !== userId) return false;
  if (!isRecConfig(value.rec) || !isPathsConfig(value.paths)) return false;
  const viewer = value.shorts_viewer;
  return isRecord(viewer) && hasExactKeys(viewer, SHORTS_VIEWER_KEYS)
    && Array.isArray(viewer.publishable_pages) && viewer.publishable_pages.every(isPublishablePage)
    && isBool(viewer.can_moderate);
}

// ── The two reads ───────────────────────────────────────────────────────────────────────────────

/** config_shared_bundle() over PostgREST with the service-role key. Throws unless the answer is valid. */
async function fetchSharedConfig(env: ConfigBundleEnv): Promise<SharedConfig> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new ConfigUnavailable('missing', 'shared');
  const startedAt = Date.now();
  const record = (outcome: 'ok' | 'http' | 'transient' | 'statement', code: string | null = null) =>
    recordDbCall(env, { fn: 'config_shared_bundle', transport: 'postgrest', outcome, code, ms: Date.now() - startedAt, units: 1 });
  let response: Response;
  try {
    response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/config_shared_bundle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: '{}',
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
  } catch {
    record('transient');
    throw new ConfigUnavailable('failed', 'shared');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    record('http', String(response.status));
    // PostgREST answers 404 for a function it does not know: the migration is not applied yet.
    throw new ConfigUnavailable(response.status === 404 ? 'missing' : 'failed', 'shared');
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    record('statement');
    throw new ConfigUnavailable('failed', 'shared');
  }
  record('ok');
  if (!isSharedConfig(value)) throw new ConfigUnavailable('failed', 'shared');
  return value;
}

/** Shared tier: colo → KV → the service-role read. Only an answer that passed the allow-list is kept. */
export async function loadSharedConfig(env: ConfigBundleEnv): Promise<SharedConfig> {
  const key = cacheKeys.configShared();
  const local = await coloGet(key, isSharedConfig);
  if (local) return local;
  const value = await cacheGetOrSet(env, {
    key,
    ttlSeconds: TTL.CONFIG_SHARED,
    resource: 'config_shared',
    load: () => fetchSharedConfig(env),
    validate: isSharedConfig,
  });
  await coloPut(key, value, COLO_TTL_SECONDS);
  return value;
}

/** config_viewer_bundle() as the caller. Never cached. Throws unless the answer is valid and about them. */
export async function loadViewerConfig(env: ConfigBundleEnv, token: string, userId: string): Promise<ViewerConfig> {
  let result: { ok: boolean; status: number; data: unknown };
  try {
    result = await callUserRpc('config_viewer_bundle', {}, token, env);
  } catch {
    throw new ConfigUnavailable('failed', 'viewer');
  }
  // callUserRpc RESOLVES on a non-2xx and turns an unparseable body into {}: check both, positively.
  if (result.status === 404) throw new ConfigUnavailable('missing', 'viewer');
  if (!result.ok || !isViewerConfig(result.data, userId)) throw new ConfigUnavailable('failed', 'viewer');
  return result.data;
}

export interface ConfigBundlePayload {
  v: 1;
  rec: Json;
  paths: Json;
  shorts: SharedShortsConfig & ViewerConfig['shorts_viewer'];
  support_contact_id: string | null;
}

export function composeBundle(shared: SharedConfig, viewer: ViewerConfig): ConfigBundlePayload {
  return {
    v: 1,
    rec: viewer.rec,
    paths: viewer.paths,
    shorts: { ...shared.shorts, ...viewer.shorts_viewer },
    support_contact_id: shared.support_contact_id,
  };
}

// ── The route ───────────────────────────────────────────────────────────────────────────────────

export async function handleConfigBundle(
  request: Request,
  env: ConfigBundleEnv,
  deps: ConfigBundleDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);

  const off = () => deps.json({ error: 'Not found.', code: 'CONFIG_BUNDLE_OFF' }, 404);
  if (!configBundleServes(env, userId) || !env.SUPABASE_SERVICE_ROLE_KEY) return off();

  if (env.CONFIG_RATE_LIMIT) {
    try {
      const { success } = await env.CONFIG_RATE_LIMIT.limit({ key: `config:${userId}` });
      if (!success) {
        return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED', retryAfterSeconds: 60 }, 429, { 'Retry-After': '60' });
      }
    } catch { /* coarse limiter down: the per-call database work is one function call either way */ }
  }

  try {
    const [shared, viewer] = await Promise.all([loadSharedConfig(env), loadViewerConfig(env, token, userId)]);
    // Per viewer: the json helper marks it no-store, so no shared proxy or browser cache keeps it.
    return deps.json(composeBundle(shared, viewer));
  } catch (error) {
    const unavailable = error instanceof ConfigUnavailable ? error : null;
    console.log(JSON.stringify({
      msg: 'config_bundle_unavailable',
      part: unavailable?.part ?? 'unknown',
      reason: unavailable?.reason ?? 'error',
    }));
    if (unavailable?.reason === 'missing') return off();
    return deps.json({ error: 'Configuration is temporarily unavailable.', code: 'CONFIG_UNAVAILABLE' }, 503, { 'Retry-After': '15' });
  }
}
