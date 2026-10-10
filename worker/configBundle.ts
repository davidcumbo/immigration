/**
 * GET /api/config/bundle?parts=rec,paths,shorts,support — the app's configuration reads through the
 * Worker instead of the browser calling PostgREST directly, ONLY the parts the caller asked for.
 *
 * WHY. The browser read its configuration from four functions, each a direct browser → PostgREST
 * request: rec_get_config (Home), paths_get_config (Short cards, video posts), shorts_get_config
 * (Shorts) and support_contact_id (Messages). pg_stat_statements on 2026-10-10: 2 321 + 412 + 167 + 210
 * calls since 2026-09-02, at 12.7 / 3.6 / 9.1 / 1.9 ms mean — mostly cold backends, not work.
 *
 * WHAT IS SHARED AND WHAT IS NOT — read from the LIVE function definitions, not assumed:
 *
 *   support      support_contact_id()   identical for every member (no auth.uid(), no role): the
 *                                        first admin by role update time, else the support account.
 *                                        → the ONE shared cache entry, colo → KV.
 *   rec          rec_get_config()       per viewer: rollout bucket + is_admin (rec_is_enabled_for,
 *                                        rec_home_feed_sessions_enabled_for) and the viewer's own
 *                                        preferences row. Only `surfaces` is the same for everyone.
 *   paths        paths_get_config()     per viewer: paths_is_enabled_for (is_admin + bucket).
 *   shorts       shorts_get_config()    the settings are shared, but publishable_pages (the pages this
 *                                        account may publish for) and can_moderate (its role) are not.
 *
 * The per-viewer parts are answered by THE SAME FUNCTIONS the browser called, with the caller's own
 * token, never stored anywhere: for each part the database runs the statement it ran before. Their
 * viewer-independent fields (rec's surfaces, the Shorts settings) ride inside that call for free —
 * caching them apart would need a second call.
 *
 * WHAT IT COSTS, AND WHY IT SHIPS OFF (2026-10-10). The route confirms the caller's token with
 * Supabase Auth (getUserId) and the direct read never did: one confirmation is GET /auth/v1/user,
 * five statements on the database. It rides free only when another Worker request confirmed the same
 * token in the last minute, or goes out with it in the same isolate (getUserId shares one confirmation
 * among simultaneous requests). On 2026-10-09's real traffic that left CONFIG_BUNDLE "on" at +1.2 to
 * +66 statements per member-hour above "off", never fewer; the shared support contact saved at most
 * one read that day. So wrangler.worker.jsonc ships it "off", and switched off it answers 404 BEFORE
 * confirming the token: the client's probe costs no Auth call and no statement.
 * worker/configBundleAuth.test.ts pins those cases on the real Worker; docs/lembretes-de-carga.md
 * §10 has the arithmetic and what would make it worth turning on.
 *
 * `shorts_get_config` was deliberately never cached (memory: project_redis_cache_layer): it mixes the
 * settings with per-user authorization state, and the shareable half is a cheap singleton read. Both
 * reasons still hold, and this route still never caches it.
 *
 * WHY NOT ONE DATABASE FUNCTION FOR EVERYTHING — the round-1 design, withdrawn on measurement
 * (2026-10-10). A `config_viewer_bundle(p_parts)` that composed the three functions cost MORE on every
 * path, at request level as PostgREST runs it (its set_config + the RPC statement with the JSON body
 * for p_parts; median of 6 fresh backends, then 300 warm requests each, in an aborted transaction on
 * production): Home {rec} 3.62 → 4.65 ms cold, 0.133 → 0.176 ms warm; {paths} 2.43 → 3.48 / 0.094 →
 * 0.129; Shorts 4.08 → 4.81 / 0.416 → 0.458; and even rec+paths merged into ONE request cost more than
 * the two old requests (5.44 → 5.78 cold, 0.240 → 0.246 warm): the json_to_record of the body and the
 * plpgsql frame cost more than the request they saved. So the parts asked for together are one request
 * from the browser, and the Worker calls the old functions in parallel.
 *
 * The shared entry is accepted only if its keys are EXACTLY the reviewed allow-list below; anything
 * else answers 503 and caches nothing.
 *
 * FAILURE IS NEVER VISIBLE. 404 CONFIG_BUNDLE_OFF while the switch excludes the caller or the rate
 * limiter is not bound; 400 for a parts list that is not exactly a set of known parts; 429 past the
 * flood cap; 503 for a limiter that throws or any answer that is not positively valid. On every one of
 * them the client keeps its direct RPC for that part. One part that fails fails the whole answer, so
 * the client then reads every part it asked for directly.
 */
