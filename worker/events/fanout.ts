/**
 * Fan-out on write: a newly approved post goes to the front of its followers' lists.
 *
 * Runs in the queue consumer (one message per published post), never in a request:
 *
 *   feed.post_published ─▶ who follows the author / the page? (Postgres: feed_follower_count,
 *                           then keyset pages of 1 000 from feed_follower_page — bounded, run
 *                           as service_role over PostgREST or as himmih_edge over the edge
 *                           connection) ─▶ ZADD on each follower's list (Redis)
 *
 * THE CELEBRITY RULE. Fan-out is O(followers) by definition. Past FANOUT_MAX_FOLLOWERS the
 * message is acknowledged WITHOUT fanning out: a page with a hundred thousand followers would
 * otherwise turn one post into a hundred thousand writes, every time. Those accounts are
 * served fan-out-on-read instead — their posts are in the shared pool (the newest approved
 * posts, refreshed in the background), and the viewer's vector says they follow the author,
 * so the ranker already lifts them (w_social). The two paths meet in the aggregator: the
 * following list adds what the pool may have aged out of, for ordinary accounts. The count is
 * exact and bounded at one past the ceiling (feed_follower_count stops counting there), so a
 * planner estimate can never skip a real fan-out as "celebrity" on a small table, and a huge
 * follower set is never scanned past the threshold.
 *
 * TWO TRANSPORTS, THE SAME TWO FUNCTIONS. The transport is chosen once per event
 * (worker/db/transport.ts: EDGE_DB "on", path "fanout"; keyed on the event id). After an edge
 * failure of any kind — noted, so a configuration error opens the circuit for every path — the
 * rest of that event, the failed call included, runs over PostgREST. Both transports record one
 * metrics point per call (worker/platform/dbMetrics.ts), units being the followers a page holds.
 *
 * Redis unconfigured: nothing to write to; the message is acknowledged (not retried — retrying
 * cannot make Redis appear). Postgres unavailable: retried with the consumer's backoff.
 */

import { fanOutToFollowing, pushStory, setPostData } from '../cache/redisStructures';
import { redisCacheIsEnabled } from '../cache/redis';
import { edgeDbCall } from '../db/hyperdrive';
import { edgeTransportFor, noteEdgeAnswer, type EdgeTransportEnv, type Transport } from '../db/transport';
import { recordDbCall, type DbOutcome } from '../platform/dbMetrics';
import type { FeedEventV1 } from './dbEvents';

export const FANOUT_PAGE_SIZE = 1_000;
/**
 * Above this many followers an account is a "celebrity": no fan-out write, served on read.
 * Raised to 25k so creators up to that size still get batched ZADDs (1k/page + inter-page delay)
 * instead of one giant loop that times out the queue consumer.
 */
export const FANOUT_MAX_FOLLOWERS = 25_000;
/** Pause between follower pages so a 20k fan-out cannot monopolise the consumer. */
export const FANOUT_PAGE_DELAY_MS = 25;
export const FOLLOWER_COUNT_RPC = 'feed_follower_count';
export const FOLLOWER_PAGE_RPC = 'feed_follower_page';
const FOLLOWERS_TIMEOUT_MS = 10_000;

function pageDelayMs(env: FanoutEnv): number {
  const raw = (env as { FEED_FANOUT_PAGE_DELAY_MS?: string }).FEED_FANOUT_PAGE_DELAY_MS;
  if (raw === undefined || raw === '') return FANOUT_PAGE_DELAY_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : FANOUT_PAGE_DELAY_MS;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FanoutEnv extends EdgeTransportEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export type FanoutResult =
  | { status: 'done'; followers: number; lists: number }
  | { status: 'skipped'; reason: 'redis_off' | 'no_service_role_key' | 'celebrity' | 'no_author' }
  | { status: 'failed'; reason: 'followers_unavailable' };

/** What feed_follower_count / feed_follower_page take as p_source and p_id. */
interface FollowerSource {
  source: 'business' | 'user';
  id: string;
}

type FollowerFn = typeof FOLLOWER_COUNT_RPC | typeof FOLLOWER_PAGE_RPC;
type FollowerAnswer = { ok: true; data: unknown } | { ok: false; transport: Transport };
type FollowerRpc = (fn: FollowerFn, args: Record<string, unknown>, units: number) => Promise<FollowerAnswer>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** AbortSignal.timeout fires a DOMException named TimeoutError; anything else thrown by fetch is the network. */
function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'TimeoutError';
}

