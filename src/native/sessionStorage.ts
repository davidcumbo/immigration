/**
 * Where the native app keeps the Supabase session: the iOS keychain and Android's Keystore-backed
 * encrypted preferences, through @aparajita/capacitor-secure-storage — never the WebView's
 * localStorage, which any WebView-reading tool on a rooted phone can lift as a file.
 *
 * Two settings, both deliberate:
 *   - never synchronised: the session of this phone is this phone's, not iCloud's;
 *   - readable after the first unlock: supabase-js refreshes the token in the background, and
 *     a refresh that fails because the keychain is locked would sign the member out.
 *
 * Every operation is best-effort: a keychain that refuses (a corporate profile, a full store)
 * leaves the session in memory for this launch, which is what the web already does when a
 * browser blocks storage.
 */
import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { SupportedStorage } from '@supabase/supabase-js';

export async function prepareSecureSessionStorage(): Promise<SupportedStorage> {
  try {
    await SecureStorage.setSynchronize(false);
    await SecureStorage.setDefaultKeychainAccess(KeychainAccess.afterFirstUnlockThisDeviceOnly);
  } catch (error) {
    console.warn('secure storage: defaults not applied', (error as Error)?.message);
  }
  // supabase-js reads the session back on every getSession(); this app is the keychain's only
  // writer, so one read per launch is enough and every write keeps the copy current.
  const known = new Map<string, string | null>();
  return {
    getItem: async (key) => {
      if (known.has(key)) return known.get(key) ?? null;
      let value: string | null = null;
      try {
        value = await SecureStorage.getItem(key);
      } catch {
        value = null;
      }
      known.set(key, value);
      return value;
    },
    setItem: async (key, value) => {
      known.set(key, value);
      try {
        await SecureStorage.setItem(key, value);
      } catch (error) {
        console.warn('secure storage: write failed', (error as Error)?.message);
      }
    },
    removeItem: async (key) => {
      known.set(key, null);
      try {
        await SecureStorage.removeItem(key);
      } catch {
        // Nothing to remove, or a store that refuses: the session is gone from memory regardless.
      }
    },
  };
}
