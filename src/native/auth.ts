/**
 * Signing in on the phone: Sign in with Apple (iOS) and Google's own sign-in sheet, both
 * through @capgo/capacitor-social-login, each ending in the provider's identity token, which
 * Supabase verifies itself (auth.signInWithIdToken). No browser redirect, no OAuth callback
 * into the app, no token of ours in any URL.
 *
 * Apple requires a nonce: the request carries its SHA-256, the identity token echoes that hash,
 * and Supabase receives the raw value to check it (its own rule). Google's token is accepted as
 * is, once the app's client ids are listed in the Supabase project (docs/mobile-app.md).
 *
 * Which providers a build offers depends on what it was built with:
 *   VITE_GOOGLE_WEB_CLIENT_ID   Google, Android (the token's audience)
 *   VITE_GOOGLE_IOS_CLIENT_ID   Google, iOS
 * Apple needs nothing at build time on iOS; it is not offered on Android (it would need a web
 * flow through a backend of ours, which the owner has not asked for).
 */
import { SocialLogin } from '@capgo/capacitor-social-login';
import { NativeSignInError, type NativePlatform, type NativeSignInProvider, type NativeSignInResult } from '../lib/nativeBridge';

const GOOGLE_WEB_CLIENT_ID = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ?? '').trim();
const GOOGLE_IOS_CLIENT_ID = (import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID ?? '').trim();

/** Pure: which providers this build offers on this platform. */
export function nativeSignInProviders(platform: NativePlatform, env: { googleWeb: string; googleIos: string } = { googleWeb: GOOGLE_WEB_CLIENT_ID, googleIos: GOOGLE_IOS_CLIENT_ID }): NativeSignInProvider[] {
  const providers: NativeSignInProvider[] = [];
  if (platform === 'ios') providers.push('apple');
  if (platform === 'ios' ? env.googleIos && env.googleWeb : env.googleWeb) providers.push('google');
  return providers;
}

export async function initializeSocialLogin(platform: NativePlatform, providers: readonly NativeSignInProvider[]): Promise<void> {
  if (providers.length === 0) return;
  await SocialLogin.initialize({
    ...(providers.includes('google')
      ? { google: { webClientId: GOOGLE_WEB_CLIENT_ID, iOSClientId: platform === 'ios' ? GOOGLE_IOS_CLIENT_ID : undefined, mode: 'online' } }
      : {}),
    // iOS signs in natively; an empty redirect tells the plugin not to open a web flow.
    ...(providers.includes('apple') ? { apple: { redirectUrl: '' } } : {}),
  });
}

function randomNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function isCancellation(error: unknown): boolean {
  const message = String((error as Error)?.message ?? error ?? '').toLowerCase();
  return /cancel|canceled|cancelled|1001|user closed/.test(message);
}

export async function nativeSignIn(provider: NativeSignInProvider): Promise<NativeSignInResult> {
  try {
    if (provider === 'apple') {
      const nonce = randomNonce();
      const { result } = await SocialLogin.login({ provider: 'apple', options: { scopes: ['email', 'name'], nonce: await sha256Hex(nonce) } });
      const idToken = 'idToken' in result && typeof result.idToken === 'string' ? result.idToken : null;
      if (!idToken) throw new NativeSignInError('no_token');
      return { provider, idToken, nonce };
    }
    const { result } = await SocialLogin.login({ provider: 'google', options: { scopes: ['email', 'profile'] } });
    const idToken = 'idToken' in result && typeof result.idToken === 'string' ? result.idToken : null;
    if (!idToken) throw new NativeSignInError('no_token');
    return { provider, idToken };
  } catch (error) {
    if (error instanceof NativeSignInError) throw error;
    throw new NativeSignInError(isCancellation(error) ? 'cancelled' : 'failed');
  }
}