import { cacheGetOrSet } from './cache/cache';
import { cacheKeys } from './cache/keys';
import type { RedisEnv } from './cache/redis';
import { TTL } from './cache/ttl';
import { coloGet, coloPut } from './feed/edgeCache';
import { recordDbCall } from './platform/dbMetrics';
import { inRollout, parseRolloutPercent } from './platform/rollout';
import { callUserRpc, type SupabaseRpcEnv } from './supabaseRpc';

export const CONFIG_BUNDLE_ROUTE = '/api/config/bundle';
const ROLLOUT_FEATURE = 'config-bundle';
/**
 * The colo copy in front of KV. Put with a fixed lifetime after a KV read, so the bound on how old the
 * support contact can be is TTL.CONFIG_SHARED + this — the KV edge cache adds nothing on top, because
 * every KV read checks the envelope's absolute expiresAt (worker/cache/cache.ts kvGet).
 */
export const COLO_TTL_SECONDS = 60;

/** Every part a caller may ask for, in the order the answer and the cache use. */
export const CONFIG_PARTS = Object.freeze(['rec', 'paths', 'shorts', 'support'] as const);
export type ConfigPart = (typeof CONFIG_PARTS)[number];
type ViewerPart = Exclude<ConfigPart, 'support'>;

/** The function that answers each per-viewer part: the very one the browser calls directly. */
const VIEWER_FUNCTIONS: Readonly<Record<ViewerPart, string>> = Object.freeze({
  rec: 'rec_get_config',
  paths: 'paths_get_config',
  shorts: 'shorts_get_config',
});

/** "rec,paths,shorts,support" is 24 characters; anything much longer is not a parts list. */
const PARTS_MAX_LENGTH = 40;

export interface ConfigBundleEnv extends RedisEnv, SupabaseRpcEnv {
  /** "off" (default) | "on". */
  CONFIG_BUNDLE?: string;
  /** 0–100, share of accounts served while "on" (default 100). */
  CONFIG_BUNDLE_PERCENT?: string;
  /** Per-account flood cap (wrangler `ratelimits`). REQUIRED: without it the route answers 404. */
  CONFIG_RATE_LIMIT?: RateLimit;
  DB_METRICS?: AnalyticsEngineDataset;
}

export interface ConfigBundleDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  json: (body: unknown, status?: number, extra?: Record<string, string>) => Response;
}

/**
 * On for at least one account: the exact string "on", a share above 0 and the flood cap bound.
 * Decided before the caller's token is confirmed, so a switched-off route costs no Auth call.
 */
export function configBundleOpen(env: ConfigBundleEnv): boolean {
  return (env.CONFIG_BUNDLE ?? 'off').trim().toLowerCase() === 'on'
    && parseRolloutPercent(env.CONFIG_BUNDLE_PERCENT, 100) > 0
    && Boolean(env.CONFIG_RATE_LIMIT);
}

/** True only for the exact string "on", and only for accounts inside the rollout share. */
export function configBundleServes(env: ConfigBundleEnv, userId: string): boolean {
  if ((env.CONFIG_BUNDLE ?? 'off').trim().toLowerCase() !== 'on') return false;
  return inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.CONFIG_BUNDLE_PERCENT, 100));
}

/**
 * The `parts` query parameter: exactly one, a comma-separated set of known parts, no repeats, no
 * empty items. Returned in canonical order; null for anything else (untrusted input, refused whole).
 */
export function parseConfigParts(url: URL): ConfigPart[] | null {
  const values = url.searchParams.getAll('parts');
  if (values.length !== 1) return null;
  const raw = values[0];
  if (raw.length === 0 || raw.length > PARTS_MAX_LENGTH) return null;
  const asked = new Set<string>();
  for (const item of raw.split(',')) {
    if (!(CONFIG_PARTS as readonly string[]).includes(item) || asked.has(item)) return null;
    asked.add(item);
  }
  return CONFIG_PARTS.filter((part) => asked.has(part));
}

export class ConfigUnavailable extends Error {
  constructor(readonly part: ConfigPart, readonly reason: string) {
    super(`config_${part}_${reason}`);
    this.name = 'ConfigUnavailable';
  }
}

// ── The allow-lists and validators: positive, exact ────────────────────────────────────────────

/** Every key the SHARED cache entry may hold. Nothing here may depend on who is asking. */
export const SHARED_KEYS = Object.freeze(['support_contact_id'] as const);

