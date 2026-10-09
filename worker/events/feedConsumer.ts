/**
 * Queue consumer for `himmih-feed-events` — fan-out on write (worker/events/fanout.ts).
 *
 * One message per published post. Each is fanned out to its followers' lists and then
 * acknowledged; a message whose followers could not be read (Postgres unavailable) is retried
 * with the same jittered backoff the engagement consumer uses, and after max_retries (wrangler
 * config) lands in `himmih-feed-events-dlq`. A message this consumer cannot read is
 * acknowledged and counted, never retried.
 *
 * Idempotent by construction: ZADD of the same (post, score) into the same list is a no-op, so
 * an at-least-once redelivery changes nothing.
 */

import { isFeedEventV1 } from './dbEvents';
import { fanOutPublishedPost } from './fanout';
import type { FanoutEnv } from './fanout';
import { retryDelaySeconds } from './consumer';

/** Must match the consumer entry in wrangler.worker.jsonc. */
export const FEED_QUEUE_NAME = 'himmih-feed-events';

export interface FeedConsumeSummary {
  received: number;
  poison: number;
  done: number;
  skipped: number;
  retried: number;
  /** Follower lists written across the batch. */
  lists: number;
}

export async function consumeFeedEventBatch(
  batch: MessageBatch<unknown>,
  env: FanoutEnv,
  deps: { fetch?: typeof fetch; random?: () => number; fanOut?: typeof fanOutPublishedPost } = {},
): Promise<FeedConsumeSummary> {
  const fanOut = deps.fanOut ?? fanOutPublishedPost;
  const random = deps.random ?? Math.random;
  const summary: FeedConsumeSummary = { received: batch.messages.length, poison: 0, done: 0, skipped: 0, retried: 0, lists: 0 };

  // Sequential on purpose: one post's fan-out can be ten pages of a thousand followers, and
  // max_concurrency (wrangler config) already bounds how many batches run at once.
  for (const message of batch.messages) {
    if (!isFeedEventV1(message.body)) {
      message.ack();
      summary.poison += 1;
      continue;
    }
    const result = await fanOut(env, message.body, deps.fetch ?? fetch);
    if (result.status === 'failed') {
      message.retry({ delaySeconds: retryDelaySeconds(message.attempts, random) });
      summary.retried += 1;
    } else {
      message.ack();
      if (result.status === 'done') {
        summary.done += 1;
        summary.lists += result.lists;
      } else {
        summary.skipped += 1;
      }
    }
  }

  // One payload-free line per delivery. Never a post id or an account id.
  console.log(JSON.stringify({ msg: 'feed_event_batch', ...summary }));
  return summary;
}
