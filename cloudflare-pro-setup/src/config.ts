/**
 * Central configuration: which zone this project touches, with which token, and every policy
 * decision it makes. Policies are data here; the step files only turn them into API calls.
 *
 * Where a value differs from the original brief, the reason sits next to it. Each one was checked
 * on 2026-10-06 against the live zone (read-only API calls), the Cloudflare docs, or this repo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Loads this project's .env, and its values WIN over the inherited environment. On the owner's
 * machine the environment already carries a CLOUDFLARE_API_TOKEN for wrangler that can only edit
 * zone settings; under the usual "environment wins" rule it would silently shadow the WAF-capable
 * token written here, and every WAF step would fail on permissions.
 */
function loadProjectEnv(): Set<string> {
  const loaded = new Set<string>();
  const file = path.join(PROJECT_DIR, '.env');
  if (!fs.existsSync(file)) return loaded;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match?.[1]) continue;
    const value = (match[2] ?? '').replace(/^(["'])(.*)\1$/, '$2');
    if (value === '') continue;
    process.env[match[1]] = value;
    loaded.add(match[1]);
  }
  return loaded;
}
const fromProjectEnv = loadProjectEnv();

export const TOKEN = process.env.CLOUDFLARE_API_TOKEN ?? '';
export const TOKEN_SOURCE = fromProjectEnv.has('CLOUDFLARE_API_TOKEN')
  ? 'cloudflare-pro-setup/.env'
  : TOKEN
    ? 'inherited environment (wrangler token — usually Zone Settings only)'
    : 'missing';
export const ZONE_NAME = process.env.ZONE_NAME ?? 'immitrip.com';
/** The run refuses to touch a zone with this name in any other account. */
export const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID ?? '17c5b1e08e1e88ce1d6490ab28ddc4a3';

/** Only `--apply` writes. Every other run reads the live zone and prints what would change. */
export const MODE: 'plan' | 'apply' = process.argv.includes('--apply') ? 'apply' : 'plan';

/** Every rule this project owns starts with this. A rule without it is never edited or deleted. */
export const MARKER = '[immi-pro]';
/** Rules owned by scripts/cloudflare-bot-defense.mjs (`npm run cf:bots` at the repo root). */
export const BOT_DEFENSE_MARKER = '[immi-bot]';

/** Pro-plan ceilings: 20 custom rules, 2 rate-limiting rules, 4 KB per expression. */
export const LIMITS = { customRules: 20, rateLimitRules: 2, expressionChars: 4096 } as const;

/**
 * Managed rulesets are resolved BY NAME from the zone's own listing at run time; `knownId` only
 * cross-checks. The brief's OWASP id (4814384a9e5d4991b9541b6a3e8f2cd6) does not exist — the
 * zone lists the OWASP Core Ruleset as 4814384a9e5d4991b9815dcfc25d2f1f.
 */
export const MANAGED_RULESETS = {
  cloudflare: { name: 'Cloudflare Managed Ruleset', knownId: 'efb7b8c949ac4650a09736fc376e9aee' },
  owasp: { name: 'Cloudflare OWASP Core Ruleset', knownId: '4814384a9e5d4991b9815dcfc25d2f1f' },
  exposedCredentials: { name: 'Cloudflare Exposed Credentials Check Ruleset', knownId: 'c2e184081120413c86c3ab7e14069605' },
} as const;

/** "949110: Inbound Anomaly Score Exceeded" — the OWASP rule that carries the score threshold. */
export const OWASP_ANOMALY_RULE = { descriptionPrefix: '949110', knownId: '6179ae15870a4bb7b2d480d4843b323c' } as const;

export const PATHS = {
  /**
   * The only payment webhook (Stripe; Ads deposits reuse it). Proven by its signature in
   * worker/index.ts before any database work — never by its User-Agent. The brief's
   * /webhooks/stripe and /webhooks/paypal do not exist here; there is no PayPal integration.
   */
  stripeWebhook: '/api/credits/webhook',
  /**
   * The database → edge webhook (supabase/migrations/20261007121000_feed_db_events.sql → pg_net →
   * worker/events/dbEvents.ts). Proven by an HMAC signature with a 300 s window in the Worker,
   * body capped at 16 KiB, 404 while no secret is configured. pg_net cannot solve a challenge, so
   * without this exemption Super Bot Fight Mode would silently drop every feed invalidation.
   */
  feedWebhook: '/api/internal/db-event',
  /**
   * Native-app association + ACME / security.txt (docs/mobile-app.md). Apple and Google fetch
   * apple-app-site-association and assetlinks.json with non-browser clients that cannot solve a
   * managed challenge; without an SBFM skip, Universal Links and App Links never verify
   * (measured 2026-11-12: `cf-mitigated: challenge` on both paths). Mirrors
   * worker/botDefense.ts isExemptPath and scripts/cloudflare-bot-defense.mjs ALWAYS_ALLOW_PATHS.
   */
  wellKnownPrefix: '/.well-known/',
  /**
   * The Ads/Business single sign-on handoff: the only credential-adjacent endpoints this zone
   * serves. Members sign in on himmih.supabase.co (Supabase's own domain, behind Turnstile and
   * Supabase's limits), so the brief's /api/auth/login does not exist on immitrip.com.
   */
  sso: ['/api/ads/sso/start', '/api/ads/sso/exchange', '/api/biz/sso/start', '/api/biz/sso/exchange'],
} as const;

/**
 * Native app WebView origins (worker/appCors.ts / capacitor.config.ts). A fetch from the app
 * cannot solve a managed challenge; SBFM must skip these Origins on /api/* (docs/mobile-app.md).
 * The Origin header can be spoofed — only SBFM is skipped; Worker auth and bot block rules stay.
 */
export const APP_ORIGINS = ['capacitor://app.immitrip.com', 'https://app.immitrip.com'] as const;

export const HOSTS = {
  /**
   * The Cloudflare Tunnel hostname Hyperdrive dials to reach Postgres (docs/runbooks/edge-db.md).
   * It serves no page: the tunnel's only route is a TCP service to the database, and a Cloudflare
   * Access application in front of it admits one service token (Hyperdrive's) and answers 403 to
   * everything else. Access is evaluated AFTER the bot and WAF phases, so without an exemption Super
   * Bot Fight Mode challenges Hyperdrive's machine requests and the database path never opens
   * (measured 2026-10-08: every request got `cf-mitigated: challenge`).
   */
  edgeDbTunnel: 'db-edge.immitrip.com',
} as const;

export const POLICY = {
  managed: {
    /** Cloudflare's dashboard default: paranoia level 1, "Medium" threshold (score ≥ 40). */
    owasp: { paranoiaLevel: 1, scoreThreshold: 40, action: 'block' },
    /**
     * OFF. Cloudflare deprecated this ruleset in favour of leaked credentials detection, and it
     * would inspect nothing here: passwords go to himmih.supabase.co, never through this zone.
     * Set true to deploy it anyway (it only adds a header to matching requests by default).
     */
    legacyExposedCredentialsCheck: false,
    /** The replacement Cloudflare recommends; free of charge, no effect unless credentials pass. */
    leakedCredentialsDetection: true,
  },

  /**
   * The owner's brief. Verified crawlers (cf.client.bot, confirmed by reverse DNS — not a
   * spoofable User-Agent) are exempt so search indexing from those countries survives.
   * Empty the list to remove the rule.
   */
  blockedCountries: ['CN', 'RU', 'KP'],

  /**
   * The brief's "5 logins per minute per IP, 10-minute block", moved to the endpoints that exist.
   * 20/min rather than 5: one Ads or Business open is 2 requests, and mobile carriers put many
   * members behind one IP (CGNAT). It is an edge flood filter in front of the Worker's own
   * per-IP limit (30 per 10 min on the exchange, worker/ads|business/api.ts), which stays the
   * precise control. Pro plan: per-IP counting only, periods up to 60 s, and the expression may
   * not use the request method — the four paths are POST-only in the Worker anyway.
   */
  ssoRateLimit: { period: 60, requestsPerPeriod: 20, mitigationTimeout: 600 },
} as const;

/**
 * Step 4 — speed: what the dashboard's one-click "Speed optimizations" describes (image
 * compression, early loading of key assets, next-page prefetch), set one setting at a time so
 * nothing else rides along.
 *
 * - Zone-wide `webp: on` is the same as the brief's `polish: webp` rule on `true`.
 * - early_hints sends the HTML's <link rel=modulepreload/preload> list as a 103 before the page.
 * - speed_brain prefetches likely next pages, from Cloudflare's cache only (never the origin).
 * - rocket_loader is pinned OFF: it rewrites <script> tags into an inline loader, which this
 *   site's CSP refuses, and it breaks ES-module bundles — the whole app would stop loading.
 */
export const SPEED_SETTINGS = {
  polish: 'lossy',
  webp: 'on',
  early_hints: 'on',
  speed_brain: 'on',
  rocket_loader: 'off',
} as const;

/**
 * Step 5 — cache and transport.
 *
 * browser_cache_ttl stays 0 ("Respect Existing Headers"), NOT the brief's 1800. Cloudflare
 * overrides any origin max-age LOWER than this value, and this site deliberately serves
 * index.html, sw.js, boot-recovery.js, manifest.webmanifest and /icons/* with
 * `max-age=0, must-revalidate` (public/_headers) so a deploy reaches browsers at once. At 1800,
 * phones would keep the previous deploy's HTML for 30 minutes and request chunks that no longer
 * exist — the "Something went wrong" incident of 2026-10-05. Hashed assets already carry
 * `max-age=31536000, immutable`, so a zone-wide TTL would gain nothing there.
 */
export const CACHE_SETTINGS = { browser_cache_ttl: 0, always_use_https: 'on', http3: 'on' } as const;

/**
 * Step 6 — the brief's `browser_integrity_check` is called `browser_check` in the API.
 * tls_1_3 `zrt` = TLS 1.3 with 0-RTT resumption, which the owner switched on with the dashboard's
 * "Speed optimizations" (2026-10-06). Cloudflare accepts 0-RTT only for GET, HEAD and OPTIONS —
 * never POST — and only between the browser and Cloudflare. Set 'on' to keep TLS 1.3 without it.
 */
export const SECURITY_SETTINGS = {
  security_level: 'medium',
  browser_check: 'on',
  tls_1_3: 'zrt',
  /**
   * HSTS at the edge = the policy public/_headers already declares (1 year, subdomains, preload,
   * nosniff). The edge setting REPLACES the origin's header: before 2026-10-06 browsers on all four
   * hosts received only `max-age=15552000`, silently weaker than what the site asks for.
   */
  security_header: {
    strict_transport_security: { enabled: true, max_age: 31536000, include_subdomains: true, preload: true, nosniff: true },
  },
} as const;

/** Items of the brief that are deliberately NOT sent, and why. Printed by the steps that own them. */
export const NOT_APPLIED = {
  cache_ttl_min:
    'cache_ttl_min does not exist — the API answers 1003 "Undefined zone setting" (checked live). Edge TTLs belong to Cache Rules.',
  minify:
    'Auto Minify was retired by Cloudflare in 2024; Vite already minifies every JS/CSS bundle at build time.',
  emptyUserAgent:
    'Requests without a User-Agent are already challenged by [immi-bot] 5/5 (with the SEO routes left open on purpose).',
} as const;

/**
 * Step 7 — Super Bot Fight Mode. Settable through the API (PUT /bot_management with
 * "Bot Management Write"), so the dashboard is only the fallback described in the README.
 */
export const SBFM = {
  /**
   * Legacy Bot Fight Mode stays OFF: it cannot be skipped, so it would challenge Stripe's
   * deliveries. On a Pro zone the API reports it only inside `stale_zone_configuration` (left over
   * from the Free plan), and refuses `enable_js: false` while that stale flag is on — so it is sent
   * together with enable_js.
   */
  fight_mode: false,
  /** The brief's starting point. Move to 'block' after a week of clean Security Events. */
  sbfm_definitely_automated: 'managed_challenge',
  sbfm_verified_bots: 'allow',
  sbfm_static_resource_protection: true,
  /**
   * OFF, unlike the brief. JavaScript detections inject an INLINE script, and this site's CSP
   * (public/_headers) allows no inline script and no nonce — the browser would refuse it on every
   * page. Turning it on needs a nonce-based CSP first; never 'unsafe-inline'.
   */
  enable_js: false,
  /**
   * 'disabled', unlike the brief — the owner confirmed it on 2026-10-06 ("não bloquear IA"). They
   * allowed the AI crawlers on the development allow-list while the platform is being built (2026-09-05;
   * DEV_ALLOWED in scripts/cloudflare-bot-defense.mjs, worker/botDefense.ts, public/robots.txt).
   * The four fields move together: the legacy toggle and Cloudflare's 2026 AI bot policies
   * (Training / Search / Agent) — writing the first one rewrites ai_training. Set them to 'block'
   * only when the exception is lifted in all three places, or the layers disagree.
   */
  ai_bots_protection: 'disabled',
  ai_training: 'disabled',
  ai_search: 'disabled',
  ai_user: 'disabled',
  optimize_wordpress: false,
} as const;