/** rec_get_config answers the first four even when its settings row is missing; the rest otherwise. */
export const REC_REQUIRED_KEYS = Object.freeze(['enabled', 'learning', 'surfaces', 'homeFeedSessions'] as const);
export const REC_OPTIONAL_KEYS = Object.freeze(['personalizationAllowed', 'onboarded'] as const);
export const PATHS_KEYS = Object.freeze([
  'paths_enabled', 'related_videos_enabled', 'path_suggestions_enabled', 'contextual_paths_enabled', 'max_events_per_batch',
] as const);
export const SHORTS_KEYS = Object.freeze([
  'enabled', 'publishing_enabled', 'processing_enabled', 'sponsored_enabled', 'limits', 'publishable_pages', 'can_moderate',
] as const);
export const SHORTS_LIMIT_KEYS = Object.freeze([
  'max_duration_seconds', 'max_source_bytes', 'max_width', 'max_height',
  'max_frame_rate', 'caption_max_chars', 'upload_ttl_seconds',
] as const);
const PAGE_KEYS = Object.freeze(['id', 'name', 'logo_url', 'category', 'suspended'] as const);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The object's keys are exactly `keys` — no more, no fewer. */
function hasExactKeys(value: Json, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isTextOrNull = (value: unknown): boolean => value === null || typeof value === 'string';
const isUuidOrNull = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && UUID_RE.test(value));

export interface SharedConfig {
  support_contact_id: string | null;
}

export function isSharedConfig(value: unknown): value is SharedConfig {
  return isRecord(value) && hasExactKeys(value, SHARED_KEYS) && isUuidOrNull(value.support_contact_id);
}

export function isRecConfig(value: unknown): value is Json {
  if (!isRecord(value)) return false;
  const allowed = new Set<string>([...REC_REQUIRED_KEYS, ...REC_OPTIONAL_KEYS]);
  if (!Object.keys(value).every((key) => allowed.has(key))) return false;
  if (!REC_REQUIRED_KEYS.every((key) => Object.hasOwn(value, key))) return false;
  if (!isBool(value.enabled) || !isBool(value.learning) || !isBool(value.homeFeedSessions)) return false;
  if (!REC_OPTIONAL_KEYS.every((key) => !Object.hasOwn(value, key) || isBool(value[key]))) return false;
  const surfaces = value.surfaces;
  return isRecord(surfaces) && Object.values(surfaces).every(isBool);
}

export function isPathsConfig(value: unknown): value is Json {
  return isRecord(value) && hasExactKeys(value, PATHS_KEYS)
    && PATHS_KEYS.every((key) => (key === 'max_events_per_batch' ? isCount(value[key]) : isBool(value[key])));
}

function isPublishablePage(value: unknown): boolean {
  return isRecord(value) && hasExactKeys(value, PAGE_KEYS)
    && typeof value.id === 'string' && UUID_RE.test(value.id)
    && isTextOrNull(value.name) && isTextOrNull(value.logo_url) && isTextOrNull(value.category)
    && isBool(value.suspended);
}

export function isShortsConfig(value: unknown): value is Json {
  if (!isRecord(value) || !hasExactKeys(value, SHORTS_KEYS)) return false;
  if (!isBool(value.enabled) || !isBool(value.publishing_enabled) || !isBool(value.processing_enabled)
    || !isBool(value.sponsored_enabled) || !isBool(value.can_moderate)) return false;
  const limits = value.limits;
  if (!isRecord(limits) || !hasExactKeys(limits, SHORTS_LIMIT_KEYS) || !SHORTS_LIMIT_KEYS.every((key) => isCount(limits[key]))) {
    return false;
  }
  return Array.isArray(value.publishable_pages) && value.publishable_pages.every(isPublishablePage);
}

const VALIDATORS: Readonly<Record<ViewerPart, (value: unknown) => boolean>> = Object.freeze({
  rec: isRecConfig,
  paths: isPathsConfig,
  shorts: isShortsConfig,
});

// ── The reads ───────────────────────────────────────────────────────────────────────────────────

/**
 * One function as the caller, through PostgREST. callUserRpc RESOLVES on a non-2xx and turns an
 * unparseable body into {}: so the status is checked, and the caller validates the value positively.
 */
async function callAsViewer(env: ConfigBundleEnv, token: string, part: ConfigPart, fn: string): Promise<unknown> {
  const startedAt = Date.now();
  const record = (outcome: 'ok' | 'http' | 'transient', code: string | null = null) =>
    recordDbCall(env, { fn, transport: 'postgrest', outcome, code, ms: Date.now() - startedAt, units: 1 });
  let result: { ok: boolean; status: number; data: unknown };
  try {
    result = await callUserRpc(fn, {}, token, env);
  } catch {
    record('transient');
    throw new ConfigUnavailable(part, 'network');
  }
  if (!result.ok) {
    record('http', String(result.status));
    throw new ConfigUnavailable(part, `http_${result.status}`);
  }
  record('ok');
  return result.data;
}

/** A per-viewer part: never cached, never shared. Throws unless the answer is positively valid. */
export async function loadViewerPart(env: ConfigBundleEnv, token: string, part: ViewerPart): Promise<Json> {
  const value = await callAsViewer(env, token, part, VIEWER_FUNCTIONS[part]);
  if (!VALIDATORS[part](value)) throw new ConfigUnavailable(part, 'shape');
  return value as Json;
}

