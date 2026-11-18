/**
 * Test-only: the harness every payments test runs on (worker/billing/payments/). Imported by tests only;
 * nothing in a Worker bundle imports it.
 *
 * `paymentsHarness()` wires together
 *   - the foundation's fake HandyPay (createFakeHandyPay), mounted on https://api.handypay.me/api/v1/*;
 *   - a SCRIPTED database double for `/rest/v1/rpc/<fn>` that records `{fn, args, credential}`, so a test
 *     asserts WHICH credential travelled (the service key, or a member's token) and with which arguments;
 *   - the Supabase Auth endpoint a Worker asks to confirm a token (`/auth/v1/user`);
 *   - an in-memory KV, an env and a `PaymentsDeps` whose every effect is recorded or scripted.
 * One routed `fetch` serves all of it and THROWS on anything else, so an outbound call nobody expected is
 * a failing test, not a silent pass. Install it with `harness.stubGlobalFetch()` (the database calls use the
 * global `fetch`, like every other Worker module) and call `harness.verify()` in `afterEach`.
 *
 * The database double knows the SQL contract (DESIGN-FINAL Appendix 12.3) by name and by argument: a call
 * to a function that is not in it, with an argument the SQL does not take, without one it requires, or
 * with the wrong kind of credential, is recorded as a violation and fails `verify()`. A rename in the
 * migration therefore shows up at integration instead of hiding behind a double that agrees with the code.
 *
 * Nothing here is a real credential; keys, tokens and URLs are obviously fake.
 */

import { vi } from 'vitest';
import type { HandyPayFetch, HandyPayRequestInit } from '../handypay/client';
import { createFakeHandyPay, TEST_API_KEY, TEST_WEBHOOK_SECRET, type FakeHandyPay } from '../handypay/testkit';
import type { KvLike, PaymentsDeps, PaymentsEnv } from './env';

export const TEST_SUPABASE_URL = 'https://db.test';
export const TEST_ANON_KEY = 'anon-test-key-NOT-REAL';
export const TEST_SERVICE_KEY = 'service-role-test-key-NOT-REAL';
export const HANDYPAY_API_ORIGIN = 'https://api.handypay.me/api/v1/';
/** A fixed clock for `deps.now()`: 2026-11-01T12:00:00Z in epoch milliseconds. */
export const TEST_NOW_MS = 1_793_534_400_000;

// ---------------------------------------------------------------------------------------------
// The SQL contract, by name and by argument (Appendix 12.3)
// ---------------------------------------------------------------------------------------------

export type RpcCaller = 'member' | 'service' | 'staff';

export interface RpcSignature {
  readonly caller: RpcCaller;
  /** Every argument the function takes, in the SQL's order. */
  readonly params: readonly string[];
  /** The leading arguments with no default: a call must pass them (null is a value). */
  readonly required: number;
}

const rpc = (caller: RpcCaller, required: number, ...params: string[]): RpcSignature => ({ caller, params, required });

