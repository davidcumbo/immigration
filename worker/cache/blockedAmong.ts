/**
 * Per-viewer cache for `rec_blocked_among`.
 *
 * The Home aggregator already folds blocks into `feed_page_overlay`. Everywhere else
 * (playback mint, legacy feed strip, Short hubs) still calls the RPC once per request
 * with a similar author set — the same viewer scrolling the same window paid that cost
 * repeatedly. Cache the answer for ~120s under the verified user id + a hash of
 * the candidate ids, and keep a viewer-scoped union of blocked + already-checked ids so
 * overlapping author windows only RPC the unknown remainder. Fail-closed on a miss that
 * cannot load: callers that used to hide content when the RPC failed keep doing so.
 */

import { cacheGetOrSet, cacheGet, cacheSet } from './cache';
import { cacheKeys } from './keys';
import type { RedisEnv } from './redis';
import { TTL } from './ttl';

export type BlockedAmongCaller = (
  name: 'rec_blocked_among',
  body: { p_ids: string[] },
  token: string,
  env: RedisEnv,
  options?: { get?: boolean },
) => Promise<{ ok: boolean; data: unknown }>;

function isUuidList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string');
}

type ViewerBlockState = { blocked: string[]; checked: string[] };

function isViewerBlockState(value: unknown): value is ViewerBlockState {
  if (!value || typeof value !== 'object') return false;
  const v = value as ViewerBlockState;
  return isUuidList(v.blocked) && isUuidList(v.checked);
}

async function idsHash(ids: readonly string[]): Promise<string> {
  const sorted = [...ids].filter((id) => typeof id === 'string' && id.length > 0).sort();
  const bytes = new TextEncoder().encode(sorted.join(','));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

/**
 * Which of `ids` this viewer has blocked. Cached ~120s per (viewer, id-set) and via a
 * viewer-scoped union of prior among answers. Returns null when the check cannot answer
 * (same fail-closed signal as a failed RPC).
 */
export async function blockedAmongCached(
  env: RedisEnv,
  args: {
    userId: string;
    token: string;
    ids: readonly string[];
    call: BlockedAmongCaller;
  },
): Promise<string[] | null> {
  const unique = Array.from(new Set(args.ids.filter((id) => typeof id === 'string' && id.length > 0)));
  if (unique.length === 0) return [];

  const hash = await idsHash(unique);
  try {
    return await cacheGetOrSet(env, {
      key: cacheKeys.blockedAmong(args.userId, hash),
      ttlSeconds: TTL.BLOCKED_AMONG,
      resource: 'blocked_among',
      validate: isUuidList,
      load: async () => {
        const prior = await cacheGet<ViewerBlockState>(
          env,
          cacheKeys.blockedViewer(args.userId),
          isViewerBlockState,
          'blocked_viewer',
        ).catch(() => null);
        const checked = new Set(prior?.checked ?? []);
        const blocked = new Set(prior?.blocked ?? []);
        const unknown = unique.filter((id) => !checked.has(id));

        if (unknown.length > 0) {
          const check = await args.call('rec_blocked_among', { p_ids: unknown }, args.token, env, { get: true });
          if (!check.ok || !Array.isArray(check.data)) throw new Error('rec_blocked_among_failed');
          for (const id of unknown) checked.add(id);
          for (const id of check.data) {
            if (typeof id === 'string') blocked.add(id);
          }
          await cacheSet(
            env,
            cacheKeys.blockedViewer(args.userId),
            { blocked: Array.from(blocked), checked: Array.from(checked) },
            TTL.BLOCKED_VIEWER,
            'blocked_viewer',
          ).catch(() => undefined);
        }

        return unique.filter((id) => blocked.has(id));
      },
    });
  } catch {
    return null;
  }
}
