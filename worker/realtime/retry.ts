/**
 * Queue consumer for `himmih-chat-hub` — re-publishes an event to the shards that did not take it.
 *
 * Runs in the realtime Worker (it owns the shard objects). Idempotent: shards dedupe by message
 * id, so a frame that did arrive the first time is not shown twice. Bounded: the queue's
 * max_retries then its dead letter queue; a message this consumer cannot read is acknowledged.
 */

import { retryDelaySeconds } from '../events/consumer';
import { isChatRetryMessageV1, publishToTargets, type PublishEnv } from './publish';

export const CHAT_RETRY_QUEUE_NAME = 'himmih-chat-hub';

export interface ChatRetrySummary {
  received: number;
  poison: number;
  done: number;
  retried: number;
}

export async function consumeChatRetryBatch(
  batch: MessageBatch<unknown>,
  env: PublishEnv,
  deps: { random?: () => number } = {},
): Promise<ChatRetrySummary> {
  const random = deps.random ?? Math.random;
  const summary: ChatRetrySummary = { received: batch.messages.length, poison: 0, done: 0, retried: 0 };
  for (const message of batch.messages) {
    if (!isChatRetryMessageV1(message.body)) {
      message.ack();
      summary.poison += 1;
      continue;
    }
    const result = await publishToTargets(env, message.body.event, message.body.targets);
    if (result.failed.length === 0) {
      message.ack();
      summary.done += 1;
    } else {
      message.retry({ delaySeconds: retryDelaySeconds(message.attempts, random) });
      summary.retried += 1;
    }
  }
  console.log(JSON.stringify({ msg: 'chat_retry_batch', ...summary }));
  return summary;
}
