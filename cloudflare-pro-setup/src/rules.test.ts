import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { LINK_PREVIEW } from '../../scripts/link-preview-agents.mjs';
import { CACHE_SETTINGS, LIMITS, MARKER, PROJECT_DIR, SBFM, SECURITY_SETTINGS, SPEED_SETTINGS } from './config.ts';
import {
  CUSTOM,
  MANAGED,
  adminRule,
  countryRule,
  describeChanges,
  desiredCustomRules,
  desiredManagedRules,
  edgeDbTunnelRule,
  emptyUserAgentRule,
  feedWebhookRule,
  linkPreviewRule,
  matches,
  mergeManaged,
  mergeOursFirst,
  mergeOursLast,
  nonProRateLimitFields,
  ruleMatches,
  sameRules,
  ssoRateLimitRule,
  stripeWebhookRule,
  nativeAppApiRule,
  apiSkipChallengeRule,
  mediaSkipChallengeRule,
  wellKnownAssociationRule,
  type Rule,
} from './rules.ts';

const IDS = { cloudflare: 'cf-managed', owasp: 'owasp', owaspAnomalyRule: 'anomaly', exposedCredentials: 'ecc' };

/** What the API returns: our fields plus the ones Cloudflare adds. */
const live = (rule: Rule, n: number): Rule => ({ ...rule, id: `id-${n}`, ref: `ref-${n}`, version: '3', last_updated: 'x' });

const botRule = (n: number, extra: Partial<Rule> = {}): Rule =>
  live({ description: `[immi-bot] ${n}/5`, action: 'block', expression: `(http.host eq "b${n}")`, enabled: true, ...extra }, n);

const BOT_RULES = [
  botRule(1, { action: 'skip', action_parameters: { ruleset: 'current' } }),
  botRule(2),
  botRule(3),
  botRule(4),
  botRule(5, { action: 'managed_challenge', expression: '(http.user_agent eq "")' }),
];

