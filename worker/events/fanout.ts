/**
 * Fan-out on write: a newly approved post goes to the front of its followers' lists.
 *
 * Runs in the queue consumer (one message per published post), never in a request:
 *
 *   feed.post_published ─▶ who follows the author / the page? (Postgres, keyset pages of
 *                           1 000, service role, bounded) ─▶ ZADD on each follower's list (Redis)
 *
 * THE CELEBRITY RULE. Fan-out is O(followers) by definition. Past FANOUT_MAX_FOLLOWERS the
 * message is acknowledged WITHOUT fanning out: a page with a hundred thousand followers would
 * otherwise turn one post into a hundred thousand writes, every time. Those accounts are
 * served fan-out-on-read instead — their posts are in the shared pool (the newest approved
 * posts, refreshed in the background), and the viewer's vector says they follow the author,
 * so the ranker already lifts them (w_social). The two paths meet in the aggregator: the
 * following list adds what the pool may have aged out of, for ordinary accounts.
 *
 * Redis unconfigured: nothing to write to; the message is acknowledged (not retried — retrying
 * cannot make Redis appear). Postgres unavailable: retried with the consumer's backoff.
 */

import { fanOutToFollowing } from '../cache/redisStructures';
import { redisCacheIsEnabled, type RedisEnv } from '../cache/redis';
import type { FeedEventV1 } from './dbEvents';

export const FANOUT_PAGE_SIZE = 1_000;
/** Above this many followers an account is a "celebrity": no fan-out, served on read. */
export const FANOUT_MAX_FOLLOWERS = 10_000;
const FOLLOWERS_TIMEOUT_MS = 10_000;

export interface FanoutEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export type FanoutResult =
  | { status: 'done'; followers: number; lists: number }
  | { status: 'skipped'; reason: 'redis_off' | 'no_service_role_key' | 'celebrity' | 'no_author' }
  | { status: 'failed'; reason: 'followers_unavailable' };

interface FollowerSource {
  table: 'business_followers' | 'user_follows';
  /** The column that names the followed account/page. */
  column: 'business_id' | 'followed_id';
  /** The column that names the follower. */
  select: 'user_id' | 'follower_id';
  value: string;
}

function headers(key: string, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json', ...extra };
}

/**
 * One page of follower ids, keyset-paged on the follower column (never OFFSET: the brief's
 * rule, and the only paging that stays O(page) however many followers there are).
 */
async function followerPage(env: FanoutEnv, source: FollowerSource, after: string | null, doFetch: typeof fetch): Promise<string[] | null> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY!;
  const params = new URLSearchParams({ select: source.select, [source.column]: `eq.${source.value}`, order: `${source.select}.asc`, limit: String(FANOUT_PAGE_SIZE) });
  if (after) params.append(source.select, `gt.${after}`);
  try {
    const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/${source.table}?${params}`, {
      headers: headers(key),
      signal: AbortSignal.timeout(FOLLOWERS_TIMEOUT_MS),
    });
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); return null; }
    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows)) return null;
    return rows.map((row) => (row as Record<string, unknown>)[source.select]).filter((id): id is string => typeof id === 'string');
  } catch {
    return null;
  }
}

/** How many followers, from PostgREST's Content-Range (estimated past db-max-rows: cheap, and enough for a threshold). */
async function followerCount(env: FanoutEnv, source: FollowerSource, doFetch: typeof fetch): Promise<number | null> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY!;
  const params = new URLSearchParams({ select: source.select, [source.column]: `eq.${source.value}`, limit: '1' });
  try {
    const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/${source.table}?${params}`, {
      method: 'HEAD',
      headers: headers(key, { Prefer: 'count=estimated' }),
      signal: AbortSignal.timeout(FOLLOWERS_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const total = Number((response.headers.get('Content-Range') ?? '').split('/')[1]);
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

export async function fanOutPublishedPost(env: FanoutEnv, event: FeedEventV1, doFetch: typeof fetch = fetch): Promise<FanoutResult> {
  if (!redisCacheIsEnabled(env)) return { status: 'skipped', reason: 'redis_off' };
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { status: 'skipped', reason: 'no_service_role_key' };
  const sources: FollowerSource[] = [];
  if (event.business_id) sources.push({ table: 'business_followers', column: 'business_id', select: 'user_id', value: event.business_id });
  if (event.author_id) sources.push({ table: 'user_follows', column: 'followed_id', select: 'follower_id', value: event.author_id });
  if (sources.length === 0) return { status: 'skipped', reason: 'no_author' };

  let total = 0;
  for (const source of sources) {
    const count = await followerCount(env, source, doFetch);
    if (count === null) return { status: 'failed', reason: 'followers_unavailable' };
    total += count;
  }
  if (total > FANOUT_MAX_FOLLOWERS) return { status: 'skipped', reason: 'celebrity' };

  const publishedAtMs = Date.parse(event.published_at) || Date.now();
  let lists = 0;
  for (const source of sources) {
    let after: string | null = null;
    // Bounded by the count just taken, plus one page of slack for follows that arrived since.
    for (let pages = 0; pages <= FANOUT_MAX_FOLLOWERS / FANOUT_PAGE_SIZE; pages += 1) {
      const page = await followerPage(env, source, after, doFetch);
      if (page === null) return { status: 'failed', reason: 'followers_unavailable' };
      if (page.length === 0) break;
      lists += await fanOutToFollowing(env, page, event.post_id, publishedAtMs);
      if (page.length < FANOUT_PAGE_SIZE) break;
      after = page[page.length - 1];
    }
  }
  return { status: 'done', followers: total, lists };
}
