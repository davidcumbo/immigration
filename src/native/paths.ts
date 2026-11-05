/**
 * Which addresses the app opens as its own screens (pure; src/native/links.ts and push.ts call it).
 *
 * A universal / app link or a notification carries a full address. Only the site's own pages
 * become a navigation inside the app; everything else — another host, the API, media files,
 * the auth callbacks that must run in a browser, the Ads and Business handoffs — is refused
 * (null), and the caller leaves it to the phone's browser or ignores it.
 */
import { DEFAULT_SITE_ORIGIN } from '../lib/platform';

const SITE_HOSTS = new Set(['immitrip.com', 'www.immitrip.com']);

/**
 * Paths that are not screens of the app. Matched as a prefix on the path's segments. The
 * association files the site serves exclude the same paths (scripts/mobile-well-known.mjs), so
 * the OS never hands the app a link it would refuse.
 */
export const NOT_A_SCREEN: readonly string[] = Object.freeze([
  '/api/', '/media/', '/private/', '/shorts-media/', '/story-media/',
  '/auth/', '/ads-sso', '/business-sso', '/sitemap.xml', '/.well-known/', '/blog/feed',
]);

const MAX_PATH_LENGTH = 2048;

/** "https://immitrip.com/post/1?x=1#c" → "/post/1?x=1#c"; null for anything that is not a screen. */
export function sitePathFromUrl(value: string, siteOrigin: string = DEFAULT_SITE_ORIGIN): string | null {
  if (typeof value !== 'string' || value.length > MAX_PATH_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const site = new URL(siteOrigin);
  if (!SITE_HOSTS.has(url.hostname) && url.host !== site.host) return null;
  if (url.username || url.password) return null;
  const pathname = url.pathname || '/';
  if (pathname.startsWith('//') || pathname.includes('\\')) return null;
  if (NOT_A_SCREEN.some((prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix))) return null;
  return `${pathname}${url.search}${url.hash}`;
}

/** A path stored in a notification ("/notifications", "/post/1"): the same rules, no host at all. */
export function screenPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null;
  return sitePathFromUrl(`${DEFAULT_SITE_ORIGIN}${value}`);
}