describe('custom rules', () => {
  test('the Stripe webhook rule skips every later check and runs first', () => {
    const rule = stripeWebhookRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, {
      ruleset: 'current',
      phases: ['http_ratelimit', 'http_request_firewall_managed', 'http_request_sbfm'],
      products: ['bic', 'securityLevel'],
    });
    assert.equal(rule.expression, '(http.request.uri.path eq "/api/credits/webhook" and http.request.method eq "POST")');

    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[0]?.description, CUSTOM.webhook, 'must precede [immi-bot] 1/5, which skips the rest for the same path');
  });

  test('the feed webhook rule is the Stripe rule for /api/internal/db-event, placed right after it', () => {
    const rule = feedWebhookRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, stripeWebhookRule().action_parameters);
    assert.equal(rule.expression, '(http.request.uri.path eq "/api/internal/db-event" and http.request.method eq "POST")');
    assert.deepEqual(rule.logging, { enabled: true });

    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[1]?.description, CUSTOM.feedWebhook, 'before every [immi-bot] rule, like the Stripe exemption');
    // Only the exact POST path is exempt: a GET there, or any other /api/internal/ path, keeps every check.
    assert.doesNotMatch(rule.expression, /starts_with|contains/);
  });

  test('the edge-db tunnel hostname is exempt as a whole host, right after the webhooks — Access stays in front', () => {
    const rule = edgeDbTunnelRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, stripeWebhookRule().action_parameters);
    assert.equal(rule.expression, '(http.host eq "db-edge.immitrip.com")');
    assert.deepEqual(rule.logging, { enabled: true });
    // Exactly one hostname, by equality: never a wildcard, never the apex or the app hosts.
    assert.doesNotMatch(rule.expression, /wildcard|contains|starts_with|ends_with|eq "immitrip\.com"|eq "business\.|eq "ads\./);

    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[2]?.description, CUSTOM.edgeDbTunnel, 'before every [immi-bot] rule, like the webhook exemptions');
  });

  test('native-app /.well-known/ skips SBFM and managed checks (GET/HEAD only), after the tunnel rule', () => {
    const rule = wellKnownAssociationRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, stripeWebhookRule().action_parameters);
    assert.equal(
      rule.expression,
      '(http.request.method in {"GET" "HEAD"} and starts_with(http.request.uri.path, "/.well-known/"))',
    );
    assert.deepEqual(rule.logging, { enabled: true });

    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[3]?.description, CUSTOM.wellKnown, 'before every [immi-bot] rule; Apple/Google cannot solve challenges');
  });

  test('native-app WebView Origin skips only SBFM on /api/, after the well-known rule', () => {
    const rule = nativeAppApiRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, { phases: ['http_request_sbfm'] }, 'no ruleset skip: block rules still run');
    assert.equal(
      rule.expression,
      '(starts_with(http.request.uri.path, "/api/") and http.request.headers["origin"][0] in {"capacitor://app.immitrip.com" "https://app.immitrip.com"})',
    );
    assert.deepEqual(rule.logging, { enabled: true });

    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[4]?.description, CUSTOM.nativeAppApi, 'fetch() in the WebView cannot solve a challenge');
  });

  test('all /api/* paths skip Super Bot Fight Mode (curl/soaks cannot solve Managed Challenge)', () => {
    const rule = apiSkipChallengeRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, { phases: ['http_request_sbfm'] });
    assert.equal(rule.expression, 'starts_with(http.request.uri.path, "/api/")');
    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[5]?.description, CUSTOM.apiSkipChallenge);
  });

  test('Worker media paths skip Super Bot Fight Mode so <img> never gets challenge HTML', () => {
    const rule = mediaSkipChallengeRule();
    assert.equal(rule.action, 'skip');
    assert.deepEqual(rule.action_parameters, { phases: ['http_request_sbfm'] });
    assert.match(rule.expression, /http\.request\.method in \{"GET" "HEAD"\}/);
    for (const prefix of ['/media/', '/private/', '/shorts-media/', '/story-media/']) {
      assert.ok(rule.expression.includes(`starts_with(http.request.uri.path, "${prefix}")`), prefix);
    }
    const merged = mergeOursFirst(BOT_RULES, desiredCustomRules(BOT_RULES).rules);
    assert.equal(merged[6]?.description, CUSTOM.mediaSkipChallenge);
    assert.equal(merged[7]?.description, CUSTOM.previews);
  });

  test('merge keeps every rule it does not own, in order, and drops stale rules of ours', () => {
    const handMade = live({ description: 'hand-made', action: 'block', expression: '(ip.src eq 192.0.2.1)' }, 9);
    const stale = live({ description: `${MARKER} 9 retired`, action: 'block', expression: 'true' }, 8);
    const ours = desiredCustomRules(BOT_RULES).rules;
    const merged = mergeOursFirst([stale, ...BOT_RULES, handMade], ours);

    assert.deepEqual(
      merged.map((r) => r.description),
      [...ours.map((r) => r.description), ...BOT_RULES.map((r) => r.description), 'hand-made'],
    );
    for (const rule of merged) {
      for (const field of ['id', 'ref', 'version', 'last_updated']) assert.equal(field in rule, false, `${field} is server-managed`);
    }
  });

  test('merging again on top of the result changes nothing (idempotent)', () => {
    const ours = desiredCustomRules(BOT_RULES).rules;
    const once = mergeOursFirst(BOT_RULES, ours).map((r, i) => live(r, i));
    const twice = mergeOursFirst(once, desiredCustomRules(once).rules);
    assert.ok(sameRules(twice, once));
  });

  test('the empty User-Agent rule is added only when no live rule covers it', () => {
    assert.ok(!desiredCustomRules(BOT_RULES).rules.some((r) => r.description === CUSTOM.emptyUserAgent));
    assert.equal(desiredCustomRules(BOT_RULES).coveredBy?.description, '[immi-bot] 5/5');
    assert.ok(desiredCustomRules([]).rules.some((r) => r.description === CUSTOM.emptyUserAgent));
    const disabled = BOT_RULES.map((r) => (r.description === '[immi-bot] 5/5' ? { ...r, enabled: false } : r));
    assert.ok(desiredCustomRules(disabled).rules.some((r) => r.description === CUSTOM.emptyUserAgent));
  });

  test('the fallback keeps the SEO surface open, like [immi-bot] 5/5', () => {
    const { expression } = emptyUserAgentRule();
    assert.match(expression, /not starts_with\(http\.request\.uri\.path, "\/api\/public\/"\)/);
    assert.match(expression, /not starts_with\(http\.request\.uri\.path, "\/\.well-known\/"\)/);
    assert.match(expression, /"\/sitemap\.xml"/);
    assert.match(expression, /"\/robots\.txt"/);
  });

  test('link previews skip only Super Bot Fight Mode, only for page loads outside /api/', () => {
    const rule = linkPreviewRule();
    assert.deepEqual(rule.action_parameters, { phases: ['http_request_sbfm'] }, 'no `ruleset`: later rules must still run');
    assert.match(rule.expression, /^\(http\.request\.method in \{"GET" "HEAD"\} and not starts_with\(http\.request\.uri\.path, "\/api\/"\)/);
    for (const agent of LINK_PREVIEW) assert.ok(rule.expression.includes(`contains "${agent}"`), agent);
  });

  test('the country block exempts verified crawlers and rejects bad codes', () => {
    assert.equal(countryRule(['CN', 'RU', 'KP'])?.expression, '(ip.src.country in {"CN" "RU" "KP"} and not cf.client.bot)');
    assert.equal(countryRule([]), null);
    assert.throws(() => countryRule(['cn']));
    assert.throws(() => countryRule(['CN" or true or "']));
  });

  test('the admin rule matches the admin routes exactly — never /api/ or member paths', () => {
    const { expression, action } = adminRule();
    assert.equal(action, 'managed_challenge');
    assert.equal(
      expression,
      '(lower(http.request.uri.path) eq "/admin" or starts_with(lower(http.request.uri.path), "/admin/"))',
    );
    assert.doesNotMatch(expression, /contains/);
  });

  test('every expression fits the plan limit', () => {
    const all = [...desiredCustomRules([]).rules, ssoRateLimitRule(), ...desiredManagedRules(IDS)];
    for (const rule of all) assert.ok(rule.expression.length <= LIMITS.expressionChars, rule.description);
    assert.ok(desiredCustomRules([]).rules.length + BOT_RULES.length <= LIMITS.customRules);
  });
});

