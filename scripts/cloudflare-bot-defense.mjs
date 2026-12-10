#!/usr/bin/env node
/**
 * Edge bot defense for immitrip.com — provisions Cloudflare WAF custom rules as code.
 *
 * WHY THE EDGE AND NOT ONLY THE WORKER: worker/botDefense.ts already turns away self-declared
 * scrapers, but it only sees the dynamic surface (/api/*, /media/*, ...) and it cannot verify
 * that a request claiming to be Googlebot really is Googlebot. Cloudflare can: `cf.client.bot`
 * is true only for crawlers it has confirmed by reverse DNS. These rules therefore do the two
 * things the Worker structurally cannot — cover the whole site including static/SPA paths, and
 * base the search-engine exemption on a verified identity rather than a spoofable string.
 *
 * THE ORDER OF THE RULES IS THE SECURITY DESIGN. Rule 1 is a `skip`, so anything it matches
 * never reaches a block rule. Search engines are matched there and can never be blocked by a
 * later addition to the deny lists. Everything after it is EXPLICIT DENY: an unrecognised client
 * is allowed, never blocked. That direction of failure is deliberate — a false block costs real
 * users and SEO, a miss only costs a little bandwidth that the rate limiter already caps.
 *
 * Written for the Free plan budget (5 custom rules + 1 rate-limiting rule) and still uses exactly
 * that. The zone has been on Pro since 2026-10 (20 custom rules + 2 rate-limiting rules), and
 * cloudflare-pro-setup/ owns the extra rules it adds, marked `[immi-pro]`. This script keeps
 * those rules FIRST and never deletes them; see merge().
 *
 * Usage:
 *   node scripts/cloudflare-bot-defense.mjs plan     # print the rules, change nothing (default)
 *   node scripts/cloudflare-bot-defense.mjs status   # read what is live now
 *   node scripts/cloudflare-bot-defense.mjs apply    # create/update the WAF custom rules
 *   node scripts/cloudflare-bot-defense.mjs apply-ratelimit  # REPLACES the single rate-limit rule
 *   node scripts/cloudflare-bot-defense.mjs remove   # roll back: delete only our rules
 *
 * Token needs, on this zone: "Zone > Firewall Services > Edit" (custom rules + rate limiting).
 * Read from CF_API_TOKEN / CF_ZONE_ID in the environment or the gitignored .env.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINK_PREVIEW } from './link-preview-agents.mjs';

function loadEnv() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.join(dir, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

const TOKEN = process.env.CF_API_TOKEN;
const ZONE = process.env.CF_ZONE_ID || '6fd0ca01f3a79bbc3f4331576fbdfaae';
const cmd = (process.argv[2] || 'plan').toLowerCase();

/** Every rule we own carries this prefix, so `apply` and `remove` never touch a hand-made rule. */
const MARKER = '[immi-bot]';

// --- Identity lists -------------------------------------------------------------------------
// Matched with lower() so a bot cannot dodge a rule by changing capitalisation.

/** Crawlers whose traffic is the point of having a public site. NEVER blocked. */
const SEARCH_ENGINES = [
  'googlebot', 'google-inspectiontool', 'google-site-verification', 'storebot-google',
  'googleother', 'adsbot-google', 'mediapartners-google', 'apis-google', 'feedfetcher-google',
  'google-read-aloud', 'chrome-lighthouse', 'bingbot', 'bingpreview', 'adidxbot',
  'duckduckbot', 'duckduckgo', 'applebot', 'yandexbot', 'baiduspider', 'slurp',
  'seznambot', 'qwantify',
];

// LINK_PREVIEW (the link-preview fetchers) lives in ./link-preview-agents.mjs, shared with
// cloudflare-pro-setup/, which exempts the same agents from Super Bot Fight Mode.

/** SEO/backlink crawlers and data brokers: pure cost, no visitors. */
const SCRAPERS = [
  'ahrefsbot', 'semrushbot', 'mj12bot', 'dotbot', 'blexbot', 'dataforseo', 'seokicks',
  'serpstat', 'megaindex', 'zoominfobot', 'barkrowler', 'petalbot', 'bytespider',
  'yisouspider', 'sogou', 'sitebulb', 'screaming frog', 'cocolyze', 'magpie-crawler',
  'diffbot', 'turnitinbot', 'velenpublicwebcrawler', 'trendictionbot', 'linkpadbot',
  'awario', 'surdotlybot', 'riddler', 'netestate', 'webmeup', 'linkdexbot',
  'seolyzer', 'siteauditbot', 'seekport', 'admantx', 'proximic', 'checkmarknetwork',
];

