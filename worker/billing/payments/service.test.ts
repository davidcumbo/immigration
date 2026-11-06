import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  memberRpc,
  PAYMENTS_MEMBER_RPCS,
  PAYMENTS_SERVICE_RPCS,
  PAYMENTS_STAFF_RPCS,
  PaymentRpcError,
  paymentsServiceRpc,
  RPC_TIMEOUT_MS,
  type RpcEnv,
} from './service';
import { MEMBER_ID, memberToken, PAYMENT_RPC_SIGNATURES, paymentsHarness, rpcOk, rpcRaise, TEST_ANON_KEY, TEST_SERVICE_KEY, TEST_SUPABASE_URL } from './testkit';

const ENV: RpcEnv = { SUPABASE_URL: TEST_SUPABASE_URL, SUPABASE_ANON_KEY: TEST_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY };
const TOKEN = memberToken(MEMBER_ID);

interface Sent {
  readonly url: string;
  readonly init: RequestInit;
}

/** A fetch that answers once with `response` and remembers what it was asked. */
function answering(response: Response | (() => Response) | Error) {
  const sent: Sent[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), init: init ?? {} });
    if (response instanceof Error) throw response;
    return typeof response === 'function' ? response() : response.clone();
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, sent };
}

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let logged: string[];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
    logged.push(String(line));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the closed allowlists (Appendix 12.4)', () => {
  it('hold 21 service names, 6 member names and 9 staff names, no name twice', () => {
    expect(PAYMENTS_SERVICE_RPCS.size).toBe(21);
    expect(PAYMENTS_MEMBER_RPCS.size).toBe(6);
    expect(PAYMENTS_STAFF_RPCS.size).toBe(9);
    const all = [...PAYMENTS_SERVICE_RPCS, ...PAYMENTS_MEMBER_RPCS, ...PAYMENTS_STAFF_RPCS];
    expect(new Set(all).size).toBe(36);
    for (const name of all) expect(name).toMatch(/^payment_[a-z_]+$/);
  });

  it('are the same sets as the SQL contract the test double enforces, group by group', () => {
    const named = (caller: 'member' | 'service' | 'staff') =>
      Object.entries(PAYMENT_RPC_SIGNATURES)
        .filter(([, signature]) => signature.caller === caller)
        .map(([name]) => name)
        .sort();
    expect(named('service')).toEqual([...PAYMENTS_SERVICE_RPCS].sort());
    expect(named('member')).toEqual([...PAYMENTS_MEMBER_RPCS].sort());
    expect(named('staff')).toEqual([...PAYMENTS_STAFF_RPCS].sort());
  });

  it('keep the three literal lines the security gate pins (5.10 item 2)', () => {
    const source = readFileSync(new URL('./service.ts', import.meta.url), 'utf8');
    expect(source).toContain('export const PAYMENTS_SERVICE_RPCS = new Set([');
    expect(source).toContain('export async function paymentsServiceRpc');
    expect(source).toContain('if (!PAYMENTS_SERVICE_RPCS.has(fn)) throw');
  });

  it('keep the service key behind this file: of the modules, only service.ts names it (the environment type of env.ts takes the field from there)', () => {
    const folder = new URL('./', import.meta.url);
    const modules = readdirSync(folder).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'testkit.ts');
    const naming = modules.filter((name) => readFileSync(new URL(name, folder), 'utf8').includes('SUPABASE_SERVICE_ROLE_KEY'));
    expect(naming.sort()).toEqual(['service.ts']);
  });
});

