/**
 * The browser side of the staff console's session (worker/console/index.ts serves both routes).
 *
 * Nothing here decides access. Cloudflare Access and the console's Worker already refused anyone
 * outside the staff list, the Worker binds the sign-in to the person Access identified, and every
 * staff action is checked again by the database. These helpers only tell the page who is at the
 * keyboard and end the session cleanly.
 */
import { supabase } from '../lib/supabase';

/** Who Cloudflare Access identified — read from the verified token by the console's Worker. */
export async function fetchConsoleIdentity(): Promise<string | null> {
  try {
    const response = await fetch('/api/console/identity', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return null;
    const body = (await response.json()) as { email?: unknown };
    return typeof body.email === 'string' && body.email.includes('@') ? body.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** True when the signed-in account is the person Access identified. */
export function sessionMatchesIdentity(sessionEmail: string | null | undefined, identity: string): boolean {
  return typeof sessionEmail === 'string' && sessionEmail.trim().toLowerCase() === identity;
}

/**
 * Ends everything this tab holds: the console's Supabase session (scope "local" — the person's
 * HIMMIH, Business and Ads sessions elsewhere are left alone), then the Worker's sign-out, which
 * wipes the console origin's storage and ends the Cloudflare Access session.
 */
export async function endConsoleSession(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  window.location.assign('/api/console/signout');
}

/** Minutes without a key press, click, scroll or touch after which the console signs out. */
export const CONSOLE_IDLE_MINUTES = 30;
