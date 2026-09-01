/**
 * Cached page of the main Feed's shared content: posts, turismo posts, turismo journeys,
 * events. This is the part of the feed that is the same for every authenticated caller once
 * the query is forced to the public-safe subset below — NOT the personalized overlays
 * (viewer interaction state, feed ads), which stay direct, per-viewer, uncached reads in
 * Feed.tsx exactly as before.
 *
 * WHY THIS IS SAFE TO CACHE UNDER ONE (page, turismoCursor) KEY, NOT A PER-USER KEY
 * -----------------------------------------------------------------------------------
 * The client's own query has no per-viewer filter (see src/components/Feed.tsx — "each item
 * stands on its own in the feed, independent of who else posted alongside it"), but the LIVE
 * RLS policies behind it are not identical for every caller:
 *
 *   posts:            posts_select_public   status='approved' OR author_id=auth.uid() OR is_admin()
 *   turismo_journeys: (unnamed select)      status='published' OR auth.uid()=user_id
 *   events:           events_select         true  (already identical for everyone)
 *
 * Left alone, a global cache key would leak: if an admin's request ever warms the cache, every
 * other visitor sees the moderation queue until TTL expiry; if an author's own pending post
 * warms it, every other visitor sees that unapproved post too. This module forces
 * `status=eq.approved` / the `status.eq.published,status.is.null` filter explicitly on every
 * request regardless of who's asking — an EXPLICIT QUERY FILTER is ANDed with whatever RLS
 * would additionally permit, so it narrows the result no matter which policy branch applies to
 * the caller. This is the same technique already reviewed and shipped for `business_profiles`
 * in worker/cache/homeSidebar.ts.
 *
 * One consequence, by design: an author's own pending post no longer appears in their own main
 * Feed scroll (it still shows on their own Profile page, which never uses this cache). This
 * matches how a moderated feed should behave and was confirmed with the project owner rather
 * than assumed.
 *
 * The load path uses the CALLER'S OWN JWT, never a service-role key, for the same reason as
 * every other cache target in this file's siblings: a future RLS tightening degrades the cache
 * instead of leaking a privileged snapshot through it. The authorization decision itself is
 * never cached — the route re-verifies the caller's session before this module is reached.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { TTL } from './ttl';
import type { RedisEnv } from './redis';

const POSTS_SELECT =
  'id,title,content,image_url,youtube_url,created_at,author_id,business_id,text_align,vertical_align,' +
  'likes_count,comments_count,reposts_count,' +
  'author:profiles(name:full_name,avatar:avatar_url,role),' +
  'business:business_profiles(id,name:business_name,avatar:logo_url,is_verified,public_id),' +
  'slides:post_slides(id,position,background_color,title,content,text_align,vertical_align,created_at)';

const JOURNEYS_SELECT = '*,profiles:user_id(full_name,avatar_url,role)';

const EVENTS_SELECT =
  'id,title,description,category,city,event_date,start_time,max_participants,participant_count,created_at,countries(name)';

const POSTS_PAGE_SIZE = 20;
const JOURNEYS_PAGE_SIZE = 5;
const EVENTS_PAGE_SIZE = 5;

export interface FeedPagePayload {
  posts: Record<string, unknown>[];
  turismo: Record<string, unknown>[];
  journeys: Record<string, unknown>[];
  events: Record<string, unknown>[];
}

interface FeedEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

/**
 * Structural only, same reasoning as isHomeSidebarData: every list is allowed to be empty (a
 * quiet day genuinely has no new posts), so what's rejected is a payload that isn't the right
 * shape at all — a truncated write or an older deploy's cache entry.
 */
export function isFeedPagePayload(value: unknown): value is FeedPagePayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return (
    isRecordArray(payload.posts) &&
    isRecordArray(payload.turismo) &&
    isRecordArray(payload.journeys) &&
    isRecordArray(payload.events)
  );
}

async function selectRest(
  env: FeedEnv,
  token: string,
  path: string,
  params: Record<string, string>,
  resource: string,
): Promise<Record<string, unknown>[]> {
  const query = new URLSearchParams(params).toString();
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}?${query}`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      // The caller's own session, not a service role — see the module comment above.
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`feed_${resource}_${response.status}`);
  const rows = (await response.json()) as unknown;
  return isRecordArray(rows) ? rows : [];
}

async function callTurismoRpc(
  env: FeedEnv,
  token: string,
  turismoCursor: string | null,
): Promise<Record<string, unknown>[]> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/get_paginated_turismo_posts`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_limit: 10, p_cursor: turismoCursor }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`feed_turismo_${response.status}`);
  const rows = (await response.json()) as unknown;
  return isRecordArray(rows) ? rows : [];
}

/**
 * Returns one feed page, from Redis when warm and from Postgres otherwise. Throws only if
 * Postgres itself fails — a Redis outage produces a slower answer, never an error.
 */
export function loadFeedPage(
  env: FeedEnv,
  token: string,
  page: number,
  turismoCursor: string | null,
): Promise<FeedPagePayload> {
  return cacheGetOrSet<FeedPagePayload>(env, {
    key: cacheKeys.feedPage(page, turismoCursor),
    ttlSeconds: TTL.FEED_PAGE,
    resource: 'feed_page',
    validate: isFeedPagePayload,
    load: async () => {
      const postsOffset = page * POSTS_PAGE_SIZE;
      const journeysOffset = page * JOURNEYS_PAGE_SIZE;
      const eventsOffset = page * EVENTS_PAGE_SIZE;

      const [posts, turismo, journeys, events] = await Promise.all([
        selectRest(env, token, 'posts', {
          select: POSTS_SELECT,
          'youtube_url': 'is.null',
          // Forced regardless of who's asking — see the module comment above.
          status: 'eq.approved',
          order: 'created_at.desc',
          limit: String(POSTS_PAGE_SIZE),
          offset: String(postsOffset),
        }, 'posts'),
        callTurismoRpc(env, token, turismoCursor),
        selectRest(env, token, 'turismo_journeys', {
          select: JOURNEYS_SELECT,
          // Forced regardless of who's asking — matches ProfilePage.tsx's own
          // non-owner journeys filter (`status.eq.published,status.is.null`).
          or: '(status.eq.published,status.is.null)',
          order: 'created_at.desc',
          limit: String(JOURNEYS_PAGE_SIZE),
          offset: String(journeysOffset),
        }, 'journeys'),
        selectRest(env, token, 'events', {
          select: EVENTS_SELECT,
          order: 'created_at.desc',
          limit: String(EVENTS_PAGE_SIZE),
          offset: String(eventsOffset),
        }, 'events'),
      ]);

      return { posts, turismo, journeys, events };
    },
  });
}
