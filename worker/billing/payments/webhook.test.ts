import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HANDYPAY_EVENT_TYPES } from '../handypay/events';
import {
  FIXTURE_IDS,
  signedDelivery,
  signedEvent,
  TEST_API_KEY,
  TEST_LIVE_API_KEY,
  TEST_WEBHOOK_SECRET,
  TEST_WEBHOOK_SECRET_PREVIOUS,
  type SignedDelivery,
} from '../handypay/testkit';
import { CLAIM_TIMEOUT_MS, CLAIM_TOTAL_MS, HANDYPAY_WEBHOOK_MAX_BODY_BYTES, handleHandyPayWebhook } from './webhook';
import { paymentsHarness, rpcOk, rpcRaise, TEST_NOW_MS, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const URL_OF_WEBHOOK = 'https://immitrip.com/api/credits/webhook';
const NOW_SECONDS = TEST_NOW_MS / 1000;
const DAY = 86_400;
const EMAIL = 'someone.private@example.com';

let h: PaymentsHarness;
let logged: string[];

function start(options: PaymentsHarnessOptions = {}): PaymentsHarness {
  h = paymentsHarness(options);
  h.stubGlobalFetch();
  // By default the event is claimed and then not taken: processing stops at its first call, which these tests do not exercise.
  h.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'received' }));
  h.rpc.script('payment_event_take', rpcOk(false));
  h.rpc.script('payment_event_finish', rpcOk({ ok: true, status: 'deferred' }));
  return h;
}

beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void logged.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  h.verify();
});

function deliver(delivery: SignedDelivery | { body: Uint8Array; header: string | null }, headers: Record<string, string> = {}): Request {
  return new Request(URL_OF_WEBHOOK, {
    method: 'POST',
    headers: { ...(delivery.header === null ? {} : { 'X-HandyPay-Signature': delivery.header }), ...headers },
    body: delivery.body,
  });
}

async function send(delivery: SignedDelivery | { body: Uint8Array; header: string | null }, headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown>; response: Response }> {
  const response = await handleHandyPayWebhook(deliver(delivery, headers), h.env, h.deps);
  return { status: response.status, body: (await response.json()) as Record<string, unknown>, response };
}

const wireEvent = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'evt_FreshEvent000001',
  type: 'checkout.session.completed',
  created: NOW_SECONDS - 60,
  data: { object: { id: FIXTURE_IDS.session, metadata: { order_id: FIXTURE_IDS.order, purpose: 'credit_pack' }, customer_email: EMAIL } },
  ...overrides,
});

const claimArgs = (): Record<string, unknown> => {
  const calls = h.rpc.callsOf('payment_event_claim');
  expect(calls.length).toBeGreaterThan(0);
  return calls[0].args;
};

