/**
 * The rule that decides when cached personal data must be destroyed.
 *
 * This lived inline in AuthContext's onAuthStateChange handler, which made the
 * platform's strongest privacy guarantee — that one account's cached data can
 * never be shown to the next account on a shared device — impossible to assert
 * without mounting React and faking Supabase auth events. It is a security
 * rule, so it is worth being able to test directly; see sessionIsolation.test.ts.
 *
 * Behaviour is deliberately unchanged from the inline version.
 */

/** The subset of Supabase auth events this rule needs to distinguish. */
export type AuthEventName = string;

/**
 * True when the caller must run purgeAllUserData() + queryClient.clear().
 *
 * Two cases, and the second is the one that is easy to miss:
 *   - SIGNED_OUT: the session ended, nothing personal may outlive it.
 *   - A different user id than the one previously seen: an account switch. This
 *     can happen without any SIGNED_OUT in between (a second account signing in
 *     from a magic link or an OAuth redirect in the same tab).
 *
 * Deliberately FALSE for the anonymous -> signed-in transition (no previous
 * user id): nothing personal was cached under an anonymous session, and purging
 * there would throw away the public feed a visitor just loaded for no benefit.
 *
 * Deliberately FALSE for TOKEN_REFRESHED / USER_UPDATED on the same id, which
 * fire routinely — purging on those would clear the cache every hour.
 */
export function shouldPurgeCachedUserData(
  event: AuthEventName,
  previousUserId: string | null,
  nextUserId: string | null
): boolean {
  if (event === 'SIGNED_OUT') return true;
  return Boolean(nextUserId && previousUserId && nextUserId !== previousUserId);
}
