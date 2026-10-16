/**
 * Which screen the staff console shows, from what is known so far. Pure, so every path through it
 * is a test (consoleStage.test.ts), and ConsoleGate only fetches facts and renders the answer.
 *
 * The order is the security order: the Cloudflare Access identity first, then a password sign-in
 * bound to it, then the second factor — set up on the first visit, asked for on every sign-in —
 * and only then the staff check. No step can be skipped by what the browser holds: a session for
 * another account is signed out, and a session without its second factor never reaches a screen.
 */
export type ConsoleStage =
  | 'loading'
  | 'no-identity'
  | 'sign-in'
  | 'wrong-account'
  | 'mfa-enrol'
  | 'mfa-verify'
  | 'no-access'
  | 'ready';

export interface ConsoleFacts {
  /** undefined while the console's Worker is being asked; null when it could not say. */
  identity: string | null | undefined;
  sessionLoading: boolean;
  /** The signed-in account's e-mail, or null when nobody is signed in. */
  sessionEmail: string | null;
  /** From supabase.auth.mfa.getAuthenticatorAssuranceLevel(); undefined while unknown. */
  assurance: { current: string | null; next: string | null } | undefined;
  /** Admin, financial staff or an active worker — undefined while unknown. */
  staff: boolean | undefined;
}

export function consoleStage(facts: ConsoleFacts): ConsoleStage {
  if (facts.identity === undefined || facts.sessionLoading) return 'loading';
  if (facts.identity === null) return 'no-identity';
  if (!facts.sessionEmail) return 'sign-in';
  if (facts.sessionEmail.trim().toLowerCase() !== facts.identity) return 'wrong-account';
  if (!facts.assurance) return 'loading';
  if (facts.assurance.current !== 'aal2') return facts.assurance.next === 'aal2' ? 'mfa-verify' : 'mfa-enrol';
  if (facts.staff === undefined) return 'loading';
  return facts.staff ? 'ready' : 'no-access';
}