/**
 * The shared entry, loaded WITH THE CALLER'S TOKEN, never the service role, so a member whose grant
 * was tightened cannot FILL the cache (memory: project_redis_cache_layer). An entry already cached is
 * still served to every signed-in caller until it expires (≤ 300 s), whatever their grant — harmless
 * only because the value is the same for everyone: support_contact_id() has no auth.uid() and no role
 * check, hence the one global key. Re-check that if its definition ever changes. A null (no admin
 * yet) is a valid answer and is cached like any other for up to 300 s; before this route the browser
 * asked again on every call while it was null.
 */
async function fetchSharedConfig(env: ConfigBundleEnv, token: string): Promise<SharedConfig> {
  const id = await callAsViewer(env, token, 'support', 'support_contact_id');
  if (!isUuidOrNull(id)) throw new ConfigUnavailable('support', 'shape');
  return { support_contact_id: id };
}

/** Shared tier: colo → KV → the read. Only an answer that passed the allow-list is kept. */
export async function loadSharedConfig(env: ConfigBundleEnv, token: string): Promise<SharedConfig> {
  const key = cacheKeys.configShared();
  const local = await coloGet(key, isSharedConfig);
  if (local) return local;
  const value = await cacheGetOrSet(env, {
    key,
    ttlSeconds: TTL.CONFIG_SHARED,
    resource: 'config_shared',
    load: () => fetchSharedConfig(env, token),
    validate: isSharedConfig,
  });
  await coloPut(key, value, COLO_TTL_SECONDS);
  return value;
}

export interface ConfigBundlePayload {
  v: 1;
  rec?: Json;
  paths?: Json;
  shorts?: Json;
  support_contact_id?: string | null;
}

/** Exactly the parts asked for, all of them valid — or a throw. One failing part fails the answer. */
export async function buildBundle(env: ConfigBundleEnv, token: string, parts: readonly ConfigPart[]): Promise<ConfigBundlePayload> {
  const values = await Promise.all(parts.map((part) => (part === 'support'
    ? loadSharedConfig(env, token).then((shared) => shared.support_contact_id)
    : loadViewerPart(env, token, part))));
  const payload: ConfigBundlePayload = { v: 1 };
  parts.forEach((part, index) => {
    if (part === 'support') payload.support_contact_id = values[index] as string | null;
    else payload[part] = values[index] as Json;
  });
  return payload;
}

// ── The route ───────────────────────────────────────────────────────────────────────────────────

export async function handleConfigBundle(
  request: Request,
  env: ConfigBundleEnv,
  deps: ConfigBundleDeps,
): Promise<Response> {
  // Switched off for everyone, or without its flood cap (a route that would serve unlimited stays
  // off): 404 BEFORE the token is confirmed. The client asks a switched-off route about once every
  // ten minutes, and that probe must cost no Auth call and no database statement. It says only
  // that the route is off — the same answer for every caller.
  const off = () => deps.json({ error: 'Not found.', code: 'CONFIG_BUNDLE_OFF' }, 404);
  // (The binding is tested again here only so TypeScript knows it is present below.)
  if (!configBundleOpen(env) || !env.CONFIG_RATE_LIMIT) return off();

  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);

  // The share of accounts, decided on the VERIFIED account.
  if (!configBundleServes(env, userId)) return off();

  // Fails CLOSED: a limiter that cannot answer refuses, and the client reads its parts directly.
  let allowed: boolean;
  try {
    ({ success: allowed } = await env.CONFIG_RATE_LIMIT.limit({ key: `config:${userId}` }));
  } catch {
    return deps.json({ error: 'Configuration is temporarily unavailable.', code: 'CONFIG_UNAVAILABLE' }, 503, { 'Retry-After': '15' });
  }
  if (!allowed) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED', retryAfterSeconds: 60 }, 429, { 'Retry-After': '60' });
  }

  const parts = parseConfigParts(new URL(request.url));
  if (!parts) return deps.json({ error: 'Invalid parts.', code: 'INVALID_PARTS' }, 400);

  try {
    // Per viewer: the json helper marks it no-store, so no shared proxy or browser cache keeps it.
    return deps.json(await buildBundle(env, token, parts));
  } catch (error) {
    const unavailable = error instanceof ConfigUnavailable ? error : null;
    console.log(JSON.stringify({
      msg: 'config_bundle_unavailable',
      part: unavailable?.part ?? 'unknown',
      reason: unavailable?.reason ?? 'error',
    }));
    return deps.json({ error: 'Configuration is temporarily unavailable.', code: 'CONFIG_UNAVAILABLE' }, 503, { 'Retry-After': '15' });
  }
}