describe('before anything is read', () => {
  it('answers 404 when no signing secret is configured, without a single outbound call', async () => {
    start({ webhookSecret: null });
    const { status, body } = await send(await signedEvent('checkout.session.completed'));
    expect(status).toBe(404);
    expect(body).toEqual({ error: 'Not found.' });
    expect(h.outbound).toHaveLength(0);
  });

  it('does not count a signing secret shorter than 16 characters as configured', async () => {
    start({ webhookSecret: 'short' });
    expect((await send(await signedEvent('checkout.session.completed'))).status).toBe(404);
  });

  it.each([
    ['missing', null],
    ['no prefix', 'a'.repeat(64)],
    ['wrong prefix case', `SHA256=${'a'.repeat(64)}`],
    ['too short', `sha256=${'a'.repeat(63)}`],
    ['too long', `sha256=${'a'.repeat(65)}`],
    ['not hex', `sha256=${'g'.repeat(64)}`],
  ])('rejects a %s signature header with 401 before the body is read or any HMAC computed', async (_name, header) => {
    start();
    const read = vi.spyOn(h.deps, 'readBoundedBody');
    const verify = vi.spyOn(crypto.subtle, 'verify');
    const request = deliver({ body: new TextEncoder().encode('{}'), header });
    const response = await handleHandyPayWebhook(request, h.env, h.deps);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Invalid signature.' });
    expect(read).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
    expect(verify).not.toHaveBeenCalled();
    expect(h.outbound).toHaveLength(0);
  });

  it('refuses a declared length above the cap with 413 without reading the body', async () => {
    start();
    const read = vi.spyOn(h.deps, 'readBoundedBody');
    const delivery = await signedEvent('checkout.session.completed');
    const request = deliver(delivery, { 'Content-Length': String(HANDYPAY_WEBHOOK_MAX_BODY_BYTES + 1) });
    const response = await handleHandyPayWebhook(request, h.env, h.deps);
    expect(response.status).toBe(413);
    expect(read).not.toHaveBeenCalled();
    expect(h.outbound).toHaveLength(0);
  });

  it('refuses a body that grows past the cap with 413 even when it declares nothing', async () => {
    start();
    const big = new Uint8Array(HANDYPAY_WEBHOOK_MAX_BODY_BYTES + 1).fill(0x20);
    const { status } = await send(await signedDelivery(big));
    expect(status).toBe(413);
    expect(h.outbound).toHaveLength(0);
  });

  it('accepts a body of exactly the cap, signature checked over all of it', async () => {
    start();
    const padded = new TextEncoder().encode(JSON.stringify(wireEvent()).padEnd(HANDYPAY_WEBHOOK_MAX_BODY_BYTES, ' '));
    expect(padded.byteLength).toBe(HANDYPAY_WEBHOOK_MAX_BODY_BYTES);
    expect((await send(await signedDelivery(padded))).status).toBe(200);
  });

  it('answers 400 for a body that cannot be read at all', async () => {
    start();
    const request = new Request(URL_OF_WEBHOOK, { method: 'POST', headers: { 'X-HandyPay-Signature': `sha256=${'a'.repeat(64)}` } });
    const response = await handleHandyPayWebhook(request, h.env, h.deps);
    expect(response.status).toBe(400);
    expect(h.outbound).toHaveLength(0);
  });
});

describe('who is allowed in', () => {
  it('rejects a well-shaped signature made with another secret: 401, no database call', async () => {
    start();
    const { status, body } = await send(await signedDelivery(wireEvent(), 'a-completely-different-secret-value'));
    expect(status).toBe(401);
    expect(body).toEqual({ error: 'Invalid signature.' });
    expect(h.outbound).toHaveLength(0);
    expect(logged.some((line) => line.includes('payment_webhook_rejected') && line.includes('signature'))).toBe(true);
  });

  it('rejects a forged signature on a body that would otherwise be filed as unknown or malformed, before anything is parsed or claimed', async () => {
    start();
    for (const payload of [wireEvent({ type: 'something.new' }), '[]', 'not json at all', wireEvent({ created: 1 })]) {
      expect((await send(await signedDelivery(payload, 'wrong-secret-wrong-secret'))).status).toBe(401);
    }
    expect(h.rpc.calls).toHaveLength(0);
  });

  it('rejects a good signature of a different body', async () => {
    start();
    const delivery = await signedEvent('checkout.session.completed');
    const other = await signedEvent('checkout.session.expired');
    expect((await send({ body: other.body, header: delivery.header })).status).toBe(401);
    expect(h.rpc.calls).toHaveLength(0);
  });

  it('verifies the exact bytes: a byte-order mark and invalid UTF-8 are signed as sent, never as text() would have them', async () => {
    start();
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(JSON.stringify(wireEvent()))]);
    const invalid = new Uint8Array([...new TextEncoder().encode('{"id":"evt_x'), 0xff, 0xfe, ...new TextEncoder().encode('"}')]);
    // The bytes with the mark verify (the foundation's decoder then drops the mark and the event is a normal one); the invalid ones verify and are unusable.
    expect((await send(await signedDelivery(withBom))).body).toEqual({ received: true });
    expect((await send(await signedDelivery(invalid))).body).toEqual({ received: true, ignored: 'malformed' });
  });

  it('accepts the current secret and, during a rotation, the previous one; nothing else', async () => {
    start({ webhookSecretPrevious: TEST_WEBHOOK_SECRET_PREVIOUS });
    expect((await send(await signedEvent('checkout.session.completed', 'object', TEST_WEBHOOK_SECRET))).status).toBe(200);
    expect((await send(await signedEvent('checkout.session.expired', 'object', TEST_WEBHOOK_SECRET_PREVIOUS))).status).toBe(200);
    expect((await send(await signedEvent('checkout.session.expired', 'object', 'a-third-secret-nobody-knows'))).status).toBe(401);
  });

  it('does not accept the previous secret once it is no longer configured', async () => {
    start();
    expect((await send(await signedEvent('checkout.session.completed', 'object', TEST_WEBHOOK_SECRET_PREVIOUS))).status).toBe(401);
  });
});

