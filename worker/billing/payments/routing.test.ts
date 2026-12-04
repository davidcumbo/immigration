import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLD_CRON } from '../../events/fold';
import worker, { type Env } from '../../index';
import { signedEvent } from '../handypay/testkit';
import { MEMBER_ID, paymentsHarness, rpcOk, type PaymentsHarness } from './testkit';

/**
 * The routing of the card payments through the REAL `worker.fetch` (worker/index.ts): the dispatch, the
 * method lists, the host isolation and the cron. api.test.ts drives the router on its own; what only
 * this file can break is the wiring around it, which is where a payment route could be shadowed, left
 * open on another host, or never run.
 */

const MAIN = 'https://immitrip.com';
const ADS = 'https://ads.immitrip.com';
const BUSINESS = 'https://business.immitrip.com';
const CHECKOUT = '11111111-2222-4333-8444-555555555555';

const POST_ROUTES = [
  '/api/credits/checkout',
  '/api/billing/subscribe',
  '/api/bookings/checkout',
  '/api/billing/confirm',
  '/api/billing/cancel',
  '/api/billing/admin/switch',
  '/api/billing/admin/items',
  '/api/billing/admin/refund',
  '/api/billing/admin/refund/resolve',
  '/api/billing/admin/resolve',
  '/api/billing/admin/recheck',
];
const GET_ROUTES = ['/api/billing/methods', '/api/billing/admin/state', '/api/billing/admin/payments', '/api/billing/admin/events'];

let h: PaymentsHarness;
let logged: string[];
let waiting: Promise<unknown>[];

/** The real Worker's environment: the harness's secrets and database, plus what index.ts itself touches. */
function workerEnv(harness: PaymentsHarness): Env {
  const limiter = {
    idFromName: (name: string) => name,
    get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
  };
  return {
    ...harness.env,
    SIGNING_SECRET: 'routing-test-signing-secret-0123456789',
    ASSETS: { fetch: async () => new Response('asset', { status: 200 }) },
    RATE_LIMITER: limiter,
  } as unknown as Env;
}

const context = (): ExecutionContext => ({ waitUntil: (promise: Promise<unknown>) => void waiting.push(promise), passThroughException: () => {} }) as unknown as ExecutionContext;

function start(options: Parameters<typeof paymentsHarness>[0] = {}): Env {
  h = paymentsHarness(options);
  h.stubGlobalFetch();
  return workerEnv(h);
}

function send(env: Env, url: string, init: RequestInit = {}): Promise<Response> {
  return worker.fetch(new Request(url, init), env, context());
}

const withToken = (token: string, extra: Record<string, string> = {}): Record<string, string> => ({ Authorization: `Bearer ${token}`, ...extra });

beforeEach(() => {
  logged = [];
  waiting = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void logged.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a wrong method on a payment path is a 405 that says which method', () => {
  it.each(POST_ROUTES)('GET %s -> 405, Allow: POST', async (path) => {
    const env = start();
    const response = await send(env, `${MAIN}${path}`, { headers: withToken(h.member.token) });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('POST');
    expect(h.outbound).toEqual([]);
  });

  it.each(GET_ROUTES)('POST %s -> 405, Allow: GET', async (path) => {
    const env = start();
    const response = await send(env, `${MAIN}${path}`, { method: 'POST', headers: withToken(h.member.token), body: '{}' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
    expect(h.outbound).toEqual([]);
  });

  it('answers the webhook path for other methods the same way', async () => {
    const env = start();
    const response = await send(env, `${MAIN}/api/credits/webhook`);
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('POST');
  });
});

describe('an unknown path is a 404', () => {
  it('under the staff prefix it is the payments router that says so, with its own body', async () => {
    const env = start();
    const response = await send(env, `${MAIN}/api/billing/admin/nothing`, { headers: withToken(h.member.token) });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'not_found' });
    expect(h.outbound).toEqual([]);
  });

  it.each(['/api/billing/nothing', '/api/billing', '/api/credits/packages', '/api/billing/subscribe/x'])('%s is the Worker\'s own "API endpoint not found"', async (path) => {
    const env = start();
    const response = await send(env, `${MAIN}${path}`, { headers: withToken(h.member.token) });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'API endpoint not found.' });
    expect(h.outbound).toEqual([]);
  });
});

describe('nobody is a 401 before anything is called', () => {
  it.each([...POST_ROUTES.map((path) => ['POST', path] as const), ...GET_ROUTES.map((path) => ['GET', path] as const)])(
    '%s %s without a session',
    async (method, path) => {
      const env = start();
      const response = await send(env, `${MAIN}${path}`, method === 'POST' ? { method, body: '{}' } : { method });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'unauthorized' });
      expect(h.outbound).toEqual([]);
      expect(h.rpc.calls).toEqual([]);
    },
  );

  it('a token that is not even shaped like a token never reaches the database or HandyPay', async () => {
    const env = start();
    for (const [method, path] of [['POST', '/api/credits/checkout'], ['GET', '/api/billing/methods?purpose=credit_pack'], ['POST', '/api/billing/admin/refund']] as const) {
      const response = await send(env, `${MAIN}${path}`, { method, headers: withToken('not-a-token'), ...(method === 'POST' ? { body: '{}' } : {}) });
      expect(response.status, path).toBe(401);
    }
    expect(h.handyPayRequests()).toEqual([]);
    expect(h.rpc.calls).toEqual([]);
  });

  it('the webhook has no session and needs its signature: 401 without it, nothing called', async () => {
    const env = start();
    const response = await send(env, `${MAIN}/api/credits/webhook`, { method: 'POST', body: '{}' });
    expect(response.status).toBe(401);
    expect(h.outbound).toEqual([]);
    expect(h.rpc.calls).toEqual([]);
  });
});

