import { describe, expect, it } from 'vitest';
import { TEST_API_KEY, TEST_LIVE_API_KEY } from '../worker/billing/handypay/testkit.ts';
import { DEFAULT_PORT, MAX_BODY_BYTES, createCaptureHandler, parseArgs as parseCaptureArgs, readWebhookSecret } from './handypay-capture.mjs';
import { LIFETIME_POLL_MS, MAX_REQUESTS, describeShape, loadSmokeFoundation, parseArgs, readTestKey, run } from './handypay-smoke.mjs';

const REQUEST_ID = '5B536FD2-F701-4DF3-B7A3-091F90040208';
const LEAK = 'LEAK-MARKER-must-never-be-printed';
const LEAK_EMAIL = 'leak.member@example.com';
const PAY_TOKEN = 'PAYTOKEN0123456789abcdef';
const SESSION_ID = 'cs_test_FAKE0123456789ab';
const SUBSCRIPTION_ID = 'sub_test_FAKE0123456789ab';
const SECRET = 'whsec_FAKE-test-endpoint-secret-0123456789';
const TUNNEL_URL = 'https://abc-123.trycloudflare.example/hook';
const EVENTS = ['checkout.session.completed', 'customer.subscription.updated', 'invoice.paid'];
const FOUNDATION = { ...(await loadSmokeFoundation()), requiredEvents: EVENTS };

