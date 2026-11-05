import { platformUrl } from './platform';
import { supabase } from './supabase';

export type DeleteAccountOutcome = 'deleted' | 'unavailable' | 'failed';

/**
 * Deletes the signed-in member's own account through the Worker (worker/account/delete.ts),
 * which confirms the session with Supabase Auth before the database does the rest. The caller
 * then ends the local session: the server one no longer exists.
 */
export async function deleteMyAccount(): Promise<DeleteAccountOutcome> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return 'failed';
  try {
    const response = await fetch(platformUrl('/api/account/delete'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirm: true }),
    });
    if (response.ok) return 'deleted';
    return response.status === 404 ? 'unavailable' : 'failed';
  } catch {
    return 'failed';
  }
}
