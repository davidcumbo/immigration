/**
 * Intent prefetch for another member's profile (avatar hover / long-press).
 * Warms the same Worker payload ProfilePage reads — never the owner's own view.
 */
import type { QueryClient } from '@tanstack/react-query';
import { dataSaverOn } from './dataUsage';
import { freshAccessToken } from './freshAccessToken';
import { fetchProfileView, type ProfileViewPayload } from './profileViewClient';
import { queryKeys } from './queryKeys';
import { QUERY_TIMING } from './queryPolicy';

const warmed = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const INTENT_MS = 200;

function seedProfileQueries(queryClient: QueryClient, profileId: string, payload: ProfileViewPayload) {
  if (payload.profile) {
    queryClient.setQueryData(queryKeys.profiles.detail(profileId), payload.profile);
  }
  // Same shape ProfilePage's posts / reposts queryFns return (grid tiles + count).
  queryClient.setQueryData(queryKeys.profiles.posts(profileId), {
    posts: payload.posts,
    total: payload.postsCount ?? payload.posts.length,
  });
  if (payload.reposts) {
    queryClient.setQueryData(queryKeys.profiles.reposts(profileId), {
      reposts: payload.reposts.filter((row) => !!(row as { post?: unknown }).post),
      full: payload.reposts.length >= 12,
    });
  }
  if (payload.businessProfile) {
    queryClient.setQueryData(queryKeys.profiles.businessSummary(profileId), payload.businessProfile);
  }
}

export async function prefetchProfileViewData(
  queryClient: QueryClient,
  profileId: string,
  viewerId: string | null | undefined,
): Promise<void> {
  if (!profileId || !viewerId || profileId === viewerId) return;
  if (dataSaverOn()) return;
  if (warmed.has(profileId)) return;
  warmed.add(profileId);
  try {
    const token = await freshAccessToken(viewerId);
    if (!token) {
      warmed.delete(profileId);
      return;
    }
    const payload = await fetchProfileView(profileId, token);
    if (!payload) {
      warmed.delete(profileId);
      return;
    }
    seedProfileQueries(queryClient, profileId, payload);
    // Allow a later re-warm after the detail stale window.
    window.setTimeout(() => warmed.delete(profileId), QUERY_TIMING.frequentlyChangingStaleTime);
  } catch {
    warmed.delete(profileId);
  }
}

/** Hover / touch-start: wait INTENT_MS so a scroll past an avatar does not fire. */
export function scheduleProfilePrefetch(
  queryClient: QueryClient,
  profileId: string,
  viewerId: string | null | undefined,
): void {
  if (!profileId || !viewerId || profileId === viewerId) return;
  if (timers.has(profileId)) return;
  const timer = setTimeout(() => {
    timers.delete(profileId);
    void prefetchProfileViewData(queryClient, profileId, viewerId);
  }, INTENT_MS);
  timers.set(profileId, timer);
}

export function cancelProfilePrefetch(profileId: string): void {
  const timer = timers.get(profileId);
  if (!timer) return;
  clearTimeout(timer);
  timers.delete(profileId);
}