describe('rate limiting', () => {
  test('the SSO rule is valid on the Pro plan', () => {
    const rule = ssoRateLimitRule();
    assert.deepEqual(rule.ratelimit?.characteristics, ['ip.src', 'cf.colo.id']);
    assert.ok((rule.ratelimit?.period ?? 0) <= 60, 'Pro counts over at most 60 s');
    assert.ok((rule.ratelimit?.mitigation_timeout ?? 0) <= 3600, 'Pro blocks for at most 1 h');
    assert.deepEqual(nonProRateLimitFields(rule), []);
    assert.equal(
      rule.expression,
      '(http.request.uri.path in {"/api/ads/sso/start" "/api/ads/sso/exchange" "/api/biz/sso/start" "/api/biz/sso/exchange"})',
    );
  });

  test('the brief\'s login rule would have been rejected on Pro', () => {
    const brief: Rule = {
      action: 'managed_challenge',
      expression: '(http.request.uri.path eq "/api/auth/login") and (http.request.method eq "POST")',
    };
    assert.deepEqual(nonProRateLimitFields(brief), ['http.request.method']);
  });

  test('field detection ignores text inside string literals', () => {
    assert.deepEqual(nonProRateLimitFields({ action: 'block', expression: '(http.request.uri.path eq "/ip.src.country")' }), []);
  });

  test('ours go after the live [immi-bot] backstop, which is kept', () => {
    const backstop = live({ description: '[immi-bot] Edge flood backstop', action: 'block', expression: 'true' }, 1);
    const merged = mergeOursLast([backstop], [ssoRateLimitRule()]);
    assert.equal(merged.length, 2);
    assert.equal(merged[0]?.description, '[immi-bot] Edge flood backstop');
  });
});

