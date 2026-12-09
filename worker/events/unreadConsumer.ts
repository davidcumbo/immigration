/**
 * Consumer for `himmih-unread-counters` — applies bump/set to Redis/KV.
 * Idempotency: bump uses message id only for logging; duplicate +1 on retry can overshoot
 * slightly (badge numbers are soft). set is absolute and self-heals. Failures retry with jitter.
 */

import { fullJitter, type BackoffPolicy } from '../../src/lib/reconnectBackoff';
import { bumpUnreadCounter, setUnreadCounter } from '../cache/unreadCounters';
import type { RedisEnv } from '../cache/redis';
import {
  isUnreadCounterMessageV1,
  UNREAD_COUNTER_QUEUE_NAME,
  type UnreadCounterMessageV1,
} from './unreadCounter';

export { UNREAD_COUNTER_QUEUE_NAME };

export type UnreadConsumerEnv = RedisEnv;

const RETRY_POLICY: BackoffPolicy = Object.freeze({ baseMs: 15_000, capMs: 600_000 });

async function applyOne(env: UnreadConsumerEnv, message: UnreadCounterMessageV1): Promise<boolean> {
  if (message.kind === 'unread.bump') {
    const next = await bumpUnreadCounter(env, message.channel, message.userId, message.delta);
    return next != null;
  }
  const next = await setUnreadCounter(env, message.channel, message.userId, message.value);
  return next != null;
}

export async function consumeUnreadCounterBatch(
  batch: MessageBatch<unknown>,
  env: UnreadConsumerEnv,
): Promise<void> {
  let applied = 0;
  let failed = 0;
  let poison = 0;

  for (const delivery of batch.messages) {
    const body = delivery.body;
    if (!isUnreadCounterMessageV1(body)) {
      poison += 1;
      delivery.ack();
      continue;
    }
    try {
      const ok = await applyOne(env, body);
      if (ok) {
        applied += 1;
        delivery.ack();
      } else {
        // Redis and KV both off/down — retry; nothing to apply until a store is back.
        failed += 1;
        delivery.retry({
          delaySeconds: Math.max(1, Math.round(fullJitter(Math.max(1, delivery.attempts), RETRY_POLICY) / 1000)),
        });
      }
    } catch {
      failed += 1;
      delivery.retry({
        delaySeconds: Math.max(1, Math.round(fullJitter(Math.max(1, delivery.attempts), RETRY_POLICY) / 1000)),
      });
    }
  }

  console.log(JSON.stringify({
    msg: 'unread_counter_batch',
    received: batch.messages.length,
    applied,
    failed,
    poison,
  }));
}
