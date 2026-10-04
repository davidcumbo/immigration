#!/usr/bin/env node
/**
 * Cloudflare URL Rewrite rule: serve the dedicated Business document (business.html) to
 * business.immitrip.com — the same design as scripts/ads-entry-rewrite.mjs, with the same
 * exclusions (every Functions/Worker prefix, built assets, Cloudflare paths).
 *
 *   node scripts/business-entry-rewrite.mjs            # dry run: print the rule and the API calls
 *   node scripts/business-entry-rewrite.mjs --apply    # create or update the rule (idempotent)
 *   node scripts/business-entry-rewrite.mjs --remove   # rollback: delete only this rule
 *
 * NOT applied as part of the Business build: it is a production change that needs explicit
 * approval, and business.immitrip.com must first be added as a custom domain of the Pages project.
 * --apply/--remove need CLOUDFLARE_API_TOKEN (Zone → Transform Rules: Edit) and CLOUDFLARE_ZONE_ID.
 */
import { EXCLUDED_PATHS, EXCLUDED_PREFIXES, runRewriteCli } from './ads-entry-rewrite.mjs';

export { EXCLUDED_PATHS, EXCLUDED_PREFIXES };
export const RULE_NAME = 'HIMMIH Business — Serve Dedicated Business Entrypoint';
export const RULE_REF = 'himmih_business_serve_business_entrypoint';
export const BUSINESS_HOST = 'business.immitrip.com';
export const REWRITE_TARGET = '/business';

export function expression() {
  return [
    `http.host eq "${BUSINESS_HOST}"`,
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
    action_parameters: { uri: { path: { value: REWRITE_TARGET } } },
    enabled: true,
  };
}

/** Reference semantics of expression(), used by the tests. */
export function matches({ host, method = 'GET', path }) {
  const lastSegment = path.split('/').pop() ?? '';
  const dot = lastSegment.lastIndexOf('.');
  const extension = dot > 0 ? lastSegment.slice(dot + 1) : '';
  return host === BUSINESS_HOST
    && (method === 'GET' || method === 'HEAD')
    && extension === ''
    && !EXCLUDED_PATHS.includes(path)
    && !EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runRewriteCli({ rule, ref: RULE_REF, name: RULE_NAME }).catch((error) => { console.error(error.message); process.exit(1); });
}
