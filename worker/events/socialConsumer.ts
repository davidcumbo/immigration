/**
 * Queue consumer for `himmih-social-toggles` — applies desired-state social writes in batches.
 * One PostgREST RPC per message (social_apply_desired_state); receipts make retries safe.
 */
import { fullJitter, type BackoffPolicy } from '../../src/lib/reconnectBackoff';
import { isSocialToggleMessageV1, rpcKind, type SocialToggleMessageV1 } from './socialToggle';

export interface SocialConsumerEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export const SOCIAL_APPLY_RPC = 'social_apply_desired_state';
export const SOCIAL_APPLY_TIMEOUT_MS = 15_000;
export const SOCIAL_QUEUE_NAME = 'himmih-social-toggles';
/** Queue retry window: 15s base, capped at 10 minutes (matches the prior fixed schedule). */
const SOCIAL_TOGGLE_RETRY_POLICY: BackoffPolicy = Object.freeze({ baseMs: 15_000, capMs: 600_000 });

type ApplyStatus = 'applied' | 'duplicate' | 'forbidden' | 'failed';

async function applyOne(env: SocialConsumerEnv, message: SocialToggleMessageV1): Promise<ApplyStatus> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return 'failed';
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${SOCIAL_APPLY_RPC}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    },
    body: JSON.stringify({
      p_user_id: message.userId,
      p_kind: rpcKind(message.toggle),
      p_entity_id: message.entityId,
      p_desired: message.desired,
      p_message_id: message.id,
    }),
    signal: AbortSignal.timeout(SOCIAL_APPLY_TIMEOUT_MS),
  });
  if (!response.ok) return 'failed';
  const body = (await response.json().catch(() => null)) as { status?: string } | null;
  const status = body?.status;
  if (status === 'applied' || status === 'duplicate' || status === 'forbidden') return status;
  return 'failed';
}

export async function consumeSocialToggleBatch(
  batch: MessageBatch<unknown>,
  env: SocialConsumerEnv,
): Promise<void> {
  let applied = 0;
  let duplicate = 0;
  let forbidden = 0;
  let failed = 0;
  let poison = 0;

  for (const delivery of batch.messages) {
    const body = delivery.body;
    if (!isSocialToggleMessageV1(body)) {
      poison += 1;
      delivery.ack();
      continue;
    }
    try {
      const status = await applyOne(env, body);
      if (status === 'applied' || status === 'duplicate' || status === 'forbidden') {
        if (status === 'applied') applied += 1;
        else if (status === 'duplicate') duplicate += 1;
        else forbidden += 1;
        delivery.ack();
      } else {
        failed += 1;
        delivery.retry({
          delaySeconds: Math.max(1, Math.round(fullJitter(Math.max(1, delivery.attempts), SOCIAL_TOGGLE_RETRY_POLICY) / 1000)),
        });
      }
    } catch {
      failed += 1;
      delivery.retry({
        delaySeconds: Math.max(1, Math.round(fullJitter(Math.max(1, delivery.attempts), SOCIAL_TOGGLE_RETRY_POLICY) / 1000)),
      });
    }
  }

  console.log(JSON.stringify({
    msg: 'social_toggle_batch',
    received: batch.messages.length,
    applied,
    duplicate,
    forbidden,
    failed,
    poison,
  }));
}