/**
 * TEMPORARY — allowed while the platform is still being built, at the owner's request
 * (2026-09-05), so their own tooling and assistants can read the live site. These names also
 * appear in AI_HARVESTERS below, but rule 1 is a `skip`, so being listed here wins.
 *
 * TO RE-BLOCK: empty this array and re-run `apply`. Nothing else changes — the names are still
 * in the harvester list, so rule 4 starts catching them again. Keep in step with
 * DEV_ALLOWED_ASSISTANTS in worker/botDefense.ts and public/robots.txt.
 */
const DEV_ALLOWED = [
  'gptbot', 'chatgpt-user', 'oai-searchbot',
  'claudebot', 'claude-user', 'claude-web', 'claude-searchbot', 'anthropic-ai',
];

/** AI training / answer-engine harvesters. Separate rule so this policy can be relaxed alone. */
const AI_HARVESTERS = [
  'gptbot', 'chatgpt-user', 'oai-searchbot', 'ccbot', 'claudebot', 'claude-web',
  'anthropic-ai', 'perplexitybot', 'perplexity-user', 'amazonbot', 'omgili', 'cohere-ai',
  'youbot', 'meta-externalagent', 'meta-externalfetcher', 'facebookbot', 'imagesiftbot',
  'timpibot', 'webzio', 'ai2bot', 'scrapy',
];

/** Penetration-testing and vulnerability-scanning tooling. Hostile by definition. */
const ATTACK_TOOLS = [
  'sqlmap', 'nikto', 'nmap', 'masscan', 'zgrab', 'zmeu', 'havij', 'acunetix', 'nessus',
  'openvas', 'netsparker', 'qualys', 'arachni', 'w3af', 'skipfish', 'commix', 'xsstrike',
  'dalfox', 'wpscan', 'dirbuster', 'gobuster', 'feroxbuster', 'ffuf', 'wfuzz', 'nuclei',
  'burpsuite', 'burp collaborator', 'xenu', 'webinspect', 'jaeles', 'httprobe', 'mozlila',
  'l9explore', 'censysinspect', 'internetmeasurement', 'zmap',
];

/**
 * Generic scripted HTTP clients. NOT blocked — challenged. A human behind a misconfigured
 * integration can still be diagnosed, and a future mobile app (okhttp) is not silently killed.
 */
const SCRIPT_CLIENTS = [
  'python-requests', 'python-httpx', 'python-urllib', 'aiohttp', 'go-http-client',
  'node-fetch', 'axios/', 'libwww-perl', 'java/', 'okhttp', 'curl/', 'wget/', 'lwp::',
  'headlesschrome', 'phantomjs', 'selenium', 'puppeteer', 'playwright', 'httpclient',
];

/**
 * Paths for software this site does not run. A SPA on Pages plus a Workers API has no PHP, no
 * WordPress, no git checkout and no admin panel, so these have a zero false-positive rate —
 * they are only ever probes.
 */
const PROBE_PATHS = [
  '.php', '/wp-', '/wordpress', '/.env', '/.git', '/.svn', '/.hg', '/.aws', '/.ssh',
  '/phpmyadmin', '/pma/', '/adminer', '/cgi-bin', '/vendor/', '/actuator', '/_ignition',
  '/solr/', '/jenkins', '/.vscode', '/.idea', '/backup.sql', '/dump.sql', '/.docker',
  '/config.bak', '/webdav', '/boaform', '/hudson', '/druid/', '/_profiler',
];

const uaAny = (list) => list.map((s) => `lower(http.user_agent) contains "${s}"`).join(' or ');
const pathAny = (list) => list.map((s) => `lower(http.request.uri.path) contains "${s}"`).join(' or ');

/**
 * Paths that must reach the origin whoever is calling. Mirrors isExemptPath() in
 * worker/botDefense.ts — the Stripe webhook proves itself by signature, not by User-Agent.
 */
const ALWAYS_ALLOW_PATHS =
  '(http.request.uri.path eq "/api/credits/webhook" or starts_with(http.request.uri.path, "/.well-known/"))';

