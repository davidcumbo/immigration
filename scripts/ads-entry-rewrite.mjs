#!/usr/bin/env node
/**
 * Cloudflare URL Rewrite rule: serve the dedicated Ads document (ads.html) to ads.immitrip.com.
 *
 *   node scripts/ads-entry-rewrite.mjs            # dry run: print the rule and the API calls
 *   node scripts/ads-entry-rewrite.mjs --apply    # create or update the rule (idempotent)
 *   node scripts/ads-entry-rewrite.mjs --remove   # rollback: delete only this rule
 *
 * --apply/--remove need CLOUDFLARE_API_TOKEN (Zone → Transform Rules: Edit, on immitrip.com only)
 * and CLOUDFLARE_ZONE_ID in the environment. Nothing is stored in the repository.
 *
 * The rule is an internal rewrite (no redirect): the browser keeps /campaigns, Pages serves
 * ads.html. The target is "/ads", not "/ads.html": Pages answers *.html paths with a redirect
 * to the extension-less URL, which would expose it in the address bar.
 *
 * Only document navigations are rewritten — GET/HEAD on the exact Ads hostname, a path with no
 * file extension, outside every prefix that must reach its real handler. Every built file
 * (/assets/*.js|css, /boot-recovery.js, /favicon.png, …) has an extension; every Functions/Worker
 * path is listed in public/_routes.json and excluded here (scripts/ads-entry-rewrite.test.mjs
 * keeps both facts true).
 */

export const RULE_NAME = 'HIMMIH Ads — Serve Dedicated Ads Entrypoint';
export const RULE_REF = 'himmih_ads_serve_ads_entrypoint';
export const ADS_HOST = 'ads.immitrip.com';
export const REWRITE_TARGET = '/ads';

/** Paths that must reach their normal handler. Functions/Worker paths mirror public/_routes.json. */
export const EXCLUDED_PREFIXES = [
  '/api/', // Worker: /api/ads/* (session, SSO exchange, CSRF-protected RPC, uploads, billing), /api/public/*
  '/media/', '/private/', '/shorts-media/', '/story-media/', // Worker media routes
  '/blog/', // Pages Function (functions/blog/[[path]].ts): article pages of the main site, which answers 404 on every other host
  '/countries/', // Pages Function (functions/countries/[[path]].ts): the 244 country pages of the main site, which answers 404 on every other host
  '/assets/', // content-hashed build output
  '/cdn-cgi/', // Cloudflare internal endpoints
  '/.well-known/',
];
/** Exact paths that must never be rewritten (bare forms of the prefixes above). */
export const EXCLUDED_PATHS = ['/api', '/media', '/private', '/shorts-media', '/story-media'];

export function expression() {
  return [
    `http.host eq "${ADS_HOST}"`,
    'http.request.method in {"GET" "HEAD"}',
    'http.request.uri.path.extension eq ""',
    `not (http.request.uri.path in {${EXCLUDED_PATHS.map((p) => `"${p}"`).join(' ')}})`,
    ...EXCLUDED_PREFIXES.map((prefix) => `not starts_with(http.request.uri.path, "${prefix}")`),
  ].map((clause) => `(${clause})`).join(' and ');
}

export function rule() {
  return {
    ref: RULE_REF,
    description: RULE_NAME,
    expression: expression(),
    action: 'rewrite',
    // Static path; the query string is not listed, so Cloudflare preserves it unchanged.
    action_parameters: { uri: { path: { value: REWRITE_TARGET } } },
    enabled: true,
  };
}

/** Reference semantics of expression(), used by the tests. */
export function matches({ host, method = 'GET', path }) {
  const lastSegment = path.split('/').pop() ?? '';
  const dot = lastSegment.lastIndexOf('.');
  const extension = dot > 0 ? lastSegment.slice(dot + 1) : '';
  return host === ADS_HOST
    && (method === 'GET' || method === 'HEAD')
    && extension === ''
    && !EXCLUDED_PATHS.includes(path)
    && !EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

async function cf(method, path, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 404) {
    throw new Error(`${method} ${path} → ${response.status} ${JSON.stringify(json.errors ?? json)}`);
  }
  return { status: response.status, json };
}

/**
 * Dry run / --apply / --remove for one transform rule, identified by its ref. Shared with
 * scripts/business-entry-rewrite.mjs; it only ever touches the rule with this ref.
 */
export async function runRewriteCli({ rule: buildRule, ref, name }) {
  const mode = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--remove') ? 'remove' : 'dry-run';
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  const entrypoint = `/zones/${zone ?? '<ZONE_ID>'}/rulesets/phases/http_request_transform/entrypoint`;
  if (mode === 'dry-run') {
    console.log(JSON.stringify(buildRule(), null, 2));
    console.log(`\nGET  ${entrypoint}\n  → rule with ref "${ref}" exists: PATCH /zones/<ZONE_ID>/rulesets/<RULESET_ID>/rules/<RULE_ID>`);
    console.log('  → phase exists, rule missing: POST /zones/<ZONE_ID>/rulesets/<RULESET_ID>/rules');
    console.log(`  → phase missing (404): PUT ${entrypoint} with { "rules": [rule] }`);
    return;
  }
  if (!process.env.CLOUDFLARE_API_TOKEN || !zone) {
    console.error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID (immitrip.com) in the environment.');
    process.exit(2);
  }
  const current = await cf('GET', entrypoint);
  const ruleset = current.status === 404 ? null : current.json.result;
  const existing = ruleset?.rules?.find((r) => r.ref === ref);
  if (mode === 'remove') {
    if (!existing) return console.log('Rule not present; nothing to remove.');
    await cf('DELETE', `/zones/${zone}/rulesets/${ruleset.id}/rules/${existing.id}`);
    return console.log(`Removed "${name}". Other transform rules untouched.`);
  }
  if (!ruleset) await cf('PUT', entrypoint, { rules: [buildRule()] });
  else if (existing) await cf('PATCH', `/zones/${zone}/rulesets/${ruleset.id}/rules/${existing.id}`, buildRule());
  else await cf('POST', `/zones/${zone}/rulesets/${ruleset.id}/rules`, buildRule());
  console.log(`Applied "${name}" to zone ${zone}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runRewriteCli({ rule, ref: RULE_REF, name: RULE_NAME }).catch((error) => { console.error(error.message); process.exit(1); });
}
