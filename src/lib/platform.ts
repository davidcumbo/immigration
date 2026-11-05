/**
 * Where this bundle is running, and the addresses it must use there.
 *
 * On the web every address is relative: the page and its API share https://immitrip.com. The
 * native app (docs/mobile-app.md) is the same bundle served from the WebView's own origin —
 * capacitor://app.immitrip.com on iOS, https://app.immitrip.com on Android — so a relative
 * "/api/…" or "/media/…" there would be asked of the phone's local files and answered 404.
 * Every address that must reach the platform goes through one of the helpers below, which
 * leave the web exactly as it is and point the native app at the site:
 *
 *   platformUrl(path)        what the code fetches: "/api/…", "/geo/…", "/canvas/…"
 *   platformSocketUrl(path)  the chat hub's WebSocket
 *   mediaSrc(value)          what a screen embeds: a stored "/media/…" avatar, a "/covers/…" picture
 *   siteUrl(path)            a link handed to someone else: always the site's
 *
 * src/lib/platformUrls.test.ts keeps every fetch, socket and media element on these helpers.
 *
 * __NATIVE_APP__ is defined by the build — true only in vite.app.config.ts — so the web bundle
 * folds every native branch away: isNativeApp() is a constant false there, and the native
 * modules (src/native/) are never even emitted.
 */

declare const __NATIVE_APP__: boolean | undefined;

/** The platform's public site: where the native app sends every request. */
export const DEFAULT_SITE_ORIGIN = 'https://immitrip.com';

/**
 * VITE_SITE_ORIGIN (an https origin, no path) points a preview build of the app at a preview
 * deployment of the site. Anything else — unset, http, a path — means the production site.
 */
export function siteOriginFromEnv(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_SITE_ORIGIN;
  const candidate = value.trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i.test(candidate) ? candidate : DEFAULT_SITE_ORIGIN;
}

/**
 * Read defensively: the institutional pages are also rendered by Node at build time
 * (scripts/prerender-static-pages.ts), where import.meta has no env at all.
 */
const BUILD_ENV = (import.meta as { env?: Record<string, string | undefined> }).env;

export const SITE_ORIGIN: string = siteOriginFromEnv(BUILD_ENV?.VITE_SITE_ORIGIN);

/** Build-time: this bundle is the native app's (vite.app.config.ts). The web build folds it to false. */
export const NATIVE_BUILD: boolean = typeof __NATIVE_APP__ !== 'undefined' && __NATIVE_APP__ === true;

export type NativePlatform = 'ios' | 'android';

/** What Capacitor's bridge defines on `window` before any application code runs. */
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function capacitorGlobal(): CapacitorGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/**
 * True inside the native app's WebView and nowhere else: the native build, with Capacitor's
 * bridge present. The same bundle opened in a browser (a preview of dist-app) is a web page.
 */
export function isNativeApp(): boolean {
  return NATIVE_BUILD && capacitorGlobal()?.isNativePlatform?.() === true;
}

export function nativePlatform(): NativePlatform | null {
  if (!isNativeApp()) return null;
  const platform = capacitorGlobal()?.getPlatform?.();
  return platform === 'ios' || platform === 'android' ? platform : null;
}

/** "/x" but not "//host/x" (which is an absolute URL without a scheme). */
function isRootRelative(value: string): boolean {
  return value.startsWith('/') && !value.startsWith('//');
}

/** Pure: `path` as the native app must request it, or unchanged on the web. */
export function resolvePlatformUrl(path: string, native: boolean, siteOrigin: string = SITE_ORIGIN): string {
  return native && isRootRelative(path) ? `${siteOrigin}${path}` : path;
}

/** An address the code fetches or preloads: "/api/…", "/geo/…", "/canvas/…". */
export function platformUrl(path: string): string {
  return resolvePlatformUrl(path, isNativeApp());
}

/** Pure: the chat hub's socket address — the page's own host on the web, the site's on the phone. */
export function resolveSocketUrl(
  path: string,
  native: boolean,
  location: { protocol: string; host: string },
  siteOrigin: string = SITE_ORIGIN,
): string {
  if (native) return `${siteOrigin.replace(/^https:/, 'wss:')}${path}`;
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${path}`;
}

export function platformSocketUrl(path: string): string {
  return resolveSocketUrl(path, isNativeApp(), window.location);
}

/**
 * The bundle's own files stay on the phone: Vite writes every imported picture, font and chunk
 * under /assets/, and the native app carries that folder itself.
 */
const BUNDLED_PREFIX = '/assets/';

/** Pure: a stored or built media address as the given runtime can load it. */
export function resolveMediaSrc<T>(value: T, native: boolean, siteOrigin: string = SITE_ORIGIN): T | string {
  if (!native || typeof value !== 'string') return value;
  return isRootRelative(value) && !value.startsWith(BUNDLED_PREFIX) ? `${siteOrigin}${value}` : value;
}

/**
 * What a screen embeds — an avatar stored as "/media/…", a "/covers/…" picture, a signed
 * "/private/…" document, a Shorts stream — as THIS screen can load it. An absolute, data: or
 * blob: address passes through unchanged, so wrapping a value that is already loadable is
 * always harmless; on the web nothing changes at all.
 */
export function mediaSrc(value: string): string;
export function mediaSrc(value: string | null): string | null;
export function mediaSrc(value: string | undefined): string | undefined;
export function mediaSrc(value: string | null | undefined): string | null | undefined;
export function mediaSrc(value: string | null | undefined): string | null | undefined {
  return resolveMediaSrc(value, isNativeApp());
}

/** Pure: the origin a link handed to someone else should carry. */
export function resolveSiteOrigin(native: boolean, pageOrigin: string, siteOrigin: string = SITE_ORIGIN): string {
  return native ? siteOrigin : pageOrigin;
}

/**
 * The site's origin for links that leave this screen (a share sheet, a calendar entry, a QR
 * code): on the web the page's own origin, as before — a preview shares its preview — and in
 * the app always the site, because "capacitor://app.immitrip.com/post/…" opens nowhere.
 */
export function siteOrigin(): string {
  return resolveSiteOrigin(isNativeApp(), window.location.origin);
}

/** A link to a page of the platform, for someone else: `siteUrl('/post/123')`. */
export function siteUrl(path: string): string {
  return `${siteOrigin()}${path}`;
}
