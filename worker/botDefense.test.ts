import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Bot defense on the dynamic surface. The tests that matter most here are the NEGATIVE ones:
 * proving that search engines and the payment webhook still get through. A regression that
 * deindexes the site or drops a payment event would be far more expensive than a scraper
 * slipping past.
 */

const redis = { get: vi.fn(), set: vi.fn(), del: vi.fn() };

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    get = (...args: unknown[]) => redis.get(...args);
    set = (...args: unknown[]) => redis.set(...args);
    del = (...args: unknown[]) => redis.del(...args);
  },
}));

import worker from './index';
import { classifyUserAgent } from './botDefense';
import { resetCircuitBreaker, resetRedisClient } from './cache/redis';

const ENV: any = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
  SIGNING_SECRET: 'test-secret-123',
};

const ctx: any = { waitUntil: vi.fn() };
/** A public SEO route that a crawler is *supposed* to reach — the strongest "did not block" proof. */
const SEO_PATH = '/api/public/specialist?id=11111111-1111-4111-8111-111111111111';
const SEO_RPC = {
  public_specialist_profile: {
    profile: { id: '11111111-1111-4111-8111-111111111111', full_name: 'Ana' },
    specialist: { id: '55555555-5555-4555-8555-555555555555', owner_id: '11111111-1111-4111-8111-111111111111' },
  },
};

/** Real UA strings, not invented ones — the whole layer is string matching. */
const UA = {
  googlebot:
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  googlebotDesktop:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Googlebot/2.1; +http://www.google.com/bot.html',
  googleInspection:
    'Mozilla/5.0 (compatible; Google-InspectionTool/1.0; +https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers)',
  adsbot: 'AdsBot-Google (+http://www.google.com/adsbot.html)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  socialLinkPreview: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  chatLinkPreview: 'WhatsApp/2.23.20.0 A',
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  ahrefs: 'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
  semrush: 'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)',
  bytespider: 'Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)',
  devAllowedCrawler: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot',
  ccbot: 'CCBot/2.0 (https://commoncrawl.org/faq/)',
  sqlmap: 'sqlmap/1.8.2#stable (https://sqlmap.org)',
  nikto: 'Mozilla/5.00 (Nikto/2.5.0) (Evasions:None) (Test:Port Check)',
  nuclei: 'Nuclei - Open-source project (github.com/projectdiscovery/nuclei)',
  paymentWebhook: 'PaymentWebhook/1.0',
};

beforeEach(() => {
  redis.get.mockReset();
  redis.set.mockReset();
  redis.del.mockReset();
  redis.set.mockResolvedValue('OK');
  resetCircuitBreaker();
  resetRedisClient();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

/** Keyed by RPC name, mirroring publicSeoDetail.test.ts — PostgREST returns the row directly. */
function stubRpc(byFn: Record<string, unknown> = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const fn = Object.keys(byFn).find((name) => url.endsWith(`/rpc/${name}`));
      return new Response(JSON.stringify(fn ? byFn[fn] : null), { status: 200 });
    }),
  );
  return calls;
}

function fetchAs(path: string, ua: string | null, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (ua !== null) headers.set('User-Agent', ua);
  return worker.fetch(new Request(`https://immitrip.com${path}`, { ...init, headers }), ENV, ctx);
}

