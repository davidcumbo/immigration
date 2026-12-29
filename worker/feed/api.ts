/**
 * GET /api/home/page — the Home aggregator's route (worker/feed/aggregator.ts).
 *
 * ROLLOUT (no deploy to move between steps)
 *   HOME_AGGREGATOR          "off" (default) | "on"
 *   HOME_AGGREGATOR_PERCENT  0–100, share of accounts served while "on" (default 100)
 *
 *   off, or outside the share → 404 AGGREGATOR_OFF, and the Feed keeps today's requests.
 *   The same answer is given while the database functions do not exist yet (migration
 *   20261007110000 not applied): nothing can be switched on before its data is there.
 *
 * Per-viewer colo cache: ten seconds, keyed by the VERIFIED account id and the cursor, so two
 * tabs or a refresh within ten seconds cost nothing and no viewer can ever read another's page.
 */

import {
  assembleHomePage, assembleHomePageLite, hasWarmHomeLiteShell, HOME_LITE_SESSION_ID,
  type AggregatorEnv, type HomePagePayload,
} from './aggregator';
import { LeafUnavailable } from './leaves';
import { decodeCursor, type PoolStory } from './ranker';
import { loadOwnShadowbannedStories, mergeOwnShadowbannedStories } from '../profile/stories';
import { filterHomeLimitedReach } from '../trust/reachFilter';
import type { RedisEnv } from '../cache/redis';
import { inRollout, parseRolloutPercent } from '../platform/rollout';

export const HOME_PAGE_ROUTE = '/api/home/page';
const ROLLOUT_FEATURE = 'home-aggregator';
// 30s: under multi-colo soak / refresh storms the same viewer+cursor hits colo cache
// instead of rebuilding page-0 (rank+overlay) every time.
const RESPONSE_CACHE_SECONDS = 30;
const CURSOR_MAX = 512;
const EXCLUDE_MAX = 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Cap concurrent assembleHomePage calls in one isolate. Under multi-k soaks, dozens of
 * page-0 ranks in the same isolate blew the 128 MB memory limit (~50k OOM events). A short
 * wait for a slot converts burst 503s into 2xx; only true saturation returns HOME_BUSY.
 */
/** Raised after 1.0.12/13 soaks stayed OOM-free; unique-token soaks need more parallel assembles per isolate. */
export const HOME_ASSEMBLE_MAX_IN_FLIGHT = 8;
/**
 * No long wait when full slots are taken — fall through to the lite shell immediately.
 * Waiting 600ms before lite was the p50 floor under 1.0.15 unique-token soaks (~1.4s at 1k).
 */
export const HOME_ASSEMBLE_WAIT_MS = 0;
/**
 * When full slots are saturated, serve a cold shared-shell page (2xx) instead of HOME_BUSY.
 * Lite path is memory-cheap (isolate-memoized rank + no overlay RPC); high parallelism is OK.
 */
export const HOME_ASSEMBLE_LITE_MAX_IN_FLIGHT = 128;
export const HOME_ASSEMBLE_LITE_WAIT_MS = 50;
let homeAssembleInFlight = 0;
let homeAssembleLiteInFlight = 0;
export function resetHomeAssembleInFlightForTests(): void {
  homeAssembleInFlight = 0;
  homeAssembleLiteInFlight = 0;
}

async function acquireHomeAssembleSlot(): Promise<boolean> {
  if (homeAssembleInFlight >= HOME_ASSEMBLE_MAX_IN_FLIGHT) return false;
  homeAssembleInFlight += 1;
  return true;
}

async function acquireHomeAssembleLiteSlot(): Promise<boolean> {
  if (HOME_ASSEMBLE_LITE_WAIT_MS <= 0) {
    if (homeAssembleLiteInFlight >= HOME_ASSEMBLE_LITE_MAX_IN_FLIGHT) return false;
    homeAssembleLiteInFlight += 1;
    return true;
  }
  const deadline = Date.now() + HOME_ASSEMBLE_LITE_WAIT_MS;
  while (homeAssembleLiteInFlight >= HOME_ASSEMBLE_LITE_MAX_IN_FLIGHT) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  homeAssembleLiteInFlight += 1;
  return true;
}

export interface HomeApiEnv {
  HOME_AGGREGATOR?: string;
  HOME_AGGREGATOR_PERCENT?: string;
  HOME_RATE_LIMIT?: RateLimit;
}

export interface HomeApiDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string | null): Promise<string | null>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  /** ctx.waitUntil — work that may finish after the response (remembering what was shown). */
  waitUntil?: (promise: Promise<unknown>) => void;
  assemble?: typeof assembleHomePage;
  assembleLite?: typeof assembleHomePageLite;
  now?: () => number;
  /** When true (authorized himmih-soak), skip the human flood cap so capacity soaks are not 429-masked. */
  skipHomeRateLimit?: boolean;
}

export function homeAggregatorServes(env: HomeApiEnv, userId: string): boolean {
  if ((env.HOME_AGGREGATOR ?? 'off').trim().toLowerCase() !== 'on') return false;
  return inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.HOME_AGGREGATOR_PERCENT, 100));
}

