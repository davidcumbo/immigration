/**
 * The native app's HTML (vite.app.config.ts): index.html as the phone needs it.
 *
 * The same document serves the site and the app, so nothing drifts between them — the title,
 * the viewport, the module entry. What the phone has no use for is taken out: the boot splash
 * (the native launch screen covers that), the stale-index recovery script (the bundle on the
 * phone is never stale), the manifest and the install metas (it is already installed), the
 * SEO metas and structured data (no crawler reads a phone). What the phone needs and the site
 * gets from its server is added: the Content-Security-Policy, as a meta, right after the
 * charset — the first thing in <head>, since a meta policy governs only what follows it.
 *
 * Capacitor's Android bridge is injected before <head>'s first child at load time, ahead of
 * this meta, which is exactly why the bridge keeps working under a policy with no
 * 'unsafe-inline'; on iOS the bridge is a user script, outside the page's policy altogether.
 *
 * src/native/appHtml.test.ts checks every host the site's own policy names (worker/index.ts)
 * is named here too, so a host added for the web is never forgotten for the phone.
 */
import type { Plugin } from 'vite';

/** The site, as the app reaches it across origins (src/lib/platform.ts). */
const SITE_HOSTS = ['https://immitrip.com', 'https://www.immitrip.com'];
const SITE_SOCKETS = ['wss://immitrip.com', 'wss://www.immitrip.com'];

/**
 * worker/index.ts's CONTENT_SECURITY_POLICY for a page whose 'self' is the phone: the site's
 * hosts are named wherever 'self' used to cover them. frame-ancestors and
 * upgrade-insecure-requests are server-only directives and have no meaning in a meta.
 */
export const APP_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com https://js.stripe.com https://www.googletagmanager.com",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `img-src 'self' data: blob: ${SITE_HOSTS.join(' ')} https://images.unsplash.com https://*.supabase.co https://immi7.pages.dev https://picsum.photos https://fastly.picsum.photos https://img.youtube.com https://i.ytimg.com https://api.maptiler.com https://upload.wikimedia.org https://thumb.wikimedia.org https://flagcdn.com https://rtk-assets.realtime.cloudflare.com https://*.stripe.com https://www.google-analytics.com https://*.google-analytics.com https://www.googletagmanager.com`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `media-src 'self' blob: ${SITE_HOSTS.join(' ')} https://*.supabase.co https://immi7.pages.dev https://rtk-assets.realtime.cloudflare.com`,
  `connect-src 'self' ${SITE_HOSTS.join(' ')} ${SITE_SOCKETS.join(' ')} https://*.supabase.co wss://*.supabase.co wss://immi7.pages.dev https://challenges.cloudflare.com https://api.realtime.cloudflare.com https://api-silos.realtime.cloudflare.com https://da-collector.realtime.cloudflare.com https://location.realtime.cloudflare.com wss://api.realtime.cloudflare.com wss://socket-edge.realtime.cloudflare.com https://rtk-assets.realtime.cloudflare.com https://api.maptiler.com https://*.maptiler.com https://tile.openstreetmap.org https://api.stripe.com https://*.stripe.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.googletagmanager.com`,
  `frame-src 'self' https://challenges.cloudflare.com https://www.youtube.com ${SITE_HOSTS.join(' ')} https://*.supabase.co https://immi7.pages.dev https://js.stripe.com https://hooks.stripe.com https://*.stripe.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${APP_CONTENT_SECURITY_POLICY}" />`;

/** Whole elements the phone has no use for; each pattern removes the element and nothing else. */
const WEB_ONLY_ELEMENTS: readonly RegExp[] = [
  /<script src="\/boot-splash\.js"><\/script>/,
  /<link rel="preload"[^>]*himmih-splash-mark[^>]*>/,
  /<script src="\/boot-recovery\.js"><\/script>/,
  /<link rel="manifest"[^>]*>/,
  /<link rel="canonical"[^>]*>/,
  /<link rel="icon"[^>]*>/,
  /<link rel="apple-touch-icon"[^>]*>/,
  /<meta name="robots"[^>]*>/g,
  /<meta name="keywords"[^>]*>/,
  /<meta name="(?:apple-)?mobile-web-app-[a-z-]+"[^>]*>/g,
  /<meta name="apple-mobile-web-app-[a-z-]+"[^>]*>/g,
  /<meta (?:property="og:|name="twitter:)[^>]*>/g,
  /<script type="application\/ld\+json">[\s\S]*?<\/script>/g,
  // Nested splash markup (logo + dots) — strip through the whole tree up to #root.
  /<div id="boot-splash"[\s\S]*?(?=<div id="root")/,
];

/** index.html → the app's document. Pure, so the test can read what it does. */
export function transformAppHtml(html: string): string {
  let out = html;
  for (const pattern of WEB_ONLY_ELEMENTS) out = out.replace(pattern, '');
  // The site-only launch and marketing shells are removed, so their critical CSS is too.
  out = out.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  // Comments explain the site to its maintainers; the phone's copy does without them.
  out = out.replace(/<!--[\s\S]*?-->/g, '');
  const charset = out.match(/<meta charset="[^"]+" \/>/);
  if (!charset) throw new Error('index.html: the charset meta must be the first element of <head>');
  out = out.replace(charset[0], `${charset[0]}\n    ${CSP_META}`);
  // Blank lines left behind by the removals.
  return out.replace(/\n(?:[ \t]*\n){2,}/g, '\n\n');
}

export function appHtml(): Plugin {
  return {
    name: 'himmih-app-html',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => transformAppHtml(html),
    },
  };
}