function envelope(data) {
  return new Response(JSON.stringify({ success: true, data, request_id: REQUEST_ID }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function failure(status, code) {
  return new Response(JSON.stringify({ success: false, error: { code, message: LEAK }, request_id: REQUEST_ID }), { status });
}

const sessionData = (status = 'open') => ({
  id: SESSION_ID,
  url: `https://checkout.handypay.me/pay/${PAY_TOKEN}?utm=${LEAK}`,
  status,
  payment_status: status === 'open' ? 'unpaid' : 'paid',
  amount_total: 100,
  currency: 'usd',
  subscription_id: null,
  customer_email: LEAK_EMAIL,
  metadata: { order_id: `smoke-${LEAK}` },
});

/** A HandyPay that knows the calls of the smoke, records them, and puts a leak marker in every answer. */
function fakeHandyPay({ account, statusOf = () => 'open', fail = {} } = {}) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    const body = init.body === undefined ? undefined : JSON.parse(init.body);
    requests.push({ method: init.method, path, headers: init.headers, body });
    const key = `${init.method} ${path.replace(/\/(cs|sub)_[A-Za-z0-9_-]+/, '/{id}')}`;
    if (fail[key] !== undefined) return failure(fail[key].status, fail[key].code);
    if (key === 'GET /account') return envelope(account ?? { mode: 'test', country: 'US', chargesEnabled: true, payoutsEnabled: false, detailsSubmitted: true, email: LEAK_EMAIL, bank: { iban: LEAK } });
    if (key === 'POST /payment-sessions' || key === 'POST /subscription-sessions') return envelope(sessionData());
    if (key === 'GET /payment-sessions/{id}') return envelope({ ...sessionData(statusOf(requests.filter((request) => request.method === 'GET').length)), subscription_id: path.includes('with-sub') ? SUBSCRIPTION_ID : null });
    if (key === 'GET /subscriptions/{id}' || key === 'POST /subscriptions/{id}/cancel') return envelope({ id: SUBSCRIPTION_ID, status: 'active', cancel_at_period_end: init.method === 'POST', metadata: { note: LEAK } });
    if (key === 'POST /refunds') return envelope({ id: 're_test_FAKE0123456789ab', status: 'succeeded', amount: 100, currency: 'usd' });
    if (key === 'GET /webhook-endpoints') return envelope([{ id: 'we_FAKE0001', url: `${TUNNEL_URL}?token=${LEAK}`, isActive: true, consecutiveFailures: 0, events: EVENTS }]);
    if (key === 'POST /webhook-endpoints') return envelope({ id: 'we_FAKE0002', url: TUNNEL_URL, events: EVENTS, isActive: true, consecutiveFailures: 0, secret: SECRET });
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl, requests };
}

async function runSmoke({ argv, key = TEST_API_KEY, handyPay = fakeHandyPay(), maxRequests, sleeps = [] }) {
  const lines = [];
  let loaded = 0;
  const code = await run({
    argv,
    env: key === null ? {} : { HANDYPAY_TEST_KEY: key },
    io: { out: (line) => lines.push(line), err: (line) => lines.push(line) },
    loadFoundation: async () => {
      loaded += 1;
      return FOUNDATION;
    },
    fetchImpl: handyPay.fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    maxRequests,
  });
  return { code, text: lines.join('\n'), requests: handyPay.requests, loaded, sleeps };
}

describe('handypay-smoke: only a sandbox key goes anywhere', () => {
  it('refuses a LIVE key in every mode and with every flag: no request, the foundation not even loaded, the key never repeated', async () => {
    const argvs = [['account'], ['contract'], ['contract', '--poll', SESSION_ID], ['contract', '--poll', SESSION_ID, '--lifetime'], ['contract', '--refund', SESSION_ID], ['contract', '--cancel', SUBSCRIPTION_ID], ['contract', '--renewal'], ['contract', '--disputes']];
    for (const argv of argvs) {
      const result = await runSmoke({ argv, key: TEST_LIVE_API_KEY });
      expect(result.code, argv.join(' ')).toBe(2);
      expect(result.requests, argv.join(' ')).toEqual([]);
      expect(result.loaded, argv.join(' ')).toBe(0);
      expect(result.text, argv.join(' ')).not.toContain(TEST_LIVE_API_KEY);
      expect(result.text, argv.join(' ')).toContain('hp_test_');
    }
  });

  it('refuses a missing key, a key with the wrong prefix and a sandbox-prefixed string that is not a HandyPay key', async () => {
    for (const key of [null, '', '   ', 'sk_live_NOT-A-HANDYPAY-KEY-0000', 'hp_test_x']) {
      const result = await runSmoke({ argv: ['account'], key });
      expect(result.code, String(key)).toBe(2);
      expect(result.requests, String(key)).toEqual([]);
      if (key) expect(result.text, key).not.toContain(key);
    }
  });

  it('readTestKey accepts exactly the hp_test_ prefix', () => {
    expect(readTestKey({ HANDYPAY_TEST_KEY: TEST_API_KEY })).toEqual({ key: TEST_API_KEY });
    expect(readTestKey({ HANDYPAY_TEST_KEY: TEST_LIVE_API_KEY }).error).toBeDefined();
    expect(readTestKey({ HANDYPAY_TEST_KEY: ` hp_live_x${TEST_API_KEY}` }).error).toBeDefined();
  });

  it('the key travels only in the Authorization header of a request, never in the output', async () => {
    const result = await runSmoke({ argv: ['contract'] });
    expect(result.requests.length).toBeGreaterThan(0);
    for (const request of result.requests) expect(request.headers.Authorization).toBe(`Bearer ${TEST_API_KEY}`);
    expect(result.text).not.toContain(TEST_API_KEY);
    expect(result.text).not.toContain('Bearer');
  });
});

describe('handypay-smoke: what it prints', () => {
  it('account prints the five fields and nothing else: no e-mail, no bank field', async () => {
    const result = await runSmoke({ argv: ['account'] });
    expect(result.code).toBe(0);
    expect(result.text).toBe('mode=test country=US chargesEnabled=true payoutsEnabled=false detailsSubmitted=true');
    expect(result.requests.map((request) => `${request.method} ${request.path}`)).toEqual(['GET /account']);
  });

  it('account stops with exit 1 when a sandbox key reports a LIVE account', async () => {
    const result = await runSmoke({ argv: ['account'], handyPay: fakeHandyPay({ account: { mode: 'live', country: 'US' } }) });
    expect(result.code).toBe(1);
    expect(result.text).toContain('LIVE mode');
  });

  it('a full contract run prints shape reports only: hostnames, id prefixes with lengths, enumerations; no value, no URL, no leak', async () => {
    const result = await runSmoke({ argv: ['contract'] });
    expect(result.code).toBe(0);
    expect(result.text).toContain('  $.url: string host=checkout.handypay.me');
    expect(result.text).toContain(`  $.id: string id prefix=cs_ length=${SESSION_ID.length} classes=lower+upper+digit+underscore`);
    expect(result.text).toContain('  $.status: string enum=open');
    expect(result.text).toContain('  $.payment_status: string enum=unpaid');
    expect(result.text).toContain('  $.metadata.order_id: string');
    expect(result.text).toContain('Vocabulary seen: currency=[usd] payment_status=[unpaid] status=[open]');
    expect(result.text).toContain(`Requests used: ${result.requests.length} of ${MAX_REQUESTS}`);
    for (const forbidden of [LEAK, LEAK_EMAIL, PAY_TOKEN, SESSION_ID, SUBSCRIPTION_ID, 'https://', 'SANDBOX VALUES', SECRET]) expect(result.text, forbidden).not.toContain(forbidden);
    expect(result.text).not.toContain(TUNNEL_URL);
  });

  it('prints a failed call as its status and sanitised code, never the body', async () => {
    const handyPay = fakeHandyPay({ fail: { 'POST /payment-sessions': { status: 400, code: 'invalid_request' } } });
    const result = await runSmoke({ argv: ['contract'], handyPay });
    expect(result.code).toBe(1);
    expect(result.text).toContain('failed: HTTP 400, code invalid_request');
    expect(result.text).not.toContain(LEAK);
  });

  it('--show-values is the only way a sandbox id or pay URL is printed, under a banner that says so', async () => {
    const result = await runSmoke({ argv: ['contract', '--show-values'] });
    const banner = result.text.indexOf('=== SANDBOX VALUES');
    expect(banner).toBeGreaterThan(0);
    expect(result.text.slice(0, banner)).not.toContain(SESSION_ID);
    expect(result.text.slice(0, banner)).not.toContain(PAY_TOKEN);
    expect(result.text.slice(banner)).toContain(`one-time session id: ${SESSION_ID}`);
    expect(result.text.slice(banner)).toContain(PAY_TOKEN);
    expect(result.text).not.toContain(LEAK_EMAIL);
  });
});

describe('handypay-smoke: at most 60 requests per run', () => {
  it('stops before the request that would be the 61st, and says so', async () => {
    const result = await runSmoke({ argv: ['contract'], maxRequests: 2 });
    expect(result.code).toBe(1);
    expect(result.requests).toHaveLength(2);
    expect(result.text).toContain('Stopped: the run reached');
  });

  it('the documented limit is 60, and the longest probe (the 25-hour lifetime poll) fits inside it', async () => {
    expect(MAX_REQUESTS).toBe(60);
    const sleeps = [];
    const result = await runSmoke({ argv: ['contract', '--poll', SESSION_ID, '--lifetime'], sleeps });
    expect(result.code).toBe(0);
    expect(result.requests).toHaveLength(51);
    expect(sleeps).toHaveLength(50);
    expect(new Set(sleeps)).toEqual(new Set([LIFETIME_POLL_MS]));
    expect(result.text).toContain('Still open after 25 hours.');
  });
});

describe('handypay-smoke: the follow-up probes', () => {
  it('--lifetime stops at the first read that is no longer open and says when', async () => {
    const handyPay = fakeHandyPay({ statusOf: (reads) => (reads < 4 ? 'open' : 'expired') });
    const sleeps = [];
    const result = await runSmoke({ argv: ['contract', '--poll', SESSION_ID, '--lifetime'], handyPay, sleeps });
    expect(result.requests).toHaveLength(4);
    expect(result.text).toContain('t+01:30  status=expired payment_status=paid');
    expect(result.text).toContain('left "open" at t+01:30');
  });

  it('--poll reads the session, then its subscription once it has one, and creates nothing', async () => {
    const result = await runSmoke({ argv: ['contract', '--poll', 'cs_test_with-sub-0123456789'] });
    expect(result.requests.map((request) => `${request.method} ${request.path.replace(/_[A-Za-z0-9_-]+$/, '_ID')}`)).toEqual(['GET /payment-sessions/cs_ID', 'GET /subscriptions/sub_ID']);
  });

  it('--cancel posts at_period_end true, then false, each followed by a read', async () => {
    const result = await runSmoke({ argv: ['contract', '--cancel', SUBSCRIPTION_ID] });
    const posts = result.requests.filter((request) => request.method === 'POST');
    expect(posts.map((request) => request.body)).toEqual([{ at_period_end: true }, { at_period_end: false }]);
    expect(result.requests.map((request) => request.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
  });

  it('--refund posts by session twice (the second shows the already-refunded answer)', async () => {
    const result = await runSmoke({ argv: ['contract', '--refund', SESSION_ID] });
    expect(result.requests.map((request) => request.body)).toEqual([{ session_id: SESSION_ID }, { session_id: SESSION_ID }]);
  });

  it('--renewal and --disputes create their session and print the card to pay with', async () => {
    const renewal = await runSmoke({ argv: ['contract', '--renewal'] });
    expect(renewal.requests.map((request) => request.path)).toEqual(['/subscription-sessions']);
    expect(renewal.requests[0].body.interval).toBe('day');
    expect(renewal.text).toContain('4000 0000 0000 0341');
    const disputes = await runSmoke({ argv: ['contract', '--disputes'] });
    expect(disputes.requests.map((request) => request.path)).toEqual(['/payment-sessions', `/payment-sessions/${SESSION_ID}`]);
    expect(disputes.text).toContain('4000 0000 0000 0259');
  });

  it('the one-time session asks HandyPay to substitute its placeholder, and says what to look at', async () => {
    const result = await runSmoke({ argv: ['contract'] });
    expect(result.requests[0].body.success_url).toContain('session_id={CHECKOUT_SESSION_ID}');
    expect(result.requests[0].body.pass_fees_to_customer).toBe(false);
    expect(result.text).toContain('address bar');
  });

  it('--register-endpoint creates a test endpoint with the required events; the secret appears only under the banner, its length above', async () => {
    const result = await runSmoke({ argv: ['contract', '--register-endpoint', TUNNEL_URL, '--show-values'] });
    expect(result.code).toBe(0);
    expect(result.requests.map((request) => `${request.method} ${request.path}`)).toEqual(['POST /webhook-endpoints']);
    expect(result.requests[0].body).toEqual({ url: TUNNEL_URL, events: EVENTS });
    const banner = result.text.indexOf('=== SANDBOX VALUES');
    expect(result.text.slice(0, banner)).toContain(`secret length: ${SECRET.length}`);
    expect(result.text.slice(0, banner)).not.toContain(SECRET);
    expect(result.text.slice(banner)).toContain(SECRET);
  });
});

describe('handypay-smoke: arguments are checked before the first request', () => {
  it('refuses what is malformed: ids of the wrong kind, a missing value, an unknown flag, flags that need another flag', async () => {
    const bad = [
      ['contract', '--poll', SUBSCRIPTION_ID],
      ['contract', '--poll', '../../etc/passwd'],
      ['contract', '--refund', SUBSCRIPTION_ID],
      ['contract', '--cancel', SESSION_ID],
      ['contract', '--poll'],
      ['contract', '--lifetime'],
      ['contract', '--register-endpoint', TUNNEL_URL],
      ['contract', '--register-endpoint', 'http://insecure.example/hook', '--show-values'],
      ['contract', '--register-endpoint', `${TUNNEL_URL}?token=${LEAK}`, '--show-values'],
      ['account', '--poll', SESSION_ID],
      ['contract', `--key=${TEST_API_KEY}`],
      [],
    ];
    for (const argv of bad) {
      const result = await runSmoke({ argv });
      expect(result.code, argv.join(' ')).toBe(2);
      expect(result.requests, argv.join(' ')).toEqual([]);
      expect(result.text, argv.join(' ')).not.toContain(TEST_API_KEY);
      expect(result.text, argv.join(' ')).not.toContain(LEAK);
    }
  });

  it('--register-endpoint stops when the foundation has no REQUIRED_WEBHOOK_EVENTS (amendment A3 not merged)', async () => {
    const lines = [];
    const code = await run({
      argv: ['contract', '--register-endpoint', TUNNEL_URL, '--show-values'],
      env: { HANDYPAY_TEST_KEY: TEST_API_KEY },
      io: { out: (line) => lines.push(line), err: (line) => lines.push(line) },
      loadFoundation: async () => ({ ...FOUNDATION, requiredEvents: undefined }),
      fetchImpl: fakeHandyPay().fetchImpl,
    });
    expect(code).toBe(2);
    expect(lines.join('\n')).toContain('REQUIRED_WEBHOOK_EVENTS');
  });

  it('--help needs no key and no foundation', async () => {
    const result = await runSmoke({ argv: ['--help'], key: null });
    expect(result.code).toBe(0);
    expect(result.loaded).toBe(0);
    expect(result.text).toContain('HANDYPAY_TEST_KEY');
    expect(parseArgs(['-h']).help).toBe(true);
  });
});

describe('handypay-smoke: the shape report never carries a value', () => {
  it('reports types, and for strings only a host, an id shape or a vocabulary word', () => {
    const seen = new Set();
    const lines = describeShape({
      id: 'cs_test_Ab12-cd34_EF56',
      url: 'https://checkout.handypay.me/pay/SECRET-PATH?token=SECRET-QUERY',
      return_url: 'http://not-https.example/x',
      status: 'requires_payment_method',
      payment_status: 'Not A Plain Word! <script>',
      name: 'past_due',
      email: LEAK_EMAIL,
      amount: 1999,
      ratio: 0.5,
      paid: true,
      gone: null,
      list: [{ id: 'sub_test_Zz99-yy88' }, 'x'],
    }, seen);
    expect(lines).toEqual([
      '$: object',
      '$.amount: integer digits=4',
      '$.email: string',
      '$.gone: null',
      '$.id: string id prefix=cs_ length=22 classes=lower+upper+digit+dash+underscore',
      '$.list: array',
      '$.list[]: object',
      '$.list[]: string',
      '$.list[].id: string id prefix=sub_ length=18 classes=lower+upper+digit+dash+underscore',
      '$.name: string',
      '$.paid: boolean',
      '$.payment_status: string enum=?',
      '$.ratio: number',
      '$.return_url: string url=unreadable',
      '$.status: string enum=requires_payment_method',
      '$.url: string host=checkout.handypay.me',
    ].sort());
    expect([...seen]).toEqual(['status=requires_payment_method']);
    const text = lines.join('\n');
    for (const forbidden of ['SECRET', LEAK_EMAIL, 'past_due', 'script', 'Ab12']) expect(text).not.toContain(forbidden);
  });

  it('plain keys only, bounded: a hostile key, a deep tree and a wide object cannot flood or smuggle', () => {
    const hostile = describeShape({ 'a b\nc<script>': 1, ['k'.repeat(100)]: 2 });
    expect(hostile.join('\n')).not.toMatch(/[<>]/);
    expect(hostile.every((line) => line.length < 120 && !line.includes('\n'))).toBe(true);
    let deep = { leaf: 1 };
    for (let level = 0; level < 20; level += 1) deep = { next: deep };
    expect(describeShape(deep).length).toBeLessThanOrEqual(10);
    const wide = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [`key${index}`, index]));
    const lines = describeShape(wide);
    expect(lines.length).toBeLessThanOrEqual(302);
    expect(lines.at(-1)).toBe('(stopped at 300 paths)');
  });
});

// ---------------------------------------------------------------------------------------------
// handypay-capture
// ---------------------------------------------------------------------------------------------

function captureHandler({ verified = true } = {}) {
  const lines = [];
  const handle = createCaptureHandler({
    secrets: [SECRET],
    verifySignature: async () => verified,
    isKnownType: (type) => EVENTS.includes(type),
    shapeFingerprint: (parsed) => Object.keys(parsed).sort().map((key) => `${key}:${typeof parsed[key]}`),
    io: { out: (line) => lines.push(line) },
    now: () => new Date('2026-11-01T12:00:00.000Z'),
  });
  return { handle, text: () => lines.join('\n') };
}

const delivery = (event) => ({ method: 'POST', headerNames: ['Content-Type', 'X-HandyPay-Signature', 'bad name!'], signature: 'sha256=00', body: new TextEncoder().encode(JSON.stringify(event)) });

describe('handypay-capture: what it prints', () => {
  it('prints the time, header NAMES, the event type and the shape fingerprint; no header value, no body value', async () => {
    const capture = captureHandler();
    const outcome = await capture.handle(delivery({ id: 'evt_1', type: 'invoice.paid', data: { email: LEAK_EMAIL }, note: LEAK }));
    expect(outcome).toEqual({ status: 200, json: { received: true } });
    const text = capture.text();
    expect(text).toContain('[2026-11-01T12:00:00.000Z] DELIVERY type=invoice.paid known=yes');
    expect(text).toContain('headers: content-type, x-handypay-signature, ?');
    expect(text).toContain('    data:object');
    for (const forbidden of [LEAK, LEAK_EMAIL, 'sha256=00', SECRET]) expect(text, forbidden).not.toContain(forbidden);
  });

  it('flags an event type the foundation does not know, and shows a hostile type as ?', async () => {
    const capture = captureHandler();
    await capture.handle(delivery({ type: 'charge.something_new' }));
    await capture.handle(delivery({ type: `x ${LEAK}` }));
    expect(capture.text()).toContain('type=charge.something_new known=NO');
    expect(capture.text()).toContain('type=? known=NO');
    expect(capture.text()).not.toContain(LEAK);
  });

  it('answers 401 and prints nothing of a delivery whose signature does not verify', async () => {
    const capture = captureHandler({ verified: false });
    const outcome = await capture.handle(delivery({ type: 'invoice.paid', note: LEAK }));
    expect(outcome.status).toBe(401);
    expect(capture.text()).toContain('REJECTED');
    expect(capture.text()).not.toContain('invoice.paid');
    expect(capture.text()).not.toContain(LEAK);
  });

  it('refuses a body that is not JSON, a GET and an oversized body', async () => {
    const capture = captureHandler();
    expect((await capture.handle({ ...delivery({}), body: new TextEncoder().encode(`not json ${LEAK}`) })).status).toBe(400);
    expect((await capture.handle({ ...delivery({}), method: 'GET' })).status).toBe(405);
    expect((await capture.handle({ ...delivery({}), body: new Uint8Array(MAX_BODY_BYTES + 1) })).status).toBe(413);
    expect(capture.text()).not.toContain(LEAK);
  });

  it('reads its secret from the environment without repeating it, and its port from the arguments', () => {
    expect(readWebhookSecret({ HANDYPAY_TEST_WEBHOOK_SECRET: SECRET })).toEqual({ secret: SECRET });
    expect(readWebhookSecret({ HANDYPAY_TEST_WEBHOOK_SECRET: 'tiny-x' }).error).not.toContain('tiny-x');
    expect(readWebhookSecret({}).error).toBeDefined();
    expect(parseCaptureArgs([])).toEqual({ port: DEFAULT_PORT });
    expect(parseCaptureArgs(['--port', '9000'])).toEqual({ port: 9000 });
    expect(parseCaptureArgs(['--port', '80']).error).toBeDefined();
    expect(parseCaptureArgs([`--secret=${SECRET}`]).error).not.toContain(SECRET);
  });
});