/** One follower function on one transport, with the same arguments either way. */
async function followerRpc(env: FanoutEnv, doFetch: typeof fetch, transport: Transport, fn: FollowerFn, args: Record<string, unknown>, units: number): Promise<FollowerAnswer> {
  if (transport === 'edge') {
    const answer = await edgeDbCall(env, fn, args, { units });
    await noteEdgeAnswer(env, answer);
    if (!answer.ok) {
      // Payload-free: the path, the kind and the code — never an account or post id.
      console.log(JSON.stringify({ msg: 'edge_db_failure', path: 'fanout', kind: answer.kind, code: answer.code }));
      return { ok: false, transport: 'edge' };
    }
    return { ok: true, data: answer.data };
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY!;
  const startedAt = Date.now();
  const record = (outcome: DbOutcome, code: string | null): void =>
    recordDbCall(env, { fn, transport: 'postgrest', outcome, code, ms: Date.now() - startedAt, units });
  try {
    const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(FOLLOWERS_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      record('http', String(response.status));
      return { ok: false, transport: 'postgrest' };
    }
    const data: unknown = await response.json();
    record('ok', null);
    return { ok: true, data };
  } catch (error) {
    record(isTimeout(error) ? 'timeout' : 'transient', null);
    return { ok: false, transport: 'postgrest' };
  }
}

/**
 * How many followers, exactly, up to one past the celebrity ceiling — the function stops
 * counting there, so this is O(min(followers, 10 001)) however large the account.
 */
async function followerCount(rpc: FollowerRpc, source: FollowerSource): Promise<number | null> {
  const answer = await rpc(FOLLOWER_COUNT_RPC, { p_source: source.source, p_id: source.id, p_cap: FANOUT_MAX_FOLLOWERS + 1 }, 1);
  if (!answer.ok) return null;
  return typeof answer.data === 'number' && Number.isInteger(answer.data) && answer.data >= 0 ? answer.data : null;
}

/**
 * One page of follower ids, keyset-paged on the follower uuid (never OFFSET: the brief's rule,
 * and the only paging that stays O(page) however many followers there are). PostgREST answers a
 * JSON array for `setof uuid`; the edge module aggregates the set into one array as well.
 */
async function followerPage(rpc: FollowerRpc, source: FollowerSource, after: string | null, expected: number): Promise<string[] | null> {
  const answer = await rpc(FOLLOWER_PAGE_RPC, { p_source: source.source, p_id: source.id, p_after: after, p_limit: FANOUT_PAGE_SIZE }, expected);
  if (!answer.ok || !Array.isArray(answer.data)) return null;
  return answer.data.filter((id): id is string => typeof id === 'string' && UUID_RE.test(id));
}

export async function fanOutPublishedPost(env: FanoutEnv, event: FeedEventV1, doFetch: typeof fetch = fetch): Promise<FanoutResult> {
  if (!redisCacheIsEnabled(env)) return { status: 'skipped', reason: 'redis_off' };
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { status: 'skipped', reason: 'no_service_role_key' };
  const sources: FollowerSource[] = [];
  if (event.business_id) sources.push({ source: 'business', id: event.business_id });
  if (event.author_id) sources.push({ source: 'user', id: event.author_id });
  if (sources.length === 0) return { status: 'skipped', reason: 'no_author' };

  // One transport per event. After an edge failure the rest of the event — the call that failed
  // included — runs over PostgREST; both run the same two SQL functions.
  let transport: Transport = await edgeTransportFor(env, 'fanout', event.id);
  const rpc: FollowerRpc = async (fn, args, units) => {
    const answer = await followerRpc(env, doFetch, transport, fn, args, units);
    if (answer.ok || answer.transport === 'postgrest') return answer;
    transport = 'postgrest';
    return followerRpc(env, doFetch, transport, fn, args, units);
  };

  const counted: Array<{ source: FollowerSource; count: number }> = [];
  let total = 0;
  for (const source of sources) {
    const count = await followerCount(rpc, source);
    if (count === null) return { status: 'failed', reason: 'followers_unavailable' };
    counted.push({ source, count });
    total += count;
  }
  if (total > FANOUT_MAX_FOLLOWERS) return { status: 'skipped', reason: 'celebrity' };

  const publishedAtMs = Date.parse(event.published_at) || Date.now();
  const isStory = event.kind === 'feed.story_published';
  const delayMs = pageDelayMs(env);
  const startedAt = Date.now();
  // Hydration seed — ids and timestamps only; full caption/media filled on first hydrate miss.
  await setPostData(env, event.post_id, {
    author_id: event.author_id ?? event.business_id ?? undefined,
    type: isStory ? 'story' : 'post',
    created_at: event.published_at,
  }).catch(() => false);
  let lists = 0;
  let batchIndex = 0;
  for (const { source, count } of counted) {
    let after: string | null = null;
    let paged = 0;
    // Bounded by the count just taken, plus one page of slack for follows that arrived since.
    for (let pages = 0; pages <= FANOUT_MAX_FOLLOWERS / FANOUT_PAGE_SIZE; pages += 1) {
      // The followers this page is expected to hold, from the count: the metrics' unit, the
      // same on both transports.
      const expected = Math.max(1, Math.min(FANOUT_PAGE_SIZE, count - paged));
      const page = await followerPage(rpc, source, after, expected);
      if (page === null) return { status: 'failed', reason: 'followers_unavailable' };
      if (page.length === 0) break;
      const batchStarted = Date.now();
      lists += isStory
        ? await pushStory(env, page, event.post_id, publishedAtMs)
        : await fanOutToFollowing(env, page, event.post_id, publishedAtMs);
      batchIndex += 1;
      console.log(JSON.stringify({
        msg: 'fanout_batch',
        post_id: event.post_id,
        source: source.source,
        batch: batchIndex,
        size: page.length,
        delay_ms: delayMs,
        batch_ms: Date.now() - batchStarted,
        elapsed_ms: Date.now() - startedAt,
      }));
      paged += page.length;
      if (page.length < FANOUT_PAGE_SIZE) break;
      after = page[page.length - 1];
      await sleep(delayMs);
    }
  }
  console.log(JSON.stringify({
    msg: 'fanout_done',
    post_id: event.post_id,
    followers: total,
    lists,
    batches: batchIndex,
    elapsed_ms: Date.now() - startedAt,
  }));
  return { status: 'done', followers: total, lists };
}
