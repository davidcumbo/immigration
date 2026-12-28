/**
 * App configuration. Only public identifiers live here or in EXPO_PUBLIC_*
 * variables. NEVER put a service-role key, a signing secret or any server
 * secret in this file or in the app bundle: the client only ever holds the
 * Supabase anon key (which is public and gated by Row Level Security) and
 * the user's own session token, stored in SecureStore.
 */

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://immitrip.com';

export const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL ??
  'https://aqntoiismiwfjnknjhyk.supabase.co';

/** Public anon key only. If unset, Supabase Auth is unavailable and the app
 *  signs in through the Worker only. The value is public by design. */
export const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/** Feed page size: small pages keep first paint fast on weak networks. */
export const FEED_PAGE_SIZE = 10;

export const APP_VERSION = '1.0.0';
