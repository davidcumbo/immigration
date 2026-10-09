/**
 * FeedPoolRefresher — one Durable Object that turns a burst of "this pool changed" signals
 * into ONE database read and ONE cache write.
 *
 *   db-event route ─▶ POST /schedule?pool=posts ─▶ alarm in 5 s ─▶ alarm(): refresh the pools
 *   db-event route ─▶ POST /schedule?pool=posts ─┘ (folded into the same alarm)
 *
 * WHY NOT DELETE THE CACHED POOL. At scale, deleting `feed:pool:posts` on every post change
 * would send the next request in every colo to the database at once (a stampede per post, tens
 * of times a second). Refreshing it in the background keeps the cached copy serving while the
 * new one is being built, and the five-second coalescing window bounds the database to at most
 * one pool read per five seconds whatever the write rate. The cron (every 5 minutes) remains the
 * safety net if this object is ever unavailable.
 *
 * One global instance (`idFromName('global')`): the work is bounded by the write rate, not the
 * number of viewers, and a single object handles far more schedule calls than posts will ever
 * arrive. Storage holds only the set of pending pool names.
 *
 * The refresh runs on whichever transport refreshFeedPools chooses (worker/db/transport.ts, path
 * `pools`): this object hands its env through unchanged, so the switch, the shadow comparison and
 * the circuit apply to the alarm exactly as they apply to the cron.
 */

import { refreshFeedPools, FEED_POOLS, type FeedPool, type LeavesEnv } from './leaves';

export const REFRESH_COALESCE_MS = 5_000;

export class FeedPoolRefresher implements DurableObject {
  constructor(private readonly state: DurableObjectState, private readonly env: LeavesEnv) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/schedule') return new Response('Not found', { status: 404 });
    const pool = url.searchParams.get('pool');
    if (!pool || !(FEED_POOLS as readonly string[]).includes(pool)) return Response.json({ error: 'Unknown pool.' }, { status: 400 });

    const pending = new Set((await this.state.storage.get<FeedPool[]>('pending')) ?? []);
    pending.add(pool as FeedPool);
    await this.state.storage.put('pending', Array.from(pending));

    let at = await this.state.storage.getAlarm();
    if (at === null) {
      at = Date.now() + REFRESH_COALESCE_MS;
      await this.state.storage.setAlarm(at);
    }
    return Response.json({ scheduled: true, at, pending: Array.from(pending) });
  }

  async alarm(): Promise<void> {
    const pending = (await this.state.storage.get<FeedPool[]>('pending')) ?? [];
    await this.state.storage.delete('pending');
    if (pending.length === 0) return;
    try {
      const outcome = await refreshFeedPools(this.env, fetch, pending);
      console.log(JSON.stringify({ msg: 'feed_pools_refresh', trigger: 'db_event', ...outcome }));
    } catch (error) {
      // Never rethrow: the runtime would retry the alarm with backoff, and the cron is already
      // the retry. A pool that was not refreshed here keeps serving until it is.
      console.error(JSON.stringify({ msg: 'feed_pools_refresh_failed', reason: (error as Error)?.name ?? 'unknown' }));
    }
  }
}
