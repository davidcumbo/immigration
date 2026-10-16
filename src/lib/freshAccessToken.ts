import { supabase } from './supabase';

/**
 * The bearer token for a Worker route, as supabase-js holds it NOW.
 *
 * Never `session.access_token` from React state: after the device slept (an iOS resume), that
 * copy is the expired token, the Worker answers 401, and the caller falls back to its direct
 * Postgres reads — about seven per Home page (measured 2026-10-11..15). `getSession()` waits
 * for the refresh that is due and hands back the token the direct reads would have used.
 *
 * With `userId`, a session that belongs to any other account gives null: a caller that files
 * the answer under that viewer's keys never files another account's answer there (an account
 * switch can land between the render that read React state and this call).
 */
export async function freshAccessToken(userId?: string): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session || (userId !== undefined && session.user.id !== userId)) return null;
  return session.access_token;
}
