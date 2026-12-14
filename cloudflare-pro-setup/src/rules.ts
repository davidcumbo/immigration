/**
 * The rules this project owns, and the pure logic that merges them into what is live.
 * No I/O here — rules.test.ts covers every function.
 *
 * OWNERSHIP: a rule is ours iff its description starts with MARKER. Every other rule — the
 * `[immi-bot]` rules of scripts/cloudflare-bot-defense.mjs, or anything made in the dashboard —
 * is kept, in its order, and never edited.
 *
 * ORDER in the custom-rules phase: our rules go FIRST. Rule 1 must precede `[immi-bot]` 1/5,
 * which `skip`s the rest of the ruleset for the same webhook path; behind it, rule 1 would never
 * run and Super Bot Fight Mode would challenge Stripe's deliveries. Every rule here is written to
 * be safe in first position: skips, or rules that exempt verified crawlers.
 */
import { LINK_PREVIEW } from '../../scripts/link-preview-agents.mjs';
import { APP_ORIGINS, HOSTS, MARKER, PATHS, POLICY } from './config.ts';

export interface Rule {
  id?: string;
  ref?: string;
  version?: string;
  last_updated?: string;
  description?: string;
  expression: string;
  action: string;
  action_parameters?: Record<string, unknown>;
  enabled?: boolean;
  logging?: { enabled: boolean };
  ratelimit?: {
    characteristics: string[];
    period: number;
    requests_per_period: number;
    mitigation_timeout: number;
  };
  [field: string]: unknown;
}

/** A string literal in the Rules language (double-quoted, backslash-escaped — the same as JSON). */
const quote = (value: string) => JSON.stringify(value);
const set = (values: readonly string[]) => `{${values.map(quote).join(' ')}}`;
const uaContainsAny = (agents: readonly string[]) =>
  agents.map((agent) => `lower(http.user_agent) contains ${quote(agent)}`).join(' or ');

export const isOurs = (rule: Pick<Rule, 'description'>) => (rule.description ?? '').startsWith(MARKER);

/** Fields Cloudflare sets itself; the proven bot-defense script strips the same ones before a write. */
export function stripServerFields(rule: Rule): Rule {
  const { id: _id, ref: _ref, version: _version, last_updated: _updated, ...rest } = rule;
  return rest;
}

const TERMINATING = new Set(['block', 'managed_challenge', 'challenge', 'js_challenge']);
const WEBHOOK_POST = `(http.request.uri.path eq ${quote(PATHS.stripeWebhook)} and http.request.method eq "POST")`;
const FEED_WEBHOOK_POST = `(http.request.uri.path eq ${quote(PATHS.feedWebhook)} and http.request.method eq "POST")`;
const EDGE_DB_TUNNEL_HOST = `(http.host eq ${quote(HOSTS.edgeDbTunnel)})`;
const WELL_KNOWN_GET =
  `(http.request.method in {"GET" "HEAD"} and starts_with(http.request.uri.path, ${quote(PATHS.wellKnownPrefix)}))`;
const NATIVE_APP_API =
  `(starts_with(http.request.uri.path, "/api/") and http.request.headers["origin"][0] in ${set(APP_ORIGINS)})`;

// --- Custom rules (phase http_request_firewall_custom) ------------------------------------------