describe('the Ads and Business hosts do not serve the webhook', () => {
  it.each([ADS, BUSINESS])('POST %s/api/credits/webhook -> 404, even with a valid signature', async (host) => {
    const env = start();
    const delivery = await signedEvent('checkout.session.completed');
    const response = await send(env, `${host}/api/credits/webhook`, { method: 'POST', headers: { 'X-HandyPay-Signature': delivery.header }, body: delivery.body });
    expect(response.status).toBe(404);
    expect(h.outbound).toEqual([]);
    expect(h.rpc.calls).toEqual([]);
  });

  it.each([ADS, BUSINESS])('the main-app payment routes do not exist on %s', async (host) => {
    const env = start();
    for (const [method, path] of [['POST', '/api/credits/checkout'], ['POST', '/api/billing/confirm'], ['GET', '/api/billing/methods'], ['GET', '/api/billing/admin/state']] as const) {
      const response = await send(env, `${host}${path}`, { method, headers: withToken(h.member.token), ...(method === 'POST' ? { body: '{}' } : {}) });
      expect(response.status, `${host}${path}`).toBe(404);
    }
    expect(h.outbound).toEqual([]);
  });
});

describe('a signed delivery reaches the handler through the real Worker', () => {
  it('claims the event and answers 200 without a session or a rate limit', async () => {
    const env = start();
    h.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'ignored' }));
    const delivery = await signedEvent('checkout.session.completed');
    const response = await send(env, `${MAIN}/api/credits/webhook`, { method: 'POST', headers: { 'X-HandyPay-Signature': delivery.header, 'User-Agent': 'sqlmap/1.8' }, body: delivery.body });
    expect(response.status).toBe(200);
    // Fixture `created` is older than the 14-day freshness window against wall-clock Date.now().
    expect(await response.json()).toEqual({ received: true, ignored: 'stale' });
    await h.settle();
    expect(h.rpc.names()).toContain('payment_event_claim');
    h.verify();
  });

  it('is closed with 404 while the signing secret is not set', async () => {
    const env = start({ webhookSecret: null });
    const delivery = await signedEvent('checkout.session.completed');
    const response = await send(env, `${MAIN}/api/credits/webhook`, { method: 'POST', headers: { 'X-HandyPay-Signature': delivery.header }, body: delivery.body });
    expect(response.status).toBe(404);
    expect(h.rpc.calls).toEqual([]);
  });
});

describe('a member route through the real Worker uses the Worker\'s own session check and limiter', () => {
  it('answers the methods route for a signed-in member, as the manual-only screen when the database says nothing is open', async () => {
    const env = start();
    h.rpc.script('payment_card_catalog', rpcOk({ open: false, is_admin: false, items: [] }));
    const response = await send(env, `${MAIN}/api/billing/methods?purpose=credit_pack`, { headers: withToken(h.member.token) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ purpose: 'credit_pack', card: { open: false, items: {} } });
    expect(h.rpc.callsOf('payment_card_catalog').map((entry) => entry.userId)).toEqual([MEMBER_ID]);
    expect(h.handyPayRequests()).toEqual([]);
  });

  it('refuses a body over the cap before it reaches the module', async () => {
    const env = start();
    const response = await send(env, `${MAIN}/api/billing/confirm`, { method: 'POST', headers: withToken(h.member.token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ checkout_id: CHECKOUT, padding: 'x'.repeat(8192) }) });
    expect(response.status).toBe(413);
    expect(h.rpc.calls).toEqual([]);
  });
});

describe('the cron', () => {
  /** A tick that is neither a health poll, nor the daily reconciliation, nor the hourly purge: the quiet one. */
  function quietTick(): number {
    for (let tick = Math.floor(1_793_534_400_000 / 300_000); ; tick += 1) {
      if (tick % 3 !== 1 || tick % 288 === 0) continue;
      const scheduledTime = tick * 300_000;
      if (new Date(scheduledTime).getUTCMinutes() >= 8) return scheduledTime;
    }
  }

  const tickOf = (cron: string, scheduledTime: number): ScheduledEvent => ({ cron, scheduledTime, type: 'scheduled', noRetry: () => {} }) as unknown as ScheduledEvent;

  it('runs the payment sweep on the FOLD_CRON tick, next to the engagement fold', async () => {
    const env = start();
    await worker.scheduled(tickOf(FOLD_CRON, quietTick()), env, context());
    await Promise.allSettled(waiting);
    expect(logged.some((line) => line.includes('"msg":"engagement_maintenance"'))).toBe(true);
    expect(logged.some((line) => line.includes('"msg":"payment_sweep"'))).toBe(true);
  });

  it('logs nothing for the sweep while the webhook secret is not set (it is not enabled)', async () => {
    const env = start({ webhookSecret: null });
    await worker.scheduled(tickOf(FOLD_CRON, quietTick()), env, context());
    await Promise.allSettled(waiting);
    expect(logged.some((line) => line.includes('"msg":"engagement_maintenance"'))).toBe(true);
    expect(logged.some((line) => line.includes('payment_sweep'))).toBe(false);
  });

  it('leaves the other schedule to the search drain and the database jobs: no payment sweep on */5', async () => {
    const env = start();
    await worker.scheduled(tickOf('*/5 * * * *', quietTick()), env, context());
    await Promise.allSettled(waiting);
    expect(logged.some((line) => line.includes('"msg":"payment_sweep"'))).toBe(false);
  });
});
