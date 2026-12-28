/**
 * Supabase client for the native app.
 *
 * - Auth only: the client talks to Supabase Auth (sign in / sign up /
 *   session refresh). Data goes through the Worker API (see lib/api.ts),
 *   never through PostgREST from the client.
 * - Session tokens live in expo-secure-store (keychain on iOS, Encrypted
 *   SharedPreferences / Keystore on Android) — never in AsyncStorage,
 *   never in plain text, never in a URL, never in logs.
 * - Only the public anon key is bundled. Row Level Security applies to
 *   everything the anon key can touch.
 */

import * as SecureStore from 'expo-secure-store';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';

const SESSION_KEY = 'himmih.supabase.session';

const secureStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    }),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!SUPABASE_ANON_KEY) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: secureStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

export async function getAccessToken(): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Forgetting the account wipes the session from the secure store. */
export async function signOut(): Promise<void> {
  const supabase = getSupabase();
  if (supabase) await supabase.auth.signOut();
  await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
}