export const PAYMENT_RPC_SIGNATURES: Readonly<Record<string, RpcSignature>> = Object.freeze({
  // M: the member's own JWT
  payment_card_catalog: rpc('member', 1, 'p_purpose', 'p_ad_account_id'),
  payment_begin_checkout: rpc('member', 1, 'p_purpose', 'p_item_id', 'p_ad_account_id', 'p_amount_minor', 'p_livemode'),
  payment_begin_service_booking_checkout: rpc('member', 1, 'p_booking_id', 'p_livemode'),
  payment_my_checkout: rpc('member', 1, 'p_checkout_id'),
  payment_my_card_subscription: rpc('member', 0),
  // M: HIMMIH Business plans and credits (20261106170300)
  payment_card_catalog_business: rpc('member', 2, 'p_purpose', 'p_org_id'),
  payment_begin_business_checkout: rpc('member', 3, 'p_purpose', 'p_org_id', 'p_code', 'p_livemode'),
  // S: the service-role key
  payment_attach_session: rpc('service', 3, 'p_checkout_id', 'p_session_id', 'p_checkout_url'),
  payment_attach_payment_intent: rpc('service', 2, 'p_checkout_id', 'p_payment_intent'),
  payment_fail_checkout: rpc('service', 2, 'p_checkout_id', 'p_code'),
  payment_resolve_subject: rpc('service', 0, 'p_session_id', 'p_subscription_id', 'p_order_id', 'p_payment_intent'),
  payment_touch_check: rpc('service', 2, 'p_checkout_id', 'p_min_interval_seconds', 'p_evidence'),
  payment_apply_payment_intent: rpc(
    'service', 6,
    'p_provider_payment_intent', 'p_payment_status', 'p_intent_status', 'p_amount_total', 'p_currency', 'p_livemode', 'p_metadata_ok',
  ),
  payment_apply_session: rpc(
    'service', 6,
    'p_provider_session_id', 'p_payment_status', 'p_session_status', 'p_amount_total', 'p_currency', 'p_livemode',
    'p_provider_subscription_id', 'p_provider_customer_id', 'p_provider_payment_intent', 'p_period_start', 'p_period_end', 'p_metadata_ok',
  ),
  payment_apply_subscription: rpc(
    'service', 9,
    'p_provider_subscription_id', 'p_status', 'p_period_start', 'p_period_end', 'p_cancel_at_period_end', 'p_amount_minor', 'p_currency', 'p_quantity', 'p_livemode',
  ),
  payment_flag_reversal: rpc('service', 3, 'p_checkout_id', 'p_kind', 'p_provider_ref'),
  payment_finish_refund: rpc('service', 2, 'p_refund_id', 'p_outcome', 'p_provider_ref'),
  payment_event_claim: rpc('service', 7, 'p_event_id', 'p_type', 'p_livemode', 'p_provider_created', 'p_body_sha256', 'p_shape', 'p_subject', 'p_status', 'p_outcome'),
  payment_event_take: rpc('service', 2, 'p_event_id', 'p_lease_seconds'),
  payment_event_finish: rpc('service', 2, 'p_event_id', 'p_status', 'p_outcome', 'p_retry_after_seconds'),
  payment_event_due: rpc('service', 1, 'p_limit'),
  payment_sweep_candidates: rpc('service', 1, 'p_limit'),
  payment_subscription_candidates: rpc('service', 1, 'p_limit'),
  payment_task_due: rpc('service', 1, 'p_limit'),
  payment_task_finish: rpc('service', 2, 'p_task_id', 'p_ok', 'p_code'),
  payment_record_provider_health: rpc('service', 1, 'p_status', 'p_code', 'p_webhook_active', 'p_webhook_failures', 'p_livemode', 'p_previous_secret', 'p_missing_events'),
  payment_record_provider_failure: rpc('service', 1, 'p_code', 'p_retry_seconds'),
  payment_provider_subscription_for_user: rpc('service', 1, 'p_user_id'),
  payment_reconcile_subscriptions: rpc('service', 1, 'p_items'),
  payment_purge_events: rpc('service', 0, 'p_keep'),
  // A: a staff member's JWT
  payment_admin_state: rpc('staff', 0),
  payment_admin_set_card: rpc('staff', 1, 'p_mode', 'p_purposes', 'p_code', 'p_min_account_age_hours'),
  payment_admin_set_card_items: rpc('staff', 3, 'p_purpose', 'p_item_ids', 'p_enabled', 'p_code'),
  payment_admin_list: rpc('staff', 0, 'p_status', 'p_flag', 'p_limit', 'p_before'),
  payment_admin_list_events: rpc('staff', 0, 'p_status', 'p_limit'),
  payment_admin_begin_refund: rpc('staff', 1, 'p_checkout_id', 'p_amount_minor', 'p_credits_action', 'p_reason', 'p_code'),
  payment_admin_resolve_refund: rpc('staff', 2, 'p_refund_id', 'p_outcome', 'p_amount_minor', 'p_note', 'p_code'),
  payment_admin_resolve: rpc('staff', 2, 'p_checkout_id', 'p_note'),
  payment_admin_get: rpc('staff', 1, 'p_checkout_id', 'p_admin_only'),
});

// ---------------------------------------------------------------------------------------------
// An in-memory KV
// ---------------------------------------------------------------------------------------------

export type KvOperation = 'put' | 'get' | 'delete' | 'list';

export interface MemoryKv extends KvLike {
  /** Every put, in order: the key, the exact string stored and its TTL. */
  readonly puts: readonly { readonly key: string; readonly value: string; readonly expirationTtl: number | undefined }[];
  /** The raw stored string of a key, or undefined. */
  stored(key: string): string | undefined;
  keys(): string[];
  /** Makes every later call of these operations reject, the way a KV outage does. */
  breakOperations(...operations: KvOperation[]): void;
}