export const CUSTOM = {
  webhook: `${MARKER} 1 Stripe webhook: skip bot checks, managed rules and rate limits (signature-verified)`,
  feedWebhook: `${MARKER} 1b Feed webhook (pg_net, HMAC-verified in the Worker): skip bot checks, managed rules and rate limits`,
  edgeDbTunnel: `${MARKER} 1c Edge-db tunnel hostname (Hyperdrive, Access service token in front): skip bot checks, managed rules and rate limits`,
  wellKnown: `${MARKER} 1d Native app /.well-known/ (AASA, assetlinks, ACME): skip bot checks, managed rules and rate limits`,
  nativeAppApi: `${MARKER} 1e Native app WebView Origin: skip Super Bot Fight Mode on /api/`,
  /** Curl/soak and Worker probes: SBFM must not Managed-Challenge /api/* (JSON clients cannot solve it). */
  apiSkipChallenge: `${MARKER} 1f API paths: skip Super Bot Fight Mode on /api/*`,
  /** Binary Worker routes: <img>/video/fetch cannot solve a Managed Challenge (SBFM static protection). */
  mediaSkipChallenge: `${MARKER} 1g Media paths: skip Super Bot Fight Mode on /media and gated media`,
  previews: `${MARKER} 2 Link previews: skip Super Bot Fight Mode on pages and images (never /api/)`,
  countries: `${MARKER} 3 Block unwanted countries (verified crawlers exempt)`,
  admin: `${MARKER} 4 Challenge direct loads of the admin area`,
  emptyUserAgent: `${MARKER} 5 Challenge requests without a User-Agent`,
} as const;

/**
 * Stripe proves itself by signature, checked in the Worker before any database work, so no bot or
 * WAF heuristic adds protection here — but any one of them misfiring drops a payment event.
 * The brief's syntax `"ruleset": "super_bot_fight_mode"` is not valid; SBFM is skipped as a phase.
 */