describe('a valid delivery', () => {
  it('is claimed durably as the service before the work is handed to waitUntil, which is where the processing runs', async () => {
    start();
    const waitUntil = vi.spyOn(h.deps, 'waitUntil');
    const take = vi.fn();
    h.rpc.script('payment_event_take', (args) => {
      take(args);
      return rpcOk(false);
    });
    const delivery = await signedDelivery(wireEvent());
    const { status, body } = await send(delivery);
    expect(status).toBe(200);
    expect(body).toEqual({ received: true });
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim', 'payment_event_take']);
    expect(take).toHaveBeenCalledTimes(1);
    expect(take.mock.calls[0][0]).toMatchObject({ p_event_id: 'evt_FreshEvent000001' });

    const call = h.rpc.calls[0];
    expect(call.credential).toBe('service');
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', delivery.body))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(call.args).toMatchObject({
      p_event_id: 'evt_FreshEvent000001',
      p_type: 'checkout.session.completed',
      p_provider_created: NOW_SECONDS - 60,
      p_body_sha256: sha,
      p_status: 'received',
      p_outcome: null,
      p_subject: { session_id: FIXTURE_IDS.session, order_id: FIXTURE_IDS.order },
    });
  });

  it('stores a fingerprint of the shape and the ids, never a value of the body', async () => {
    start();
    await send(await signedDelivery(wireEvent()));
    const args = claimArgs();
    expect(Array.isArray(args.p_shape)).toBe(true);
    expect(JSON.stringify(args)).not.toContain(EMAIL);
    expect(Object.keys(args.p_subject as object).sort()).toEqual(['order_id', 'session_id']);
  });

  it.each([
    ['a test key', { apiKey: TEST_API_KEY }, false],
    ['a live key', { apiKey: TEST_LIVE_API_KEY }, true],
    ['no key at all', { apiKey: null }, null],
  ] as const)('records the mode of the key, never a default: %s', async (_name, options, expected) => {
    start(options);
    expect((await send(await signedEvent('checkout.session.completed'))).status).toBe(200);
    expect(claimArgs().p_livemode).toBe(expected);
  });

  it('is still verified and claimed when the API key is missing; processing is deferred, nothing is sent to HandyPay', async () => {
    start({ apiKey: null });
    h.rpc.script('payment_event_take', rpcOk(true));
    h.rpc.script('payment_resolve_subject', rpcOk({ found: true, checkout_id: FIXTURE_IDS.order, purpose: 'credit_pack', status: 'open', livemode: true, provider_session_id: FIXTURE_IDS.session, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' }));
    expect((await send(await signedDelivery(wireEvent()))).status).toBe(200);
    await h.settle();
    expect(h.handyPayRequests()).toHaveLength(0);
    const finish = h.rpc.callsOf('payment_event_finish');
    expect(finish).toHaveLength(1);
    expect(finish[0].args).toMatchObject({ p_status: 'deferred' });
  });

  it.each(HANDYPAY_EVENT_TYPES)('acknowledges %s with 200', async (type) => {
    start();
    const { status, body } = await send(await signedEvent(type));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true });
  });

  it('answers 200 and claims nothing twice for a replay of a delivery already claimed', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcOk({ claimed: false, status: 'done', body_changed: false }));
    const { status, body } = await send(await signedDelivery(wireEvent()));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, duplicate: true });
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
    expect(logged.some((line) => line.includes('event_body_changed'))).toBe(false);
  });

  it('raises an alert when the same id comes back with another body, and still processes nothing', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcOk({ claimed: false, status: 'done', body_changed: true }));
    expect((await send(await signedDelivery(wireEvent()))).body).toEqual({ received: true, duplicate: true });
    expect(logged.some((line) => line.includes('payment_alert') && line.includes('event_body_changed'))).toBe(true);
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
  });

  it('frees the event for the sweeper when the processing itself crashes', async () => {
    start();
    let clock = 0;
    const deps = { ...h.deps, now: () => (clock++ === 0 ? TEST_NOW_MS : (() => { throw new Error('clock failed'); })()) };
    h.rpc.script('payment_event_take', rpcOk(true));
    h.rpc.script('payment_resolve_subject', rpcOk({ found: false }));
    const delivery = await signedEvent('customer.subscription.updated');
    const response = await handleHandyPayWebhook(deliver(delivery), h.env, deps);
    expect(response.status).toBe(200);
    await h.settle();
    expect(logged.some((line) => line.includes('payment_event_process_crashed'))).toBe(true);
    const finish = h.rpc.callsOf('payment_event_finish');
    expect(finish).toHaveLength(1);
    expect(finish[0].args).toMatchObject({ p_status: 'deferred', p_outcome: { reason: 'exception' } });
  });
});