function responseCache(): Cache | null {
  const global = globalThis as { caches?: { default?: Cache } };
  return global.caches?.default ?? null;
}

async function cacheKeyFor(userId: string, cursor: string, exclude: string): Promise<Request> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${cursor}|${exclude}`));
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return new Request(`https://feed.himmih.internal/home/${userId}/${hex}`);
}

/**
 * Stable across reminted playback tokens, generatedAt, and a fresh session UUID on page 0.
 * Fingerprint is the visible card ids + viewer overlay flags for this page.
 */
async function homePageEtag(payload: HomePagePayload): Promise<string> {
  const fingerprint = [
    payload.page.posts.map((p) => p.id).join(','),
    payload.stories.map((s) => s.id).join(','),
    payload.shorts.rows.map((r) => r.id).join(','),
    (payload.overlay.stamped ?? []).join(','),
    (payload.overlay.saved ?? []).join(','),
    (payload.overlay.reposted ?? []).join(','),
  ].join('|');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprint));
  return `"${Array.from(new Uint8Array(digest).slice(0, 16)).map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
}

export async function handleHomePage(request: Request, env: HomeApiEnv & AggregatorEnv & RedisEnv, deps: HomeApiDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!homeAggregatorServes(env, userId)) return deps.json({ error: 'Home aggregator is not enabled.', code: 'AGGREGATOR_OFF' }, 404);

  const url = new URL(request.url);
  const cursorRaw = url.searchParams.get('cursor') ?? '';
  if (cursorRaw.length > CURSOR_MAX) return deps.json({ error: 'Invalid cursor.', code: 'INVALID_INPUT' }, 400);
  const excludeShorts = (url.searchParams.get('exclude') ?? '').split(',').filter((id) => UUID_RE.test(id)).slice(0, EXCLUDE_MAX);

  if (env.HOME_RATE_LIMIT && !deps.skipHomeRateLimit) {
    try {
      const { success } = await env.HOME_RATE_LIMIT.limit({ key: `home:${userId}` });
      if (!success) return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED', retryAfterSeconds: 60 }, 429, { 'Retry-After': '60' });
    } catch { /* coarse limiter down: the per-viewer cache and the database's own limits still apply */ }
  }

  const cache = responseCache();
  const key = cache ? await cacheKeyFor(userId, cursorRaw, excludeShorts.join(',')) : null;
  if (cache && key) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) {
      const cachedEtag = hit.headers.get('ETag');
      const ifNoneMatch = request.headers.get('If-None-Match');
      // Reach can drop after the page was cached, so a matching ETag is not enough to answer 304.
      const cachedPayload = await hit.clone().json().catch(() => null) as HomePagePayload | null;
      if (cachedPayload?.page && Array.isArray(cachedPayload.page.posts) && Array.isArray(cachedPayload.stories) && cachedPayload.shorts && Array.isArray(cachedPayload.shorts.rows) && cachedPayload.overlay) {
        const filteredHit = await filterHomeLimitedReach(cachedPayload, userId, env);
        const hitEtag = await homePageEtag(filteredHit);
        if (ifNoneMatch && ifNoneMatch === hitEtag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: hitEtag,
              'Cache-Control': `private, max-age=${RESPONSE_CACHE_SECONDS}`,
              Vary: 'Authorization',
              'X-Home-Cache': 'colo',
            },
          });
        }
        return deps.json(filteredHit, 200, {
          'Cache-Control': `private, max-age=${RESPONSE_CACHE_SECONDS}`,
          Vary: 'Authorization',
          'X-Home-Cache': 'colo',
          ETag: hitEtag,
        });
      }
      return new Response(hit.body, {
        status: 200,
        headers: {
          ...Object.fromEntries(hit.headers),
          'Cache-Control': `private, max-age=${RESPONSE_CACHE_SECONDS}`,
          Vary: 'Authorization',
          'X-Home-Cache': 'colo',
          ...(cachedEtag ? { ETag: cachedEtag } : {}),
        },
      });
    }
  }

  let payload!: HomePagePayload;
  let degraded: 'lite' | null = null;
  const assembleArgs = {
    env, token, userId, cursor: cursorRaw || null, excludeShorts, waitUntil: deps.waitUntil, now: deps.now,
  };
  const nowMs = deps.now?.() ?? Date.now();
  const decodedCursor = cursorRaw ? decodeCursor(cursorRaw) : null;
  // Cold page-0 and shared-lite scroll: lite first. Full personalized assemble only for
  // real per-viewer session cursors — otherwise free full slots keep eating p50 under soak.
  const preferLite = !cursorRaw || decodedCursor?.s === HOME_LITE_SESSION_ID;

  const leafFail = (error: unknown, msg: string): Response => {
    if (error instanceof LeafUnavailable && error.reason === 'missing') {
      return deps.json({ error: 'Home aggregator is not enabled.', code: 'AGGREGATOR_OFF' }, 404);
    }
    console.error(JSON.stringify({
      msg,
      leaf: error instanceof LeafUnavailable ? error.leaf : 'unknown',
      reason: error instanceof LeafUnavailable ? error.reason : undefined,
      err: String((error as Error)?.message || error).slice(0, 200),
    }));
    return deps.json({ error: 'Home is temporarily unavailable.', code: 'SERVER_ERROR', retryAfterSeconds: 15 }, 503, { 'Retry-After': '15' });
  };

  const runLite = async (warmOnly: boolean): Promise<Response | null> => {
    try {
      payload = await (deps.assembleLite ?? assembleHomePageLite)({ ...assembleArgs, warmOnly });
      degraded = 'lite';
      return null;
    } catch (error) {
      return leafFail(error, warmOnly ? 'home_aggregator_warm_lite_failed' : 'home_aggregator_lite_failed');
    }
  };

  const runFull = async (): Promise<Response | null> => {
    try {
      payload = await (deps.assemble ?? assembleHomePage)(assembleArgs);
      return null;
    } catch (error) {
      return leafFail(error, 'home_aggregator_failed');
    }
  };

  if (preferLite) {
    // Page-0 goes through the lite assemble so a viewer who already saw the shared
    // posts gets a different first page. The shell itself stays cached.
    // Page-0 / shared-lite: never take a concurrency slot and never HOME_BUSY.
    // Shell build is coalesced per isolate; waiters share one promise (1.0.17+).
    const failed = await runLite(false);
    if (failed) {
      // Missing aggregator leaves stay 404; other failures → empty 200 (not HOME_BUSY).
      if (failed.status === 404) return failed;
      return deps.json({
        cursor: null,
        page: { posts: [], turismo: [], events: [], help: [] },
        overlay: { stamped: [], reposted: [], saved: [], blocked: [], order: [], story_order: [] },
        stories: [],
        shorts: { rows: [], tokens: {}, ttl: 60 },
        reasons: {},
        personalized: false,
        generatedAt: new Date(nowMs).toISOString(),
      }, 200, { 'X-Home-Degraded': 'empty', 'Cache-Control': 'private, max-age=5', Vary: 'Authorization' });
    }
  } else if (await acquireHomeAssembleSlot()) {
    try {
      const failed = await runFull();
      if (failed) return failed;
    } finally {
      homeAssembleInFlight = Math.max(0, homeAssembleInFlight - 1);
    }
  } else if (await acquireHomeAssembleLiteSlot()) {
    try {
      const failed = await runLite(false);
      if (failed) return failed;
    } finally {
      homeAssembleLiteInFlight = Math.max(0, homeAssembleLiteInFlight - 1);
    }
  } else if (hasWarmHomeLiteShell(nowMs)) {
    const failed = await runLite(true);
    if (failed) return failed;
  } else {
    return deps.json(
      { error: 'Home is busy.', code: 'HOME_BUSY', retryAfterSeconds: 2 },
      503,
      { 'Retry-After': '2' },
    );
  }

  // Shared story lists stay ready-only. The author still sees a story whose reach was limited.
  if (!cursorRaw && payload.stories) {
    const own = await loadOwnShadowbannedStories(userId, token, env);
    if (own.length > 0) {
      const stories = mergeOwnShadowbannedStories(payload.stories, own.map((row) => ({
        ...row,
        topics: Array.isArray(row.topics) ? row.topics : [],
        author_groups: Array.isArray(row.author_groups) ? row.author_groups : [],
        recent_views: typeof row.recent_views === 'number' ? row.recent_views : 0,
        country_id: typeof row.country_id === 'string' ? row.country_id : null,
        expires_at: typeof row.expires_at === 'string' ? row.expires_at : null,
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date(0).toISOString(),
      }))) as PoolStory[];
      payload = {
        ...payload,
        stories,
        page: { ...payload.page, turismo: mergeOwnShadowbannedStories(payload.page.turismo, own) },
        overlay: { ...payload.overlay, story_order: stories.map((story) => story.id) },
      };
    }
  }

  payload = await filterHomeLimitedReach(payload, userId, env);

  // Lite responses share cold rank — skip SHA-256 etag work on the hot path.
  const etag = degraded === 'lite'
    ? `"lite-${payload.page.posts[0]?.id ?? '0'}-${payload.overlay.order.length}"`
    : await homePageEtag(payload);
  const responseHeaders: Record<string, string> = {
    ETag: etag,
    'Cache-Control': `private, max-age=${RESPONSE_CACHE_SECONDS}`,
    Vary: 'Authorization',
  };
  if (degraded) responseHeaders['X-Home-Degraded'] = degraded;
  const ifNoneMatch = request.headers.get('If-None-Match');
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: responseHeaders,
    });
  }

  const response = deps.json(payload, 200, responseHeaders);
  // Personalized full pages only — lite shells are shared cold rank; do not pin them per viewer.
  if (cache && key && !degraded) {
    const copy = new Response(JSON.stringify(payload), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${RESPONSE_CACHE_SECONDS}`,
        ETag: etag,
      },
    });
    await cache.put(key, copy).catch(() => undefined);
  }
  return response;
}