const RULES = [
  {
    description: `${MARKER} 1/5 Always allow verified search engines, previews and infrastructure`,
    action: 'skip',
    action_parameters: { ruleset: 'current' },
    // cf.client.bot is Cloudflare's own verification (reverse DNS), so this cannot be spoofed by
    // simply putting "Googlebot" in the header. Link-preview fetchers are matched on the string
    // alone because several are not in the verified-bot directory; they are harmless either way,
    // since everything below is explicit deny rather than default deny. DEV_ALLOWED is the same
    // string-only trade, and is temporary — see that constant.
    expression:
      `(cf.client.bot and (${uaAny(SEARCH_ENGINES)})) or (${uaAny(LINK_PREVIEW)})` +
      (DEV_ALLOWED.length ? ` or (${uaAny(DEV_ALLOWED)})` : '') +
      ` or ${ALWAYS_ALLOW_PATHS}`,
  },
  {
    description: `${MARKER} 2/5 Block vulnerability scanners and attack tooling`,
    action: 'block',
    expression: `(${uaAny(ATTACK_TOOLS)})`,
  },
  {
    description: `${MARKER} 3/5 Block probes for software this site does not run`,
    action: 'block',
    expression: `(${pathAny(PROBE_PATHS)})`,
  },
  {
    description: `${MARKER} 4/5 Block commercial scrapers and AI harvesters`,
    action: 'block',
    expression: `(${uaAny(SCRAPERS)}) or (${uaAny(AI_HARVESTERS)})`,
  },
  {
    description: `${MARKER} 5/5 Challenge scripted clients on the app surface`,
    action: 'managed_challenge',
    // Scoped away from the routes a crawler legitimately reads: the public SEO API and the
    // sitemap stay open, so indexing is untouched even for a client we do not recognise.
    // ALL /api/* is also exempt: JSON clients (curl, mobile, soaks) cannot solve Managed Challenge;
    // Worker auth still gates those routes. SPA/HTML remains challenged for script UAs.
    expression:
      `(not starts_with(http.request.uri.path, "/api/")) and ` +
      `(not starts_with(http.request.uri.path, "/.well-known/")) and ` +
      `(http.request.uri.path ne "/sitemap.xml") and ` +
      `(http.request.uri.path ne "/robots.txt") and ` +
      // Capacitor WebView (docs/mobile-app.md): fetch() cannot solve a challenge.
      `(not (http.request.headers["origin"][0] in {"capacitor://app.immitrip.com" "https://app.immitrip.com"})) and ` +
      `((${uaAny(SCRIPT_CLIENTS)}) or http.user_agent eq "")`,
  },
];

/**
 * The one rate-limiting rule the free plan allows — so this rule IS the zone's rate limiting,
 * and `apply-ratelimit` replaces whatever is there rather than adding to it.
 *
 * It is a BACKSTOP, not the primary limiter: the Durable Object limiter in
 * functions/api/[[path]].ts already caps 600/min per IP, but it only runs once a request has
 * reached Pages. This one stops a flood at the edge instead.
 *
 * It supersedes the earlier hand-made "API flood protection" rule, keeping its threshold
 * (100 req / 10s per IP) and adding the two exemptions that rule was missing:
 *   - verified crawlers, so a fast Googlebot crawl of the public SEO routes can never be
 *     throttled into looking like an outage to the indexer;
 *   - the Stripe webhook, which must never be blocked for any reason.
 * Everything else under /api/, public routes included, stays covered.
 */
const RATE_LIMIT_RULE = {
  description: `${MARKER} Edge flood backstop on /api/ (exempts verified crawlers and Stripe)`,
  action: 'block',
  expression:
    'starts_with(http.request.uri.path, "/api/") and ' +
    'http.request.uri.path ne "/api/credits/webhook" and ' +
    'not cf.client.bot',
  ratelimit: {
    characteristics: ['ip.src', 'cf.colo.id'],
    period: 10,
    requests_per_period: 100,
    mitigation_timeout: 10,
  },
};

// --- API ------------------------------------------------------------------------------------

async function cf(method, pathname, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${ZONE}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { httpStatus: res.status, ok: json.success === true, result: json.result, errors: json.errors };
}

function die(msg, errors) {
  console.error(`\n✖ ${msg}`);
  if (errors) console.error('  Cloudflare said:', JSON.stringify(errors));
  if (errors?.some?.((e) => e.code === 10000)) {
    console.error('\n  That is a permissions error, not a wrong request. This token can edit zone');
    console.error('  settings but not firewall rules. Add "Zone > Firewall Services > Edit" for');
    console.error('  immitrip.com at https://dash.cloudflare.com/profile/api-tokens and re-run.');
  }
  process.exit(1);
}