describe('authentic but unusable: filed as ignored and answered 200', () => {
  it('an unknown event type is claimed as ignored with its reason, alerted, and not processed', async () => {
    start();
    const { status, body } = await send(await signedDelivery(wireEvent({ type: 'something.new', id: 'evt_UnknownType00001' })));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, ignored: 'unknown_type' });
    expect(claimArgs()).toMatchObject({ p_event_id: 'evt_UnknownType00001', p_type: 'something.new', p_status: 'ignored', p_outcome: { reason: 'unknown_type' } });
    expect(logged.some((line) => line.includes('unknown_event_type'))).toBe(true);
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
  });

  it.each([
    ['not JSON', 'not json', 'not_json'],
    ['not an object', '[1,2]', 'not_object'],
    ['a bad id', JSON.stringify(wireEvent({ id: 'nope' })), 'bad_id'],
    ['a bad created', JSON.stringify(wireEvent({ created: 'yesterday' })), 'bad_created'],
    ['bad data', JSON.stringify(wireEvent({ data: 'text' })), 'bad_data'],
  ])('%s is filed under the hash of its body with the parse reason', async (_name, text, reason) => {
    start();
    const delivery = await signedDelivery(text);
    const { status, body } = await send(delivery);
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, ignored: 'malformed' });
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', delivery.body))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(claimArgs()).toMatchObject({ p_event_id: `hash_${sha.slice(0, 40)}`, p_body_sha256: sha, p_status: 'ignored', p_outcome: { reason } });
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
  });

  it.each([
    ['older than 14 days', NOW_SECONDS - 14 * DAY - 1],
    ['more than 10 minutes ahead', NOW_SECONDS + 601],
  ])('a delivery %s is a stale replay: claimed ignored, never processed', async (_name, created) => {
    start();
    const { status, body } = await send(await signedDelivery(wireEvent({ created })));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, ignored: 'stale' });
    expect(claimArgs()).toMatchObject({ p_status: 'ignored', p_outcome: { reason: 'stale' } });
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
  });

  it.each([
    ['exactly 14 days old', NOW_SECONDS - 14 * DAY],
    ['600 seconds ahead', NOW_SECONDS + 600],
  ])('a delivery %s is still fresh', async (_name, created) => {
    start();
    expect((await send(await signedDelivery(wireEvent({ created })))).body).toEqual({ received: true });
    expect(claimArgs()).toMatchObject({ p_status: 'received' });
  });

  it('answers 200 even when the database cannot file it: nothing depends on it and a retry would only count against the endpoint', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcRaise('XX000', 'boom', 500));
    const { status, body } = await send(await signedDelivery(wireEvent({ created: 1_000_000_000 })));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, ignored: 'stale' });
    expect(h.kv.keys()).toEqual([]);
  });
});