export function stripeWebhookRule(): Rule {
  return {
    description: CUSTOM.webhook,
    action: 'skip',
    action_parameters: {
      ruleset: 'current',
      phases: ['http_ratelimit', 'http_request_firewall_managed', 'http_request_sbfm'],
      products: ['bic', 'securityLevel'],
    },
    expression: WEBHOOK_POST,
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * The database tells the edge about posts through pg_net (worker/events/dbEvents.ts). Same shape
 * as the Stripe rule and for the same reason: the request proves itself by HMAC signature inside a
 * 300 s window, checked in the Worker before anything else, and a bot heuristic misfiring would
 * only drop invalidations silently. Only POST, only that path; anything else there is still checked.
 */
export function feedWebhookRule(): Rule {
  return {
    description: CUSTOM.feedWebhook,
    action: 'skip',
    action_parameters: {
      ruleset: 'current',
      phases: ['http_ratelimit', 'http_request_firewall_managed', 'http_request_sbfm'],
      products: ['bic', 'securityLevel'],
    },
    expression: FEED_WEBHOOK_POST,
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * The whole hostname, not a path: it serves nothing but Hyperdrive's TCP-over-WebSocket stream to
 * the database, authenticated by a Cloudflare Access service token that Access checks AFTER these
 * phases. A bot heuristic cannot add protection to a request that carries a 64-character secret
 * and reaches only a Postgres login prompt behind Access — but Super Bot Fight Mode's managed
 * challenge does stop it (measured 2026-10-08), which would silently close the edge database path.
 * Anything without the token still gets Access's 403; the tunnel has no other route.
 */
export function edgeDbTunnelRule(): Rule {
  return {
    description: CUSTOM.edgeDbTunnel,
    action: 'skip',
    action_parameters: {
      ruleset: 'current',
      phases: ['http_ratelimit', 'http_request_firewall_managed', 'http_request_sbfm'],
      products: ['bic', 'securityLevel'],
    },
    expression: EDGE_DB_TUNNEL_HOST,
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * Apple / Google (and ACME) fetch association files with clients that cannot pass a managed
 * challenge. Custom `[immi-bot]` already skips the rest of its ruleset for `/.well-known/`, but
 * Super Bot Fight Mode is a separate phase — without this skip, AASA and assetlinks.json return
 * "Just a moment..." and Universal Links / App Links never verify (docs/mobile-app.md).
 * GET/HEAD only under that prefix; nothing else is opened.
 */
export function wellKnownAssociationRule(): Rule {
  return {
    description: CUSTOM.wellKnown,
    action: 'skip',
    action_parameters: {
      ruleset: 'current',
      phases: ['http_ratelimit', 'http_request_firewall_managed', 'http_request_sbfm'],
      products: ['bic', 'securityLevel'],
    },
    expression: WELL_KNOWN_GET,
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * The Capacitor WebView fetches /api/* with Origin capacitor://app.immitrip.com (iOS) or
 * https://app.immitrip.com (Android). A managed challenge is never solvable from fetch()
 * (docs/mobile-app.md). Only SBFM is skipped — same spoofing trade as link previews; Worker
 * auth and the [immi-bot] block rules still run. Not a `ruleset` skip.
 */
export function nativeAppApiRule(): Rule {
  return {
    description: CUSTOM.nativeAppApi,
    action: 'skip',
    action_parameters: { phases: ['http_request_sbfm'] },
    expression: NATIVE_APP_API,
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * Any client under /api/* — including curl soaks and CI — must reach the Worker as JSON.
 * Super Bot Fight Mode's Managed Challenge returns HTML that no API client can solve.
 * Worker auth, HMAC webhooks, and [immi-bot] block rules still apply; only SBFM is skipped.
 */
export function apiSkipChallengeRule(): Rule {
  return {
    description: CUSTOM.apiSkipChallenge,
    action: 'skip',
    action_parameters: { phases: ['http_request_sbfm'] },
    expression: 'starts_with(http.request.uri.path, "/api/")',
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * Avatars, post images, posters and signed media are loaded by <img>, <video> and Range
 * fetches — none of which can solve a Managed Challenge. With
 * sbfm_static_resource_protection on, Super Bot Fight Mode would return "Just a moment..."
 * HTML for those bytes and every face/photo on the feed goes blank. Same trade as /api/*:
 * only SBFM is skipped; [immi-bot] block rules, Worker gates and signatures still run.
 * GET/HEAD only; upload stays under /api/upload.
 */
export function mediaSkipChallengeRule(): Rule {
  return {
    description: CUSTOM.mediaSkipChallenge,
    action: 'skip',
    action_parameters: { phases: ['http_request_sbfm'] },
    expression:
      '(http.request.method in {"GET" "HEAD"} and (' +
      'starts_with(http.request.uri.path, "/media/") or ' +
      'starts_with(http.request.uri.path, "/private/") or ' +
      'starts_with(http.request.uri.path, "/shorts-media/") or ' +
      'starts_with(http.request.uri.path, "/story-media/")' +
      '))',
    enabled: true,
    logging: { enabled: true },
  };
}

/**
 * Several chat apps' preview fetchers (one runs on the sender's phone) are not verified
 * bots, so SBFM would challenge them and a shared link would preview as "Just a moment...".
 * Only SBFM is skipped, only for GET/HEAD, never under /api/ — the User-Agent can be spoofed, so
 * the most a fake gets is the public SPA shell and images; the API keeps every check. Not a
 * `ruleset` skip: the rules after this one still run.
 */
export function linkPreviewRule(): Rule {
  return {
    description: CUSTOM.previews,
    action: 'skip',
    action_parameters: { phases: ['http_request_sbfm'] },
    expression:
      `(http.request.method in {"GET" "HEAD"} and not starts_with(http.request.uri.path, "/api/") and ` +
      `(${uaContainsAny(LINK_PREVIEW)}))`,
    enabled: true,
    logging: { enabled: true },
  };
}

/** `cf.client.bot` is Cloudflare's reverse-DNS verification, so the exemption cannot be faked. */
export function countryRule(countries: readonly string[] = POLICY.blockedCountries): Rule | null {
  if (countries.length === 0) return null;
  for (const code of countries) {
    if (!/^[A-Z]{2}$/.test(code)) throw new Error(`"${code}" is not an ISO 3166-1 alpha-2 country code.`);
  }
  return {
    description: CUSTOM.countries,
    action: 'block',
    expression: `(ip.src.country in ${set(countries)} and not cf.client.bot)`,
    enabled: true,
  };
}

/**
 * The brief's `contains "/admin"` would also match /api/admin/* and /api/ads/admin/* — XHR calls
 * cannot solve a challenge, so it would break the admin panels for anyone who opened them by
 * in-app navigation — and member paths such as /profile/admin-joe. This matches exactly the
 * admin routes of the three SPAs (social, business., ads.), lower-cased because React Router
 * matches /ADMIN too. Real admin protection stays server-side (session + RBAC + MFA); this keeps
 * scanners off the shell.
 */
export function adminRule(): Rule {
  const p = 'lower(http.request.uri.path)';
  return {
    description: CUSTOM.admin,
    action: 'managed_challenge',
    expression: `(${p} eq "/admin" or starts_with(${p}, "/admin/"))`,
    enabled: true,
  };
}

/** Fallback only: same exemptions as `[immi-bot]` 5/5 — the SEO surface stays open to any client. */
export function emptyUserAgentRule(): Rule {
  return {
    description: CUSTOM.emptyUserAgent,
    action: 'managed_challenge',
    expression:
      '(http.user_agent eq "" and not starts_with(http.request.uri.path, "/api/public/") and ' +
      `not starts_with(http.request.uri.path, ${quote(PATHS.wellKnownPrefix)}) and ` +
      'http.request.uri.path ne "/sitemap.xml" and http.request.uri.path ne "/robots.txt")',
    enabled: true,
  };
}

/** A live rule we do not own that already challenges or blocks requests without a User-Agent. */
export function emptyUserAgentCoveredBy(live: Rule[]): Rule | undefined {
  return live.find(
    (r) => !isOurs(r) && r.enabled !== false && TERMINATING.has(r.action) && r.expression.includes('http.user_agent eq ""'),
  );
}

export function desiredCustomRules(live: Rule[]): { rules: Rule[]; coveredBy?: Rule } {
  const rules = [
    stripeWebhookRule(),
    feedWebhookRule(),
    edgeDbTunnelRule(),
    wellKnownAssociationRule(),
    nativeAppApiRule(),
    apiSkipChallengeRule(),
    mediaSkipChallengeRule(),
    linkPreviewRule(),
    countryRule(),
    adminRule(),
  ].filter((r): r is Rule => r !== null);
  const coveredBy = emptyUserAgentCoveredBy(live);
  if (!coveredBy) rules.push(emptyUserAgentRule());
  return { rules, coveredBy };
}

/** Ours first (see ORDER above), then every other live rule in its current order. */
export function mergeOursFirst(live: Rule[], ours: Rule[]): Rule[] {
  return [...ours, ...live.filter((r) => !isOurs(r)).map(stripServerFields)];
}

// --- Rate limiting (phase http_ratelimit) -------------------------------------------------------

export const RATE_LIMIT_DESCRIPTION = `${MARKER} Flood limit on the Ads/Business sign-in handoff (per IP)`;

/** Pro: per-IP counting (cf.colo.id is mandatory alongside it), and no request method in the expression. */
export function ssoRateLimitRule(): Rule {
  const { period, requestsPerPeriod, mitigationTimeout } = POLICY.ssoRateLimit;
  return {
    description: RATE_LIMIT_DESCRIPTION,
    action: 'block',
    expression: `(http.request.uri.path in ${set(PATHS.sso)})`,
    ratelimit: {
      characteristics: ['ip.src', 'cf.colo.id'],
      period,
      requests_per_period: requestsPerPeriod,
      mitigation_timeout: mitigationTimeout,
    },
    enabled: true,
  };
}

/** Rate-limiting rules all count independently; ours go after the live ones. */
export function mergeOursLast(live: Rule[], ours: Rule[]): Rule[] {
  return [...live.filter((r) => !isOurs(r)).map(stripServerFields), ...ours];
}

/** Fields a Pro-plan rate-limiting expression may use (Host, URI, Path, Full URI, Query, Verified Bot). */
const PRO_RATE_LIMIT_FIELDS = new Set([
  'http.host',
  'http.request.uri',
  'http.request.uri.path',
  'http.request.full_uri',
  'http.request.uri.query',
  'cf.client.bot',
]);

/** Field names an expression uses — functions such as lower() and starts_with() are not fields. */
export function fieldsIn(expression: string): string[] {
  const withoutStrings = expression.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  return [...new Set(withoutStrings.match(/\b(?:http|ip|cf|ssl)\.[a-z0-9_.]+/g) ?? [])];
}

export function nonProRateLimitFields(rule: Rule): string[] {
  return fieldsIn(rule.expression).filter((field) => !PRO_RATE_LIMIT_FIELDS.has(field));
}

// --- Managed rules (phase http_request_firewall_managed) ----------------------------------------

export interface ManagedIds {
  cloudflare: string;
  owasp: string;
  owaspAnomalyRule: string;
  exposedCredentials: string;
}

type ManagedPolicy = {
  owasp: { paranoiaLevel: number; scoreThreshold: number; action: string };
  legacyExposedCredentialsCheck: boolean;
};

export const MANAGED = {
  exception: `${MARKER} Exception: Stripe webhook (signature-verified) skips managed rules`,
  feedException: `${MARKER} Exception: feed webhook (pg_net, HMAC-verified) skips managed rules`,
  edgeDbException: `${MARKER} Exception: edge-db tunnel hostname (Access service token in front) skips managed rules`,
  wellKnownException: `${MARKER} Exception: /.well-known/ association files skip managed rules`,
  cloudflare: `${MARKER} Cloudflare Managed Ruleset`,
  owasp: `${MARKER} Cloudflare OWASP Core Ruleset`,
  exposedCredentials: `${MARKER} Cloudflare Exposed Credentials Check (legacy)`,
} as const;

/**
 * The webhook exception lives here as well as in custom rule 1, so this phase stays safe on its
 * own if the custom rules are ever removed. Paranoia level and threshold are pinned explicitly
 * rather than left to defaults, so the deployed behaviour is exactly what is written here.
 */
export function desiredManagedRules(ids: ManagedIds, policy: ManagedPolicy = POLICY.managed): Rule[] {
  const { paranoiaLevel, scoreThreshold, action } = policy.owasp;
  const rules: Rule[] = [
    {
      description: MANAGED.exception,
      action: 'skip',
      action_parameters: { ruleset: 'current' },
      expression: WEBHOOK_POST,
      enabled: true,
      logging: { enabled: true },
    },
    {
      description: MANAGED.feedException,
      action: 'skip',
      action_parameters: { ruleset: 'current' },
      expression: FEED_WEBHOOK_POST,
      enabled: true,
      logging: { enabled: true },
    },
    {
      description: MANAGED.edgeDbException,
      action: 'skip',
      action_parameters: { ruleset: 'current' },
      expression: EDGE_DB_TUNNEL_HOST,
      enabled: true,
      logging: { enabled: true },
    },
    {
      description: MANAGED.wellKnownException,
      action: 'skip',
      action_parameters: { ruleset: 'current' },
      expression: WELL_KNOWN_GET,
      enabled: true,
      logging: { enabled: true },
    },
    {
      description: MANAGED.cloudflare,
      action: 'execute',
      action_parameters: { id: ids.cloudflare },
      expression: 'true',
      enabled: true,
    },
    {
      description: `${MANAGED.owasp} (PL${paranoiaLevel}, score >= ${scoreThreshold}, ${action})`,
      action: 'execute',
      action_parameters: {
        id: ids.owasp,
        overrides: {
          categories: [2, 3, 4]
            .filter((level) => level > paranoiaLevel)
            .map((level) => ({ category: `paranoia-level-${level}`, enabled: false })),
          rules: [{ id: ids.owaspAnomalyRule, score_threshold: scoreThreshold, action }],
        },
      },
      expression: 'true',
      enabled: true,
    },
  ];
  if (policy.legacyExposedCredentialsCheck) {
    rules.push({
      description: MANAGED.exposedCredentials,
      action: 'execute',
      action_parameters: { id: ids.exposedCredentials },
      expression: 'true',
      enabled: true,
    });
  }
  return rules;
}

/**
 * Our exception first, then every other live rule (a dashboard exception must still precede the
 * rulesets it exempts from), then our executes. A live rule that executes a ruleset we now own is
 * REPLACED — running the same ruleset twice only doubles the cost — and reported as such.
 */
export function mergeManaged(live: Rule[], ours: Rule[]): { rules: Rule[]; replaced: Rule[] } {
  const exceptions = ours.filter((r) => r.action === 'skip');
  const executes = ours.filter((r) => r.action !== 'skip');
  const owned = new Set(executes.map((r) => r.action_parameters?.id));
  const others = live.filter((r) => !isOurs(r));
  const replaced = others.filter((r) => r.action === 'execute' && owned.has(r.action_parameters?.id));
  const kept = others.filter((r) => !replaced.includes(r)).map(stripServerFields);
  return { rules: [...exceptions, ...kept, ...executes], replaced };
}

// --- Comparing desired with live ----------------------------------------------------------------

const isPrimitive = (value: unknown) => value === null || typeof value !== 'object';

/**
 * True when every field of `desired` equals the same field of `live`. Fields Cloudflare adds on
 * its own (ids, versions, defaults inside ratelimit) are ignored; `enabled` defaults to true;
 * lists of plain values (phases, products) compare without regard to order.
 */
export function matches(desired: unknown, live: unknown): boolean {
  if (Array.isArray(desired)) {
    if (!Array.isArray(live) || desired.length !== live.length) return false;
    if (desired.every(isPrimitive) && live.every(isPrimitive)) {
      const sorted = (list: unknown[]) => list.map((v) => JSON.stringify(v)).sort();
      return JSON.stringify(sorted(desired)) === JSON.stringify(sorted(live));
    }
    return desired.every((d, i) => matches(d, live[i]));
  }
  if (desired !== null && typeof desired === 'object') {
    if (live === null || typeof live !== 'object' || Array.isArray(live)) return false;
    return Object.entries(desired).every(([key, value]) => {
      const liveValue = (live as Record<string, unknown>)[key];
      if (key === 'enabled' && value === true && liveValue === undefined) return true;
      return matches(value, liveValue);
    });
  }
  return Object.is(desired, live);
}

/** A rule matches when everything that decides its behaviour matches; the logging flag is advisory. */
export function ruleMatches(desired: Rule, live: Rule | undefined): boolean {
  if (!live) return false;
  const { logging, ...behaviour } = desired;
  return matches(behaviour, live) && (logging === undefined || live.logging === undefined || matches(logging, live.logging));
}

export function sameRules(desired: Rule[], live: Rule[]): boolean {
  return desired.length === live.length && desired.every((rule, i) => ruleMatches(rule, live[i]));
}

export type Mark = 'add' | 'change' | 'same' | 'keep' | 'remove';

/** Line-by-line view of what a write would do, for the plan output. */
export function describeChanges(final: Rule[], live: Rule[], replaced: Rule[] = []): Array<{ mark: Mark; rule: Rule }> {
  const liveOurs = new Map(live.filter(isOurs).map((r) => [r.description, r]));
  const finalOurs = new Set(final.filter(isOurs).map((r) => r.description));
  const lines = final.map((rule): { mark: Mark; rule: Rule } => {
    if (!isOurs(rule)) return { mark: 'keep', rule };
    const current = liveOurs.get(rule.description);
    if (!current) return { mark: 'add', rule };
    return { mark: ruleMatches(rule, current) ? 'same' : 'change', rule };
  });
  const stale = live.filter((r) => isOurs(r) && !finalOurs.has(r.description));
  return [...lines, ...[...stale, ...replaced].map((rule) => ({ mark: 'remove' as const, rule }))];
}
