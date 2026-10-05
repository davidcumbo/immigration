/**
 * The browser half of the immitrip.com -> business.immitrip.com sign-in handoff.
 *
 * The same protocol as HIMMIH Ads (src/lib/adsHandoff.ts, whose PKCE and fragment helpers are
 * reused here): the Business tab keeps a random PKCE verifier and state in ITS sessionStorage,
 * the signed-in HIMMIH tab asks the Worker for a 60-second single-use code bound to the
 * challenge, and the code returns in the URL fragment of a fixed callback. The Worker redeems
 * it only for the "business" audience, so an Ads code can never sign anyone into Business.
 *
 * Navigation between origins goes only through navigateToTrustedBusinessOrigin(), which refuses
 * any destination outside the fixed allowlist below.
 */
export {
  PKCE_CHALLENGE_PATTERN,
  SSO_CODE_PATTERN,
  SSO_STATE_PATTERN,
  buildHandoffDestination,
  parseHandoffFragment,
  pkceChallengeFor,
  randomUrlToken,
} from './adsHandoff';

const PRODUCTION_BUSINESS_ORIGIN = 'https://business.immitrip.com';
const PRODUCTION_ORIGINS = new Set([PRODUCTION_BUSINESS_ORIGIN, 'https://immitrip.com', 'https://www.immitrip.com']);

export const BUSINESS_SSO_STATE_KEY = 'himmih-business-sso-state';
export const BUSINESS_SSO_VERIFIER_KEY = 'himmih-business-sso-verifier';

type Loc = Pick<Location, 'hostname' | 'protocol' | 'port'>;

function isLocalDevHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === 'business.localhost';
}

/** Where HIMMIH (social) lives, as seen from the current page. */
export function socialOrigin(location: Loc = window.location): string {
  if (isLocalDevHost(location.hostname)) return `${location.protocol}//localhost${location.port ? `:${location.port}` : ''}`;
  return 'https://immitrip.com';
}

/** Where the Business app lives, as seen from the current page. */
export function businessOrigin(location: Loc = window.location): string {
  if (isLocalDevHost(location.hostname)) return `${location.protocol}//business.localhost${location.port ? `:${location.port}` : ''}`;
  return PRODUCTION_BUSINESS_ORIGIN;
}

export function isTrustedBusinessHandoffUrl(value: string, location: Loc = window.location): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (PRODUCTION_ORIGINS.has(parsed.origin)) return true;
  return isLocalDevHost(location.hostname)
    && (parsed.origin === businessOrigin(location) || parsed.origin === socialOrigin(location));
}

export function navigateToTrustedBusinessOrigin(url: string): boolean {
  if (!isTrustedBusinessHandoffUrl(url)) return false;
  window.location.assign(url);
  return true;
}