describe('a claim that fails', () => {
  it('is parked PII-free in KV and answered 200 when the database is unavailable', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcRaise('XX000', 'down', 500));
    const { status, body } = await send(await signedDelivery(wireEvent()));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, spilled: true });
    expect(h.kv.keys()).toEqual(['pay-spill:evt_FreshEvent000001']);
    const stored = h.kv.stored('pay-spill:evt_FreshEvent000001') ?? '';
    expect(Object.keys(JSON.parse(stored)).sort()).toEqual(['created', 'event_id', 'livemode', 'sha256', 'subject', 'type']);
    expect(stored).not.toContain(EMAIL);
    expect(h.rpc.callsOf('payment_event_claim')).toHaveLength(1);
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
  });

  it('treats a rejected service key and an unreadable answer as transient too', async () => {
    start();
    for (const reply of [rpcRaise('42501', 'unauthorized', 403), rpcOk('garbage'), rpcOk({ claimed: 'yes' })]) {
      h.kv.keys().forEach((key) => void h.kv.delete(key));
      h.rpc.script('payment_event_claim', reply);
      expect((await send(await signedDelivery(wireEvent()))).body).toEqual({ received: true, spilled: true });
    }
  });

  it('answers 503 with Retry-After 30 when not even the spill is possible, the only 5xx there is', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcRaise('XX000', 'down', 500));
    h.kv.breakOperations('put');
    const { status, body, response } = await send(await signedDelivery(wireEvent()));
    expect(status).toBe(503);
    expect(body).toEqual({ error: 'Temporary failure.' });
    expect(response.headers.get('Retry-After')).toBe('30');
  });

  it('answers 503 as well when there is no KV binding at all', async () => {
    start({ withKv: false });
    h.rpc.script('payment_event_claim', rpcRaise('XX000', 'down', 500));
    expect((await send(await signedDelivery(wireEvent()))).status).toBe(503);
  });

  it('never answers a 5xx for anything else: every other situation of the table is 2xx or 4xx', async () => {
    start();
    const statuses: number[] = [];
    const cases: [string, () => void][] = [
      ['claimed', () => h.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'received' }))],
      ['duplicate', () => h.rpc.script('payment_event_claim', rpcOk({ claimed: false, status: 'done', body_changed: false }))],
      ['refused twice', () => h.rpc.script('payment_event_claim', rpcRaise('PT400', 'invalid_argument'))],
      ['unavailable, spilled', () => h.rpc.script('payment_event_claim', rpcRaise('XX000', 'down', 500))],
    ];
    for (const [, arrange] of cases) {
      arrange();
      statuses.push((await send(await signedDelivery(wireEvent()))).status);
    }
    expect(statuses.every((status) => status === 200)).toBe(true);
  });

  it('classifies a deterministic failure: tried once more WITHOUT the shape and the subject, never spilled', async () => {
    start();
    h.rpc.script('payment_event_claim', (args) => (args.p_shape === null ? rpcOk({ claimed: true, status: 'received' }) : rpcRaise('22001', 'value too long', 400)));
    const { status, body } = await send(await signedDelivery(wireEvent()));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true });
    const claims = h.rpc.callsOf('payment_event_claim');
    expect(claims).toHaveLength(2);
    expect(claims[0].args.p_shape).not.toBeNull();
    expect(claims[1].args).toMatchObject({ p_shape: null, p_subject: {}, p_status: 'received' });
    expect(h.kv.keys()).toEqual([]);
    await h.settle();
    expect(h.rpc.names()).toContain('payment_event_take');
  });

  it('answers 200 ignored with an alert when the claim is refused for good, with and without the optional fields', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcRaise('PT400', 'invalid_argument'));
    const { status, body } = await send(await signedDelivery(wireEvent()));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, ignored: 'unclaimable' });
    expect(h.rpc.callsOf('payment_event_claim')).toHaveLength(2);
    expect(logged.some((line) => line.includes('event_unclaimable'))).toBe(true);
    expect(h.kv.keys()).toEqual([]);
    await h.settle();
    expect(h.rpc.names()).toEqual(['payment_event_claim', 'payment_event_claim']);
  });

  it('parks the delivery when the second attempt of a refused claim fails for a transient reason', async () => {
    start();
    h.rpc.script('payment_event_claim', (args) => (args.p_shape === null ? rpcRaise('XX000', 'down', 500) : rpcRaise('22001', 'value too long', 400)));
    expect((await send(await signedDelivery(wireEvent()))).body).toEqual({ received: true, spilled: true });
  });
});