describe('classifyUserAgent', () => {
  it('never classifies a search engine or link-preview crawler as a bot to block', () => {
    for (const key of [
      'googlebot',
      'googlebotDesktop',
      'googleInspection',
      'adsbot',
      'bingbot',
      'socialLinkPreview',
      'chatLinkPreview',
    ] as const) {
      expect(classifyUserAgent(UA[key]), key).toBe('allow');
    }
  });

  it('lets ordinary browsers through', () => {
    expect(classifyUserAgent(UA.chrome)).toBe('allow');
    expect(classifyUserAgent(UA.safariIphone)).toBe('allow');
    expect(classifyUserAgent(null)).toBe('allow');
    expect(classifyUserAgent('')).toBe('allow');
  });

  it('flags commercial scrapers', () => {
    expect(classifyUserAgent(UA.ahrefs)).toBe('scraper');
    expect(classifyUserAgent(UA.semrush)).toBe('scraper');
    expect(classifyUserAgent(UA.bytespider)).toBe('scraper');
  });

  it('flags AI harvesters separately from scrapers', () => {
    expect(classifyUserAgent(UA.ccbot)).toBe('ai');
    expect(classifyUserAgent('Mozilla/5.0 (compatible; PerplexityBot/1.0)')).toBe('ai');
  });

  it('lets the AI crawlers on the development allow-list through while the platform is in development', () => {
    // Temporary exception, requested 2026-09-05. When it is lifted these become 'ai' again —
    // this test is the reminder that three files (here, the WAF script, robots.txt) must agree.
    for (const ua of [
      UA.devAllowedCrawler,
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ClaudeBot/1.0; +claudebot@anthropic.com',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Claude-User/1.0',
      'anthropic-ai',
    ]) {
      expect(classifyUserAgent(ua), ua).toBe('allow');
    }
  });

  it('flags vulnerability scanners and attack tooling', () => {
    expect(classifyUserAgent(UA.sqlmap)).toBe('tool');
    expect(classifyUserAgent(UA.nikto)).toBe('tool');
    expect(classifyUserAgent(UA.nuclei)).toBe('tool');
  });

  it('does not mistake Baiduspider for Bytespider, nor Applebot for a harvester', () => {
    expect(classifyUserAgent('Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)')).toBe('allow');
    expect(classifyUserAgent('Mozilla/5.0 (compatible; Applebot/0.1; +http://www.apple.com/go/applebot)')).toBe('allow');
  });
});

describe('worker bot defense', () => {
  it('blocks a scraper before any database work happens', async () => {
    const calls = stubRpc(SEO_RPC);
    const res = await fetchAs(SEO_PATH, UA.ahrefs);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0); // never reached Supabase
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('blocks an AI harvester on the public SEO surface', async () => {
    const calls = stubRpc(SEO_RPC);
    expect((await fetchAs(SEO_PATH, UA.ccbot)).status).toBe(403);
    expect((await fetchAs(SEO_PATH, UA.bytespider)).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('lets the development allow-list crawlers reach the API during development', async () => {
    stubRpc(SEO_RPC);
    expect((await fetchAs(SEO_PATH, UA.devAllowedCrawler)).status).toBe(200);
    expect(
      (await fetchAs(SEO_PATH, 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)')).status,
    ).toBe(200);
  });

  it('blocks a vulnerability scanner on an authenticated route', async () => {
    const calls = stubRpc();
    const res = await fetchAs('/api/feed/page?page=0', UA.sqlmap);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('lets Googlebot reach the public SEO route it is meant to index', async () => {
    stubRpc(SEO_RPC);
    const res = await fetchAs(SEO_PATH, UA.googlebot);
    expect(res.status).toBe(200);
  });

  it('lets bingbot and link-preview crawlers through too', async () => {
    stubRpc(SEO_RPC);
    for (const ua of [UA.bingbot, UA.socialLinkPreview, UA.chatLinkPreview, UA.googleInspection]) {
      expect((await fetchAs(SEO_PATH, ua)).status, ua).toBe(200);
    }
  });

  it('never blocks the payment webhook, even from a hostile-looking client', async () => {
    stubRpc();
    // Exempt by path: authenticity is proven by signature verification, not by User-Agent.
    // Without the secrets configured this returns 404 — the point is that it is not our 403.
    const res = await fetchAs('/api/credits/webhook', UA.sqlmap, { method: 'POST', body: '{}' });
    expect(res.status).not.toBe(403);
  });

  it('never blocks the database’s change events (pg_net is not a browser; the route verifies a signature)', async () => {
    stubRpc();
    // Without DB_EVENT_SECRET configured the route answers 404 — the point is that it is not our 403.
    const res = await fetchAs('/api/internal/db-event', 'pg_net/0.20.0', { method: 'POST', body: '{}' });
    expect(res.status).not.toBe(403);
  });

  it('leaves normal browser traffic untouched', async () => {
    stubRpc(SEO_RPC);
    expect((await fetchAs(SEO_PATH, UA.chrome)).status).toBe(200);
    expect((await fetchAs(SEO_PATH, UA.safariIphone)).status).toBe(200);
    expect((await fetchAs(SEO_PATH, null)).status).toBe(200);
  });
});
