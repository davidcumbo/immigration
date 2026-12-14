/**
 * Response headers for every byte the staff console serves.
 *
 * The console must never tell a third party where it lives. Two rules make that true:
 *   - Referrer-Policy: no-referrer — a link or an image never carries the console's address in
 *     a Referer header;
 *   - the CSP names no third-party script, style, font, frame or connection. A CORS request
 *     (a web font, a fetch, a map tile) always sends an Origin header — the console's hostname —
 *     whatever the referrer policy says, so the only origins it may connect to are its own and
 *     Supabase's. Images and video load without CORS, so they send neither header; their hosts
 *     are the ones HIMMIH content already uses (public/_headers), minus map tiles.
 * Frames are limited to the console itself: an embedded page can read its parent's origin
 * (location.ancestorOrigins) no matter what the referrer policy says.
 */

const IMAGE_HOSTS = [
  'https://immitrip.com',
  'https://www.immitrip.com',
  'https://immi7.pages.dev',
  'https://*.supabase.co',
  'https://images.unsplash.com',
  'https://picsum.photos',
  'https://fastly.picsum.photos',
  'https://flagcdn.com',
  'https://img.youtube.com',
  'https://i.ytimg.com',
];
const MEDIA_HOSTS = ['https://immitrip.com', 'https://www.immitrip.com', 'https://immi7.pages.dev', 'https://*.supabase.co'];

/** The console's Content-Security-Policy; `supabaseUrl` is the project's API origin. */
export function consoleContentSecurityPolicy(supabaseUrl: string): string {
  const supabase = new URL(supabaseUrl);
  if (supabase.protocol !== 'https:') throw new Error('SUPABASE_URL must be https');
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${IMAGE_HOSTS.join(' ')}`,
    `media-src 'self' blob: ${MEDIA_HOSTS.join(' ')}`,
    "font-src 'self' data:",
    `connect-src 'self' ${supabase.origin} wss://${supabase.host}`,
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "manifest-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}

export function consoleSecurityHeaders(supabaseUrl: string): Record<string, string> {
  return {
    'Content-Security-Policy': consoleContentSecurityPolicy(supabaseUrl),
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), browsing-topics=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-DNS-Prefetch-Control': 'off',
    'X-Permitted-Cross-Domain-Policies': 'none',
  };
}

/** Headers for a response that is not a page: everything above except the policy, plus no-store. */
export function consoleApiHeaders(): Record<string, string> {
  return {
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
}
