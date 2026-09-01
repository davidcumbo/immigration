/**
 * Cached "someone else is viewing this profile" payload: the profile row, their approved
 * posts, their reposts, their published journeys, community stats, business summary.
 *
 * NEVER used for the profile OWNER's own view of their own profile — ProfilePage.tsx keeps
 * that on the existing direct, uncached Supabase path, because the owner also needs private
 * tabs (saved_items, activation_requests, bookings) that have no public-safe projection at all,
 * and the owner's own React Query client cache already makes repeat views of their own profile
 * cheap. The win here is specifically the FIRST load, by any distinct visitor, of someone
 * else's profile — cross-user, cross-session dedup that client-side caching can never provide.
 *
 * WHY THIS IS SAFE TO CACHE UNDER ONE (profileId) KEY, NOT A PER-VIEWER KEY
 * ----------------------------------------------------------------------------
 * The profile row itself already carries no viewer-dependent field (fixed, PII-free column
 * list — see supabase/migrations/20260821180000_profiles_email_admin_only.sql). Posts and
 * journeys, though, sit behind the same non-uniform RLS as the Feed (see worker/cache/feed.ts
 * for the exact policy text): an admin viewing this profile, or the profile owner loading their
 * own page while this route is warming a shared cache entry, would otherwise leak pending
 * content to every later, unrelated viewer. This module forces `status=eq.approved` on posts
 * and the `status.eq.published,status.is.null` filter on journeys explicitly, regardless of
 * who's asking — the same technique already shipped in worker/cache/homeSidebar.ts and
 * worker/cache/feed.ts, and it matches ProfilePage.tsx's own existing non-owner journeys filter
 * (`!isOwnProfile` branch, `.or('status.eq.published,status.is.null')`), generalized here into
 * the cached route.
 *
 * The load path uses the CALLER'S OWN JWT, never a service-role key, for the same reason as
 * every other module in this directory: a future RLS tightening degrades the cache instead of
 * leaking a privileged snapshot through it. The authorization decision itself is never cached —
 * the route re-verifies the caller's session before this module is reached.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { TTL } from './ttl';
import type { RedisEnv } from './redis';

const PROFILE_SELECT =
  'id,username,full_name,created_at,role,avatar_url,continent,country,language,preferred_language,' +
  'theme,gender,birth_date,bio,origin_continent,origin_country,origin_city,current_city,' +
  'spoken_languages,profession,interests,platform_role,leadership_country_id,leadership_city,' +
  'appointed_at,appointed_by,community_visas,leadership_country:countries!leadership_country_id(name)';

const POST_SELECT =
  '*,' +
  'author:profiles(name:full_name,avatar:avatar_url,role),' +
  'business:business_profiles(id,name:business_name,avatar:logo_url,is_verified),' +
  'stamps:stamps(author_id),comments:comments(id),reposts:reposts(author_id),' +
  'slides:post_slides(id,position,background_color,title,content,text_align,vertical_align,created_at)';

const REPOSTS_SELECT = `created_at,post:posts(${POST_SELECT})`;
const JOURNEYS_SELECT = '*,profiles:user_id(full_name,avatar_url,role)';

export interface ProfileViewPayload {
  profile: Record<string, unknown> | null;
  posts: Record<string, unknown>[];
  reposts: Record<string, unknown>[];
  journeys: Record<string, unknown>[];
  communityStats: {
    eventsAttended: number;
    lastEventTitle: string | null;
    lastEventCity: string | null;
    lastParticipationAt: string | null;
  };
  businessProfile: Record<string, unknown> | null;
}

interface ProfileViewEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

export function isProfileViewPayload(value: unknown): value is ProfileViewPayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  if (typeof payload.profile !== 'object') return false; // null is a valid "not found"
  if (!isRecordArray(payload.posts) || !isRecordArray(payload.reposts) || !isRecordArray(payload.journeys)) {
    return false;
  }
  const stats = payload.communityStats as Record<string, unknown> | undefined;
  return typeof stats === 'object' && stats !== null && typeof stats.eventsAttended === 'number';
}

async function selectRest(
  env: ProfileViewEnv,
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
  if (!response.ok) throw new Error(`profile_view_${resource}_${response.status}`);
  const rows = (await response.json()) as unknown;
  return isRecordArray(rows) ? rows : [];
}

/**
 * Returns the other-viewer profile payload, from Redis when warm and from Postgres otherwise.
 * Throws only if Postgres itself fails — a Redis outage produces a slower answer, never an
 * error. `profile: null` is a valid, cacheable answer (the id does not exist / is not visible),
 * matching the existing negative-caching precedent in worker/cache/publicSurface.ts.
 */
export function loadProfileView(
  env: ProfileViewEnv,
  token: string,
  profileId: string,
): Promise<ProfileViewPayload> {
  return cacheGetOrSet<ProfileViewPayload>(env, {
    key: cacheKeys.profileView(profileId),
    ttlSeconds: TTL.PROFILE_VIEW,
    resource: 'profile_view',
    validate: isProfileViewPayload,
    load: async () => {
      const [profileRows, posts, reposts, journeys, attendedRows, lastAttendedRows, businessRows] =
        await Promise.all([
          selectRest(env, token, 'profiles', {
            select: PROFILE_SELECT,
            id: `eq.${profileId}`,
            limit: '1',
          }, 'profile'),
          selectRest(env, token, 'posts', {
            select: POST_SELECT,
            author_id: `eq.${profileId}`,
            business_id: 'is.null',
            // Forced regardless of who's asking — see the module comment above.
            status: 'eq.approved',
            order: 'created_at.desc',
          }, 'posts'),
          selectRest(env, token, 'reposts', {
            select: REPOSTS_SELECT,
            author_id: `eq.${profileId}`,
            // Filters the EMBEDDED post, not the repost row — a repost of a non-approved
            // (or since-deleted) post embeds post: null, exactly like a repost of a deleted
            // post already does; the client already drops those (`row.post` falsy).
            'post.status': 'eq.approved',
            order: 'created_at.desc',
          }, 'reposts'),
          selectRest(env, token, 'turismo_journeys', {
            select: JOURNEYS_SELECT,
            user_id: `eq.${profileId}`,
            // Forced regardless of who's asking — matches ProfilePage.tsx's own non-owner
            // journeys filter (`status.eq.published,status.is.null`).
            or: '(status.eq.published,status.is.null)',
            order: 'created_at.desc',
          }, 'journeys'),
          selectRest(env, token, 'event_participants', {
            select: 'id',
            user_id: `eq.${profileId}`,
            status: 'eq.presente',
          }, 'community_stats_count'),
          selectRest(env, token, 'event_participants', {
            select: 'checkin_at,events(title,city)',
            user_id: `eq.${profileId}`,
            status: 'eq.presente',
            order: 'checkin_at.desc',
            limit: '1',
          }, 'community_stats_last'),
          selectRest(env, token, 'business_profiles', {
            select: 'id,public_id,status,owner_id',
            owner_id: `eq.${profileId}`,
            limit: '1',
          }, 'business_profile'),
        ]);

      const lastAttended = lastAttendedRows[0] as
        | { checkin_at?: string; events?: { title?: string; city?: string } }
        | undefined;

      return {
        profile: profileRows[0] ?? null,
        posts,
        reposts,
        journeys,
        communityStats: {
          eventsAttended: attendedRows.length,
          lastEventTitle: lastAttended?.events?.title ?? null,
          lastEventCity: lastAttended?.events?.city ?? null,
          lastParticipationAt: lastAttended?.checkin_at ?? null,
        },
        businessProfile: businessRows[0] ?? null,
      };
    },
  });
}
