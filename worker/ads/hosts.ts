/**
 * Host policy for the product surfaces served by this one Worker.
 *
 *   immitrip.com, www.immitrip.com  -> HIMMIH (social)
 *   ads.immitrip.com                -> HIMMIH Ads
 *   business.immitrip.com           -> HIMMIH Business (worker/business/)
 *
 * Both hostnames live in the SAME Cloudflare zone and reach this Worker through the SAME Pages
 * project (custom domains on `immi7`) — there is no second zone, Worker or plan. What separates
 * them is this file: a request's surface is decided ONLY from the URL the platform routed
 * (request.url, whose host Cloudflare matched against the zone), never from Host,
 * X-Forwarded-Host, Origin or any other header a client controls.
 *
 * Unknown hosts (preview deployments, the legacy immi7.pages.dev domain, local dev) keep the
 * social behaviour they always had. Ads and Business routes, however, answer ONLY on their exact
 * hosts: an allowlist, not a pattern, so no look-alike or sibling subdomain can act as either.
 */

export const ADS_HOST = "ads.immitrip.com";
export const ADS_ORIGIN = `https://${ADS_HOST}`;
export const BUSINESS_HOST = "business.immitrip.com";
export const BUSINESS_ORIGIN = `https://${BUSINESS_HOST}`;
export const SOCIAL_ORIGIN = "https://immitrip.com";

const SOCIAL_HOSTS = new Set(["immitrip.com", "www.immitrip.com"]);

/**
 * Local development only. `*.localhost` always resolves to loopback in browsers, so
 * ads.localhost cannot be pointed at anything else; `wrangler dev` serves both names.
 */
const DEV_ADS_HOSTS = new Set(["ads.localhost"]);
const DEV_BUSINESS_HOSTS = new Set(["business.localhost"]);
const DEV_SOCIAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

export type Surface = "ads" | "business" | "social";

export function surfaceForUrl(url: URL): Surface {
  const host = url.hostname.toLowerCase();
  if (host === ADS_HOST || DEV_ADS_HOSTS.has(host)) return "ads";
  if (host === BUSINESS_HOST || DEV_BUSINESS_HOSTS.has(host)) return "business";
  return "social";
}

export function isDevHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return DEV_ADS_HOSTS.has(host) || DEV_BUSINESS_HOSTS.has(host) || DEV_SOCIAL_HOSTS.has(host);
}

/** The exact origin the Ads browser tab must present on state-changing requests. */
export function expectedAdsOrigin(url: URL): string {
  return isDevHost(url) ? `${url.protocol}//${url.host}` : ADS_ORIGIN;
}

/** Origins allowed to START the SSO handoff (the logged-in HIMMIH tab). */
export function isSocialOrigin(origin: string | null, url: URL): boolean {
  if (!origin) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:" && SOCIAL_HOSTS.has(parsed.hostname) && !parsed.port) return true;
  // Same-origin requests from a preview/legacy host that is itself serving the social app.
  return origin === url.origin && surfaceForUrl(url) === "social";
}

/**
 * Where the SSO handoff lands. A constant — never built from the request — so the handoff
 * can never be turned into an open redirect towards another host.
 */
export function adsCallbackUrl(url: URL): string {
  const origin = isDevHost(url) ? `${url.protocol}//ads.localhost${url.port ? `:${url.port}` : ""}` : ADS_ORIGIN;
  return `${origin}/auth/callback`;
}

/** The exact origin the Business browser tab must present on state-changing requests. */
export function expectedBusinessOrigin(url: URL): string {
  return isDevHost(url) ? `${url.protocol}//${url.host}` : BUSINESS_ORIGIN;
}

/** Where the Business SSO handoff lands. A constant, like adsCallbackUrl. */
export function businessCallbackUrl(url: URL): string {
  const origin = isDevHost(url) ? `${url.protocol}//business.localhost${url.port ? `:${url.port}` : ""}` : BUSINESS_ORIGIN;
  return `${origin}/auth/callback`;
}