/** Fetch the entrypoint ruleset for a phase, or null when the zone has none yet. */
async function getPhase(phase) {
  const r = await cf('GET', `/rulesets/phases/${phase}/entrypoint`);
  if (r.ok) return r.result;
  if (r.httpStatus === 404) return null;
  die(`Could not read the ${phase} ruleset.`, r.errors);
}

/**
 * Rules owned by cloudflare-pro-setup/. They must stay AHEAD of ours: its first rule exempts the
 * Stripe webhook from Super Bot Fight Mode, and our rule 1 (a `skip` of the rest of this ruleset
 * that also matches the webhook) would otherwise stop that exemption from ever being evaluated —
 * SBFM would challenge Stripe and payment events would be lost. Every `[immi-pro]` rule is written
 * to be safe in first position (skips, or rules that exempt verified bots).
 */
const PRO_MARKER = '[immi-pro]';
const isPro = (r) => (r.description || '').startsWith(PRO_MARKER);

/** Strip server-managed fields; the API rejects them on write. */
const clean = (r) => {
  const { id, version, last_updated, ref, metadata, ...rest } = r;
  return rest;
};

/** Replace our marked rules while preserving anything a human (or cloudflare-pro-setup/) added. */
function merge(existing, ours) {
  const others = (existing?.rules ?? []).filter((r) => !(r.description || '').startsWith(MARKER));
  const pro = others.filter(isPro);
  const foreign = others.filter((r) => !isPro(r));
  if (pro.length) console.log(`\n   Keeping ${pro.length} ${PRO_MARKER} rule(s) from cloudflare-pro-setup/ AHEAD of ours.`);
  if (foreign.length) {
    console.log(`\n⚠  Keeping ${foreign.length} pre-existing rule(s) that are not ours:`);
    for (const r of foreign) console.log(`     - ${r.action}: ${r.description || r.expression.slice(0, 60)}`);
    console.log('   They now evaluate AFTER ours. Review if that matters.');
  }
  return [...pro.map(clean), ...ours, ...foreign.map(clean)];
}

async function putPhase(phase, name, rules) {
  const existing = await getPhase(phase);
  if (existing) {
    const r = await cf('PUT', `/rulesets/${existing.id}`, { rules });
    if (!r.ok) die(`Failed to update the ${phase} ruleset.`, r.errors);
    return r.result;
  }
  const r = await cf('POST', '/rulesets', { name, kind: 'zone', phase, rules });
  if (!r.ok) die(`Failed to create the ${phase} ruleset.`, r.errors);
  return r.result;
}

function printRules(rules) {
  for (const r of rules) {
    console.log(`\n  ${r.action.toUpperCase().padEnd(18)} ${r.description}`);
    if (r.ratelimit) {
      console.log(`    ${r.ratelimit.requests_per_period} req / ${r.ratelimit.period}s per IP, block ${r.ratelimit.mitigation_timeout}s`);
    }
    console.log(`    ${r.expression.length} chars: ${r.expression.slice(0, 150)}${r.expression.length > 150 ? '…' : ''}`);
  }
}

// --- Commands -------------------------------------------------------------------------------

if (!TOKEN) die('Missing CF_API_TOKEN (environment or .env).');

if (cmd === 'plan') {
  console.log(`Bot defense plan for zone ${ZONE} — nothing is changed by this command.`);
  console.log('\n=== WAF custom rules (evaluated in this order) ===');
  printRules(RULES);
  console.log('\n=== Rate limiting ===');
  printRules([RATE_LIMIT_RULE]);
  const tooLong = [...RULES, RATE_LIMIT_RULE].filter((r) => r.expression.length > 4096);
  console.log(tooLong.length ? `\n✖ ${tooLong.length} expression(s) exceed the 4096-char limit.` : '\n✓ All expressions within the 4096-char limit.');
  process.exit(tooLong.length ? 1 : 0);
}

if (cmd === 'status') {
  for (const phase of ['http_request_firewall_custom', 'http_ratelimit']) {
    const rs = await getPhase(phase);
    console.log(`\n=== ${phase} ===`);
    if (!rs || !rs.rules?.length) { console.log('  (no rules)'); continue; }
    for (const r of rs.rules) {
      const mine = (r.description || '').startsWith(MARKER) ? '*' : ' ';
      console.log(` ${mine} [${r.enabled ? 'ON ' : 'off'}] ${r.action.padEnd(18)} ${r.description || '(no description)'}`);
    }
  }
  console.log('\n  * = managed by this script');
  process.exit(0);
}

