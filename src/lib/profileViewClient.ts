/**
 * Client for the cached "someone else is viewing this profile" Worker route
 * (`GET /api/profile/view`, see worker/cache/profileView.ts).
 *
 * ProfilePage.tsx fires independent public queries for profile, business summary, posts,
 * reposts and journeys. They can share one Worker response. Attendance statistics deliberately
 * stay direct and uncached because event_participants RLS is viewer-dependent. Without
 * de-duplication here, several queryFns each calling
 * `fetch('/api/profile/view?...')` on mount would just turn 6 direct-to-Postgres round trips
 * into 6 direct-to-Worker round trips — this module collapses concurrent callers for the same
 * profile id onto one in-flight request.
 *
 * NEVER used for the profile owner's own view — see the module comment in
 * worker/cache/profileView.ts for why (private tabs have no public-safe projection).
 */

export interface ProfileViewPayload {
  profile: Record<string, unknown> | null;
  /** The newest page of approved posts (all of them, from a payload cached before 20261005336000). */
  posts: Record<string, unknown>[];
  /** How many approved posts there are in all. Absent from a payload cached before 20261005336000. */
  postsCount?: number;
  reposts: Record<string, unknown>[];
  journeys: Record<string, unknown>[];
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
