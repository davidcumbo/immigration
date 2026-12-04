/**
 * Public-safe other-viewer profile snapshot. A miss is one SECURITY INVOKER RPC.
 * Owner-only/private profile reads remain on their direct uncached client paths.
 */
import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { callJsonRpc, type RpcEnv } from './rpc';
import { stripEach, withoutStaffFields } from './sharedPostRow';
import { TTL } from './ttl';

export interface ProfileViewPayload {
  profile: Record<string, unknown> | null;
  posts: Record<string, unknown>[];
  reposts: Record<string, unknown>[];
  businessProfile: Record<string, unknown> | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

export function isProfileViewPayload(value: unknown): value is ProfileViewPayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  if (payload.profile !== null && typeof payload.profile !== 'object') return false;
  if (!isRecordArray(payload.posts) || !isRecordArray(payload.reposts)) return false;
  return payload.businessProfile === null || typeof payload.businessProfile === 'object';
}

/** Drops turismo journey rows the RPC or an old cache entry may still carry. */
export function withoutProfileJourneys(value: unknown): ProfileViewPayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const candidate = 'journeys' in record
    ? (({ journeys: _journeys, ...rest }) => rest)(record)
    : record;
  return isProfileViewPayload(candidate) ? (candidate as ProfileViewPayload) : null;
}

/** A repost without a staff-only field on its post — absent or null when the post is gone. */
function repostWithoutStaffFields(repost: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(repost.post)) return repost;
  const post = withoutStaffFields(repost.post);
  return post === repost.post ? repost : { ...repost, post };
}

/**
 * The view with no staff-only field on any post row it carries — the profile's own and the
 * reposted ones (sharedPostRow.ts); the very view when none had one.
 */
function withoutStaffPostFields(payload: ProfileViewPayload): ProfileViewPayload {
  const posts = stripEach(payload.posts, withoutStaffFields);
  const reposts = stripEach(payload.reposts, repostWithoutStaffFields);
  return posts === payload.posts && reposts === payload.reposts ? payload : { ...payload, posts, reposts };
}

function prepareProfileViewPayload(value: unknown): ProfileViewPayload {
  const stripped = withoutProfileJourneys(value);
  if (!stripped) throw new Error('profile_view_rpc_shape');
  const withoutStaff = withoutStaffPostFields(stripped);
  if (withoutStaff === stripped && stripped === value) return value as ProfileViewPayload;
  return withoutStaff;
}

export function loadProfileView(
  env: RpcEnv,
  token: string,
  profileId: string,
): Promise<ProfileViewPayload> {
  return cacheGetOrSet<ProfileViewPayload>(env, {
    key: cacheKeys.profileView(profileId),
    ttlSeconds: TTL.PROFILE_VIEW,
    resource: 'profile_view',
    validate: (value) => withoutProfileJourneys(value) !== null,
    strip: (value) => prepareProfileViewPayload(value),
    load: async () => {
      const payload = await callJsonRpc(env, token, 'get_cached_profile_view', {
        p_profile_id: profileId,
      }, 'profile_view');
      return prepareProfileViewPayload(payload);
    },
  });
}