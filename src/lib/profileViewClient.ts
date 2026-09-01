/**
 * Client for the cached "someone else is viewing this profile" Worker route
 * (`GET /api/profile/view`, see worker/cache/profileView.ts).
 *
 * ProfilePage.tsx fires 6 independent `useQuery` calls for a profile's data (profile row,
 * community stats, business summary, posts, reposts, journeys) — all `enabled` unconditionally,
 * so all 6 run on every profile visit regardless of which tab is open. For the "viewing someone
 * else's profile" case, all 6 can be satisfied from the ONE combined Worker response instead of
 * 6 separate Supabase round trips. Without de-duplication here, though, 6 queryFns each calling
 * `fetch('/api/profile/view?...')` on mount would just turn 6 direct-to-Postgres round trips
 * into 6 direct-to-Worker round trips — this module collapses concurrent callers for the same
 * profile id onto one in-flight request.
 *
 * NEVER used for the profile owner's own view — see the module comment in
 * worker/cache/profileView.ts for why (private tabs have no public-safe projection).
 */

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

/**
 * Keyed by `${profileId}:${accessToken}` rather than just profileId — an in-flight request
 * must never be handed back to a caller signed in as someone else (e.g. right after switching
 * accounts on a shared device), and a stale entry for a since-expired token must not be reused.
 * Cleared as soon as the request settles either way, so a later call (after the Redis TTL, or
 * after a genuine failure) always issues a fresh fetch rather than being stuck on one outcome.
 */
const inFlight = new Map<string, Promise<ProfileViewPayload | null>>();

export function fetchProfileView(profileId: string, accessToken: string): Promise<ProfileViewPayload | null> {
  const dedupeKey = `${profileId}:${accessToken}`;
  const existing = inFlight.get(dedupeKey);
  if (existing) return existing;

  const request = (async (): Promise<ProfileViewPayload | null> => {
    try {
      const response = await fetch(`/api/profile/view?id=${encodeURIComponent(profileId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) return null;
      return (await response.json()) as ProfileViewPayload;
    } catch {
      return null;
    }
  })();

  inFlight.set(dedupeKey, request);
  void request.finally(() => inFlight.delete(dedupeKey));
  return request;
}
