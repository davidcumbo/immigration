/**
 * Drop limited-reach items for everyone except the author.
 * A missing reach mirror leaves the item in place; Postgres remains the filter.
 */

import type { RedisEnv } from '../cache/redis';
import type { HomePagePayload } from '../feed/aggregator';
import type { BlendItem } from '../feed/blending';
import { readContentReach } from './reach';

export async function dropLimitedReach<T extends { id?: unknown }>(
  items: T[],
  viewerId: string,
  authorOf: (item: T) => string | null,
  env: RedisEnv,
): Promise<T[]> {
  if (items.length === 0) return items;
  const kept: T[] = [];
  const reaches = await Promise.all(items.map(async (item) => {
    if (typeof item.id !== 'string') return null;
    return readContentReach(env, item.id);
  }));
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const reach = reaches[index];
    const author = authorOf(item);
    if (reach !== null && reach < 1 && author !== viewerId) continue;
    kept.push(item);
  }
  return kept;
}

function rowId(row: { id?: unknown }): string | null {
  return typeof row.id === 'string' ? row.id : null;
}

/** Re-apply the reach mirror to a Home payload, including a colo-cache hit. */
export async function filterHomeLimitedReach(
  payload: HomePagePayload,
  viewerId: string,
  env: RedisEnv,
): Promise<HomePagePayload> {
  const posts = await dropLimitedReach(
    payload.page.posts,
    viewerId,
    (post) => typeof post.author_id === 'string' ? post.author_id : null,
    env,
  );
  const turismo = await dropLimitedReach(
    payload.page.turismo,
    viewerId,
    (story) => typeof story.user_id === 'string' ? story.user_id : null,
    env,
  );
  const stories = await dropLimitedReach(payload.stories, viewerId, (story) => story.user_id, env);
  const rows = await dropLimitedReach(
    payload.shorts.rows,
    viewerId,
    (short) => typeof short.author_user_id === 'string' ? short.author_user_id : null,
    env,
  );
  const postIds = new Set(posts.map(rowId).filter((id): id is string => id !== null));
  const storyIds = new Set(stories.map((story) => story.id));
  const shortIds = new Set(rows.map((short) => short.id));
  const blend: BlendItem[] | undefined = payload.blend?.flatMap((item): BlendItem[] => {
    if (item.kind === 'story_tray') {
      const storyIdsKept = item.storyIds.filter((id) => storyIds.has(id));
      return storyIdsKept.length > 0 ? [{ ...item, storyIds: storyIdsKept }] : [];
    }
    if (item.kind === 'short') return shortIds.has(item.id) ? [item] : [];
    if (item.kind === 'home' || item.kind === 'fyp') return postIds.has(item.id) ? [item] : [];
    return [item];
  });
  return {
    ...payload,
    page: { ...payload.page, posts, turismo },
    stories,
    shorts: { ...payload.shorts, rows },
    overlay: {
      ...payload.overlay,
      order: payload.overlay.order.filter((id) => postIds.has(id)),
      story_order: payload.overlay.story_order.filter((id) => storyIds.has(id)),
    },
    ...(blend ? { blend } : {}),
  };
}
