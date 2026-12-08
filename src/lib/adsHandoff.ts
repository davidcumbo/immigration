import { isTheme, type Theme } from './themeModes';
import { deliveryLanguage } from './i18n/officialLanguageFallback';
/**
 * The browser half of the immitrip.com -> ads.immitrip.com sign-in handoff.
 *
 *   ads tab:     verifier (random) -> challenge = S256(verifier), state (random)
 *                both kept in THIS tab's sessionStorage, then navigate to
 *                https://immitrip.com/ads-sso?challenge=…&state=…
 *   HIMMIH tab:  the signed-in user confirms; the Worker issues a one-time code bound to the
 *                challenge; navigate to https://ads.immitrip.com/auth/callback#handoff=…&state=…
 *   ads tab:     state must match; POST code + verifier; the Worker sets the Ads cookie.
 *
 * The code travels in the URL fragment (never sent to a server, never in Referer), is valid
 * for 60 seconds, is single use, and is useless without the verifier that never left the Ads
 * tab — so a leaked or planted link cannot sign anyone in or fixate a session.
 *
 * Navigation between the two origins goes only through navigateToTrustedOrigin(), which
 * refuses any destination outside the fixed allowlist below.
 */

const PRODUCTION_ADS_ORIGIN = 'https://ads.immitrip.com';
const PRODUCTION_SOCIAL_ORIGIN = 'https://immitrip.com';
const PRODUCTION_ORIGINS = new Set([PRODUCTION_ADS_ORIGIN, PRODUCTION_SOCIAL_ORIGIN, 'https://www.immitrip.com']);

export const ADS_SSO_STATE_KEY = 'himmih-ads-sso-state';
export const ADS_SSO_VERIFIER_KEY = 'himmih-ads-sso-verifier';
export const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const SSO_STATE_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
export const SSO_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function isLocalDevHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === 'ads.localhost';
}

export function isAdsHost(hostname: string): boolean {
  return hostname === 'ads.immitrip.com' || hostname === 'ads.localhost';
}

/** Where the Ads app lives, as seen from the current page. */
export function adsOrigin(location: Pick<Location, 'hostname' | 'protocol' | 'port'> = window.location): string {
  if (isLocalDevHost(location.hostname)) return `${location.protocol}//ads.localhost${location.port ? `:${location.port}` : ''}`;
  return PRODUCTION_ADS_ORIGIN;
}

/**
 * The Ads callback URL the HIMMIH tab navigates to: the Worker's `callbackUrl`, plus HIMMIH's
 * language as `?lang=` (ads.immitrip.com is another origin and cannot read this one's storage;
 * src/ads/i18n/language.ts applies it unless the advertiser chose a language in Ads), plus the
 * code and state in the fragment. Built with URL, not string concatenation, so a query the Worker
 * puts on the callback is kept. Throws on an unparseable callback — the caller treats that as a
 * failed handoff.
 */
export function buildHandoffDestination(callbackUrl: string, code: string, state: string, language: string, theme?: Theme): string {
  const url = new URL(callbackUrl);
  // Ads / Business only ship en/pt/fr/es/sw — map African UI locales onto that catalogue
  // (same delivery map as notifications and e-mail).
  url.searchParams.set('lang', deliveryLanguage(language));
  // The account's look, so the product opens in it from the first paint (Business and Ads read it,
  // then keep following the account).
  if (isTheme(theme)) url.searchParams.set('theme', theme);
  url.hash = `handoff=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`;
  return url.toString();
}

/** Where HIMMIH (social) lives, as seen from the current page. */
export function socialOrigin(location: Pick<Location, 'hostname' | 'protocol' | 'port'> = window.location): string {
  if (isLocalDevHost(location.hostname)) return `${location.protocol}//localhost${location.port ? `:${location.port}` : ''}`;
  return PRODUCTION_SOCIAL_ORIGIN;
}

export function isTrustedHandoffUrl(value: string, location: Pick<Location, 'hostname' | 'protocol' | 'port'> = window.location): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (PRODUCTION_ORIGINS.has(parsed.origin)) return true;
  return isLocalDevHost(location.hostname)
    && (parsed.origin === adsOrigin(location) || parsed.origin === socialOrigin(location));
}

export function navigateToTrustedOrigin(url: string): boolean {
  if (!isTrustedHandoffUrl(url)) return false;
  window.location.assign(url);
  return true;
}

export function base64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomUrlToken(byteLength: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function pkceChallengeFor(verifier: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

/**
 * Parses the #handoff=…&state=… fragment the handoff lands with. Deliberately not named
 * `code`: supabase-js inspects `code`/`access_token` on page load, and the Ads handoff must
 * never overlap with any Supabase auth callback convention.
 */
export function parseHandoffFragment(hash: string): { code: string; state: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const code = params.get('handoff') || '';
  const state = params.get('state') || '';
  return SSO_CODE_PATTERN.test(code) && SSO_STATE_PATTERN.test(state) ? { code, state } : null;
}
