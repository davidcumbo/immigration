/**
 * A story's public comment thread. A miss performs exactly one authenticated PostgREST RPC
 * (get_story_comments), which is SECURITY INVOKER and re-checks the story's own visibility
 * independently of RLS — see the migration's header comment for why that makes the payload
 * safe to share across every viewer who can reach the story at all.
 *
 * Explicitly excludes any per-viewer field. "Did I like this comment" stays a separate,
 * small, uncached client query, exactly like CommentSection.tsx already runs for post/short
 * comments — baking a per-viewer value into a globally-shared cache entry would leak one
 * viewer's like state to whoever reads the entry next.
 */
import { cacheGetOrSet, cacheInvalidate } from './cache';
import { cacheKeys } from './keys';
import { callJsonRpc, type RpcEnv } from './rpc';
import { TTL } from './ttl';

export interface StoryCommentRow {
  id: string;
  parent_id: string | null;
  author_id: string;
  content: string;
  /** Voice note under /media/audios/… when the comment is audio (optional for older rows). */
  media_url?: string | null;
  created_at: string;
  likes_count: number;
  full_name: string | null;
  avatar_url: string | null;
}

function isStoryCommentRow(value: unknown): value is StoryCommentRow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  const mediaOk = row.media_url === undefined || row.media_url === null || typeof row.media_url === 'string';
  return typeof row.id === 'string'
    && typeof row.author_id === 'string'
    && typeof row.content === 'string'
    && typeof row.created_at === 'string'
    && mediaOk;
}

export function isStoryCommentRows(value: unknown): value is StoryCommentRow[] {
  return Array.isArray(value) && value.every(isStoryCommentRow);
}

export function loadStoryComments(env: RpcEnv, token: string, storyId: string): Promise<StoryCommentRow[]> {
  return cacheGetOrSet<StoryCommentRow[]>(env, {
    key: cacheKeys.storyComments(storyId),
    ttlSeconds: TTL.STORY_COMMENTS,
    resource: 'story_comments',
    validate: isStoryCommentRows,
    load: async () => {
      const payload = await callJsonRpc(env, token, 'get_story_comments', { p_story_id: storyId }, 'story_comments');
      if (!isStoryCommentRows(payload)) throw new Error('story_comments_rpc_shape');
      return payload;
    },
  });
}

/** Call ONLY after a new story comment has been durably written — see cache.ts's contract. */
export function invalidateStoryComments(env: RpcEnv, storyId: string): Promise<void> {
  return cacheInvalidate(env, [cacheKeys.storyComments(storyId)], 'story_comments');
}