describe('managed rules', () => {
  test('exceptions first (Stripe, feed webhook, edge-db tunnel, /.well-known/), then Cloudflare Managed and OWASP pinned to PL1 / 40 / block', () => {
    const rules = desiredManagedRules(IDS);
    assert.equal(rules[0]?.description, MANAGED.exception);
    assert.deepEqual(rules[0]?.action_parameters, { ruleset: 'current' });
    assert.equal(rules[1]?.description, MANAGED.feedException);
    assert.deepEqual(rules[1]?.action_parameters, { ruleset: 'current' });
    assert.equal(rules[1]?.expression, '(http.request.uri.path eq "/api/internal/db-event" and http.request.method eq "POST")');
    assert.equal(rules[2]?.description, MANAGED.edgeDbException);
    assert.deepEqual(rules[2]?.action_parameters, { ruleset: 'current' });
    assert.equal(rules[2]?.expression, '(http.host eq "db-edge.immitrip.com")');
    assert.equal(rules[3]?.description, MANAGED.wellKnownException);
    assert.equal(
      rules[3]?.expression,
      '(http.request.method in {"GET" "HEAD"} and starts_with(http.request.uri.path, "/.well-known/"))',
    );
    assert.deepEqual(rules[4]?.action_parameters, { id: 'cf-managed' });
    assert.deepEqual(rules[5]?.action_parameters, {
      id: 'owasp',
      overrides: {
        categories: [
          { category: 'paranoia-level-2', enabled: false },
          { category: 'paranoia-level-3', enabled: false },
          { category: 'paranoia-level-4', enabled: false },
        ],
        rules: [{ id: 'anomaly', score_threshold: 40, action: 'block' }],
      },
    });
    assert.equal(rules.length, 6, 'the deprecated Exposed Credentials Check is off by default');
  });

  test('the legacy Exposed Credentials Check is deployed only when asked for', () => {
    const policy = { owasp: { paranoiaLevel: 2, scoreThreshold: 60, action: 'managed_challenge' }, legacyExposedCredentialsCheck: true };
    const rules = desiredManagedRules(IDS, policy);
    assert.equal(rules.at(-1)?.description, MANAGED.exposedCredentials);
    const owasp = rules[5]?.action_parameters as { overrides: { categories: unknown[] } };
    assert.equal(owasp.overrides.categories.length, 2, 'PL2 keeps paranoia level 2 enabled');
  });

  test('a dashboard execute of the same ruleset is replaced; a dashboard exception stays before ours', () => {
    const dashboardExecute = live({ description: 'dashboard', action: 'execute', action_parameters: { id: 'cf-managed' }, expression: 'true' }, 1);
    const dashboardSkip = live({ description: 'skip /health', action: 'skip', action_parameters: { ruleset: 'current' }, expression: 'true' }, 2);
    const { rules, replaced } = mergeManaged([dashboardExecute, dashboardSkip], desiredManagedRules(IDS));
    assert.deepEqual(replaced.map((r) => r.description), ['dashboard']);
    assert.deepEqual(rules.map((r) => r.description), [
      MANAGED.exception,
      MANAGED.feedException,
      MANAGED.edgeDbException,
      MANAGED.wellKnownException,
      'skip /health',
      MANAGED.cloudflare,
      rules[6]?.description,
    ]);
  });
});

describe('comparing with live', () => {
  test('fields Cloudflare adds are ignored; what we set is not', () => {
    const rule = ssoRateLimitRule();
    const echoed: Rule = { ...live(rule, 1), ratelimit: { ...rule.ratelimit!, requests_to_origin: false } as Rule['ratelimit'] };
    assert.ok(ruleMatches(rule, echoed));
    assert.ok(!ruleMatches(rule, { ...echoed, expression: 'true' }));
    assert.ok(!ruleMatches(rule, { ...echoed, enabled: false }));
  });

  test('lists of values compare in any order; lists of objects by position', () => {
    assert.ok(matches(['a', 'b'], ['b', 'a']));
    assert.ok(!matches(['a'], ['a', 'b']));
    assert.ok(!matches([{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 1 }]));
  });

  test('the logging flag is advisory', () => {
    const rule = stripeWebhookRule();
    const { logging: _dropped, ...withoutLogging } = rule;
    assert.ok(ruleMatches(rule, withoutLogging as Rule));
    assert.ok(!ruleMatches(rule, { ...rule, logging: { enabled: false } }));
  });

  test('the diff marks additions, changes, kept and removed rules', () => {
    const ours = desiredCustomRules(BOT_RULES).rules;
    const current = [live({ ...ours[0]!, expression: 'true' }, 1), live({ description: `${MARKER} 9 retired`, action: 'block', expression: 'true' }, 2), ...BOT_RULES];
    const marks = describeChanges(mergeOursFirst(current, ours), current).map((l) => l.mark);
    // ours = Stripe (changed), feed, edge-db, well-known, native-app api, api skip, media skip,
    // previews, countries, admin → 1 change + 9 adds.
    assert.deepEqual(marks, [
      'change', 'add', 'add', 'add', 'add', 'add', 'add', 'add', 'add', 'add',
      'keep', 'keep', 'keep', 'keep', 'keep', 'remove',
    ]);
  });
});