// HandyPay waits ten seconds and counts a timeout as a failed delivery; ten in a row deactivate the endpoint (L4-13).
describe('a database that hangs', () => {
  const HANDYPAY_DEADLINE_MS = 10_000;

  /** Records every deadline asked of AbortSignal.timeout; when asked to be quick the signal fires after 5 ms so a hanging call does not make the test wait. */
  function recordDeadlines(quick: boolean): number[] {
    const asked: number[] = [];
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      asked.push(ms);
      return real(quick ? 5 : ms);
    });
    return asked;
  }

  /** Fake time: the clock the handler measures its claim budget with. */
  function clockAt(read: () => number): void {
    vi.spyOn(performance, 'now').mockImplementation(read);
  }

  it('gives the claim its own deadline, well inside HandyPay ten seconds, and parks the delivery', async () => {
    start();
    const asked = recordDeadlines(true);
    const routed = h.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith('/rest/v1/rpc/payment_event_claim')) return routed(input, init);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted')));
      });
    });
    const { status, body } = await send(await signedDelivery(wireEvent()));
    expect(status).toBe(200);
    expect(body).toEqual({ received: true, spilled: true });
    expect(asked).toEqual([CLAIM_TIMEOUT_MS]);
    expect(CLAIM_TIMEOUT_MS).toBe(4_000);
    expect(CLAIM_TIMEOUT_MS + 1_000).toBeLessThan(HANDYPAY_DEADLINE_MS);
    expect(h.kv.keys()).toHaveLength(1);
  });

  it('keeps both attempts of a refused claim inside the budget: no second attempt when too little is left', async () => {
    start();
    let clock = 0;
    clockAt(() => clock);
    const attempts: number[] = [];
    h.rpc.script('payment_event_claim', (args) => {
      attempts.push(args.p_shape === null ? 2 : 1);
      clock += 5_500;
      return rpcRaise('22001', 'value too long', 400);
    });
    const { body } = await send(await signedDelivery(wireEvent()));
    // 5.5 s spent on the first refusal leave 0.5 s: no second attempt, the delivery is parked.
    expect(attempts).toEqual([1]);
    expect(body).toEqual({ received: true, spilled: true });
    expect(CLAIM_TOTAL_MS).toBe(6_000);
    expect(CLAIM_TOTAL_MS).toBeLessThan(HANDYPAY_DEADLINE_MS - 2_000);
  });

  it('gives the second attempt of a refused claim only what is left of the budget', async () => {
    start();
    let clock = 0;
    clockAt(() => clock);
    const asked = recordDeadlines(false);
    h.rpc.script('payment_event_claim', (args) => {
      if (args.p_shape === null) return rpcOk({ claimed: true, status: 'received' });
      clock += 3_000;
      return rpcRaise('22001', 'value too long', 400);
    });
    const { body } = await send(await signedDelivery(wireEvent()));
    expect(body).toEqual({ received: true });
    expect(asked.slice(0, 2)).toEqual([CLAIM_TIMEOUT_MS, CLAIM_TOTAL_MS - 3_000]);
  });
});

describe('what is logged', () => {
  it('never names a body, a signature, a secret, an address or a provider id', async () => {
    start();
    const delivery = await signedDelivery(wireEvent());
    await send(delivery);
    await send(await signedDelivery(wireEvent(), 'wrong-secret-wrong-secret'));
    await send({ body: delivery.body, header: null });
    await h.settle();
    const text = logged.join('\n');
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain(TEST_WEBHOOK_SECRET);
    expect(text).not.toContain(delivery.header);
    expect(text).not.toContain(delivery.header.slice('sha256='.length));
    expect(text).not.toContain(FIXTURE_IDS.session);
    expect(text).not.toContain('evt_FreshEvent000001');
    expect(text).toContain('payment_event_claimed');
  });
});