describe('paymentsServiceRpc', () => {
  // The mutation "the allowlist accepts a non-payment function" must turn these red.
  it.each([
    ['a member function', 'payment_card_catalog'],
    ['a staff function', 'payment_admin_state'],
    ['a function that is not a payment one', 'ai_admin_activate_subscription'],
    ['a function that can sleep', 'pg_sleep'],
    ['an Ads money function', 'ads_complete_deposit'],
    ['a payment look-alike', 'payment_event_claim2'],
    ['a payment function with a path', 'payment_event_claim/../ads_hold_account'],
    ['an empty name', ''],
    ['a prototype name', 'constructor'],
    ['a prototype name that is a Set method', 'has'],
    ['the name with other case', 'PAYMENT_EVENT_CLAIM'],
    ['the name with a space', 'payment_event_claim '],
  ])('refuses %s before any request exists', async (_label, fn) => {
    const { fetchImpl, sent } = answering(jsonResponse({}));
    await expect(paymentsServiceRpc(ENV, fn, {}, fetchImpl)).rejects.toThrow(/payments service rpc not allowed/);
    expect(sent).toEqual([]);
  });

  it('refuses a name outside the list with a plain Error, which is a bug, not a PaymentRpcError', async () => {
    const { fetchImpl } = answering(jsonResponse({}));
    const error = await paymentsServiceRpc(ENV, 'pg_sleep', {}, fetchImpl).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PaymentRpcError);
  });

  it.each([...PAYMENTS_SERVICE_RPCS])('accepts %s', async (fn) => {
    const { fetchImpl, sent } = answering(jsonResponse({ ok: true }));
    await paymentsServiceRpc(ENV, fn, {}, fetchImpl);
    expect(sent.map((entry) => entry.url)).toEqual([`${TEST_SUPABASE_URL}/rest/v1/rpc/${fn}`]);
  });

  it('POSTs the arguments as JSON with the service key as bearer and as apikey, under a timeout', async () => {
    const { fetchImpl, sent } = answering(jsonResponse({ claimed: true }));
    const result = await paymentsServiceRpc(ENV, 'payment_event_claim', { p_event_id: 'evt_abc12345' }, fetchImpl);
    expect(result).toEqual({ claimed: true });
    const [call] = sent;
    expect(call.init.method).toBe('POST');
    expect(call.init.body).toBe('{"p_event_id":"evt_abc12345"}');
    expect(call.init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_SERVICE_KEY}`, apikey: TEST_SERVICE_KEY });
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    expect(RPC_TIMEOUT_MS).toBe(10_000);
  });

  it('waits the default deadline unless the caller asks for a shorter one, and the member door never does', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await paymentsServiceRpc(ENV, 'payment_event_due', {}, answering(jsonResponse(null)).fetchImpl);
    await paymentsServiceRpc(ENV, 'payment_event_claim', {}, answering(jsonResponse(null)).fetchImpl, 4_000);
    await memberRpc(ENV, TOKEN, 'payment_my_checkout', {}, answering(jsonResponse(null)).fetchImpl);
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([RPC_TIMEOUT_MS, 4_000, RPC_TIMEOUT_MS]);
  });

  it('sends the service key, never the anon key, and never a member token', async () => {
    const { fetchImpl, sent } = answering(jsonResponse(null));
    await paymentsServiceRpc(ENV, 'payment_event_due', { p_limit: 5 }, fetchImpl);
    expect(JSON.stringify(sent[0].init.headers)).not.toContain(TEST_ANON_KEY);
  });

  it('answers null for a function that returns nothing (HTTP 204 or an empty body)', async () => {
    expect(await paymentsServiceRpc(ENV, 'payment_purge_events', {}, answering(new Response(null, { status: 204 })).fetchImpl)).toBeNull();
    expect(await paymentsServiceRpc(ENV, 'payment_purge_events', {}, answering(new Response('', { status: 200 })).fetchImpl)).toBeNull();
  });

  it('passes a scalar and a list through as they are', async () => {
    expect(await paymentsServiceRpc(ENV, 'payment_event_take', {}, answering(jsonResponse(true)).fetchImpl)).toBe(true);
    expect(await paymentsServiceRpc(ENV, 'payment_event_due', {}, answering(jsonResponse([{ event_id: 'evt_1' }])).fetchImpl)).toEqual([{ event_id: 'evt_1' }]);
  });

  it('is closed, with no request, when the Worker has no service key', async () => {
    const { fetchImpl, sent } = answering(jsonResponse({}));
    for (const key of [undefined, '']) {
      const error = await paymentsServiceRpc({ ...ENV, SUPABASE_SERVICE_ROLE_KEY: key }, 'payment_event_due', {}, fetchImpl).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(PaymentRpcError);
      expect(error).toMatchObject({ kind: 'unavailable', deterministic: false, token: null });
    }
    expect(sent).toEqual([]);
  });

  it('uses the global fetch when none is injected', async () => {
    const stub = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', stub);
    expect(await paymentsServiceRpc(ENV, 'payment_event_due', {})).toEqual({ ok: true });
    expect(stub).toHaveBeenCalledTimes(1);
  });
});

describe('memberRpc', () => {
  it.each([...[...new Set([...PAYMENTS_MEMBER_RPCS, ...PAYMENTS_STAFF_RPCS])]])('accepts %s', async (fn) => {
    const { fetchImpl, sent } = answering(jsonResponse({}));
    await memberRpc(ENV, TOKEN, fn, {}, fetchImpl);
    expect(sent).toHaveLength(1);
  });

  it('sends the caller\'s token as bearer and the anon key as apikey, never the service key', async () => {
    const { fetchImpl, sent } = answering(jsonResponse({ open: true }));
    expect(await memberRpc(ENV, TOKEN, 'payment_card_catalog', { p_purpose: 'credit_pack' }, fetchImpl)).toEqual({ open: true });
    expect(sent[0].url).toBe(`${TEST_SUPABASE_URL}/rest/v1/rpc/payment_card_catalog`);
    expect(sent[0].init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, apikey: TEST_ANON_KEY });
    expect(JSON.stringify(sent[0].init.headers)).not.toContain(TEST_SERVICE_KEY);
  });

  it.each([
    ['a service function', 'payment_event_claim'],
    ['a service function that moves money', 'payment_apply_session'],
    ['an Ads function', 'ads_admin_money'],
    ['an arbitrary function', 'admin_set_security_code'],
    ['an empty name', ''],
  ])('refuses %s: a member\'s token must never reach what only the Worker may do', async (_label, fn) => {
    const { fetchImpl, sent } = answering(jsonResponse({}));
    await expect(memberRpc(ENV, TOKEN, fn, {}, fetchImpl)).rejects.toThrow(/payments member rpc not allowed/);
    expect(sent).toEqual([]);
  });

  it.each(['', null, undefined, 5])('refuses a token that is %j as unauthorized, with no request', async (token) => {
    const { fetchImpl, sent } = answering(jsonResponse({}));
    // @ts-expect-error deliberately not a string
    const error = await memberRpc(ENV, token, 'payment_my_checkout', {}, fetchImpl).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ name: 'PaymentRpcError', kind: 'unauthorized' });
    expect(sent).toEqual([]);
  });

  it('works without a service key in the environment', async () => {
    const { fetchImpl } = answering(jsonResponse({}));
    await expect(memberRpc({ ...ENV, SUPABASE_SERVICE_ROLE_KEY: undefined }, TOKEN, 'payment_my_checkout', {}, fetchImpl)).resolves.toEqual({});
  });
});

describe('what a failure says (4.1: PT400 and PT404 carry a machine token; 22 and 23 are final)', () => {
  const failing = (status: number, body: unknown) => answering(jsonResponse(body, status));
  const call = (fetchImpl: typeof fetch) => paymentsServiceRpc(ENV, 'payment_event_claim', { p_event_id: 'evt_secret_arg_value' }, fetchImpl).catch((caught: unknown) => caught);

  it.each([
    ['a business refusal', 400, { code: 'PT400', message: 'card_unavailable' }, 'refused', false, 'card_unavailable'],
    ['a missing object', 404, { code: 'PT404', message: 'not_found' }, 'not_found', false, 'not_found'],
    ['a refused caller', 403, { code: '42501', message: 'unauthorized' }, 'unauthorized', false, 'unauthorized'],
    ['a unique violation', 409, { code: '23505', message: 'duplicate key value violates unique constraint "x"' }, 'refused', true, null],
    ['a check violation', 400, { code: '23514', message: 'new row violates check constraint' }, 'refused', true, null],
    ['a string too long', 400, { code: '22001', message: 'value too long' }, 'refused', true, null],
    ['an invalid parameter', 400, { code: '22023', message: 'invalid_parameter' }, 'refused', true, null],
    ['a bad text representation', 400, { code: '22P02', message: 'invalid input syntax' }, 'refused', true, null],
    ['a statement timeout', 500, { code: '57014', message: 'canceling statement due to statement timeout' }, 'unavailable', false, null],
    ['a connection problem', 503, { code: '08006', message: 'connection failure' }, 'unavailable', false, null],
    ['an internal error', 500, { code: 'XX000', message: 'secret_internal_detail' }, 'unavailable', false, null],
    ['a rejected JWT', 401, { code: 'PGRST301', message: 'JWT expired' }, 'unauthorized', false, null],
    ['a 401 with no code', 401, { message: 'invalid' }, 'unauthorized', false, null],
    ['a gateway page that is not JSON', 502, '<html>bad gateway</html>', 'unavailable', false, null],
    ['a 404 for a function that does not exist', 404, { code: 'PGRST202', message: 'Could not find the function' }, 'unavailable', false, null],
    ['a 429', 429, { message: 'slow down' }, 'unavailable', false, null],
  ] as const)('%s (HTTP %s)', async (_label, status, body, kind, deterministic, token) => {
    const { fetchImpl } = failing(status, body);
    const error = await call(fetchImpl);
    expect(error).toBeInstanceOf(PaymentRpcError);
    expect(error).toMatchObject({ kind, deterministic, token, status, fn: 'payment_event_claim' });
  });

  // The bytes PostgREST really sends for `raise exception 'x' using errcode = 'PT400'` (docs.postgrest.org,
  // references/errors: a SQLSTATE PTxyz answers with HTTP status xyz and the SQLSTATE as `code`).
  it('reads the refusal exactly as PostgREST words it, status line and body included', async () => {
    const postgrest = (status: number, body: string) =>
      answering(new Response(body, { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } }));
    const refusal = await call(postgrest(400, '{"code":"PT400","details":null,"hint":null,"message":"already_subscribed_by_card"}').fetchImpl);
    expect(refusal).toMatchObject({ kind: 'refused', token: 'already_subscribed_by_card', status: 400, deterministic: false });
    const missing = await call(postgrest(404, '{"code":"PT404","details":null,"hint":null,"message":"not_found"}').fetchImpl);
    expect(missing).toMatchObject({ kind: 'not_found', token: 'not_found', status: 404 });
  });

  // The migration is the other half of that contract: a code PostgREST cannot turn into a status is a refusal
  // the browser never sees (L2-2). Every PTxyz the SQL raises must be a status the documentation promises.
  it('raises, in the migrations, only PT400 and PT404 (a PTxyz is the HTTP status xyz)', () => {
    const folder = new URL('../../../supabase/migrations/', import.meta.url);
    const files = readdirSync(folder).filter((name) => /^2026110612\d{2}00_.*\.sql$/.test(name));
    expect(files.length).toBe(3);
    const raised = new Set<string>();
    for (const name of files) for (const found of readFileSync(new URL(name, folder), 'utf8').matchAll(/\bPT\d{3}\b/g)) raised.add(found[0]);
    expect([...raised].sort()).toEqual(['PT400', 'PT404']);
  });

  it('reads a token only from PT400, PT404 and 42501, and only when it is a plain machine word', async () => {
    expect(await call(failing(400, { code: 'PT400', message: 'Some sentence with spaces' }).fetchImpl)).toMatchObject({ kind: 'refused', token: null });
    expect(await call(failing(400, { code: 'PT400', message: 'UPPER_CASE' }).fetchImpl)).toMatchObject({ token: null });
    expect(await call(failing(400, { code: 'PT400', message: 'x'.repeat(65) }).fetchImpl)).toMatchObject({ token: null });
    expect(await call(failing(400, { code: 'PT400', message: 123 }).fetchImpl)).toMatchObject({ token: null });
    expect(await call(failing(500, { code: 'P0001', message: 'looks_like_a_token' }).fetchImpl)).toMatchObject({ token: null });
  });

  it('treats a code that is not a SQLSTATE as no code at all', async () => {
    expect(await call(failing(400, { code: 'PT400; DROP', message: 'card_unavailable' }).fetchImpl)).toMatchObject({ kind: 'unavailable', token: null, deterministic: false });
    expect(await call(failing(400, { code: 5, message: 'x' }).fetchImpl)).toMatchObject({ kind: 'unavailable' });
    expect(await call(failing(400, null).fetchImpl)).toMatchObject({ kind: 'unavailable' });
    expect(await call(failing(400, ['PT400']).fetchImpl)).toMatchObject({ kind: 'unavailable' });
  });

  it('is "unavailable" for a network failure and for a timeout, with no status', async () => {
    expect(await call(answering(new TypeError('fetch failed')).fetchImpl)).toMatchObject({ kind: 'unavailable', status: null, deterministic: false });
    const timeout = Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' });
    expect(await call(answering(timeout).fetchImpl)).toMatchObject({ kind: 'unavailable', status: null });
  });

  it('is "unavailable" for a success whose body is not JSON, and for one that is far too large', async () => {
    expect(await call(answering(new Response('<html>', { status: 200 })).fetchImpl)).toMatchObject({ kind: 'unavailable', status: 200 });
    expect(await call(answering(new Response(`"${'x'.repeat(1024 * 1024 + 1)}"`, { status: 200 })).fetchImpl)).toMatchObject({ kind: 'unavailable', status: 200 });
  });

  // Payload-free: nothing the call carried or the database said ends up in a message or a log line.
  it('says nothing about the arguments, the key or the database text in the error or the log', async () => {
    const { fetchImpl } = failing(500, { code: 'XX000', message: 'secret_internal_detail', details: 'row (ada@example.com)', hint: 'try again' });
    const error = await call(fetchImpl);
    const everything = `${(error as Error).message} ${JSON.stringify(error)} ${logged.join(' ')}`;
    for (const forbidden of ['evt_secret_arg_value', 'secret_internal_detail', 'ada@example.com', TEST_SERVICE_KEY, 'try again']) expect(everything).not.toContain(forbidden);
    expect(logged).toEqual([JSON.stringify({ msg: 'payment_rpc_failed', fn: 'payment_event_claim', status: 500, code: 'XX000' })]);
  });

  it('logs a network failure as a status of null and no code', async () => {
    await call(answering(new TypeError('connect ECONNREFUSED db.test')).fetchImpl);
    expect(logged).toEqual([JSON.stringify({ msg: 'payment_rpc_failed', fn: 'payment_event_claim', status: null, code: null })]);
  });
});

describe('the harness the payments tests run on', () => {
  let harness: ReturnType<typeof paymentsHarness>;
  beforeEach(() => {
    harness = paymentsHarness();
    harness.stubGlobalFetch();
  });

  it('records which credential travelled and the arguments of every call', async () => {
    harness.rpc.script('payment_event_due', rpcOk([]));
    harness.rpc.script('payment_my_checkout', rpcOk({ id: 'x' }));
    await paymentsServiceRpc(harness.env, 'payment_event_due', { p_limit: 20 });
    await memberRpc(harness.env, harness.member.token, 'payment_my_checkout', { p_checkout_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' });
    expect(harness.rpc.calls).toEqual([
      { fn: 'payment_event_due', args: { p_limit: 20 }, credential: 'service', userId: null },
      { fn: 'payment_my_checkout', args: { p_checkout_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' }, credential: 'member', userId: harness.member.userId },
    ]);
    expect(() => harness.verify()).not.toThrow();
  });

  it('answers an error the way PostgREST does', async () => {
    harness.rpc.script('payment_my_checkout', rpcRaise('PT404', 'not_found', 404));
    await expect(memberRpc(harness.env, harness.member.token, 'payment_my_checkout', { p_checkout_id: 'x' })).rejects.toMatchObject({ kind: 'not_found', token: 'not_found' });
  });

  it('flags a call that leaves out the arguments the SQL requires', async () => {
    harness.rpc.script('payment_event_claim', rpcOk({}));
    await paymentsServiceRpc(harness.env, 'payment_event_claim', {});
    expect(() => harness.verify()).toThrow('payment_event_claim: the required argument p_event_id is missing');
  });

  it('flags an argument the SQL does not take', async () => {
    harness.rpc.script('payment_event_due', rpcOk([]));
    await paymentsServiceRpc(harness.env, 'payment_event_due', { p_limit: 5, p_extra: 1 });
    expect(() => harness.verify()).toThrow('the SQL has no argument p_extra');
  });

  it('flags a required argument that is missing, and accepts null as a value', async () => {
    harness.rpc.script('payment_finish_refund', rpcOk({ ok: true }));
    await paymentsServiceRpc(harness.env, 'payment_finish_refund', { p_refund_id: 'x', p_outcome: 'succeeded' });
    expect(() => harness.verify()).not.toThrow();
    harness.rpc.script('payment_attach_session', rpcOk({ ok: true }));
    await paymentsServiceRpc(harness.env, 'payment_attach_session', { p_checkout_id: 'x', p_session_id: 'y', p_checkout_url: null });
    expect(() => harness.verify()).not.toThrow();
    await paymentsServiceRpc(harness.env, 'payment_attach_session', { p_checkout_id: 'x', p_session_id: 'y' });
    expect(() => harness.verify()).toThrow('the required argument p_checkout_url is missing');
  });

  it('flags a member function called with the service key, and a service function called with a member token', async () => {
    const stale = paymentsHarness();
    stale.stubGlobalFetch();
    stale.rpc.script('payment_my_checkout', rpcOk({}));
    await fetch(`${TEST_SUPABASE_URL}/rest/v1/rpc/payment_my_checkout`, { method: 'POST', headers: { Authorization: `Bearer ${TEST_SERVICE_KEY}` }, body: '{"p_checkout_id":"x"}' });
    expect(() => stale.verify()).toThrow('payment_my_checkout: called with a service credential, a member function');
    const other = paymentsHarness();
    other.stubGlobalFetch();
    other.rpc.script('payment_event_due', rpcOk([]));
    await fetch(`${TEST_SUPABASE_URL}/rest/v1/rpc/payment_event_due`, { method: 'POST', headers: { Authorization: `Bearer ${other.member.token}` }, body: '{"p_limit":1}' });
    expect(() => other.verify()).toThrow('payment_event_due: called with a member credential, a service function');
  });

  it('flags a function that is not in the SQL contract at all', async () => {
    await fetch(`${TEST_SUPABASE_URL}/rest/v1/rpc/payment_made_up`, { method: 'POST', headers: { Authorization: `Bearer ${TEST_SERVICE_KEY}` }, body: '{}' }).catch(() => undefined);
    expect(() => harness.verify()).toThrow('payment_made_up: not a function of the SQL contract');
  });

  it('throws on a call nobody scripted, and on any outbound request it does not know', async () => {
    await expect(paymentsServiceRpc(harness.env, 'payment_event_due', { p_limit: 1 })).rejects.toBeInstanceOf(PaymentRpcError);
    await expect(fetch('https://elsewhere.example/x')).rejects.toThrow('unexpected outbound request');
    expect(() => harness.verify()).toThrow('GET https://elsewhere.example/x');
  });

  it('serves the fake HandyPay on its API origin, and Auth for the tokens it issued', async () => {
    const created = await fetch('https://api.handypay.me/api/v1/webhook-endpoints', { headers: { Authorization: `Bearer ${harness.env.HIMMIH_PAY}` } });
    expect(created.status).toBe(200);
    expect(harness.handyPayRequests()).toHaveLength(1);
    const user = await fetch(`${TEST_SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${harness.member.token}` } });
    expect(await user.json()).toEqual({ id: harness.member.userId });
    expect((await fetch(`${TEST_SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: 'Bearer forged' } })).status).toBe(401);
    expect(() => harness.verify()).not.toThrow();
  });

  it('builds the deps from the same contract as the Worker: bearer token, bounded body, limiter, clock', async () => {
    const request = harness.request('/api/credits/checkout', { body: { package_id: 'x' } });
    expect(harness.deps.getBearerToken(request)).toBe(harness.member.token);
    expect(await harness.deps.getUserIdFresh(harness.member.token)).toBe(harness.member.userId);
    expect(await harness.deps.getUserIdFresh('forged')).toBeNull();
    expect(await harness.deps.getUserIdFresh(null)).toBeNull();
    expect(await harness.deps.readBoundedJson(request, 4096)).toEqual({ package_id: 'x' });
    await expect(harness.deps.readBoundedBody(harness.request('/x', { body: 'x'.repeat(100) }), 10)).rejects.toBeInstanceOf(RangeError);
    await expect(harness.deps.readBoundedBody(harness.request('/x'), 10)).rejects.toBeInstanceOf(SyntaxError);
    expect(harness.deps.clientIp(request)).toBe('unknown');
    expect(harness.deps.now()).toBe(1_793_534_400_000);
    expect(await harness.deps.allowRateLimit('u', 'checkout', 3600, 10)).toBe(true);
    expect(harness.rateLimitAsks).toEqual([{ key: 'u', kind: 'checkout', windowSeconds: 3600, max: 10, cost: 1 }]);
  });

  it('can refuse the rate limiter, and settles what was handed to waitUntil', async () => {
    const closed = paymentsHarness({ allowRateLimit: false });
    expect(await closed.deps.allowRateLimit('u', 'k', 1, 1)).toBe(false);
    let done = false;
    closed.deps.waitUntil(Promise.resolve().then(() => void (done = true)));
    await closed.settle();
    expect(done).toBe(true);
  });
});