describe('settings and bot policy', () => {
  test('only settings that exist are sent', () => {
    const ids = Object.keys({ ...SPEED_SETTINGS, ...CACHE_SETTINGS, ...SECURITY_SETTINGS });
    for (const bad of ['cache_ttl_min', 'browser_integrity_check', 'minify']) assert.ok(!ids.includes(bad), bad);
  });

  test('edge HSTS is the policy public/_headers declares — never weaker', () => {
    const headers = fs.readFileSync(path.join(PROJECT_DIR, '..', 'public', '_headers'), 'utf8');
    const origin = /Strict-Transport-Security: ([^\r\n]+)/.exec(headers)?.[1] ?? '';
    const edge = SECURITY_SETTINGS.security_header.strict_transport_security;
    assert.equal(`max-age=${edge.max_age}`, /max-age=\d+/.exec(origin)?.[0]);
    assert.equal(edge.include_subdomains, /includeSubDomains/.test(origin));
    assert.equal(edge.preload, /preload/.test(origin));
  });

  test('Rocket Loader is pinned off — it would rewrite the module bundle into inline script the CSP refuses', () => {
    assert.equal(SPEED_SETTINGS.rocket_loader, 'off');
  });

  test('the browser cache follows the origin, so a deploy reaches browsers at once', () => {
    assert.equal(CACHE_SETTINGS.browser_cache_ttl, 0);
    const headers = fs.readFileSync(path.join(PROJECT_DIR, '..', 'public', '_headers'), 'utf8');
    assert.match(headers, /\/sw\.js\s+Cache-Control: public, max-age=0, must-revalidate/);
  });

  test('legacy Bot Fight Mode stays off (it cannot exempt the Stripe webhook)', () => {
    assert.equal(SBFM.fight_mode, false);
  });

  test('JavaScript detections stay off while the CSP has no nonce', () => {
    const headers = fs.readFileSync(path.join(PROJECT_DIR, '..', 'public', '_headers'), 'utf8');
    const scriptSrc = /script-src ([^;]+);/.exec(headers)?.[1] ?? '';
    const cspAllowsInjectedScript = /'nonce-|'unsafe-inline'/.test(scriptSrc);
    assert.equal(SBFM.enable_js, cspAllowsInjectedScript);
  });

  test('AI-bot blocking agrees with the owner\'s temporary crawler exception', () => {
    const script = fs.readFileSync(path.join(PROJECT_DIR, '..', 'scripts', 'cloudflare-bot-defense.mjs'), 'utf8');
    const devAllowed = /const DEV_ALLOWED = \[([\s\S]*?)\];/.exec(script)?.[1] ?? '';
    const exceptionActive = /'[a-z-]+'/.test(devAllowed);
    const expected = exceptionActive ? 'disabled' : 'block';
    // The legacy toggle and the 2026 AI bot policies (Training / Search / Agent) must say the same thing.
    for (const field of ['ai_bots_protection', 'ai_training', 'ai_search', 'ai_user'] as const) {
      assert.equal(SBFM[field], expected, field);
    }
  });

  test('cf:bots keeps [immi-pro] rules ahead of its own', () => {
    const script = fs.readFileSync(path.join(PROJECT_DIR, '..', 'scripts', 'cloudflare-bot-defense.mjs'), 'utf8');
    assert.match(script, /return \[\.\.\.pro\.map\(clean\), \.\.\.ours, \.\.\.foreign\.map\(clean\)\];/);
    assert.match(script, /import \{ LINK_PREVIEW \} from '\.\/link-preview-agents\.mjs';/);
  });
});
