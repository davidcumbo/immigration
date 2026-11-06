import { platformUrl } from './platform';
import { supabase } from './supabase';

export type DeleteAccountOutcome = 'deleted' | 'unavailable' | 'blocked' | 'failed';

/**
 * What holds the account from being deleted or deactivated: the confirmed services a specialist still has to perform
 * (worker/account/exitHold.ts). `until` is the end of the LAST of them, ISO 8601 UTC; null when nothing is held.
 */
export interface AccountExitHold {
  count: number;
  until: string | null;
}

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Deletes the signed-in member's own account through the Worker (worker/account/delete.ts),
 * which confirms the session with Supabase Auth before the database does the rest. The caller
 * then ends the local session: the server one no longer exists. 'blocked' is a specialist with a
 * confirmed service still to perform: the database refused, nothing changed.
 */
export async function deleteMyAccount(): Promise<DeleteAccountOutcome> {
  const token = await accessToken();
  if (!token) return 'failed';
  try {
    const response = await fetch(platformUrl('/api/account/delete'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirm: true }),
    });
    if (response.ok) return 'deleted';
    if (response.status === 409) {
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
      return body?.code === 'CONFIRMED_SERVICES' ? 'blocked' : 'failed';
    }
    return response.status === 404 ? 'unavailable' : 'failed';
  } catch {
    return 'failed';
  }
}

/**
 * What holds the signed-in member's account, asked in advance so the screen can say why. null when it cannot be known now
 * (signed out, the route is off, the network): the database refuses a held deletion all the same, so a missing answer never
 * lets anything through — it only means the screen has nothing to explain yet.
 */
export async function fetchAccountExitHold(): Promise<AccountExitHold | null> {
  const token = await accessToken();
  if (!token) return null;
  try {
    const response = await fetch(platformUrl('/api/account/exit-hold'), { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return null;
    const body = (await response.json()) as { count?: unknown; until?: unknown } | null;
    if (typeof body?.count !== 'number' || !Number.isInteger(body.count) || body.count < 0) return null;
    return { count: body.count, until: typeof body.until === 'string' ? body.until : null };
  } catch {
    return null;
  }
}