if (cmd === 'apply') {
  console.log(`Applying bot defense to zone ${ZONE}…`);
  const custom = await putPhase('http_request_firewall_custom', 'immitrip bot defense', merge(await getPhase('http_request_firewall_custom'), RULES));
  console.log(`\n✓ WAF custom rules: ${custom.rules.length} rule(s) live.`);

  const rl = await getPhase('http_ratelimit');
  // cloudflare-pro-setup/'s rule uses the second slot the Pro plan added; it is kept, never counted as foreign.
  const proRl = (rl?.rules ?? []).filter(isPro).map(clean);
  const foreignRl = (rl?.rules ?? []).filter((r) => !(r.description || '').startsWith(MARKER) && !isPro(r));
  if (foreignRl.length) {
    // The free plan allows exactly one rate-limiting rule, so ours cannot simply be added.
    // Replacing another rule is destructive, so it is never done by `apply` on its own.
    console.log('\n⚠  Rate limiting already has a rule and the plan allows only one:');
    for (const r of foreignRl) console.log(`     - ${r.description || r.expression}`);
    console.log('   Run `apply-ratelimit` to REPLACE it with ours (same threshold, plus the');
    console.log('   verified-crawler and Stripe-webhook exemptions). The WAF rules above are live either way.');
  } else {
    const rlRes = await cf(
      rl ? 'PUT' : 'POST',
      rl ? `/rulesets/${rl.id}` : '/rulesets',
      rl ? { rules: [RATE_LIMIT_RULE, ...proRl] } : { name: 'immitrip rate limiting', kind: 'zone', phase: 'http_ratelimit', rules: [RATE_LIMIT_RULE] },
    );
    if (rlRes.ok) console.log(`✓ Rate limiting: ${rlRes.result.rules.length} rule(s) live.`);
    else console.log(`⚠  Rate-limiting rule not applied (${JSON.stringify(rlRes.errors)}). The WAF rules above are live regardless.`);
  }

  console.log('\nVerify with: node scripts/cloudflare-bot-defense.mjs status');
  process.exit(0);
}

if (cmd === 'apply-ratelimit') {
  // Destructive by design: the single free-plan slot means ours replaces what is there —
  // except cloudflare-pro-setup/'s [immi-pro] rule, which sits in the second (Pro) slot.
  const rl = await getPhase('http_ratelimit');
  const proRl = (rl?.rules ?? []).filter(isPro).map(clean);
  for (const r of rl?.rules ?? []) if (!isPro(r)) console.log(`replacing: ${r.description || r.expression}`);
  const res = await cf(
    rl ? 'PUT' : 'POST',
    rl ? `/rulesets/${rl.id}` : '/rulesets',
    rl ? { rules: [RATE_LIMIT_RULE, ...proRl] } : { name: 'immitrip rate limiting', kind: 'zone', phase: 'http_ratelimit', rules: [RATE_LIMIT_RULE] },
  );
  if (!res.ok) die('Failed to apply the rate-limiting rule.', res.errors);
  console.log(`\n✓ Rate limiting: ${res.result.rules.length} rule live — ${RATE_LIMIT_RULE.ratelimit.requests_per_period} req/${RATE_LIMIT_RULE.ratelimit.period}s per IP.`);
  process.exit(0);
}

if (cmd === 'remove') {
  for (const phase of ['http_request_firewall_custom', 'http_ratelimit']) {
    const rs = await getPhase(phase);
    if (!rs) continue;
    const kept = (rs.rules ?? []).filter((r) => !(r.description || '').startsWith(MARKER));
    if (kept.length === (rs.rules ?? []).length) { console.log(`${phase}: nothing of ours to remove.`); continue; }
    const r = await cf('PUT', `/rulesets/${rs.id}`, { rules: kept });
    if (!r.ok) die(`Failed to remove our rules from ${phase}.`, r.errors);
    console.log(`${phase}: removed our rules, ${kept.length} other rule(s) kept.`);
  }
  process.exit(0);
}

console.error(`Unknown command "${cmd}". Use: plan | status | apply | apply-ratelimit | remove`);
process.exit(1);