export function createMemoryKv(): MemoryKv {
  const data = new Map<string, string>();
  const puts: { key: string; value: string; expirationTtl: number | undefined }[] = [];
  const broken = new Set<KvOperation>();
  const guard = (operation: KvOperation): void => {
    if (broken.has(operation)) throw new Error(`KV ${operation} failed (injected)`);
  };
  return {
    puts,
    async put(key, value, options) {
      guard('put');
      puts.push({ key, value, expirationTtl: options?.expirationTtl });
      data.set(key, value);
    },
    async get(key) {
      guard('get');
      return data.get(key) ?? null;
    },
    async delete(key) {
      guard('delete');
      data.delete(key);
    },
    async list(options) {
      guard('list');
      const names = [...data.keys()].filter((name) => name.startsWith(options?.prefix ?? '')).sort();
      return { keys: names.slice(0, options?.limit ?? names.length).map((name) => ({ name })) };
    },
    stored: (key) => data.get(key),
    keys: () => [...data.keys()].sort(),
    breakOperations(...operations) {
      for (const operation of operations) broken.add(operation);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Access tokens: unsigned, but shaped like Supabase's, and confirmed by the Auth stub
// ---------------------------------------------------------------------------------------------

const base64Url = (value: unknown): string => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * A well-formed but unsigned ES256 token. The Worker cannot load a JWKS in a test, so it asks Auth to
 * confirm the token (`/auth/v1/user`), which the harness answers from the tokens it issued.
 */
export function memberToken(userId: string, kid = 'legacy-test'): string {
  return `${base64Url({ alg: 'ES256', kid, typ: 'JWT' })}.${base64Url({ sub: userId, exp: 4_102_444_800 })}.AA`;
}

export const MEMBER_ID = '3f2b8c1e-6a9d-4b0f-8e2a-5d7c1a9b4e60';
export const OTHER_MEMBER_ID = '9b1d7e42-0c53-4a8e-b6f1-2a4d8c7e5f13';
export const STAFF_ID = 'c4e8a2f6-7b19-4d03-9a5e-1f3b6d8c2a70';

// ---------------------------------------------------------------------------------------------
// The scripted database
// ---------------------------------------------------------------------------------------------

/** Which credential a database call carried. */
export type RpcCredentialKind = 'service' | 'member' | 'anon' | 'unknown';

export interface RpcCall {
  readonly fn: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly credential: RpcCredentialKind;
  /** The user the member token belongs to, when `credential` is 'member'. */
  readonly userId: string | null;
}

/** What PostgREST answers: a status and a JSON body (a function's result, or `{code, message}` for an error). */
export interface RpcReply {
  readonly status?: number;
  readonly body?: unknown;
}

export type RpcScript = RpcReply | ((args: Readonly<Record<string, unknown>>, call: RpcCall) => RpcReply);

/** A successful call: HTTP 200 and the function's result. */
export const rpcOk = (body: unknown): RpcReply => ({ status: 200, body });
/** The status PostgREST answers a raised SQLSTATE with: PTxyz is the status xyz (docs.postgrest.org, references/errors), 42501 is 403, anything else 400. */
const statusOfSqlstate = (code: string): number => {
  const custom = /^PT(\d{3})$/.exec(code);
  if (custom !== null) return Number(custom[1]);
  return code === '42501' ? 403 : 400;
};
/** A function that raised, as PostgREST words it: the status of `statusOfSqlstate`, the SQLSTATE as `code` and the token as `message`. */
export const rpcRaise = (code: string, message: string, status = statusOfSqlstate(code)): RpcReply => ({ status, body: { code, message, details: null, hint: null } });

export interface RpcDouble {
  readonly calls: readonly RpcCall[];
  /** Calls that broke the contract: unknown function, unknown or missing argument, wrong credential. `verify()` fails on any. */
  readonly violations: readonly string[];
  /** Scripts the answer to a function; later calls of it answer the same, until scripted again. */
  script(fn: string, script: RpcScript): void;
  callsOf(fn: string): RpcCall[];
  /** The names of every call, in order. */
  names(): string[];
}

const EXPECTED_CREDENTIAL: Readonly<Record<RpcCaller, readonly RpcCredentialKind[]>> = { member: ['member'], staff: ['member'], service: ['service'] };

function createRpcDouble(credentialOf: (headers: Readonly<Record<string, string>>) => { kind: RpcCredentialKind; userId: string | null }): RpcDouble & {
  handle(fn: string, headers: Readonly<Record<string, string>>, args: Readonly<Record<string, unknown>>): Response;
} {
  const calls: RpcCall[] = [];
  const violations: string[] = [];
  const scripts = new Map<string, RpcScript>();

  function check(fn: string, args: Readonly<Record<string, unknown>>, credential: RpcCredentialKind): void {
    const signature = Object.hasOwn(PAYMENT_RPC_SIGNATURES, fn) ? PAYMENT_RPC_SIGNATURES[fn] : undefined;
    if (signature === undefined) {
      violations.push(`${fn}: not a function of the SQL contract (Appendix 12.3)`);
      return;
    }
    if (!EXPECTED_CREDENTIAL[signature.caller].includes(credential)) violations.push(`${fn}: called with a ${credential} credential, a ${signature.caller} function`);
    for (const name of Object.keys(args)) {
      if (!signature.params.includes(name)) violations.push(`${fn}: the SQL has no argument ${name}`);
    }
    for (const name of signature.params.slice(0, signature.required)) {
      if (!Object.hasOwn(args, name)) violations.push(`${fn}: the required argument ${name} is missing`);
    }
  }

  return {
    calls,
    violations,
    script: (fn, script) => {
      scripts.set(fn, script);
    },
    callsOf: (fn) => calls.filter((call) => call.fn === fn),
    names: () => calls.map((call) => call.fn),
    handle(fn, headers, args) {
      const { kind, userId } = credentialOf(headers);
      const call: RpcCall = { fn, args, credential: kind, userId };
      calls.push(call);
      check(fn, args, kind);
      const script = scripts.get(fn);
      if (script === undefined) throw new Error(`the database double has no script for ${fn}`);
      const reply = typeof script === 'function' ? script(args, call) : script;
      return new Response(JSON.stringify(reply.body ?? null), { status: reply.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// A counter like the RATE_LIMITER Durable Object
// ---------------------------------------------------------------------------------------------

export interface WindowLimiter {
  /** The `BudgetLimiter` / `allowRateLimit` shape: (subject, bucket, windowSeconds, max, cost). */
  readonly limiter: (subject: string, bucket: string, windowSeconds: number, max: number, cost?: number) => Promise<boolean>;
  /** How much of `bucket` (under the budget's global subject unless told otherwise) is spent in the current window. */
  used(bucket: string, subject?: string): number;
  /** Every ask, granted or not. */
  readonly asks: readonly { readonly subject: string; readonly bucket: string; readonly windowSeconds: number; readonly max: number; readonly cost: number; readonly granted: boolean }[];
  /** A new window. */
  reset(): void;
}

/** One fixed window per bucket: a cost is granted while the total stays within `max`, exactly like the Durable Object's counter. */
export function createWindowLimiter(): WindowLimiter {
  const spent = new Map<string, number>();
  const asks: { subject: string; bucket: string; windowSeconds: number; max: number; cost: number; granted: boolean }[] = [];
  return {
    asks,
    used: (bucket, subject = 'global') => spent.get(`${subject}:${bucket}`) ?? 0,
    reset: () => spent.clear(),
    limiter: async (subject, bucket, windowSeconds, max, cost = 1) => {
      const key = `${subject}:${bucket}`;
      const granted = (spent.get(key) ?? 0) + cost <= max;
      if (granted) spent.set(key, (spent.get(key) ?? 0) + cost);
      asks.push({ subject, bucket, windowSeconds, max, cost, granted });
      return granted;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The harness
// ---------------------------------------------------------------------------------------------

export interface RateLimitAsk {
  readonly key: string;
  readonly kind: string;
  readonly windowSeconds: number;
  readonly max: number;
  readonly cost: number;
}

export interface PaymentsHarnessOptions {
  /** The HandyPay key in the env AND in the fake. `null` = the secret is not set. Default: a test key. */
  apiKey?: string | null;
  /** The current signing secret. `null` = not set. Default: the foundation's fixture secret. */
  webhookSecret?: string | null;
  webhookSecretPrevious?: string;
  /** `null` = the Worker has no service key. */
  serviceKey?: string | null;
  /** Whether the env has the CACHE_KV binding. Default true. */
  withKv?: boolean;
  /** The rate limiter's answer. Default: allow everything. */
  allowRateLimit?: boolean | ((ask: RateLimitAsk) => boolean);
  /** Whether `deps.fetch` is the fake HandyPay (default) or absent, so the client uses the global fetch. */
  injectHandyPayFetch?: boolean;
  handypay?: FakeHandyPay;
  nowMs?: number;
}

export interface OutboundFetch {
  readonly url: string;
  readonly method: string;
}

export interface PaymentsHarness {
  readonly env: PaymentsEnv;
  readonly deps: PaymentsDeps;
  readonly kv: MemoryKv;
  readonly handypay: FakeHandyPay;
  readonly rpc: RpcDouble;
  /** The one fetch that serves HandyPay, the database and Auth, and throws on anything else. */
  readonly fetch: typeof fetch;
  /** The member signed in by default (MEMBER_ID) and a staff member (STAFF_ID). */
  readonly member: { readonly userId: string; readonly token: string };
  readonly staff: { readonly userId: string; readonly token: string };
  /** Issues a token the Auth stub will confirm for `userId`. */
  signIn(userId: string): string;
  readonly rateLimitAsks: readonly RateLimitAsk[];
  /** Every outbound request the harness served, in order. */
  readonly outbound: readonly OutboundFetch[];
  /** The outbound requests to HandyPay only. */
  handyPayRequests(): OutboundFetch[];
  /** Waits for everything handed to `deps.waitUntil`. */
  settle(): Promise<void>;
  stubGlobalFetch(): void;
  /** Throws if anything broke the contract: an unexpected outbound call, or a database call outside the SQL contract. */
  verify(): void;
  /** A request to https://immitrip.com carrying a bearer token (the member's by default). */
  request(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string>; token?: string | null; origin?: string }): Request;
}

function headersOf(source: HeadersInit | undefined): Record<string, string> {
  return Object.fromEntries(new Headers(source).entries());
}

function handyPayInit(method: string, headers: Record<string, string>, init: RequestInit | undefined): HandyPayRequestInit {
  if (method !== 'GET' && method !== 'POST') throw new Error(`unexpected HandyPay method ${method}`);
  return { method, headers, body: typeof init?.body === 'string' ? init.body : undefined, signal: init?.signal ?? AbortSignal.timeout(15_000), redirect: 'manual' };
}

export function paymentsHarness(options: PaymentsHarnessOptions = {}): PaymentsHarness {
  const apiKey = options.apiKey === undefined ? TEST_API_KEY : options.apiKey;
  const webhookSecret = options.webhookSecret === undefined ? TEST_WEBHOOK_SECRET : options.webhookSecret;
  const serviceKey = options.serviceKey === undefined ? TEST_SERVICE_KEY : options.serviceKey;
  const kv = createMemoryKv();
  const handypay = options.handypay ?? createFakeHandyPay(apiKey === null ? {} : { apiKey });
  const tokens = new Map<string, string>();
  const outbound: OutboundFetch[] = [];
  const unexpected: string[] = [];
  const rateLimitAsks: RateLimitAsk[] = [];
  const pending: Promise<unknown>[] = [];

  const signIn = (userId: string): string => {
    const token = memberToken(userId);
    tokens.set(token, userId);
    return token;
  };
  const member = { userId: MEMBER_ID, token: signIn(MEMBER_ID) };
  const staff = { userId: STAFF_ID, token: signIn(STAFF_ID) };

  const credentialOf = (headers: Readonly<Record<string, string>>): { kind: RpcCredentialKind; userId: string | null } => {
    const bearer = (headers.authorization ?? '').startsWith('Bearer ') ? (headers.authorization ?? '').slice(7) : '';
    if (serviceKey !== null && bearer === serviceKey) return { kind: 'service', userId: null };
    if (tokens.has(bearer)) return { kind: 'member', userId: tokens.get(bearer) ?? null };
    if (bearer === TEST_ANON_KEY) return { kind: 'anon', userId: null };
    return { kind: 'unknown', userId: null };
  };
  const rpc = createRpcDouble(credentialOf);

  const routed = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const headers = headersOf(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    outbound.push({ url, method });
    if (url.startsWith(HANDYPAY_API_ORIGIN)) return handypay.fetch(url, handyPayInit(method, headers, init));
    if (url === `${TEST_SUPABASE_URL}/auth/v1/.well-known/jwks.json`) return new Response('{}', { status: 404 });
    if (url === `${TEST_SUPABASE_URL}/auth/v1/user`) {
      const userId = tokens.get((headers.authorization ?? '').replace(/^Bearer /, ''));
      return userId === undefined ? Response.json({ message: 'invalid token' }, { status: 401 }) : Response.json({ id: userId });
    }
    const call = new RegExp(`^${TEST_SUPABASE_URL.replace(/\./g, '\\.')}/rest/v1/rpc/([a-z0-9_]+)$`).exec(url);
    if (call !== null && method === 'POST') {
      const args: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      return rpc.handle(call[1], headers, typeof args === 'object' && args !== null ? args : {});
    }
    unexpected.push(`${method} ${url}`);
    throw new Error(`unexpected outbound request: ${method} ${url}`);
  };

  const env: PaymentsEnv = {
    SUPABASE_URL: TEST_SUPABASE_URL,
    SUPABASE_ANON_KEY: TEST_ANON_KEY,
    ...(serviceKey === null ? {} : { SUPABASE_SERVICE_ROLE_KEY: serviceKey }),
    ...(apiKey === null ? {} : { HIMMIH_PAY: apiKey }),
    ...(webhookSecret === null ? {} : { HIMMIH_PAY_WEBHOOK_SECRET: webhookSecret }),
    ...(options.webhookSecretPrevious === undefined ? {} : { HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: options.webhookSecretPrevious }),
    ...(options.withKv === false ? {} : { CACHE_KV: kv }),
  };

  const allow = options.allowRateLimit ?? true;
  const handyPayFetch: HandyPayFetch = handypay.fetch;
  const deps: PaymentsDeps = {
    getUserIdFresh: async (token) => (token !== null && tokens.has(token) ? (tokens.get(token) ?? null) : null),
    getBearerToken: (request) => {
      const authorization = request.headers.get('Authorization') ?? '';
      return authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
    },
    allowRateLimit: async (key, kind, windowSeconds, max, cost = 1) => {
      const ask = { key, kind, windowSeconds, max, cost };
      rateLimitAsks.push(ask);
      return typeof allow === 'function' ? allow(ask) : allow;
    },
    // The same behaviour as the Worker's helpers: RangeError over the cap, SyntaxError for no body or bad JSON.
    readBoundedBody: async (request, maxBytes) => {
      const declared = request.headers.get('Content-Length');
      if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes) throw new RangeError('Request body too large.');
      if (request.body === null) throw new SyntaxError('Missing request body.');
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > maxBytes) throw new RangeError('Request body too large.');
      return bytes;
    },
    readBoundedJson: async (request, maxBytes) => JSON.parse(new TextDecoder().decode(await deps.readBoundedBody(request, maxBytes))),
    json: (data, status = 200, headers = {}) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } }),
    clientIp: (request) => request.headers.get('CF-Connecting-IP') || 'unknown',
    waitUntil: (promise) => {
      pending.push(promise);
    },
    now: () => options.nowMs ?? TEST_NOW_MS,
    ...(options.injectHandyPayFetch === false ? {} : { fetch: handyPayFetch }),
  };

  return {
    env,
    deps,
    kv,
    handypay,
    rpc,
    fetch: routed,
    member,
    staff,
    signIn,
    rateLimitAsks,
    outbound,
    handyPayRequests: () => outbound.filter((entry) => entry.url.startsWith(HANDYPAY_API_ORIGIN)),
    async settle() {
      while (pending.length > 0) await Promise.allSettled(pending.splice(0));
    },
    stubGlobalFetch() {
      vi.stubGlobal('fetch', routed);
    },
    verify() {
      const problems = [...unexpected, ...rpc.violations];
      if (problems.length > 0) throw new Error(`the harness saw contract violations:\n${problems.join('\n')}`);
    },
    request(path, init = {}) {
      const token = init.token === undefined ? member.token : init.token;
      const body = init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
      return new Request(`${init.origin ?? 'https://immitrip.com'}${path}`, {
        method: init.method ?? (body === undefined ? 'GET' : 'POST'),
        headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token === null ? {} : { Authorization: `Bearer ${token}` }), ...init.headers },
        body,
      });
    },
  };
}
